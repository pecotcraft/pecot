/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の実行のディレクトリ（リポの外）の中 */
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { createServer } from 'node:http'

import { Given } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { awsConfigPath, awsCredentialsPath } from './awscli-environment.js'
import { scenarioDirectory, sessionOf, type Session } from './session.js'

const ACCOUNT_CALL_TIMEOUT_MS = 120_000
// テスト用アカウントの資源の名前（libs/repo/ci/templates/ci-aws-reader/template.yaml）
export const RESOURCE_PREFIX = 'pecot-ci-aws-reader-'
const DEFAULT_REGION = 'ap-northeast-1'
// AWS に存在しないアクセスキー
const INVALID_KEYS = 'aws_access_key_id = AKIAINVALIDKEY00000\naws_secret_access_key = invalid\n'
const MOCK_KEYS = 'aws_access_key_id = mock\naws_secret_access_key = mock\n'
// 期限切れの認証情報を使用する、期限からの上限。関数が毎日発行するので、動作していれば 2 日以内になる
const EXPIRED_LIMIT_MS = 3 * 24 * 60 * 60 * 1000

type Sections = Readonly<Record<string, string>>

const throttlingEndpoints = new WeakMap<AssertWorld, string>()

function requiredEnvironment(name: string): string {
  // eslint-disable-next-line security/detect-object-injection -- name は、このファイルの決まった環境変数の名前
  const value = process.env[name]
  if (value === undefined || value === '') throw new Error(`環境変数 ${name} がありません。CI の job が設定する値です`)
  return value
}

/**
テスト用アカウントのリージョン
*/
export function accountRegion(): string {
  return requiredEnvironment('AWS_REGION')
}

function serialize(sections: Sections): string {
  return Object.entries(sections).map(([header, body]) => `[${header}]\n${body}`).join('\n')
}

/**
AWS の config と credentials を書く。値はファイルにだけ書き、添付には節の名前だけを残す
*/
function writeAwsFiles(session: Session, files: { readonly config: Sections, readonly credentials: Sections }): void {
  const directory = scenarioDirectory(session, 'aws')
  writeFileSync(awsConfigPath(directory), serialize(files.config))
  writeFileSync(awsCredentialsPath(directory), serialize(files.credentials))
  session.world.attach(
    `config: ${Object.keys(files.config).join(', ')}\ncredentials: ${Object.keys(files.credentials).join(', ')}`,
    { mediaType: 'text/plain', fileName: 'AWS の設定ファイルの節' },
  )
}

/**
CI の aws-actions/configure-aws-credentials が環境変数に設定したロールの認証情報を、pecot のプロファイルに写し、以後の操作に指定する
*/
export function useAccountProfile(session: Session): void {
  const sessionToken = process.env['AWS_SESSION_TOKEN']
  writeAwsFiles(session, {
    config: { 'profile pecot': `region = ${accountRegion()}\n` },
    credentials: {
      pecot: `aws_access_key_id = ${requiredEnvironment('AWS_ACCESS_KEY_ID')}\n`
        + `aws_secret_access_key = ${requiredEnvironment('AWS_SECRET_ACCESS_KEY')}\n`
        + (sessionToken === undefined || sessionToken === '' ? '' : `aws_session_token = ${sessionToken}\n`),
    },
  })
  session.profile = 'pecot'
  session.callTimeoutMs = ACCOUNT_CALL_TIMEOUT_MS
}

/**
テスト用アカウントの IAM Identity Center に接続するプロファイルを書く
*/
export function writeSsoProfile(session: Session, profile: string): void {
  writeAwsFiles(session, {
    config: {
      [`profile ${profile}`]: 'sso_session = pecot-ci-aws-reader\n'
        + `sso_account_id = ${requiredEnvironment('PECOT_CI_AWS_READER_ACCOUNT_ID')}\n`
        + `sso_role_name = ${requiredEnvironment('PECOT_CI_AWS_READER_SSO_ROLE_NAME')}\n`
        + `region = ${accountRegion()}\n`,
      'sso-session pecot-ci-aws-reader': `sso_start_url = ${requiredEnvironment('PECOT_CI_AWS_READER_SSO_START_URL')}\n`
        + `sso_region = ${requiredEnvironment('PECOT_CI_AWS_READER_SSO_REGION')}\n`
        + 'sso_registration_scopes = sso:account:access\n',
    },
    credentials: {},
  })
  session.callTimeoutMs = ACCOUNT_CALL_TIMEOUT_MS
}

function writeInvalidProfile(session: Session, profile: string, settings = ''): void {
  writeAwsFiles(session, {
    config: { [`profile ${profile}`]: `region = ${process.env['AWS_REGION'] ?? DEFAULT_REGION}\n${settings}` },
    credentials: { [profile]: INVALID_KEYS },
  })
  session.callTimeoutMs = ACCOUNT_CALL_TIMEOUT_MS
}

