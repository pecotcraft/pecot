/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { awscliCalls, installFakeOutput, sessionOf } from './session.js'
import { structuredValue } from './structured-content.js'

const GROUP_OPTION = '--log-group-name'

/**
Given のロググループの名前
*/
const expectedGroups = new WeakMap<AssertWorld, string>()

function installLogStreams(world: AssertWorld, group: string, names: readonly string[]): void {
  expectedGroups.set(world, group)
  const logStreams = names.map((name, index) => ({ logStreamName: name, lastEventTimestamp: 1_756_684_800_000 + index * 1000 }))
  installFakeOutput(sessionOf(world), { stdout: JSON.stringify({ logStreams }) })
}

function receivedArguments(world: AssertWorld): readonly string[] {
  const received = awscliCalls(sessionOf(world)).find(arguments_ => arguments_[1] === 'describe-log-streams')
  if (received === undefined) throw new Error('awscli の logs describe-log-streams が実行されていません')
  return received
}

/**
テストダブルはロググループを判定しないので、結果の名前と一緒に、awscli が受け取ったロググループも比べる
*/
function assertStreams(world: AssertWorld, names: readonly string[]): void {
  const streams = structuredValue(world, 'logStreams')
  const received = receivedArguments(world)
  assert.deepEqual(
    {
      names: Array.isArray(streams) ? streams.map((stream: unknown) => (isRecord(stream) ? stream['logStreamName'] : stream)) : streams,
      group: received[received.indexOf(GROUP_OPTION) + 1],
    },
    { names, group: expectedGroups.get(world) },
  )
}

Given(/^ロググループ `([^`]+)` に、(?:最後のイベントが古い順に、)?ログストリーム `([^`]+)` と `([^`]+)` がある$/, function (this: AssertWorld, group: string, first: string, second: string) {
  installLogStreams(this, group, [first, second])
})

Given(/^ロググループ `([^`]+)` に、ログストリームが無い$/, function (this: AssertWorld, group: string) {
  installLogStreams(this, group, [])
})

Then(/^結果の structuredContent の `logStreams` が 2 件で、`logStreamName` が `([^`]+)` と `([^`]+)` になる$/, function (this: AssertWorld, first: string, second: string) {
  assertStreams(this, [first, second])
})

Then('結果の structuredContent の `logStreams` が、空の配列になる', function (this: AssertWorld) {
  assertStreams(this, [])
})

Then(/^結果の structuredContent の `logStreams` の `logStreamName` が、`([^`]+)`、`([^`]+)` の順になる$/, function (this: AssertWorld, first: string, second: string) {
  assertStreams(this, [first, second])
  // テストダブルは並べ替えないので、awscli が昇順の指定を受け取ったことも確かめる
  assert.ok(receivedArguments(this).includes('--no-descending'), 'awscli が --no-descending を受け取っていません')
})
