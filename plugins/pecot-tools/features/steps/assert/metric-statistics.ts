/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { awscliCalls, installFakeOutput, sessionOf } from './session.js'
import { structuredValue } from './structured-content.js'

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
  installFakeOutput(sessionOf(world), { stdout: JSON.stringify({ Label: 'NumberOfMessagesSent', Datapoints: datapoints.toReversed() }) })
}

function datapointsOf(world: AssertWorld): readonly unknown[] {
  const datapoints = structuredValue(world, 'Datapoints')
  assert.ok(Array.isArray(datapoints), 'Datapoints が配列ではありません')
  return datapoints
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
      namespace: 'AWS/SQS',
      metricName: 'NumberOfMessagesSent',
      dimensions: JSON.stringify([{ Name: 'QueueName', Value: metric.queue }]),
      start: Date.parse(metric.start),
      end: Date.parse(metric.start) + 2 * HOUR_MS,
      period: String(HOUR_SECONDS),
      statistics: 'Sum',
    },
  )
}

Given(/^CloudWatch に、キュー `([\w-]+)` の送信数が、(\S+Z) からの 1 時間に (\d+) 件、次の 1 時間に (\d+) 件ある$/, function (this: AssertWorld, queue: string, start: string, first: string, second: string) {
  installHourlySums(this, queue, start, [Number(first), Number(second)])
})

Given(/^CloudWatch に、キュー `([\w-]+)` の送信数のデータポイントが、(\S+Z) からの 2 時間に 1 件も無い$/, function (this: AssertWorld, queue: string, start: string) {
  installHourlySums(this, queue, start, [])
})

Then(/^結果の structuredContent の `Datapoints` が (\d+) 件になる$/, function (this: AssertWorld, count: string) {
  assert.equal(datapointsOf(this).length, Number(count))
  assertMetricReceived(this)
})

Then(/^(\S+Z) のデータポイントの `(\w+)` が `(\d+)` になる$/, function (this: AssertWorld, time: string, statistic: string, expected: string) {
  const matched = datapointsOf(this).filter(isRecord).filter(datapoint => Date.parse(String(datapoint['Timestamp'])) === Date.parse(time))
  assert.deepEqual(matched.map((datapoint): unknown => Reflect.get(datapoint, statistic)), [Number(expected)])
})
