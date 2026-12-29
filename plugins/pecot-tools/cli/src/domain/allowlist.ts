// 許可リストの型と、エントリが共通で使う定数。エントリは mcp/tools/ のツールごとのファイルで静的に宣言し、
// ツールの実装はその宣言からしか引数を組み立てない。

/**
失敗理由の種別。
*/
// eslint-disable-next-line no-restricted-syntax -- 配列から型を作るための as const
export const FAILURE_KINDS = [
  'not-allowed',
  'invalid-input',
  'awscli-missing',
  'auth-missing',
  'auth-expired',
  'auth-invalid',
  'permission-denied',
  'resource-not-found',
  'region-missing',
  'throttled',
  'connection-failed',
  'query-not-finished',
  'timeout',
  'other',
] as const

export type FailureKind = (typeof FAILURE_KINDS)[number]

/**
入力 1 項目の値の種類。`shorthand` は他の入力から組み立てる合成項目で、利用者は直接指定しない。
`shorthand-list` はオブジェクトの配列で、全体が JSON 1 トークンになる（`--dimensions` / `--filters` / `--image-ids`）。
*/
export type InputKind
  = | 'string'
    | 'string-list'
    | 'integer'
    | 'boolean'
    | 'enum'
    | 's3-list-uri'
    | 'shorthand'
    | 'shorthand-list'

/**
`shorthand` の構成要素 1 件。同じエントリの入力 `from` の値を `key=<値>` として載せる。
*/
export interface ShorthandPart {
  readonly key: string
  readonly from: string
  /**
  値の `=` を許可するか。省くと拒否する。
  */
  readonly allowsEquals?: boolean
}

/**
`shorthand-list` の要素が持てる構成要素 1 件。要素の `field` の値を JSON の `key` として載せる。
`list` が true なら string[] を受け、配列のまま載せる（`--filters` の `Values`）。
*/
export interface ShorthandElementPart {
  readonly key: string
  readonly field: string
  readonly list?: boolean
}

/**
入力 1 項目の宣言。`awsFlag` は `--flag value`、`positional` は位置引数として渡す。
どちらも持たない項目（athena の `database` 等）は、awscli の引数に現れない。
*/
export interface InputSpec {
  readonly name: string
  readonly kind: InputKind
  readonly required: boolean
  /**
  `--log-group-name` のような awscli のオプション名。
  */
  readonly awsFlag?: string
  /**
  位置引数の並び順（0 始まり）。
  */
  readonly positional?: number
  /**
  未指定時に補う値。
  */
  readonly default?: string | number | boolean | readonly string[]
  /**
  kind が 'enum' のときの許容値。
  */
  readonly values?: readonly string[]
  /**
  kind が 'integer' のときの下限・上限（両端を含む）。
  */
  readonly min?: number
  readonly max?: number
  /**
  kind が 'string' / 'string-list' のときの書式。
  */
  readonly pattern?: Readonly<RegExp>
  /**
  kind が 'shorthand' のときの組み立て元。値を持つ構成要素だけが `,` 連結で並ぶ。
  */
  readonly parts?: readonly ShorthandPart[]
  /**
  kind が 'shorthand-list' のときの要素の構成。宣言外のキーは受け付けない。
  */
  readonly elements?: readonly ShorthandElementPart[]
}

/**
出力が上限を超えたときに、出力の量を制限する方法の案内。
*/
export interface TruncationAdvice {
  /**
  案内する入力の名前。どれも同じエントリの `inputs` にある。無ければ空にする。
  */
  readonly inputs: readonly string[]
  readonly message: string
}

/**
公開を許可する awscli コマンド 1 件の静的定義。
*/
export interface AllowlistEntry {
  readonly toolName: string
  readonly service: string
  readonly subcommand: string
  readonly kind: 'read' | 'execute'
  /**
  `--output json` を付与するか（`s3 ls` は高レベルコマンドのため false）。
  */
  readonly jsonOutput: boolean
  readonly pagination: 'none' | 'max-items' | 'limit-next-token'
  readonly inputs: readonly InputSpec[]
  /**
  同時指定を invalid-input にする入力名の組（例 log_stream_names と log_stream_name_prefix）。
  */
  readonly exclusive?: readonly (readonly string[])[]
  /**
  利用者の入力に関係なく、awscli に常に渡す引数。
  */
  readonly fixedArguments?: readonly string[]
  /**
  一致するものが無いとき、awscli が何も出力せずに返す 0 以外の終了コード。
  */
  readonly emptyResultExitCode?: number
  /**
  出力が上限を超えたときの案内。`pagination` が `max-items` のエントリは、共通の案内を使うので宣言しない。
  */
  readonly truncationAdvice?: TruncationAdvice
  /**
  出力に Lambda の環境変数があり、その値を置き換えるか。
  */
  readonly redactsEnvironmentValues?: boolean
}

/**
`profile` の書式（`\w` = `[A-Za-z0-9_]`）。inputSchema も同じ定数を読む。
*/
export const PROFILE_PATTERN = /^[\w.-]+$/

/**
`region` の書式（`ap-northeast-1` 等）。European Sovereign Cloud の `eusc-de-east-1` があるので、先頭は 2〜4 文字にする。
*/
// eslint-disable-next-line security/detect-unsafe-regex -- 繰り返し部の先頭 '-' は内側の文字クラスに無く backtracking しない
export const REGION_PATTERN = /^[a-z]{2,4}(?:-[a-z]+)+-\d$/

/**
ISO 8601 の日時（`2026-09-01T00:00Z` / `2026-09-01T00:00:00.000+09:00`）。CloudWatch と RDS の timestamp に使う。
CloudWatch Logs は epoch ミリ秒なので使わない。
*/
// eslint-disable-next-line security/detect-unsafe-regex -- 任意の繰り返しは `(?:\.\d+)?` の 1 段だけ。直前が固定文字 '.' で、直後は Z かオフセットの固定長。入れ子が無く backtracking しない
export const TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/

/**
全エントリ共通の任意入力 `profile`。
*/
export const PROFILE_INPUT: InputSpec = {
  name: 'profile',
  kind: 'string',
  required: false,
  awsFlag: '--profile',
  pattern: PROFILE_PATTERN,
}

/**
全エントリ共通の任意入力 `region`。
*/
export const REGION_INPUT: InputSpec = {
  name: 'region',
  kind: 'string',
  required: false,
  awsFlag: '--region',
  pattern: REGION_PATTERN,
}

/**
ページング列が `max-items` のエントリが共通で持つ入力（定義書の共通の入力）。
*/
export const MAX_ITEMS_INPUTS: readonly InputSpec[] = [
  { name: 'max_items', kind: 'integer', required: false, awsFlag: '--max-items', min: 1 },
  { name: 'starting_token', kind: 'string', required: false, awsFlag: '--starting-token' },
]

/**
出力の量を制限する入力の無いエントリの案内。
*/
export const NO_NARROWING_INPUT: TruncationAdvice = {
  inputs: [],
  message: 'This tool has no input that limits the output.',
}
