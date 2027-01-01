/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { guidanceOf } from './failure-guidance.js'
import { callsOf, callTool, operationCalls, resultOf, sessionOf, textsOf, type ToolCall } from './session.js'

const HOUR = { start_time: '2026-09-01T00:00:00Z', end_time: '2026-09-01T01:00:00Z' }
// シナリオの「項目」と、入力の名前
const INPUT_NAMES = new Map([['プロファイル', 'profile'], ['リージョン', 'region']])

/**
inputSchema の違反は kind の無いエラーになる
*/
function assertInputRejected(call: ToolCall): void {
  const result = resultOf(call)
  assert.equal(result.isError, true)
  assert.equal(result.structuredContent, undefined)
  assert.match(textsOf(call).join('\n'), /Input validation error/)
}

When('エージェントが、0 件の関数・10,001 件のログ・名前の無い関数・未対応の順のログストリームを、1 つずつ取得する', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await callTool(session, 'aws_lambda_list_functions', { max_items: 0 })
  await callTool(session, 'aws_logs_get_log_events', { log_group_name: 'g', log_stream_name: 's', limit: 10_001 })
  await callTool(session, 'aws_lambda_get_function_configuration', {})
  await callTool(session, 'aws_logs_describe_log_streams', { log_group_name: 'g', order_by: 'Other' })
})

When('エージェントが、定義されていない項目のある条件で、インスタンス・メトリクスの統計・イメージを、1 つずつ取得する', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await callTool(session, 'aws_ec2_describe_instances', { filters: [{ name: 'tag:Name', values: ['web'], extra: 1 }] })
  await callTool(session, 'aws_cloudwatch_get_metric_statistics', {
    namespace: 'AWS/SQS', metric_name: 'm', ...HOUR, period: 60, statistics: ['Sum'], dimensions: [{ name: 'QueueName', value: 'q', extra: 1 }],
  })
  await callTool(session, 'aws_ecr_describe_images', { repository_name: 'repo', image_ids: [{ image_tag: 'latest', extra: 1 }] })
})

When('エージェントが、タイムゾーンの無い日時の統計とイベント、S3 の URI でない場所の一覧を、1 つずつ取得する', async function (this: AssertWorld) {
  const session = sessionOf(this)
  const startTime = '2026-09-01T00:00:00'
  await callTool(session, 'aws_cloudwatch_get_metric_statistics', {
    namespace: 'AWS/SQS', metric_name: 'NumberOfMessagesSent', ...HOUR, start_time: startTime, period: 300, statistics: ['Sum'],
  })
  await callTool(session, 'aws_rds_describe_events', { start_time: startTime })
  await callTool(session, 'aws_s3_ls', { s3_uri: 'example-bucket/logs/' })
})

When('エージェントが、ハイフンで始まるパターンのログの検索と、昇順のログストリームの一覧の取得を、1 つずつ実行する', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await callTool(session, 'aws_logs_filter_log_events', { log_group_name: 'no-such-group', filter_pattern: '-INFO', region: 'ap-northeast-1' })
  await callTool(session, 'aws_logs_describe_log_streams', { log_group_name: 'g', descending: false, max_items: 1, region: 'ap-northeast-1' })
})

When('エージェントが、キュー order-events の送信数と、実行中か停止中のインスタンスを、1 つずつ取得する', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await callTool(session, 'aws_cloudwatch_get_metric_statistics', {
    namespace: 'AWS/SQS',
    metric_name: 'NumberOfMessagesSent',
    dimensions: [{ name: 'QueueName', value: 'order-events' }],
    ...HOUR,
    period: 300,
    statistics: ['Sum', 'Average'],
    region: 'ap-northeast-1',
  })
  await callTool(session, 'aws_ec2_describe_instances', { filters: [{ name: 'instance-state-name', values: ['running', 'stopped'] }], region: 'ap-northeast-1' })
})

When('エージェントが、`-` で始まる S3 の場所の一覧と、`-` で始まる名前のログストリームのログを、1 つずつ取得する', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await callTool(session, 'aws_s3_ls', { s3_uri: '--endpoint-url' })
  await callTool(session, 'aws_logs_filter_log_events', { log_group_name: 'g', log_stream_names: ['ok', '--debug'] })
})

/**
awscli が、オプションの値を 1 つの引数で受け取ったことを確かめる
*/
function assertReceivedOnce(world: AssertWorld, option: string, value: string): void {
  const received = operationCalls(sessionOf(world)).filter(arguments_ => arguments_.includes(option))
  assert.equal(received.length, 1, `${option} を受け取った awscli の呼び出しが 1 回ではありません`)
  const [arguments_ = []] = received
  assert.equal(arguments_[arguments_.indexOf(option) + 1], value)
}

Then(/^(\d) つ目の操作が、(プロファイル|リージョン)の入力の形式の違反を伝えるエラーになる$/, function (this: AssertWorld, order: number, item: string) {
  const call = callsOf(sessionOf(this)).at(order - 1)
  assert.ok(call !== undefined, `${String(order)} つ目の操作の結果がありません`)
  assertInputRejected(call)
  assert.ok(textsOf(call).join('\n').includes(INPUT_NAMES.get(item) ?? item), JSON.stringify(call.result))
})

Then('どの操作も、入力の形式の違反を伝えるエラーになる', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assertInputRejected(call)
})

Then(/^CloudWatch が、キュー ([\w-]+) の名前を、1 つの条件として受け取る$/, function (this: AssertWorld, queue: string) {
  assertReceivedOnce(this, '--dimensions', JSON.stringify([{ Name: 'QueueName', Value: queue }]))
})

Then('EC2 が、実行中と停止中の 2 つの状態を、1 つの条件として受け取る', function (this: AssertWorld) {
  assertReceivedOnce(this, '--filters', JSON.stringify([{ Name: 'instance-state-name', Values: ['running', 'stopped'] }]))
})

Then('どの操作でも、`-` で始まる値を指定できないことが案内される', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assert.match(guidanceOf(call), /'-'/)
})

Then('どの操作でも、同時に指定した 2 つの条件が案内される', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) {
    const names = Object.keys(call.arguments)
    assert.equal(names.length, 2)
    const guidance = guidanceOf(call)
    for (const name of names) assert.ok(guidance.includes(name), `案内に ${name} がありません: ${guidance}`)
  }
})
