/* eslint-disable unicorn/no-null -- exitCode は SpawnResult 契約で null（spawn 失敗・シグナル終了）を取る */
import { describe, expect, it } from 'vitest'

import type { FailureKind } from '../allowlist.js'
import { classifyFailure, type FailureSignals } from '../failure.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

/**
実 awscli から採取した失敗の signals。

出典: awscli 2.36.40（Python/3.14.6 Linux/7.0.0-30-generic）の出力。
2026-09-07 に `env -i` + 隔離 HOME + `AWS_EC2_METADATA_DISABLED=true` で実行した。
stderr は先頭の空行と `aws: [ERROR]: ` 接頭辞まで実出力どおりに写している
（判定に影響しない usage バナーだけ省いた）。
*/
interface CapturedFailure {
  readonly label: string
  readonly exitCode: number
  readonly stderr: string
  readonly expected: FailureKind
}

const CAPTURED_FAILURES: readonly CapturedFailure[] = [
  {
    label: 'lambda get-function-configuration（必須オプション未指定）',
    exitCode: 252,
    stderr: '\naws: [ERROR]: An error occurred (ParamValidation): '
      + 'the following arguments are required: --function-name\n',
    expected: 'invalid-input',
  },
  {
    label: 'lambda bogus-op（存在しないサブコマンド）',
    exitCode: 252,
    stderr: '\naws: [ERROR]: An error occurred (ParamValidation): '
      + 'argument operation: Found invalid choice \'bogus-op\'\n',
    expected: 'invalid-input',
  },
  {
    label: 'lambda list-functions --bogus（未知のオプション）',
    exitCode: 252,
    stderr: '\naws: [ERROR]: Unknown options: --bogus\n',
    expected: 'invalid-input',
  },
  {
    label: 'sts get-caller-identity（資格情報なし）',
    exitCode: 253,
    stderr: '\naws: [ERROR]: An error occurred (NoCredentials): Unable to locate credentials. '
      + 'You can configure credentials by running "aws login".\n',
    expected: 'auth-missing',
  },
  {
    label: 's3 cp（資格情報なし。高レベルコマンドは終了コード規約が違う）',
    exitCode: 1,
    stderr: 'fatal error: Unable to locate credentials\n',
    expected: 'auth-missing',
  },
  {
    label: '--profile nosuch（プロファイル不在）',
    exitCode: 255,
    stderr: '\naws: [ERROR]: The config profile (nosuch) could not be found\n',
    expected: 'auth-missing',
  },
  {
    label: 'SSO プロファイル（トークン未取得）',
    exitCode: 255,
    stderr: '\naws: [ERROR]: Error loading SSO Token: Token for mysso does not exist\n',
    expected: 'auth-expired',
  },
  {
    label: 'SSO プロファイル（トークン期限切れ）',
    exitCode: 255,
    stderr: '\naws: [ERROR]: Error when retrieving token from sso: '
      + 'Token has expired and refresh failed\n',
    expected: 'auth-expired',
  },
  {
    label: 'sts get-caller-identity（実 STS へ無効なキー）',
    exitCode: 254,
    stderr: '\naws: [ERROR]: An error occurred (InvalidClientTokenId) when calling the '
      + 'GetCallerIdentity operation: The security token included in the request is invalid.\n',
    expected: 'auth-invalid',
  },
  // 次の 3 件は awscli 2.39.4（2026-12-16）で、同じ条件に存在しないアクセスキーを足して採取した。
  {
    label: 'lambda list-functions（実 Lambda へ無効なキー）',
    exitCode: 254,
    stderr: '\naws: [ERROR]: An error occurred (UnrecognizedClientException) when calling the '
      + 'ListFunctions operation: The security token included in the request is invalid.\n',
    expected: 'auth-invalid',
  },
  {
    label: 's3 ls（実 S3 へ無効なキー）',
    exitCode: 254,
    stderr: '\naws: [ERROR]: An error occurred (InvalidAccessKeyId) when calling the '
      + 'ListBuckets operation: The AWS Access Key Id you provided does not exist in our records.\n',
    expected: 'auth-invalid',
  },
  {
    label: 'ec2 describe-instances（実 EC2 へ無効なキー）',
    exitCode: 254,
    stderr: '\naws: [ERROR]: An error occurred (AuthFailure) when calling the '
      + 'DescribeInstances operation: AWS was not able to validate the provided access credentials\n',
    expected: 'auth-invalid',
  },
  // 次の 2 件は awscli 2.39.4（2026-12-24）で、テスト用アカウントの Athena から採取した。
  // 採取した実行は、PR #1573 の CI の test-features-aws。
  {
    label: 'athena get-query-execution（実 Athena に存在しないクエリの ID）',
    exitCode: 254,
    stderr: '\naws: [ERROR]: An error occurred (InvalidRequestException) when calling the '
      + 'GetQueryExecution operation: QueryExecution 00000000-0000-4000-8000-000000000000 was not found\n'
      + '\nAdditional error details:\nAthenaErrorCode: QUERY_EXECUTION_NOT_FOUND\n',
    expected: 'resource-not-found',
  },
  {
    label: 'athena get-query-results（実 Athena に存在しないクエリの ID）',
    exitCode: 254,
    stderr: '\naws: [ERROR]: An error occurred (InvalidRequestException) when calling the '
      + 'GetQueryResults operation: QueryExecution 00000000-0000-4000-8000-000000000000 was not found\n'
      + '\nAdditional error details:\nAthenaErrorCode: QUERY_EXECUTION_NOT_FOUND\n',
    expected: 'resource-not-found',
  },
]

