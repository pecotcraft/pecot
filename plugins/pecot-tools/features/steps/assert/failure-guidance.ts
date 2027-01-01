/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスはテストダブルの fixture */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { defineParameterType, Given, Then, type DataTable } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import type { FailureKind } from '../../../cli/src/domain/allowlist.js'
import { FAKE_AWS_FIXTURE_DIR } from '../../../cli/tests/_helpers/fake-aws.js'
import { callsOf, installFakeAws, installFakeOutput, lastCallOf, resultOf, sessionOf, structuredOf, textsOf, type AwscliFailure, type Session, type ToolCall } from './session.js'

const ENDPOINT_URL = 'https://logs.ap-northeast-1.amazonaws.com/'

/**
シナリオの「エラーの内容」と、結果の kind の値
*/
const KINDS = new Map<string, FailureKind>([
  ['許可されていない操作', 'not-allowed'],
  ['入力の誤り', 'invalid-input'],
  ['認証情報の不足', 'auth-missing'],
  ['認証情報の期限切れ', 'auth-expired'],
  ['無効な認証情報', 'auth-invalid'],
  ['権限の不足', 'permission-denied'],
  ['存在しないリソース', 'resource-not-found'],
  ['リージョンの未設定', 'region-missing'],
  ['呼び出し回数の超過', 'throttled'],
  ['AWS への接続の失敗', 'connection-failed'],
  ['クエリの未完了', 'query-not-finished'],
  ['タイムアウト', 'timeout'],
])

const REGION_CHECK = [/network/, /proxy/, /region/]
/**
シナリオの「対処方法」と、案内の文が満たす条件
*/
const REMEDIES = new Map<string, readonly RegExp[]>([
  ['リージョンを指定するか、プロファイルにリージョンを設定する', [/Specify region/, /region in the profile/]],
  ['時間を空けて再実行する', [/Wait .*run again/]],
  ['ネットワーク・プロキシ・リージョンを確認する', REGION_CHECK],
  ['ネットワーク・プロキシ・リージョンを確認し、CA 証明書を設定する', [...REGION_CHECK, /AWS_CA_BUNDLE/]],
  ['範囲を狭めて再実行し、ネットワークを確認する', [/Narrow the range and run again/, /network/]],
  ['クエリの完了を確認してから、結果をもう一度取得する', [/aws_athena_get_query_execution/, /get the results/]],
  ['ネットワーク・プロキシ・SSO のリージョンを確認する', [/network/, /proxy/, /sso_region/]],
  ['ログインをもう一度開始する', [/Call aws_sso_login again/]],
  ['先にログインを開始する', [/Call aws_sso_login first/]],
  ['SSO を設定する', [/aws configure sso/]],
  ['アクセスキーかプロファイルを確認する', [/access key/, /profile/]],
  ['データカタログをデータベースと一緒に指定する', [/catalog together with database/]],
  ['イメージのタグかダイジェストを指定する', [/at least one of image_tag \/ image_digest/]],
])

function clientError(code: string, operation: string, message: string): string {
  return `\naws: [ERROR]: An error occurred (${code}) when calling the ${operation} operation: ${message}\n`
}

/**
シナリオの「エラー」と、そのエラーを出力する awscli のテストダブルの fixture
*/
const ERROR_FIXTURES = new Map([
  ['認証情報が見つからない', 'no-credentials'],
  ['プロファイルが見つからない', 'profile-not-found'],
  ['SSO のトークンの期限が切れている', 'sso-token-expired'],
  ['InvalidClientTokenId', 'invalid-token'],
  ['UnrecognizedClientException', 'unrecognized-client'],
  ['AccessDeniedException', 'access-denied'],
  ['ResourceNotFoundException', 'resource-not-found'],
  ['引数の構文に誤りがある', 'invalid-input'],
])

