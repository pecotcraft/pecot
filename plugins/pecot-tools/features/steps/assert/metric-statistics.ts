/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { awscliCalls, callTool, installFakeOutput, sessionOf } from './session.js'
import { structuredRecords, structuredValue } from './structured-content.js'

const TOOL = 'aws_cloudwatch_get_metric_statistics'
const NAMESPACE = 'AWS/SQS'
const METRIC_NAME = 'NumberOfMessagesSent'
const PERIOD_START = '2026-09-01T00:00:00Z'
const HOUR_SECONDS = 3600
const HOUR_MS = HOUR_SECONDS * 1000

/**
Given のキューの名前と、期間の開始時刻
*/
const givenMetrics = new WeakMap<AssertWorld, { readonly queue: string, readonly start: string }>()

/**
awscli と同じ、`+00:00` で終わる秒までの日時
*/
function awscliTimestamp(milliseconds: number): string {
  return new Date(milliseconds).toISOString().replace('.000Z', '+00:00')
}

function installHourlySums(world: AssertWorld, queue: string, start: string, sums: readonly number[]): void {
  givenMetrics.set(world, { queue, start })
  const datapoints = sums.map((sum, index) => ({ Timestamp: awscliTimestamp(Date.parse(start) + index * HOUR_MS), Sum: sum, Unit: 'Count' }))
  // CloudWatch は時刻の順に返すとは限らないので、逆順に並べる
  installFakeOutput(sessionOf(world), { stdout: JSON.stringify({ Label: METRIC_NAME, Datapoints: datapoints.toReversed() }) })
}

/**
テストダブルは引数を判定しないので、awscli が受け取ったメトリクスと期間を、Given の値と比べる
*/
function assertMetricReceived(world: AssertWorld): void {
  const metric = givenMetrics.get(world)
  assert.ok(metric !== undefined, 'Given でメトリクスを用意していません')
  const received = awscliCalls(sessionOf(world)).find(arguments_ => arguments_[1] === 'get-metric-statistics')
  assert.ok(received !== undefined, 'awscli の cloudwatch get-metric-statistics が実行されていません')
  const valueOf = (option: string): string | undefined => (received.includes(option) ? received[received.indexOf(option) + 1] : undefined)
  assert.deepEqual(
    {
      namespace: valueOf('--namespace'),
      metricName: valueOf('--metric-name'),
      dimensions: valueOf('--dimensions'),
      start: Date.parse(valueOf('--start-time') ?? ''),
      end: Date.parse(valueOf('--end-time') ?? ''),
      period: valueOf('--period'),
      statistics: valueOf('--statistics'),
    },
    {
      namespace: NAMESPACE,
      metricName: METRIC_NAME,
      dimensions: JSON.stringify([{ Name: 'QueueName', Value: metric.queue }]),
      start: Date.parse(metric.start),
      end: Date.parse(metric.start) + 2 * HOUR_MS,
      period: String(HOUR_SECONDS),
      statistics: 'Sum',
    },
  )
}

Given(/^CloudWatch に、キュー ([\w-]+) の 2026 年 9 月 1 日 0 時からの送信数が、1 時間ごとに (\d+) 件と (\d+) 件ある$/, function (this: AssertWorld, queue: string, first: number, second: number) {
  installHourlySums(this, queue, PERIOD_START, [first, second])
})

When(/^エージェントが、キュー ([\w-]+) の 0 時から 2 時までの送信数の合計を、1 時間ごとに取得する$/, async function (this: AssertWorld, queue: string) {
  await callTool(sessionOf(this), TOOL, {
    namespace: NAMESPACE,
    metric_name: METRIC_NAME,
    dimensions: [{ name: 'QueueName', value: queue }],
    start_time: PERIOD_START,
    end_time: '2026-09-01T02:00:00Z',
    period: HOUR_SECONDS,
    statistics: ['Sum'],
  })
})

Then('メッセージの送信数の統計が返る', function (this: AssertWorld) {
  assert.equal(structuredValue(this, 'Label'), METRIC_NAME)
})

Then('1 時間ごとの値が、{int} つ返る', function (this: AssertWorld, count: number) {
  assert.equal(structuredRecords(this, 'Datapoints').length, count)
  assertMetricReceived(this)
})

Then(/^(\d) 時からの 1 時間の送信数が、(\d+) 件になる$/, function (this: AssertWorld, hour: number, expected: number) {
  const time = Date.parse(PERIOD_START) + hour * HOUR_MS
  const matched = structuredRecords(this, 'Datapoints').filter(datapoint => Date.parse(String(datapoint['Timestamp'])) === time)
  assert.deepEqual(matched.map(datapoint => datapoint['Sum']), [expected])
})
