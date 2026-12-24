/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { awscliCalls, installFakeOutput, lastCallOf, sessionOf, structuredOf } from './session.js'

const SUBCOMMAND = 'list-schedules'
const NAME_PREFIX_OPTION = '--name-prefix'
const FILTER_OPTIONS = ['--group-name', NAME_PREFIX_OPTION, '--state']

interface Schedule {
  readonly GroupName: string
  readonly Name: string
}

const registered = new WeakMap<AssertWorld, readonly Schedule[]>()

function installSchedules(world: AssertWorld, schedules: readonly Schedule[]): void {
  installFakeOutput(sessionOf(world), { stdout: JSON.stringify({ Schedules: schedules }) })
}

/**
awscli が受け取った list-schedules の引数。版の確認は除く
*/
function listSchedulesArguments(world: AssertWorld): readonly string[] {
  const received = awscliCalls(sessionOf(world)).find(arguments_ => arguments_.includes(SUBCOMMAND))
  if (received === undefined) throw new Error(`awscli の ${SUBCOMMAND} が実行されていません`)
  return received
}

function schedulesOf(world: AssertWorld): readonly unknown[] {
  const schedules = structuredOf(lastCallOf(sessionOf(world)))['Schedules']
  assert.ok(Array.isArray(schedules), 'Schedules が配列ではありません')
  return schedules
}

Given(/^EventBridge Scheduler のグループ `([\w-]+)` に、スケジュール `([\w-]+)` がある$/, function (this: AssertWorld, group: string, name: string) {
  registered.set(this, [...registered.get(this) ?? [], { GroupName: group, Name: name }])
})

Given('EventBridge Scheduler に、ほかのスケジュールは無い', function (this: AssertWorld) {
  installSchedules(this, registered.get(this) ?? [])
})

Given(/^EventBridge Scheduler に、名前が `[\w-]+` で始まるスケジュールが無い$/, function (this: AssertWorld) {
  installSchedules(this, [])
})

Then(/^結果の structuredContent の `Schedules` に、`([\w-]+)` と `([\w-]+)` の 2 件だけがある$/, function (this: AssertWorld, first: string, second: string) {
  // テストダブルは条件を判定しないので、awscli に絞り込みの引数が渡っていないことも確認する
  const received = listSchedulesArguments(this)
  assert.deepEqual(FILTER_OPTIONS.filter(option => received.includes(option)), [])
  assert.deepEqual(schedulesOf(this).map(schedule => (isRecord(schedule) ? schedule['Name'] : schedule)), [first, second])
})

Then('結果の structuredContent の `Schedules` が空の配列になる', function (this: AssertWorld) {
  // テストダブルは条件を判定しないので、awscli に渡った接頭辞も確認する
  const received = listSchedulesArguments(this)
  assert.equal(received[received.indexOf(NAME_PREFIX_OPTION) + 1], 'no-such-')
  assert.deepEqual(schedulesOf(this), [])
})