// エラーの形式（cli_error_format）ごとの出力。
// awscli 2.39.4（2026-12-25）を、ThrottlingException を返すローカルの HTTP サーバに接続して採取した。
const ERROR_FORMATS = {
  enhanced: (code: string, message: string) => `\naws: [ERROR]: An error occurred (${code}) when calling the DescribeLogGroups operation (reached max retries: 2): ${message}\n`,
  legacy: (code: string, message: string) => `\nAn error occurred (${code}) when calling the DescribeLogGroups operation (reached max retries: 2): ${message}\n`,
  json: (code: string, message: string) => `{\n    "Message": ${JSON.stringify(message)},\n    "Code": "${code}"\n}\n`,
  yaml: (code: string, message: string) => `Code: ${code}\nMessage: ${message}\n`,
  text: (code: string, message: string) => `${code}\t${message}\n`,
  table: (code: string, message: string) => `|  ${code} |  ${message}  |\n`,
}
const FORMAT_ENTRIES = Object.entries(ERROR_FORMATS)
// 幅が 80 桁を超える table は、縦並びになる。awscli 2.39.4（2026-12-25）で、実際の AWS から採取した。
const KEY_FORMAT_ENTRIES = Object.entries({
  ...ERROR_FORMATS,
  'table（縦並び）': (code: string, message: string) => `|  Code   |  ${code}   |\n|  Message|  ${message}   |\n`,
})

const INVALID_KEY_CODES = ['InvalidClientTokenId', 'UnrecognizedClientException', 'InvalidAccessKeyId', 'AuthFailure']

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

function signals(overrides: Partial<FailureSignals> = {}): FailureSignals {
  return { exitCode: 254, stderr: '', timedOut: false, ...overrides }
}

