/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の実行のディレクトリ（リポの外）の中 */
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { createServer } from 'node:http'

import { Given, Then, When, type DataTable } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { SSO_PROMPT_TIMEOUT_MS } from '../../../cli/src/infra/sso/login-registry.js'
import { awsConfigPath, awsCredentialsPath } from './awscli-environment.js'
import { LIMIT_BYTES } from './limits.js'
import { callLines, callsOf, installFakeAws, installFakeOutput, lastCallOf, resultOf, scenarioDirectory, sessionOf, structuredOf, textsOf, type Session, type ToolCall } from './session.js'

const SHORT_PROMPT_TIMEOUT_MS = 1000
const ENDPOINT_URL = 'https://logs.ap-northeast-1.amazonaws.com/'

function clientError(code: string, operation: string, message: string): string {
  return `\naws: [ERROR]: An error occurred (${code}) when calling the ${operation} operation: ${message}\n`
}

// 表の「awscli のエラー」と、そのエラーの awscli の標準エラーの出力
const ERROR_OUTPUTS = new Map([
  ['You must specify a region', '\naws: [ERROR]: An error occurred (NoRegion): You must specify a region. You can also configure your region by running "aws configure".\n'],
  ['ThrottlingException', clientError('ThrottlingException', 'DescribeLogGroups', 'Rate exceeded')],
  ['TooManyRequestsException', clientError('TooManyRequestsException', 'ListFunctions', 'Rate exceeded')],
  ['RequestLimitExceeded', clientError('RequestLimitExceeded', 'DescribeInstances', 'Request limit exceeded.')],
  ['SlowDown', clientError('SlowDown', 'ListBuckets', 'Please reduce your request rate.')],
  ['Could not connect to the endpoint URL', `\naws: [ERROR]: Could not connect to the endpoint URL: "${ENDPOINT_URL}"\n`],
  ['Connect timeout on endpoint URL', `\naws: [ERROR]: Connect timeout on endpoint URL: "${ENDPOINT_URL}"\n`],
  ['Connection was closed before we received a valid response', `\naws: [ERROR]: Connection was closed before we received a valid response from endpoint URL: "${ENDPOINT_URL}".\n`],
  ['Failed to connect to proxy URL', '\naws: [ERROR]: Failed to connect to proxy URL: "http://127.0.0.1:9"\n'],
  ['SSL validation failed', `\naws: [ERROR]: SSL validation failed for ${ENDPOINT_URL} [SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed\n`],
  ['Read timeout on endpoint URL', `\naws: [ERROR]: Read timeout on endpoint URL: "${ENDPOINT_URL}"\n`],
])

const REGION_CHECK = [/network/, /proxy/, /region/]
// シナリオの「対処方法」と、detail の文が満たす条件
const REMEDIES = new Map<string, readonly RegExp[]>([
  ['`region` の指定か、プロファイルのリージョンの設定', [/Specify region/, /region in the profile/]],
  ['時間を空けた再実行', [/Wait .*run again/]],
  ['ネットワーク・プロキシ・リージョンの確認', REGION_CHECK],
  ['ネットワーク・プロキシ・リージョンの確認と、CA 証明書（`AWS_CA_BUNDLE`）の設定', [...REGION_CHECK, /AWS_CA_BUNDLE/]],
  ['範囲を狭めた再実行と、ネットワークの確認', [/Narrow the range and run again/, /network/]],
  ['クエリの完了の確認と、その後の結果の取得', [/aws_athena_get_query_execution/, /get the results/]],
  ['ネットワーク・プロキシ・`sso_region` の確認', [/network/, /proxy/, /sso_region/]],
  ['`aws_sso_login` の再実行', [/call aws_sso_login again/i]],
])

// 表の「案内」と、content の 1 つ目の text が満たす条件
const NARROWING = new Map<string, readonly RegExp[]>([
  ['`limit` を小さくするか、`start_time` と `end_time` の範囲を狭める。続きは `next_token` に指定する', [/Reduce limit/, /start_time and end_time/, /as next_token/]],
  ['`start_time` と `end_time` の範囲を狭めるか、`period` を大きくする', [/start_time and end_time/, /increase period/]],
  ['`s3_uri` のプレフィックスを長くする', [/longer prefix in s3_uri/]],
  ['`attribute_names` に、必要な属性だけを指定する', [/only the attributes you need in attribute_names/]],
  ['出力の量を制限する入力は無い', [/no input that limits the output/]],
])

interface ExpectedFailure {
  readonly stderr: string
  readonly kind: string
  readonly remedy: string
}

const expectedFailures = new WeakMap<AssertWorld, readonly ExpectedFailure[]>()

function found<T>(values: ReadonlyMap<string, T>, key: string): T {
  const value = values.get(key)
  if (value === undefined) throw new Error(`step 定義に、この文がありません: ${key}`)
  return value
}

function assertGuides(text: string, patterns: readonly RegExp[]): void {
  for (const pattern of patterns) assert.match(text, pattern)
}

function detailOf(call: ToolCall): string {
  return String(structuredOf(call)['detail'])
}

function writeAwsFiles(session: Session, config: string, credentials: string): void {
  const directory = scenarioDirectory(session, 'aws')
  writeFileSync(awsConfigPath(directory), config)
  writeFileSync(awsCredentialsPath(directory), credentials)
}

const MOCK_KEYS = 'aws_access_key_id = mock\naws_secret_access_key = mock\n'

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

