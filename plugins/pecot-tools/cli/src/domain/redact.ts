// 応答へ載せる前の秘匿化。
//
// awscli の通常出力に秘密は含まれないが、想定外のエラーや --debug 相当の出力で
// 資格情報が混入する事態を、応答側の最終段で塞ぐ。

/**
置換後の文字列。
*/
const REDACTED = '[redacted]'

/**
アクセスキー ID（`(AKIA|ASIA)[0-9A-Z]{16}`。`A[KS]IA` は `AKIA|ASIA`）。
*/
const ACCESS_KEY_ID = /A[KS]IA[\dA-Z]{16}/g

/**
値部だけを差し替える規則（キー名は残し、何が伏せられたか分かるようにする）。

`i` を付けるのは、混入元の本命が環境変数（`AWS_SESSION_TOKEN=...`）とヘッダ
（`X-Amz-Security-Token: ...`）の大文字形のため。

値部を「空白と引用符以外の連続」にするのは、`\S+` だと JSON 文字列の閉じ引用符まで飲み込むため。
`{"note":"aws_session_token=X"}` が不正 JSON になり、後段の JSON.parse が何も言わずに
行配列へ切り替わる。
*/
const KEYED_SECRETS: readonly Readonly<RegExp>[] = [
  /(aws_secret_access_key\s*=\s*)[^\s"']+/gi,
  /(aws_session_token\s*=\s*)[^\s"']+/gi,
  /(x-amz-security-token:\s*)[^\s"']+/gi,
]

/**
アクセスキー ID・シークレット・セッショントークンを [redacted] に置き換える。
*/
export function redactSecrets(text: string): string {
  let redacted = text.replaceAll(ACCESS_KEY_ID, () => REDACTED)
  for (const pattern of KEYED_SECRETS) {
    redacted = redacted.replaceAll(pattern, (_match, key: string) => `${key}${REDACTED}`)
  }
  return redacted
}

/**
JSON のキー `Variables` の object。値の途中で終わる出力にも一致する。

JSON の文字列の中の引用符は `\"` になるので、文字列の値の中にある同じ形には一致しない。
*/
// eslint-disable-next-line security/detect-unsafe-regex -- 選択肢の先頭の文字は重ならず、backtracking しない
const ENVIRONMENT_VARIABLES = /"Variables"\s*:\s*\{(?:[^"}]|"(?:[^"\\]|\\.)*(?:"|\\?$))*/g

/**
ENVIRONMENT_VARIABLES の中の、名前と値の組。
*/
const ENVIRONMENT_VARIABLE = /("(?:[^"\\]|\\.)*"\s*:\s*)"(?:[^"\\]|\\.)*(?:"|\\?$)/g

/**
Lambda の環境変数の値を [redacted] に置き換え、名前は残す。

JSON を解析しないのは、awscli の出力を捕捉の上限で切ると、JSON として解析できなくなるため。
*/
export function redactEnvironmentValues(text: string): string {
  return text.replaceAll(ENVIRONMENT_VARIABLES, variables =>
    variables.replaceAll(ENVIRONMENT_VARIABLE, (_match, name: string) => `${name}"${REDACTED}"`))
}
