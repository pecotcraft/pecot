// awscli の失敗理由の種別判定。
// エラーの形式は、利用者の設定（cli_error_format）と awscli の版で変わるため、終了コードと stderr の文字列を比較する。

import type { FailureKind } from './allowlist.js'

/**
awscli v2 の「構文不正」終了コード。
*/
const SYNTAX_ERROR_EXIT_CODE = 252

/**
判定の材料。runAwscli の SpawnResult から組み立てる。
*/
export interface FailureSignals {
  readonly exitCode: number | null
  readonly stderr: string
  readonly timedOut: boolean
  /**
  spawn 自体が失敗したときの errno（ENOENT 等）。
  */
  readonly spawnErrorCode?: string
}

interface StderrRule {
  readonly kind: FailureKind
  /**
  部分一致で比較する断片。
  */
  readonly fragments: readonly string[]
  /**
  可変部を含む文言のための正規表現。
  */
  readonly patterns?: readonly Readonly<RegExp>[]
}

/**
呼び出し回数の制限を示すコード。botocore の retries/standard.py の _THROTTLED_ERROR_CODES から選んだ。
LimitExceededException は入れない。CloudWatch Logs では資源の数が上限を超えたときのコードで、時間を空けても解消しない。
*/
const THROTTLED_CODES = [
  'Throttling',
  'ThrottlingException',
  'ThrottledException',
  'RequestThrottledException',
  'RequestThrottled',
  'TooManyRequestsException',
  'ProvisionedThroughputExceededException',
  'RequestLimitExceeded',
  'BandwidthLimitExceeded',
  'SlowDown',
  'EC2ThrottledException',
]

/**
アクセスキーが無効なことを示すコード。
*/
const INVALID_KEY_CODES = [
  'InvalidClientTokenId',
  'UnrecognizedClientException',
  'InvalidAccessKeyId',
  'AuthFailure',
]

/**
コードを出力する位置だけで比較し、同じ名前の資源を含む文に一致させない。
位置はエラーの形式（cli_error_format）で変わり、順に enhanced と legacy・json・yaml・text・table。
*/
function errorCodePatterns(codes: readonly string[]): readonly RegExp[] {
  const code = `(?:${codes.join('|')})`
  return [
    String.raw`An error occurred \(${code}\)`,
    `"Code": "${code}"`,
    `^Code: ${code}$`,
    String.raw`(?:^|\t)${code}(?:\t|$)`,
    String.raw`\|[ \t]*${code}[ \t]*\|`,
    // eslint-disable-next-line security/detect-non-literal-regexp -- コードはこのファイルの定数だけで、英数字しか含まない
  ].map(source => new RegExp(source, 'm'))
}

/**
並びが優先順になる。auth-expired が auth-missing より先なのは、期限切れの stderr が「認証情報が無い」系の文言を併記しうるため。
permission-denied が resource-not-found より先なのは、権限不足を「対象が無い」と誤って伝えないため。
*/
const STDERR_RULES: readonly StderrRule[] = [
  {
    kind: 'auth-expired',
    fragments: [
      'Error loading SSO Token',
      'The SSO session associated with this profile has expired',
      'ExpiredToken',
      'Token has expired',
    ],
  },
  {
    kind: 'auth-invalid',
    fragments: [],
    // コードの全体を比較し、AuthFailure.ServiceLinkedRoleCreationNotPermitted のような EC2 の権限系のコードを除く。
    patterns: errorCodePatterns(INVALID_KEY_CODES),
  },
  {
    kind: 'auth-missing',
    fragments: [
      'Unable to locate credentials',
      'Missing the following required SSO configuration',
    ],
    // `could not be found` だけで比較すると、`The specified log group could not be found` も auth-missing になる。
    patterns: [/The config profile \(.+\) could not be found/],
  },
  {
    kind: 'region-missing',
    fragments: ['You must specify a region'],
  },
  {
    kind: 'throttled',
    fragments: [],
    patterns: errorCodePatterns(THROTTLED_CODES),
  },
  {
    kind: 'connection-failed',
    fragments: [
      'Could not connect to the endpoint URL',
      'Connect timeout on endpoint URL',
      'Connection was closed before we received a valid response',
      'Failed to connect to proxy URL',
      'SSL validation failed',
      'An HTTP Client failed to establish a connection',
    ],
  },
  {
    kind: 'timeout',
    fragments: ['Read timeout on endpoint URL'],
  },
  {
    kind: 'permission-denied',
    fragments: [
      'AccessDenied',
      'AccessDeniedException',
      'UnauthorizedOperation',
      'not authorized to perform',
    ],
  },
  {
    kind: 'resource-not-found',
    fragments: [
      'ResourceNotFoundException',
      'NoSuchBucket',
      'NoSuchKey',
      'QueueDoesNotExist',
      'AWS.SimpleQueueService.NonExistentQueue',
      'RepositoryNotFoundException',
      'ImageNotFoundException',
      'DBInstanceNotFound',
      'DBClusterNotFoundFault',
      'InvalidInstanceID.NotFound',
      '(404)',
    ],
    // Athena は、入力の誤り全般にも同じコード InvalidRequestException を返すので、文言も比較する。
    // コードと文言の順は、awscli のエラーの形式（cli_error_format）で変わる。
    patterns: [/^(?=[\s\S]*InvalidRequestException)[\s\S]*QueryExecution \S+ was not found/],
  },
  {
    kind: 'query-not-finished',
    fragments: [],
    // コードと文言の両方を比較する理由は、resource-not-found の Athena の行と同じ。
    patterns: [/^(?=[\s\S]*InvalidRequestException)[\s\S]*Query has not yet finished/],
  },
  {
    kind: 'invalid-input',
    fragments: [
      'Unknown options',
      // 実採取は `argument operation: Found invalid choice 'bogus-op'`。転記の
      // `Invalid choice` は大小文字が違って掛からないため、両方を並べる。
      'Found invalid choice',
      'Invalid choice',
      'the following arguments are required:',
    ],
    // `argument ... is required`（v1 語法）。オプション名が可変なので正規表現で見る。
    patterns: [/argument .+ is required/],
  },
]

function doesMatch(rule: Readonly<StderrRule>, stderr: string): boolean {
  return rule.fragments.some(fragment => stderr.includes(fragment)) || (rule.patterns ?? []).some(pattern => pattern.test(stderr))
}

/**
失敗の種別を決める。
ENOENT を最優先にするのは、awscli が未導入なら、stderr の内容にかかわらず、対処が導入だけになるため。
*/
export function classifyFailure(signals: Readonly<FailureSignals>): FailureKind {
  if (signals.spawnErrorCode === 'ENOENT') return 'awscli-missing'
  if (signals.timedOut) return 'timeout'
  if (signals.exitCode === SYNTAX_ERROR_EXIT_CODE) return 'invalid-input'

  for (const rule of STDERR_RULES) {
    if (doesMatch(rule, signals.stderr)) return rule.kind
  }
  return 'other'
}