const throttlingEndpoints = new WeakMap<AssertWorld, string>()

Given('awscli が、次の表のエラーのどれかを出力して終了する', function (this: AssertWorld, table: DataTable) {
  expectedFailures.set(this, table.hashes().map(row => ({
    stderr: found(ERROR_OUTPUTS, row['awscli のエラー'] ?? ''),
    kind: row['kind'] ?? '',
    remedy: row['対処方法'] ?? '',
  })))
})

Given('AWS の設定ファイルに認証情報があり、リージョンは設定ファイルと環境変数のどちらにも無い', function (this: AssertWorld) {
  writeAwsFiles(sessionOf(this), '[default]\n', `[default]\n${MOCK_KEYS}`)
})

Given('AWS が、CloudWatch Logs の呼び出しに ThrottlingException を返す', async function (this: AssertWorld) {
  throttlingEndpoints.set(this, await startThrottlingServer(sessionOf(this)))
})

Given('awscli のエラーの形式（`cli_error_format`）が `enhanced` のプロファイルと、`json` のプロファイルがある', function (this: AssertWorld) {
  const endpoint = throttlingEndpoints.get(this)
  assert.ok(endpoint !== undefined, 'モックサーバを起動していません')
  const formats = ['enhanced', 'json']
  writeAwsFiles(
    sessionOf(this),
    formats.map(format => `[profile ${format}]\nregion = ap-northeast-1\nendpoint_url = ${endpoint}\ncli_error_format = ${format}\n`).join('\n'),
    formats.map(format => `[${format}]\n${MOCK_KEYS}`).join('\n'),
  )
})

Given('Athena が、結果の取得に、クエリが完了していないことを示すエラーを返す', function (this: AssertWorld) {
  installFakeOutput(sessionOf(this), {
    stderr: clientError('InvalidRequestException', 'GetQueryResults', 'Query has not yet finished. Current state: RUNNING'),
    exitCode: 254,
  })
})

Given('awscli の `sso login` が、Could not connect to the endpoint URL のエラーで終了する', function (this: AssertWorld) {
  installFakeOutput(sessionOf(this), {
    stderr: '\naws: [ERROR]: Could not connect to the endpoint URL: "https://oidc.ap-northeast-9.amazonaws.com/client/register"\n',
    exitCode: 255,
  })
})

Given('awscli の `sso login` が、{int} 秒以内に承認の URL を出力せず、終了もしない', function (this: AssertWorld, seconds: number) {
  assert.equal(SSO_PROMPT_TIMEOUT_MS, seconds * 1000)
  const session = sessionOf(this)
  session.promptTimeoutMs = SHORT_PROMPT_TIMEOUT_MS
  this.log(`制限時間を ${String(seconds)} 秒から ${String(SHORT_PROMPT_TIMEOUT_MS)} ミリ秒に短縮して呼び出します`)
  installFakeAws(session, { fixture: 'sso-login.no-url', hang: true })
})

Given('awscli が、256 KiB を超える出力を返す', function (this: AssertWorld) {
  installFakeOutput(sessionOf(this), { stdout: 'x'.repeat(LIMIT_BYTES + 1) })
})

When(/^クライアントが、エラーごとに `\w+` を `\{\}` で呼び出す$/, async function (this: AssertWorld, block: string) {
  const session = sessionOf(this)
  const expected = expectedFailures.get(this) ?? []
  for (const { stderr } of expected) {
    installFakeOutput(session, { stderr, exitCode: 255 })
    await callLines(session, block)
  }
})

Then('どの結果も isError が true で、kind が表の値になる', function (this: AssertWorld) {
  assert.deepEqual(
    callsOf(sessionOf(this)).map(call => ({ isError: resultOf(call).isError, kind: structuredOf(call)['kind'] })),
    (expectedFailures.get(this) ?? []).map(({ kind }) => ({ isError: true, kind })),
  )
})

Then('どの結果の detail も、表の対処方法を案内する', function (this: AssertWorld) {
  const expected = expectedFailures.get(this) ?? []
  const calls = callsOf(sessionOf(this))
  assert.equal(calls.length, expected.length)
  for (const [index, call] of calls.entries()) assertGuides(detailOf(call), found(REMEDIES, expected.at(index)?.remedy ?? ''))
})

Then(/^どの結果の detail も、(時間を空けた再実行)を案内する$/, function (this: AssertWorld, remedy: string) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assertGuides(detailOf(call), found(REMEDIES, remedy))
})

Then(/^結果の detail が、(.+)を案内する$/, function (this: AssertWorld, remedy: string) {
  const call = lastCallOf(sessionOf(this))
  assertGuides(detailOf(call), found(REMEDIES, remedy))
})

Then('どの結果も truncated が true になる', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assert.equal(structuredOf(call)['truncated'], true, call.name)
})

Then('content の 1 つ目の text が、ツールごとに次の表の内容を案内する', function (this: AssertWorld, table: DataTable) {
  const rows = table.hashes()
  const calls = callsOf(sessionOf(this))
  assert.deepEqual(calls.map(call => call.name), rows.map(row => row['ツール']))
  for (const [index, call] of calls.entries()) assertGuides(textsOf(call)[0] ?? '', found(NARROWING, rows.at(index)?.['案内'] ?? ''))
})

Then('どの結果の content の 1 つ目の text も、`max_items` と `starting_token` を含まない', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assert.doesNotMatch(textsOf(call)[0] ?? '', /max_items|starting_token/)
})
