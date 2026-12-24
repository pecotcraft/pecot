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
Given のログイベントを取得するときに、awscli が受け取るオプションと値。値の無いオプションは undefined
*/
const expectedOptions = new WeakMap<AssertWorld, Readonly<Record<string, string | undefined>>>()

function installLogEvents(world: AssertWorld, options: Readonly<Record<string, string | undefined>>, events: readonly LogEvent[]): void {
  expectedOptions.set(world, options)
  installFakeOutput(sessionOf(world), { stdout: JSON.stringify({ events, searchedLogStreams: [] }) })
}

/**
AWS は、イベントが 0 件でもトークンを返す
*/
function streamOutput(messages: readonly string[]): { readonly stdout: string } {
  return {
    stdout: JSON.stringify({
      events: messages.map((message, index) => ({ timestamp: DEFAULT_TIMESTAMP + index, message, ingestionTime: DEFAULT_TIMESTAMP + index })),
      nextForwardToken: 'f/38716960461642906245081881309190041247272370774822748160/s',
      nextBackwardToken: 'b/38716960461642906245081881309190041247272370774822748160/s',
    }),
  }
}

/**
指定したログストリームのイベントを返すテストダブルにする。latest は、`--limit` の値ごとの、新しい側のイベント
*/
function installStreamEvents(world: AssertWorld, group: string, stream: string, messages: readonly string[], latest: Readonly<Record<string, readonly string[]>> = {}): void {
  expectedOptions.set(world, { '--log-group-name': group, '--log-stream-name': stream, '--no-start-from-head': undefined })
  installFakeOutput(sessionOf(world), streamOutput(messages), {
    option: '--limit',
    outputs: Object.fromEntries(Object.entries(latest).map(([limit, limited]) => [limit, streamOutput(limited)])),
  })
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
Given は期間と件数の上限を決めないので、この 2 つはツールの入力と同じ値を期待する
*/
function inputOptions(world: AssertWorld): Readonly<Record<string, string>> {
  const { start_time: start, end_time: end, limit } = lastCallOf(sessionOf(world)).arguments
  return {
    ...(typeof start === 'number' && { '--start-time': String(start) }),
    ...(typeof end === 'number' && { '--end-time': String(end) }),
    ...(typeof limit === 'number' && { '--limit': String(limit) }),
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
    { messages, options: { ...expectedOptions.get(world), ...inputOptions(world) } },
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

Given(/^ロググループ `([^`]+)` のログストリーム `([^`]+)` に、メッセージが `([^`]+)` と `([^`]+)` のイベントがある$/, function (this: AssertWorld, group: string, stream: string, first: string, second: string) {
  installStreamEvents(this, group, stream, [first, second])
})

Given(/^ロググループ `([^`]+)` のログストリーム `([^`]+)` に、指定する期間のイベントが無い$/, function (this: AssertWorld, group: string, stream: string) {
  installStreamEvents(this, group, stream, [])
})

Given(/^ロググループ `([^`]+)` のログストリーム `([^`]+)` に、メッセージが古い順に `([^`]+)`、`([^`]+)`、`([^`]+)` のイベントがある$/, function (this: AssertWorld, group: string, stream: string, first: string, second: string, third: string) {
  installStreamEvents(this, group, stream, [first, second, third], { 2: [second, third] })
})

Then(/^結果の structuredContent の `events` のメッセージが、`([^`]+)`(?:、`([^`]+)` の順に並ぶ| と `([^`]+)` の 2 件になる)$/, function (this: AssertWorld, first: string, next: string | null, last: string | null) {
  assertMessages(this, [first, next ?? last ?? ''])
})

Then('結果の structuredContent に、`nextForwardToken` と `nextBackwardToken` がある', function (this: AssertWorld) {
  const structured = structuredOf(lastCallOf(sessionOf(this)))
  assert.deepEqual([typeof structured['nextForwardToken'], typeof structured['nextBackwardToken']], ['string', 'string'])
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

/**
tools/list が返した aws_logs_get_log_events の説明。項目を指定すると、スキーマのその項目の説明を返す
*/
function listedDescription(world: AssertWorld, schema?: 'inputSchema' | 'outputSchema', field = ''): string {
  const tool = sessionOf(world).listedTools.find(({ name }) => name === 'aws_logs_get_log_events')
  assert.ok(tool, 'tools/list に aws_logs_get_log_events がありません')
  if (schema === undefined) return tool.description ?? ''
  // eslint-disable-next-line security/detect-object-injection -- schema は 2 つの固定の名前
  const property: unknown = Object.entries(tool[schema]?.properties ?? {}).find(([name]) => name === field)?.[1]
  return isRecord(property) ? String(property['description']) : ''
}

Then('`aws_logs_get_log_events` の説明が、`nextForwardToken` には `start_from_head` の `true` が必要だと案内する', function (this: AssertWorld) {
  assert.match(listedDescription(this), /pass nextForwardToken from the response as next_token and set start_from_head to true\b/)
})

Then('入力の `next_token` の説明が、`nextForwardToken` には `start_from_head` の `true` が必要だと案内する', function (this: AssertWorld) {
  assert.match(listedDescription(this, 'inputSchema', 'next_token'), /With nextForwardToken, set start_from_head to true\b/)
})

Then('入力の `start_from_head` の説明が、`nextForwardToken` には `true` が必要だと案内する', function (this: AssertWorld) {
  assert.match(listedDescription(this, 'inputSchema', 'start_from_head'), /Must be true when next_token is a nextForwardToken\b/)
})

Then('出力の `nextForwardToken` の説明が、`start_from_head` の `true` が必要だと案内する', function (this: AssertWorld) {
  assert.match(listedDescription(this, 'outputSchema', 'nextForwardToken'), /as next_token and set start_from_head to true\b/)
})

Then('`aws_logs_get_log_events` の説明が、古いイベントの取得に `nextBackwardToken` を使用するよう案内する', function (this: AssertWorld) {
  assert.match(listedDescription(this), /To get older events, pass nextBackwardToken as next_token\b/)
})

Then('出力の `nextBackwardToken` の説明が、古いイベントの取得に使用する値だと案内する', function (this: AssertWorld) {
  assert.match(listedDescription(this, 'outputSchema', 'nextBackwardToken'), /To get older events, pass it as next_token\b/)
})
