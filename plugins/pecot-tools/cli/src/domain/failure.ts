// awscli の失敗理由の種別判定。
//
// awscli はエラーを構造化して返さないため、終了コードと stderr の文字列比較が唯一の手段になる。
// 文言は awscli 2.36.40 の実採取（2026-09-07）を優先している。auth-invalid の 4 つは 2.39.4（2026-12-16）で採取した。
// permission-denied・resource-not-found は、awscli の実採取でなく AWS のエラーのコードを転記した。
// ECR・RDS の分は botocore 1.45.5 のサービスモデルの error.code、EC2 の分は botocore の ec2 の waiter から写した。
// Athena の存在しないクエリの ID の文言は、awscli 2.39.4（2026-12-24）で、CI のテスト用アカウントから採取した。
// 実アカウントでの判定は、pecot-tools-external-interface.feature の Scenario が PR の CI で確かめる。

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
stderr の比較表。上から順に見るため、並びがそのまま優先順になる。

auth-expired を auth-missing より先に置くのは、期限切れの stderr に「認証情報が無い」系の
文言を併記する場合があるため。
permission-denied は resource-not-found より先に置く。権限不足を「対象が無い」と誤って伝えないため。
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
    // 括弧ごと比べ、AuthFailure.ServiceLinkedRoleCreationNotPermitted のような EC2 の権限系のコードを除く。
    fragments: [
      '(InvalidClientTokenId)',
      '(UnrecognizedClientException)',
      '(InvalidAccessKeyId)',
      '(AuthFailure)',
    ],
  },
  {
    kind: 'auth-missing',
    fragments: [
      'Unable to locate credentials',
      'Missing the following required SSO configuration',
    ],
    // `The config profile (<name>) could not be found`。
    // `could not be found` の断片だけでは、リソース不在の stderr も auth-missing になる。
    // 例は `The specified log group could not be found`。
    // aws_sso_login を促す誤案内になるので、文全体で比較する。
    patterns: [/The config profile \(.+\) could not be found/],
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
    // Athena は、存在しないクエリの ID にも、入力の誤り全般のコード InvalidRequestException を返す。
    // コードだけで比較すると、ほかの入力の誤りも「対象が無い」と案内するので、文言も比較する。
    // コードと文言の順は、awscli のエラーの形式（cli_error_format）で変わる。
    patterns: [/^(?=[\s\S]*InvalidRequestException)[\s\S]*QueryExecution \S+ was not found/],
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

順は ENOENT → 時間切れ → 終了コード 252 → stderr 比較 → other。
ENOENT を最優先にするのは、awscli 未導入では stderr に何が出ていても打つ手が
「awscli を入れる」しかないため。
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
