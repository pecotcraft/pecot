/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の実行のディレクトリ */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When, type DataTable } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { assertGuides } from './failure-guidance.js'
import { callsOf, callTool, clientOf, fakeOf, installFakeAws, installFakeOutput, lastCallOf, removeAws, resultOf, sessionOf, structuredOf, textsOf } from './session.js'
import { structuredValue } from './structured-content.js'

export const LIMIT_BYTES = 256 * 1024
const LARGE_OUTPUT = `{"Functions":["${'x'.repeat(LIMIT_BYTES)}"]}`
const ACCESS_KEY_IDS = ['AKIAIOSFODNN7EXAMPLE', 'ASIAIOSFODNN7EXAMPLE']
const REDACTED = '[redacted]'
const SECRET_VALUES = ['wJalrXUtnFEMIEXAMPLEKEY', 'IQoJb3JpZ2luX2VjEXAMPLETOKEN', 'FwoGZXIvYXdzEXAMPLEHEADER']
const [SECRET_KEY, SESSION_TOKEN, SECURITY_TOKEN] = SECRET_VALUES
const [LONG_TERM_KEY_ID] = ACCESS_KEY_IDS

// 表の「取得した情報」と、取得に使うツール
const LIMITED_TOOLS = new Map([
  ['ログ', 'aws_logs_get_log_events'],
  ['メトリクスの統計', 'aws_cloudwatch_get_metric_statistics'],
  ['S3 の一覧', 'aws_s3_ls'],
  ['キューの属性', 'aws_sqs_get_queue_attributes'],
  ['スケジュールの定義', 'aws_scheduler_get_schedule'],
])

// 表の「案内」と、content の 1 つ目の text が満たす条件
const NARROWING = new Map<string, readonly RegExp[]>([
  ['件数を減らすか、期間を狭める。続きは、続きのトークンで取得する', [/Reduce limit/, /start_time and end_time/, /as next_token/]],
  ['期間を狭めるか、集計の間隔を長くする', [/start_time and end_time/, /increase period/]],
  ['プレフィックスを長くする', [/longer prefix in s3_uri/]],
  ['必要な属性だけを指定する', [/only the attributes you need in attribute_names/]],
  ['出力の量を制限する入力は無い', [/no input that limits the output/]],
])

function installLargeOutput(world: AssertWorld): void {
  installFakeOutput(sessionOf(world), { stdout: LARGE_OUTPUT })
}

Given('AWS のエラーに、シークレットアクセスキー・セッショントークン・セキュリティトークンの値がある', function (this: AssertWorld) {
  installFakeOutput(sessionOf(this), {
    stderr: [
      `aws_secret_access_key=${String(SECRET_KEY)}`,
      `aws_session_token=${String(SESSION_TOKEN)}`,
      `x-amz-security-token: ${String(SECURITY_TOKEN)}`,
      `access key ${String(LONG_TERM_KEY_ID)}`,
    ].join('\n'),
    exitCode: 255,
  })
})

Given('同じエラーに、アクセスキー ID がある', function (this: AssertWorld) {
  const { FAKE_AWS_FIXTURE_DIR: directory = '' } = fakeOf(sessionOf(this)).env
  const stderr = readFileSync(path.join(directory, 'generated.stderr'), 'utf8')
  assert.ok(stderr.includes(String(LONG_TERM_KEY_ID)), stderr)
})

Given('S3 に、アクセスキー ID を名前に含むバケットが 2 つある', function (this: AssertWorld) {
  installFakeOutput(sessionOf(this), { stdout: ACCESS_KEY_IDS.map(id => `2026-09-01 00:00:00 bucket-${id}\n`).join('') })
})

Given('Lambda の関数の一覧が、256 KiB を超えている', function (this: AssertWorld) {
  installLargeOutput(this)
})

Given('AWS が、出力の上限を超える結果を返す', function (this: AssertWorld) {
  installFakeOutput(sessionOf(this), { stdout: 'x'.repeat(LIMIT_BYTES + 1) })
})