describe('classifyFailure', () => {
  it('awscli の起動に失敗して ENOENT になったときは、awscli-missing と判定する', async () => {
    await explains('awscli の失敗の種類を判定する `classifyFailure` のテストです。終了コードが `null` で、起動エラーのコードが `ENOENT` の場合に、`awscli-missing` を返すことを確認します。')
    const failure = givenStepSync('終了コードが無く、起動エラーのコードが ENOENT の失敗がある', () => signals({ exitCode: null, spawnErrorCode: 'ENOENT' }))
    const kind = whenStepSync('失敗の種類を判定する', () => classifyFailure(failure))
    thenStepSync('awscli-missing を返す', () => {
      expect(kind).toBe('awscli-missing')
    })
  })

  it('時間切れになったときは、timeout と判定する', async () => {
    await explains('awscli の失敗の種類を判定する `classifyFailure` のテストです。終了コードが `null` で、`timedOut` が真の場合に、`timeout` を返すことを確認します。')
    const failure = givenStepSync('終了コードが無く、時間切れになった失敗がある', () => signals({ exitCode: null, timedOut: true }))
    const kind = whenStepSync('失敗の種類を判定する', () => classifyFailure(failure))
    thenStepSync('timeout を返す', () => {
      expect(kind).toBe('timeout')
    })
  })

  it('終了コードが 252 のときは、invalid-input と判定する', async () => {
    await explains('awscli の失敗の種類を判定する `classifyFailure` のテストです。stderr が空で、終了コードが `252` の場合に、`invalid-input` を返すことを確認します。')
    const failure = givenStepSync('stderr が空で、終了コードが 252 の失敗がある', () => signals({ exitCode: 252 }))
    const kind = whenStepSync('失敗の種類を判定する', () => classifyFailure(failure))
    thenStepSync('invalid-input を返す', () => {
      expect(kind).toBe('invalid-input')
    })
  })

  // 文言の転記（実 awscli の採取ではない）。実出力での判定は
  // 「実採取した awscli の失敗」の describe を見る。
  it.each([
    ['Error loading SSO Token: ...', 'auth-expired'],
    ['The SSO session associated with this profile has expired.', 'auth-expired'],
    ['An error occurred (ExpiredToken) when calling the ListFunctions operation', 'auth-expired'],
    ['An error occurred (InvalidClientTokenId) when calling the GetCallerIdentity operation', 'auth-invalid'],
    ['An error occurred (UnrecognizedClientException) when calling the ListSchedules operation', 'auth-invalid'],
    ['An error occurred (InvalidAccessKeyId) when calling the ListObjectsV2 operation', 'auth-invalid'],
    ['An error occurred (AuthFailure) when calling the DescribeInstances operation', 'auth-invalid'],
    ['An error occurred (AuthFailure.ServiceLinkedRoleCreationNotPermitted) when calling the RunInstances operation', 'other'],
    ['The security token included in the request is expired: Token has expired', 'auth-expired'],
    ['Unable to locate credentials. You can configure credentials by running "aws configure".', 'auth-missing'],
    ['The config profile (dev) could not be found', 'auth-missing'],
    ['Missing the following required SSO configuration values: sso_start_url', 'auth-missing'],
    ['An error occurred (AccessDenied) when calling the ListObjectsV2 operation', 'permission-denied'],
    ['An error occurred (AccessDeniedException) when calling the FilterLogEvents operation', 'permission-denied'],
    ['An error occurred (UnauthorizedOperation) when calling the DescribeInstances operation', 'permission-denied'],
    ['is not authorized to perform: lambda:ListFunctions', 'permission-denied'],
    ['An error occurred (ResourceNotFoundException) when calling the GetFunctionConfiguration operation', 'resource-not-found'],
    ['An error occurred (NoSuchBucket) when calling the ListObjectsV2 operation', 'resource-not-found'],
    ['An error occurred (NoSuchKey) when calling the GetObject operation', 'resource-not-found'],
    ['An error occurred (QueueDoesNotExist) when calling the GetQueueAttributes operation', 'resource-not-found'],
    ['An error occurred (AWS.SimpleQueueService.NonExistentQueue) when calling the GetQueueUrl operation', 'resource-not-found'],
    ['An error occurred (404) when calling the HeadObject operation: Not Found', 'resource-not-found'],
    // 次の 5 件は botocore のサービスモデルの error.code と ec2 の waiter から写した（failure.ts の先頭のコメント）
    ['An error occurred (RepositoryNotFoundException) when calling the DescribeImages operation', 'resource-not-found'],
    ['An error occurred (ImageNotFoundException) when calling the DescribeImages operation', 'resource-not-found'],
    ['An error occurred (DBInstanceNotFound) when calling the DescribeDBInstances operation', 'resource-not-found'],
    ['An error occurred (DBClusterNotFoundFault) when calling the DescribeDBClusters operation', 'resource-not-found'],
    ['An error occurred (InvalidInstanceID.NotFound) when calling the DescribeInstances operation', 'resource-not-found'],
    [
      'An error occurred (ResourceNotFoundException) when calling the FilterLogEvents operation: '
      + 'The specified log group could not be found',
      'resource-not-found',
    ],
    // awscli のエラーの形式を json にした出力。Message が Code より先に出る
    [
      '{\n    "Message": "QueryExecution 00000000-0000-4000-8000-000000000000 was not found",\n'
      + '    "Code": "InvalidRequestException",\n    "AthenaErrorCode": "QUERY_EXECUTION_NOT_FOUND"\n}',
      'resource-not-found',
    ],
    // クエリの不在が原因でない InvalidRequestException。文言は例で、実採取ではない
    [
      'An error occurred (InvalidRequestException) when calling the GetQueryResults operation: '
      + 'Query has not yet finished. Current state: RUNNING',
      'query-not-finished',
    ],
    [
      'An error occurred (InvalidRequestException) when calling the StartQueryExecution operation: '
      + 'WorkGroup no-such-workgroup is not found.',
      'other',
    ],
    ['Unknown options: --recursive', 'invalid-input'],
    ['Invalid choice: \'list-function\', maybe you meant: list-functions', 'invalid-input'],
    ['aws: error: the following arguments are required: --function-name', 'invalid-input'],
    ['aws: error: argument --function-name is required', 'invalid-input'],
    ['An error occurred (ThrottlingException) when calling the ListFunctions operation', 'throttled'],
    // CloudWatch Logs では、資源の数が上限を超えたときのコード。時間を空けても解消しない
    ['An error occurred (LimitExceededException) when calling the DescribeLogGroups operation: Resource limit exceeded.', 'other'],
  ])('stderr に %j が出力されたときは、%s と判定する', async (stderr, expected) => {
    await explains('awscli の失敗の種類を判定する `classifyFailure` のテストです。`ExpiredToken` や `Unable to locate credentials`、`AccessDenied` など、さまざまな出力を渡した場合に、それぞれ期待する失敗の種類を返すことを確認します。')
    const failure = givenStepSync('stderr に awscli のエラーメッセージを出した失敗を用意する', () => signals({ stderr }))
    const kind = whenStepSync('失敗の種類を判定する', () => classifyFailure(failure))
    thenStepSync('stderr の内容に対応する失敗の種類を返す', () => {
      expect(kind).toBe(expected)
    })
  })

  it.each(FORMAT_ENTRIES)('エラーの形式が %s の出力でも、呼び出し回数の制限のコードを throttled と判定する', async (_name, format) => {
    await explains('awscli の失敗の種類を判定する `classifyFailure` のテストです。呼び出し回数の制限を示す 11 個のコードを、エラーの形式ごとの出力に 1 つずつ入れます。どのコードでも `throttled` を返すことを確認します。')
    const failures = givenStepSync('コードごとの stderr がある', () =>
      THROTTLED_CODES.map(code => signals({ stderr: format(code, 'Rate exceeded') })))
    const kinds = whenStepSync('失敗の種類を判定する', () => failures.map(failure => classifyFailure(failure)))
    thenStepSync('どのコードでも throttled を返す', () => {
      expect(kinds).toEqual(THROTTLED_CODES.map(() => 'throttled'))
    })
  })

  it.each(FORMAT_ENTRIES)('エラーの形式が %s の出力で、資源の名前が SlowDown の権限の不足を、permission-denied と判定する', async (_name, format) => {
    await explains('awscli の失敗の種類を判定する `classifyFailure` のテストです。コードが `AccessDeniedException` の失敗の文に、`SlowDown` という名前の資源を入れます。`throttled` ではなく `permission-denied` を返すことを確認します。')
    const failure = givenStepSync('SlowDown という名前の資源の AccessDeniedException がある', () =>
      signals({ stderr: format('AccessDeniedException', 'User is not authorized to perform: logs:DescribeLogGroups on resource: SlowDown') }))
    const kind = whenStepSync('失敗の種類を判定する', () => classifyFailure(failure))
    thenStepSync('permission-denied を返す', () => {
      expect(kind).toBe('permission-denied')
    })
  })

  it.each(KEY_FORMAT_ENTRIES)('エラーの形式が %s の出力でも、無効なアクセスキーのコードを auth-invalid と判定する', async (_name, format) => {
    await explains('awscli の失敗の種類を判定する `classifyFailure` のテストです。無効なアクセスキーを示す 4 個のコードを、エラーの形式ごとの出力に 1 つずつ入れます。どのコードでも `auth-invalid` を返すことを確認します。')
    const failures = givenStepSync('コードごとの stderr がある', () =>
      INVALID_KEY_CODES.map(code => signals({ stderr: format(code, 'The security token included in the request is invalid.') })))
    const kinds = whenStepSync('失敗の種類を判定する', () => failures.map(failure => classifyFailure(failure)))
    thenStepSync('どのコードでも auth-invalid を返す', () => {
      expect(kinds).toEqual(INVALID_KEY_CODES.map(() => 'auth-invalid'))
    })
  })

  it.each(KEY_FORMAT_ENTRIES)('エラーの形式が %s の出力で、AuthFailure で始まる別のコードを、other と判定する', async (_name, format) => {
    await explains('awscli の失敗の種類を判定する `classifyFailure` のテストです。入力は、EC2 の権限のエラーのコード `AuthFailure.ServiceLinkedRoleCreationNotPermitted` です。`auth-invalid` ではなく `other` を返すことを確認します。')
    const failure = givenStepSync('AuthFailure.ServiceLinkedRoleCreationNotPermitted の失敗がある', () =>
      signals({ stderr: format('AuthFailure.ServiceLinkedRoleCreationNotPermitted', 'The service-linked role could not be created.') }))
    const kind = whenStepSync('失敗の種類を判定する', () => classifyFailure(failure))
    thenStepSync('other を返す', () => {
      expect(kind).toBe('other')
    })
  })

  it.each(KEY_FORMAT_ENTRIES)('エラーの形式が %s の出力で、文に AuthFailure を含む権限の不足を、permission-denied と判定する', async (_name, format) => {
    await explains('awscli の失敗の種類を判定する `classifyFailure` のテストです。コードが `AccessDeniedException` の失敗の文に、`AuthFailure` という名前の資源と `(AuthFailure)` を入れます。`auth-invalid` ではなく `permission-denied` を返すことを確認します。')
    const failure = givenStepSync('文に AuthFailure と (AuthFailure) を含む AccessDeniedException がある', () =>
      signals({ stderr: format('AccessDeniedException', 'User is not authorized to perform: logs:DescribeLogGroups on resource: AuthFailure (AuthFailure)') }))
    const kind = whenStepSync('失敗の種類を判定する', () => classifyFailure(failure))
    thenStepSync('permission-denied を返す', () => {
      expect(kind).toBe('permission-denied')
    })
  })

  it.each(FORMAT_ENTRIES)('エラーの形式が %s の出力でも、完了していないクエリのエラーを query-not-finished と判定する', async (_name, format) => {
    await explains('awscli の失敗の種類を判定する `classifyFailure` のテストです。コードが `InvalidRequestException` で、文がクエリの未完了を示す場合に、コードと文の順に関係なく `query-not-finished` を返すことを確認します。')
    const failure = givenStepSync('クエリの未完了を示す InvalidRequestException がある', () =>
      signals({ stderr: format('InvalidRequestException', 'Query has not yet finished. Current state: QUEUED') }))
    const kind = whenStepSync('失敗の種類を判定する', () => classifyFailure(failure))
    thenStepSync('query-not-finished を返す', () => {
      expect(kind).toBe('query-not-finished')
    })
  })

  it('ENOENT と stderr の内容が同時にあるときは、ENOENT を優先して awscli-missing と判定する', async () => {
    await explains('awscli の失敗の種類を判定する `classifyFailure` のテストです。起動エラーのコードが `ENOENT` で、stderr に `AccessDenied` が出力されている場合でも、`awscli-missing` を返すことを確認します。')
    // awscli 未導入なら、stderr に何が出ていても打つ手は「awscli を入れる」しかない。
    const failure = givenStepSync('起動エラーが ENOENT で、stderr に AccessDenied が出力された失敗がある', () => signals({
      exitCode: null,
      spawnErrorCode: 'ENOENT',
      stderr: 'An error occurred (AccessDenied) when calling the ListFunctions operation',
    }))
    const kind = whenStepSync('失敗の種類を判定する', () => classifyFailure(failure))
    thenStepSync('awscli-missing を返す', () => {
      expect(kind).toBe('awscli-missing')
    })
  })

  it('認証の期限切れと権限の不足が同時にあるときは、auth-expired を優先して判定する', async () => {
    await explains('awscli の失敗の種類を判定する `classifyFailure` のテストです。stderr に `ExpiredToken` と `AccessDenied` の両方が含まれる場合に、`auth-expired` を返すことを確認します。')
    const failure = givenStepSync('stderr に ExpiredToken と AccessDenied の両方を出した失敗を用意する', () => signals({
      stderr: 'An error occurred (ExpiredToken) ... An error occurred (AccessDenied) ...',
    }))
    const kind = whenStepSync('失敗の種類を判定する', () => classifyFailure(failure))
    thenStepSync('auth-expired を返す', () => {
      expect(kind).toBe('auth-expired')
    })
  })

  it('どの種類にも当てはまらない失敗は、other と判定する', async () => {
    await explains('awscli の失敗の種類を判定する `classifyFailure` のテストです。終了コードが `1` で、stderr が空の場合に、`other` を返すことを確認します。')
    const failure = givenStepSync('終了コードが 1 で、stderr が空の失敗がある', () => signals({ exitCode: 1, stderr: '' }))
    const kind = whenStepSync('失敗の種類を判定する', () => classifyFailure(failure))
    thenStepSync('other を返す', () => {
      expect(kind).toBe('other')
    })
  })
})

