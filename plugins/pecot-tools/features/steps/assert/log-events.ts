/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { awscliCalls, installFakeOutput, lastCallOf, sessionOf, structuredOf } from './session.js'
import { structuredValue } from './structured-content.js'

interface LogEvent {
  readonly logStreamName: string
  readonly timestamp: number
  readonly message: string
}

const DEFAULT_STREAM_NAME = '2026/09/01/[$LATEST]0a1b2c3d4e5f60718293a4b5c6d7e8f9'
const DEFAULT_TIMESTAMP = 1_756_684_801_000

/**
Given のログイベントを検索するときに、awscli が受け取るオプションと値
*/
const expectedOptions = new WeakMap<AssertWorld, Readonly<Record<string, string>>>()

function installLogEvents(world: AssertWorld, options: Readonly<Record<string, string>>, events: readonly LogEvent[]): void {
  expectedOptions.set(world, options)
  installFakeOutput(sessionOf(world), { stdout: JSON.stringify({ events, searchedLogStreams: [] }) })
}

/**
awscli の logs のサブコマンドが受け取った、オプションと値。全ツールに共通する `--output` から後は除く
*/
function receivedOptions(world: AssertWorld): Readonly<Record<string, string | undefined>> {
  const received = awscliCalls(sessionOf(world)).find(arguments_ => arguments_[0] === 'logs')
  if (received === undefined) throw new Error('awscli の logs が実行されていません')
  const options = received.slice(2, received.indexOf('--output'))
  return Object.fromEntries(options.flatMap((option, index) => (option.startsWith('--') ? [[option, options[index + 1]]] : [])))
}

/**
Given は期間を決めないので、期間だけはツールの入力と同じ値を期待する
*/
function periodOptions(world: AssertWorld): Readonly<Record<string, string>> {
  const { start_time: start, end_time: end } = lastCallOf(sessionOf(world)).arguments
  return {
    ...(typeof start === 'number' && { '--start-time': String(start) }),
    ...(typeof end === 'number' && { '--end-time': String(end) }),
  }
}

/**
テストダブルは条件を判定しないので、結果のメッセージと一緒に、awscli が受け取った条件も比べる
*/
function assertMessages(world: AssertWorld, messages: readonly string[]): void {
  const events = structuredValue(world, 'events')
  assert.deepEqual(
    {
      messages: Array.isArray(events) ? events.map((event: unknown) => (isRecord(event) ? event['message'] : event)) : events,
      options: receivedOptions(world),
    },
    { messages, options: { ...expectedOptions.get(world), ...periodOptions(world) } },
  )
}

Given(/^ロググループ `([^`]+)` に、フィルタパターン `([^`]+)` に合うログイベント `([^`]+)` がある$/, function (this: AssertWorld, group: string, pattern: string, message: string) {
  installLogEvents(this, { '--log-group-name': group, '--filter-pattern': pattern }, [
    { logStreamName: DEFAULT_STREAM_NAME, timestamp: DEFAULT_TIMESTAMP, message },
  ])
})

Given(/^ロググループ `([^`]+)` に、名前が `([^`]+)` で始まるログストリームがある$/, function (this: AssertWorld, group: string, prefix: string) {
  installLogEvents(this, { '--log-group-name': group, '--log-stream-name-prefix': prefix }, [])
})

Given(/^そのログストリームに、時刻が (\d+) のログイベント `([^`]+)` がある$/, function (this: AssertWorld, timestamp: number, message: string) {
  installLogEvents(this, expectedOptions.get(this) ?? {}, [{ logStreamName: DEFAULT_STREAM_NAME, timestamp, message }])
})

Given(/^ロググループ `([^`]+)` に、フィルタパターン `([^`]+)` に合うログイベントが無い$/, function (this: AssertWorld, group: string, pattern: string) {
  installLogEvents(this, { '--log-group-name': group, '--filter-pattern': pattern }, [])
})

Then(/^結果の structuredContent の `events` が、メッセージが `([^`]+)` のログイベント 1 件になる$/, function (this: AssertWorld, message: string) {
  assertMessages(this, [message])
})

Then('結果の structuredContent の `events` が、空の配列になる', function (this: AssertWorld) {
  assertMessages(this, [])
})

Then(/^結果の detail が、`(\w+)` と `(\w+)` の両方の名前を含む$/, function (this: AssertWorld, first: string, second: string) {
  const structured = structuredOf(lastCallOf(sessionOf(this)))
  const detail = String(structured['detail'])
  assert.deepEqual([first, second].filter(name => !detail.includes(name)), [], detail)
})