Given('同じ接続で、awscli の不足・認証情報の期限切れ・出力の上限の超過が、順に発生している', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await clientOf(session)
  removeAws(session)
  const missing = await callTool(session, 'aws_sts_get_caller_identity', {})
  assert.equal(structuredOf(missing)['kind'], 'awscli-missing')
  installFakeAws(session, { fixture: 'sso-token-expired' })
  const expired = await callTool(session, 'aws_sts_get_caller_identity', {})
  assert.equal(structuredOf(expired)['kind'], 'auth-expired')
  installLargeOutput(this)
  const truncated = await callTool(session, 'aws_lambda_list_functions', {})
  assert.equal(structuredOf(truncated)['truncated'], true)
})

Given('利用者の環境に、awscli が導入されていない', function (this: AssertWorld) {
  removeAws(sessionOf(this))
})

Given('利用者の環境の awscli のバージョンが、2.15.0 になっている', function (this: AssertWorld) {
  installFakeAws(sessionOf(this), { version: 'aws-cli/2.15.0 Python/3.14.6 Linux/7.0.0' })
})

When('エージェントが、ログ・メトリクスの統計・S3 の一覧・キューの属性・スケジュールの定義を、1 つずつ取得する', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await callTool(session, 'aws_logs_get_log_events', { log_group_name: 'app', log_stream_name: 'main' })
  await callTool(session, 'aws_cloudwatch_get_metric_statistics', {
    namespace: 'AWS/Lambda', metric_name: 'Errors', start_time: '2026-12-01T00:00:00Z', end_time: '2026-12-02T00:00:00Z', period: 60, statistics: ['Sum'],
  })
  await callTool(session, 'aws_s3_ls', { s3_uri: 's3://logs/' })
  await callTool(session, 'aws_sqs_get_queue_attributes', { queue_url: 'https://sqs.ap-northeast-1.amazonaws.com/123456789012/orders' })
  await callTool(session, 'aws_scheduler_get_schedule', { name: 'nightly' })
})

Then('`awscli-missing` のエラーになる', function (this: AssertWorld) {
  const call = lastCallOf(sessionOf(this))
  assert.equal(resultOf(call).isError, true, JSON.stringify(call.result))
  assert.equal(structuredOf(call)['kind'], 'awscli-missing')
})

Then('3 つの値とアクセスキー ID が、伏せ字になる', function (this: AssertWorld) {
  const log = String(structuredValue(this, 'log'))
  assert.deepEqual([...SECRET_VALUES, ...ACCESS_KEY_IDS].filter(secret => log.includes(secret)), [])
  assert.equal(log.split(REDACTED).length - 1, 4, log)
})

Then('3 つの値の名前は、そのまま返る', function (this: AssertWorld) {
  const log = String(structuredValue(this, 'log'))
  assert.deepEqual(['aws_secret_access_key=', 'aws_session_token=', 'x-amz-security-token:'].filter(key => !log.includes(key)), [])
})

Then('どちらのバケットのアクセスキー ID も、伏せ字になる', function (this: AssertWorld) {
  assert.deepEqual(structuredValue(this, 'lines'), ACCESS_KEY_IDS.map(() => `2026-09-01 00:00:00 bucket-${REDACTED}`))
})

Then('関数の一覧の先頭の 256 KiB だけが返る', function (this: AssertWorld) {
  assert.equal(structuredValue(this, 'output'), LARGE_OUTPUT.slice(0, LIMIT_BYTES))
})

Then('件数を減らすか、続きのトークンで分けて取得するよう案内される', function (this: AssertWorld) {
  const [sentence = ''] = textsOf(lastCallOf(sessionOf(this)))
  assert.match(sentence, /Reduce max_items or split the request with starting_token/)
})

Then('操作ごとに、次の方法が案内される', function (this: AssertWorld, table: DataTable) {
  const rows = table.hashes()
  const calls = callsOf(sessionOf(this))
  assert.deepEqual(calls.map(call => call.name), rows.map(row => LIMITED_TOOLS.get(row['取得した情報'] ?? '')))
  for (const [index, call] of calls.entries()) {
    const guidance = rows.at(index)?.['案内'] ?? ''
    const patterns = NARROWING.get(guidance)
    assert.ok(patterns !== undefined, `step 定義に、この案内がありません: ${guidance}`)
    assertGuides(textsOf(call)[0] ?? '', patterns)
  }
})

Then('どの操作でも、その操作で指定できない入力は案内されない', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assert.doesNotMatch(textsOf(call)[0] ?? '', /max_items|starting_token/)
})