/**
シナリオの「エラー」と、そのエラーの awscli の標準エラーの出力
*/
const ERROR_OUTPUTS = new Map([
  ['リージョンが設定されていない', '\naws: [ERROR]: An error occurred (NoRegion): You must specify a region. You can also configure your region by running "aws configure".\n'],
  ['ThrottlingException', clientError('ThrottlingException', 'DescribeLogGroups', 'Rate exceeded')],
  ['TooManyRequestsException', clientError('TooManyRequestsException', 'ListFunctions', 'Rate exceeded')],
  ['RequestLimitExceeded', clientError('RequestLimitExceeded', 'DescribeInstances', 'Request limit exceeded.')],
  ['SlowDown', clientError('SlowDown', 'ListBuckets', 'Please reduce your request rate.')],
  ['接続先に接続できない', `\naws: [ERROR]: Could not connect to the endpoint URL: "${ENDPOINT_URL}"\n`],
  ['接続がタイムアウトする', `\naws: [ERROR]: Connect timeout on endpoint URL: "${ENDPOINT_URL}"\n`],
  ['応答を受信する前に接続が切れる', `\naws: [ERROR]: Connection was closed before we received a valid response from endpoint URL: "${ENDPOINT_URL}".\n`],
  ['プロキシに接続できない', '\naws: [ERROR]: Failed to connect to proxy URL: "http://127.0.0.1:9"\n'],
  ['SSL の証明書を検証できない', `\naws: [ERROR]: SSL validation failed for ${ENDPOINT_URL} [SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed\n`],
  ['応答の受信がタイムアウトする', `\naws: [ERROR]: Read timeout on endpoint URL: "${ENDPOINT_URL}"\n`],
])

function anyOf(phrases: ReadonlyMap<string, unknown>): string {
  return Array.from(phrases.keys(), String).join('|')
}

function found<T>(values: ReadonlyMap<string, T>, key: string | undefined): T {
  const value = values.get(key ?? '')
  if (value === undefined) throw new Error(`step 定義に、この文がありません: ${String(key)}`)
  return value
}

defineParameterType({
  name: 'エラーの内容',
  regexp: anyOf(KINDS),
  transformer: (text: string) => found(KINDS, text),
})

defineParameterType({
  name: '対処方法',
  regexp: anyOf(REMEDIES),
  transformer: (text: string) => found(REMEDIES, text),
})

function fixtureFailure(session: Session, name: string, fixture: string): AwscliFailure {
  return {
    name,
    message: readFileSync(path.join(FAKE_AWS_FIXTURE_DIR, `${fixture}.stderr`), 'utf8'),
    install: () => {
      installFakeAws(session, { fixture })
    },
  }
}

function failureOf(session: Session, name: string): AwscliFailure {
  const fixture = ERROR_FIXTURES.get(name)
  if (fixture !== undefined) return fixtureFailure(session, name, fixture)
  const stderr = found(ERROR_OUTPUTS, name)
  return {
    name,
    message: stderr,
    install: () => {
      installFakeOutput(session, { stderr, exitCode: 255 })
    },
  }
}

export function assertFailed(call: ToolCall, kind: FailureKind): void {
  assert.equal(resultOf(call).isError, true, JSON.stringify(call.result))
  assert.equal(structuredOf(call)['kind'], kind)
}

/**
結果の detail。成功した結果には detail が無いので、content の 1 つ目の text にする
*/
export function guidanceOf(call: ToolCall): string {
  const { detail } = structuredOf(call)
  return typeof detail === 'string' ? detail : textsOf(call)[0] ?? ''
}

export function assertGuides(text: string, patterns: readonly RegExp[]): void {
  for (const pattern of patterns) assert.match(text, pattern)
}

/**
表の「エラー」の列が、Given で決めたエラーと同じ順に並ぶことを確かめ、エラーごとの呼び出しと行を対応させる
*/
function callsByRow(session: Session, table: DataTable): readonly { readonly call: ToolCall, readonly row: ReadonlyMap<string, string> }[] {
  const rows = table.hashes().map(row => new Map(Object.entries(row)))
  assert.deepEqual(rows.map(row => row.get('エラー')), session.failures.map(({ name }) => name))
  const calls = callsOf(session)
  assert.equal(calls.length, rows.length)
  return calls.map((call, index) => ({ call, row: rows.at(index) ?? new Map<string, string>() }))
}

