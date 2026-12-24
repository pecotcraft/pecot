/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { awscliCalls, installFakeOutput, lastCallOf, sessionOf, structuredOf } from './session.js'
import { structuredValue } from './structured-content.js'

const LIST_SUBCOMMAND = 'list-schedules'
const GET_SUBCOMMAND = 'get-schedule'
const NAME_OPTION = '--name'
const GROUP_OPTION = '--group-name'
const NAME_PREFIX_OPTION = '--name-prefix'
const FILTER_OPTIONS = [GROUP_OPTION, NAME_PREFIX_OPTION, '--state']

interface Schedule {
  readonly GroupName: string
  readonly Name: string
}

const registered = new WeakMap<AssertWorld, readonly Schedule[]>()
const definitions = new WeakMap<AssertWorld, Readonly<Record<string, unknown>>>()

function installSchedules(world: AssertWorld, schedules: readonly Schedule[]): void {
  installFakeOutput(sessionOf(world), { stdout: JSON.stringify({ Schedules: schedules }) })
}

/**
awscli が受け取った、サブコマンドの引数。版の確認は除く
*/
function receivedArguments(world: AssertWorld, subcommand: string): readonly string[] {
  const received = awscliCalls(sessionOf(world)).find(arguments_ => arguments_.includes(subcommand))
  if (received === undefined) throw new Error(`awscli の ${subcommand} が実行されていません`)
  return received
}

/**
awscli の get-schedule が受け取った、オプションの値。オプションが無ければ undefined
*/
function receivedOption(world: AssertWorld, option: string): string | undefined {
  const received = receivedArguments(world, GET_SUBCOMMAND)
  return received.includes(option) ? received[received.indexOf(option) + 1] : undefined
}

function lambdaArn(functionName: string): string {
  return `arn:aws:lambda:ap-northeast-1:123456789012:function:${functionName}`
}

/**
awscli のテストダブルに、get-schedule の応答を設定する
*/
function installDefinition(world: AssertWorld, definition: Readonly<Record<string, unknown>>): void {
  definitions.set(world, definition)
  installFakeOutput(sessionOf(world), { stdout: JSON.stringify(definition) })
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
  const received = receivedArguments(this, LIST_SUBCOMMAND)
  assert.deepEqual(FILTER_OPTIONS.filter(option => received.includes(option)), [])
  assert.deepEqual(schedulesOf(this).map(schedule => (isRecord(schedule) ? schedule['Name'] : schedule)), [first, second])
})

Then('結果の structuredContent の `Schedules` が空の配列になる', function (this: AssertWorld) {
  // テストダブルは条件を判定しないので、awscli に渡った接頭辞も確認する
  const received = receivedArguments(this, LIST_SUBCOMMAND)
  assert.equal(received[received.indexOf(NAME_PREFIX_OPTION) + 1], 'no-such-')
  assert.deepEqual(schedulesOf(this), [])
})

Given(/^EventBridge Scheduler のグループ `([\w-]+)` に、毎日 (\d+) 時の cron 式のスケジュール `([\w-]+)` がある$/, function (this: AssertWorld, group: string, hour: string, name: string) {
  installDefinition(this, { GroupName: group, Name: name, ScheduleExpression: `cron(0 ${hour} * * ? *)`, State: 'ENABLED' })
})

Given(/^`[\w-]+` のタイムゾーンは `([\w/]+)`、ターゲットは Lambda の関数 `([\w-]+)` になっている$/, function (this: AssertWorld, timezone: string, functionName: string) {
  installDefinition(this, { ...definitions.get(this), ScheduleExpressionTimezone: timezone, Target: { Arn: lambdaArn(functionName) } })
})

Given(/^EventBridge Scheduler のグループ `([\w-]+)` に、無効にしたスケジュール `([\w-]+)` がある$/, function (this: AssertWorld, group: string, name: string) {
  installDefinition(this, { GroupName: group, Name: name, State: 'DISABLED' })
})

Then('結果の structuredContent の `Name` と `GroupName` が、指定した名前とグループに一致する', function (this: AssertWorld) {
  // テストダブルは名前とグループを判定しないので、awscli に渡った値と比べる
  assert.deepEqual(
    [structuredValue(this, 'Name'), structuredValue(this, 'GroupName')],
    [receivedOption(this, NAME_OPTION), receivedOption(this, GROUP_OPTION)],
  )
})

Then(/^結果の structuredContent の `ScheduleExpression` が、毎日 \d+ 時の `([^`]+)` になる$/, function (this: AssertWorld, expected: string) {
  assert.equal(structuredValue(this, 'ScheduleExpression'), expected)
})

Then(/^結果の structuredContent の `ScheduleExpressionTimezone` が、`([\w/]+)` になる$/, function (this: AssertWorld, expected: string) {
  assert.equal(structuredValue(this, 'ScheduleExpressionTimezone'), expected)
})

Then(/^結果の structuredContent の `Target.Arn` が、関数 `([\w-]+)` の ARN になる$/, function (this: AssertWorld, functionName: string) {
  assert.equal(structuredValue(this, 'Target.Arn'), lambdaArn(functionName))
})

Then(/^結果の structuredContent の `GroupName` が、既定のグループの `([\w-]+)` になる$/, function (this: AssertWorld, group: string) {
  // default を選ぶのは AWS なので、awscli にグループが渡っていないことも確認する
  assert.deepEqual(
    { groupName: structuredValue(this, 'GroupName'), received: receivedOption(this, GROUP_OPTION) },
    { groupName: group, received: undefined },
  )
})
