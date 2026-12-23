import path from 'node:path'

// プロキシの内側の環境のため、プロキシの変数と CA を渡す
const PASSED_VARIABLES = new Set(['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy', 'AWS_CA_BUNDLE'])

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
    PATH: process.env['PATH'] ?? '',
    // SSO のトークンのキャッシュ（~/.aws/sso/cache）を、開発者のものと分ける
    HOME: directory,
    AWS_CONFIG_FILE: awsConfigPath(directory),
    AWS_SHARED_CREDENTIALS_FILE: awsCredentialsPath(directory),
    AWS_EC2_METADATA_DISABLED: 'true',
  }
}