describe('実採取した awscli の失敗', () => {
  it.each(CAPTURED_FAILURES)('実際の awscli の失敗 $label は、$expected と判定する', async (captured) => {
    await explains('awscli の失敗の種類を判定する `classifyFailure` のテストです。実際の awscli から採取した終了コードと stderr を渡した場合に、必須オプションの不足、資格情報の不足、SSO の期限切れなどの種類を、それぞれ期待どおりに判定することを確認します。')
    const failure = givenStepSync('実際の awscli から採取した終了コードと stderr の失敗がある', () =>
      signals({ exitCode: captured.exitCode, stderr: captured.stderr }))
    const kind = whenStepSync('失敗の種類を判定する', () => classifyFailure(failure))
    thenStepSync('採取した失敗に対応する失敗の種類を返す', () => {
      expect(kind).toBe(captured.expected)
    })
  })

  it('構文不正の stderr は、終了コードが 252 以外でも、invalid-input と判定する', async () => {
    await explains('awscli の失敗の種類を判定する `classifyFailure` のテストです。終了コードが `1` で、stderr に `Found invalid choice` を含む場合に、`invalid-input` を返すことを確認します。')
    // 実採取の構文不正は 252 で先に確定するため、stderr 断片 `Found invalid choice` が
    // 使われるのは終了コードが違う場合だけになる。転記の `Invalid choice` とは大小文字が違い、
    // 断片を足していないとここで other になる。
    const failure = givenStepSync('終了コードが 1 で、stderr に Found invalid choice を含む失敗がある', () => signals({
      exitCode: 1,
      stderr: '\naws: [ERROR]: An error occurred (ParamValidation): '
        + 'argument operation: Found invalid choice \'bogus-op\'\n',
    }))
    const kind = whenStepSync('失敗の種類を判定する', () => classifyFailure(failure))
    thenStepSync('invalid-input を返す', () => {
      expect(kind).toBe('invalid-input')
    })
  })
})
