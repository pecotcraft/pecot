/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { guidanceOf } from './failure-guidance.js'
import { awscliCalls, callTool, installFakeOutput, lastCallOf, sessionOf } from './session.js'
import { structuredValue } from './structured-content.js'

const FILTER_TOOL = 'aws_logs_filter_log_events'
const GET_TOOL = 'aws_logs_get_log_events'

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
指定したログストリームのイベントを返すテストダブルにする
*/
function installStreamEvents(world: AssertWorld, group: string, stream: string, messages: readonly string[]): void {
  expectedOptions.set(world, { '--log-group-name': group, '--log-stream-name': stream, '--no-start-from-head': undefined })
  installFakeOutput(sessionOf(world), streamOutput(messages))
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
テストダブルは条件を判定しないので、結果のメッセージと一緒に、awscli が受け取った条件も比べる
*/
function assertMessages(world: AssertWorld, messages: readonly string[]): void {
  const events = structuredValue(world, 'events')
  assert.deepEqual(
    {
      messages: Array.isArray(events) ? events.map((event: unknown) => (isRecord(event) ? event['message'] : event)) : events,
      options: receivedOptions(world),
    },
    { messages, options: expectedOptions.get(world) },
  )
}

Given(/^ロググループ (\S+) に、「([^」]+)」のログがある$/, function (this: AssertWorld, group: string, message: string) {
  installLogEvents(this, { '--log-group-name': group, '--filter-pattern': 'ERROR' }, [
    { logStreamName: DEFAULT_STREAM_NAME, timestamp: DEFAULT_TIMESTAMP, message },
  ])
})

Given(/^ロググループ (\S+) のログストリーム (\S+) に、「([^」]+)」と「([^」]+)」のログがある$/, function (this: AssertWorld, group: string, stream: string, first: string, second: string) {
  installStreamEvents(this, group, stream, [first, second])
})

When(/^エージェントが、ロググループ (\S+) の (\w+) を含むログを検索する$/, async function (this: AssertWorld, group: string, pattern: string) {
  await callTool(sessionOf(this), FILTER_TOOL, { log_group_name: group, filter_pattern: pattern })
})

When(/^エージェントが、ロググループ (\S+) のログストリーム (\S+) のログを取得する$/, async function (this: AssertWorld, group: string, stream: string) {
  await callTool(sessionOf(this), GET_TOOL, { log_group_name: group, log_stream_name: stream })
})

When('エージェントが、ログストリームの名前と、名前の先頭の文字を同時に指定して、ログを検索する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), FILTER_TOOL, { log_group_name: '/aws/lambda/order-api', log_stream_names: ['a'], log_stream_name_prefix: '2026/09' })
})

Then(/^「([^」]+)」と「([^」]+)」のログが、この順に返る$/, function (this: AssertWorld, first: string, second: string) {
  assertMessages(this, [first, second])
})

Then('後のログと前のログの、それぞれの続きのトークンが返る', function (this: AssertWorld) {
  assert.deepEqual([typeof structuredValue(this, 'nextForwardToken'), typeof structuredValue(this, 'nextBackwardToken')], ['string', 'string'])
})

Then(/^「([^」]+)」のログが 1 件返る$/, function (this: AssertWorld, message: string) {
  assertMessages(this, [message])
})

Then('同時に指定したログストリームの 2 つの条件が案内される', function (this: AssertWorld) {
  const guidance = guidanceOf(lastCallOf(sessionOf(this)))
  assert.deepEqual(['log_stream_names', 'log_stream_name_prefix'].filter(name => !guidance.includes(name)), [], guidance)
})
