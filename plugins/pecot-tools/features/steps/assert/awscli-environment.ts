import path from 'node:path'

// プロキシの内側の環境のため、プロキシの変数と CA を渡す
const NO_PROXY_VARIABLES = ['NO_PROXY', 'no_proxy']
const LOOPBACK_ADDRESS = '127.0.0.1'
const PASSED_VARIABLES = new Set(['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy', 'AWS_CA_BUNDLE'])

/**
テストのプロセスが起動するモックサーバに、プロキシを経由せずに接続させる。大文字と小文字のどちらを優先するかは読む側で違うので、両方に追加する
*/
function noProxyEnvironment(): Record<string, string> {
  return Object.fromEntries(NO_PROXY_VARIABLES.map((name) => {
    // eslint-disable-next-line security/detect-object-injection -- name は、このファイルの決まった環境変数の名前
    const current = process.env[name] ?? ''
    return [name, current === '' ? LOOPBACK_ADDRESS : `${current},${LOOPBACK_ADDRESS}`]
  }))
}

export function awsConfigPath(directory: string): string {
  return path.join(directory, 'config')
}

export function awsCredentialsPath(directory: string): string {
  return path.join(directory, 'credentials')
}

/**
実物の awscli を起動するサーバに渡す環境変数。資格情報は directory の設定ファイルからだけ読ませ、環境変数の資格情報・既定のプロファイル・インスタンスのメタデータは渡さない
*/
export function realAwscliEnvironment(directory: string): Record<string, string> {
  const passed = Object.entries(process.env).filter((entry): entry is [string, string] =>
    PASSED_VARIABLES.has(entry[0]) && entry[1] !== undefined)
  return {
    ...Object.fromEntries(passed),
    ...noProxyEnvironment(),
    PATH: process.env['PATH'] ?? '',
    // SSO のトークンのキャッシュ（~/.aws/sso/cache）を、開発者のものと分ける
    HOME: directory,
    AWS_CONFIG_FILE: awsConfigPath(directory),
    AWS_SHARED_CREDENTIALS_FILE: awsCredentialsPath(directory),
    AWS_EC2_METADATA_DISABLED: 'true',
  }
}