Given('AWS の操作が、次のエラーのどれかで失敗する', function (this: AssertWorld, table: DataTable) {
  const session = sessionOf(this)
  for (const row of table.hashes()) session.failures.push(failureOf(session, row['エラー'] ?? ''))
})

Given('利用者の環境で、無効なアクセスキーのエラーが、次の形式のどれかで出力される', function (this: AssertWorld, table: DataTable) {
  const session = sessionOf(this)
  for (const row of table.hashes()) {
    const format = row['形式'] ?? ''
    session.failures.push(fixtureFailure(session, format, `invalid-token-${format}`))
  }
})

Given('AWS が、権限の不足のエラーを返す', function (this: AssertWorld) {
  installFakeAws(sessionOf(this), { fixture: 'access-denied' })
})

Then('{エラーの内容}を伝えるエラーになる', function (this: AssertWorld, kind: FailureKind) {
  assertFailed(lastCallOf(sessionOf(this)), kind)
})

Then('どのクエリも、{エラーの内容}を伝えるエラーになる', function (this: AssertWorld, kind: FailureKind) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assertFailed(call, kind)
})

Then('どの操作も、{エラーの内容}を伝えるエラーになる', function (this: AssertWorld, kind: FailureKind) {
  const session = sessionOf(this)
  const calls = callsOf(session)
  for (const call of calls) {
    assertFailed(call, kind)
    // cli_error_format に対応していない awscli は json で出力しない。その版での誤ったパスを防ぐ
    if (session.isJsonErrorExpected) assert.ok(String(structuredOf(call)['log']).includes('"Code": "'), `json の形式のエラーではありません: ${JSON.stringify(call.result)}`)
  }
})

Then('どの形式でも、{エラーの内容}を伝えるエラーになる', function (this: AssertWorld, kind: FailureKind) {
  const session = sessionOf(this)
  assert.deepEqual(
    callsOf(session).map((call, index) => ({ format: session.failures.at(index)?.name, isError: resultOf(call).isError, kind: structuredOf(call)['kind'] })),
    session.failures.map(({ name }) => ({ format: name, isError: true, kind })),
  )
})

Then('操作が失敗する', function (this: AssertWorld) {
  const call = lastCallOf(sessionOf(this))
  assert.equal(resultOf(call).isError, true)
})

Then('エラーごとに、次の内容を伝えるエラーになる', function (this: AssertWorld, table: DataTable) {
  const pairs = callsByRow(sessionOf(this), table)
  for (const { call, row } of pairs) {
    const kind = found(KINDS, row.get('伝える内容'))
    assertFailed(call, kind)
    assert.ok(guidanceOf(call).includes(kind), `detail に ${kind} がありません: ${JSON.stringify(call.result)}`)
  }
})

Then('どのエラーでも、AWS のエラーの文が返る', function (this: AssertWorld) {
  const session = sessionOf(this)
  const calls = callsOf(session)
  for (const [index, { name, message }] of session.failures.entries()) {
    const call = calls.at(index)
    assert.ok(call !== undefined)
    const log = String(structuredOf(call)['log'])
    // 認証情報の行は値を置き換えて返す。置き換えは情報セキュリティの Rule で確かめる
    const missing = message.split('\n').filter(line => !line.includes('aws_session_token') && !log.includes(line))
    assert.deepEqual(missing, [], `${name} の標準エラーの行が log にありません`)
  }
})

Then('エラーごとに、次の対処方法が案内される', function (this: AssertWorld, table: DataTable) {
  const pairs = callsByRow(sessionOf(this), table)
  for (const { call, row } of pairs) assertGuides(guidanceOf(call), found(REMEDIES, row.get('対処方法')))
})

Then('{対処方法}よう案内される', function (this: AssertWorld, patterns: readonly RegExp[]) {
  const call = lastCallOf(sessionOf(this))
  assertGuides(guidanceOf(call), patterns)
})

Then('どの操作でも、{対処方法}よう案内される', function (this: AssertWorld, patterns: readonly RegExp[]) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assertGuides(guidanceOf(call), patterns)
})
