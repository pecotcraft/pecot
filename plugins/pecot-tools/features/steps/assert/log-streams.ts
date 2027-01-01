/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { awscliCalls, callTool, installFakeOutput, sessionOf } from './session.js'
import { structuredRecords } from './structured-content.js'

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
  const received = receivedArguments(world)
  assert.deepEqual(
    {
      names: structuredRecords(world, 'logStreams').map(stream => stream['logStreamName']),
      group: received[received.indexOf(GROUP_OPTION) + 1],
    },
    { names, group: expectedGroups.get(world) },
  )
}

Given(/^ロググループ (\S+) に、ログストリーム (\S+) と (\S+) がある$/, function (this: AssertWorld, group: string, first: string, second: string) {
  installLogStreams(this, group, [first, second])
})

When(/^エージェントが、ロググループ (\S+) のログストリームの一覧を取得する$/, async function (this: AssertWorld, group: string) {
  await callTool(sessionOf(this), 'aws_logs_describe_log_streams', { log_group_name: group })
})

Then(/^ログストリーム (\S+) と (\S+) の 2 件が返る$/, function (this: AssertWorld, first: string, second: string) {
  assertStreams(this, [first, second])
})