/**
どの呼び出しにも ThrottlingException を返す CloudWatch Logs のモックサーバ。接続先の URL を返す
*/
async function startThrottlingServer(session: Session): Promise<string> {
  const server = createServer((request, response) => {
    request.resume()
    response.writeHead(400, { 'content-type': 'application/x-amz-json-1.1' })
    response.end(JSON.stringify({ __type: 'ThrottlingException', message: 'Rate exceeded' }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  session.closers.push(() => {
    server.closeAllConnections()
    server.close()
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('モックサーバのポートを取得できません')
  return `http://127.0.0.1:${String(address.port)}`
}

Given('利用者の環境に、AWS の認証情報が無い', function (this: AssertWorld) {
  // 接続するときに、空のディレクトリを HOME と設定ファイルの場所にして、認証情報の環境変数を渡さない
  assert.equal(sessionOf(this).client, undefined)
})

Given(/^利用者の環境に、プロファイル ([\w-]+) の設定が無い$/, function (this: AssertWorld, missing: string) {
  const existing = 'dev'
  assert.notEqual(existing, missing)
  writeAwsFiles(sessionOf(this), { config: { [`profile ${existing}`]: `region = ${DEFAULT_REGION}\n` }, credentials: {} })
})

Given('利用者の環境に、AWS の認証情報があり、リージョンの設定が無い', function (this: AssertWorld) {
  writeAwsFiles(sessionOf(this), { config: { default: '' }, credentials: { default: MOCK_KEYS } })
})

Given(/^プロファイル ([\w-]+) に、AWS に存在しないアクセスキーがあり、SSO の設定は無い$/, function (this: AssertWorld, profile: string) {
  writeInvalidProfile(sessionOf(this), profile)
})

Given(/^プロファイル ([\w-]+) に、AWS に存在しないアクセスキーと、エラーを JSON で出力する設定がある$/, function (this: AssertWorld, profile: string) {
  const session = sessionOf(this)
  writeInvalidProfile(session, profile, 'cli_error_format = json\n')
  session.isJsonErrorExpected = true
})

Given('エージェントの認証情報に、AWS のすべての操作の権限がある', function (this: AssertWorld) {
  useAccountProfile(sessionOf(this))
})

// ロールが操作を許された名前の前置きで、存在しない名前を指定する
Given('AWS に、エージェントが指定する名前のリソースが無い', function (this: AssertWorld) {
  useAccountProfile(sessionOf(this))
})

// 値は、テスト用アカウントの関数が AssumeRole で発行した Credentials（AccessKeyId・SecretAccessKey・SessionToken・Expiration）
Given(/^プロファイル ([\w-]+) の一時的な認証情報の期限が、切れている$/, function (this: AssertWorld, profile: string) {
  const session = sessionOf(this)
  const credentials: unknown = JSON.parse(requiredEnvironment('PECOT_CI_AWS_READER_EXPIRED_CREDENTIALS'))
  const fields = new Map(isRecord(credentials) ? Object.entries(credentials) : [])
  const field = (key: string): string => {
    const value = fields.get(key)
    if (typeof value !== 'string') throw new TypeError(`PECOT_CI_AWS_READER_EXPIRED_CREDENTIALS に ${key} がありません`)
    return value
  }
  const expiration = field('Expiration')
  this.attach(expiration, { mediaType: 'text/plain', fileName: '認証情報の期限' })
  const elapsed = Date.now() - Date.parse(expiration)
  if (!(elapsed > 0 && elapsed <= EXPIRED_LIMIT_MS)) {
    throw new Error(`認証情報の期限（${expiration}）が、過去 3 日以内ではありません。テスト用アカウントの Lambda 関数 ${RESOURCE_PREFIX}expired-credentials が停止していないかを確認してください`)
  }
  writeAwsFiles(session, {
    config: { [`profile ${profile}`]: `region = ${accountRegion()}\n` },
    credentials: {
      [profile]: `aws_access_key_id = ${field('AccessKeyId')}\n`
        + `aws_secret_access_key = ${field('SecretAccessKey')}\n`
        + `aws_session_token = ${field('SessionToken')}\n`,
    },
  })
  session.callTimeoutMs = ACCOUNT_CALL_TIMEOUT_MS
})

Given('CloudWatch Logs が、呼び出し回数の超過のエラーを返す', async function (this: AssertWorld) {
  throttlingEndpoints.set(this, await startThrottlingServer(sessionOf(this)))
})

Given(/^エラーを詳細な文で出力するプロファイル ([\w-]+) と、JSON で出力するプロファイル ([\w-]+) がある$/, function (this: AssertWorld, detailed: string, json: string) {
  const endpoint = throttlingEndpoints.get(this)
  assert.ok(endpoint !== undefined, 'モックサーバを起動していません')
  const formats: readonly (readonly [string, string])[] = [[detailed, 'enhanced'], [json, 'json']]
  writeAwsFiles(sessionOf(this), {
    config: Object.fromEntries(formats.map(([profile, format]) =>
      [`profile ${profile}`, `region = ${DEFAULT_REGION}\nendpoint_url = ${endpoint}\ncli_error_format = ${format}\n`])),
    credentials: Object.fromEntries(formats.map(([profile]) => [profile, MOCK_KEYS])),
  })
})
