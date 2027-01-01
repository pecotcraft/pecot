/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { awscliCalls, callTool, installFakeOutput, sessionOf } from './session.js'
import { structuredRecords, structuredValue } from './structured-content.js'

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

function dailyExpression(hour: number): string {
  return `cron(0 ${String(hour)} * * ? *)`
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

Given(/^EventBridge Scheduler のグループ ([\w-]+) に、スケジュール ([\w-]+) がある$/, function (this: AssertWorld, group: string, name: string) {
  registered.set(this, [...registered.get(this) ?? [], { GroupName: group, Name: name }])
})

Given('EventBridge Scheduler に、ほかのスケジュールは無い', function (this: AssertWorld) {
  installSchedules(this, registered.get(this) ?? [])
})

Given(/^EventBridge Scheduler のグループ ([\w-]+) に、毎日 (\d+) 時に実行するスケジュール ([\w-]+) がある$/, function (this: AssertWorld, group: string, hour: number, name: string) {
  installDefinition(this, { GroupName: group, Name: name, ScheduleExpression: dailyExpression(hour), State: 'ENABLED' })
})

Given(/^スケジュール [\w-]+ のタイムゾーンが ([\w/]+) で、実行の対象が Lambda の関数 ([\w-]+) になっている$/, function (this: AssertWorld, timezone: string, functionName: string) {
  installDefinition(this, { ...definitions.get(this), ScheduleExpressionTimezone: timezone, Target: { Arn: lambdaArn(functionName) } })
})

When('エージェントが、グループを指定せずに、スケジュールの一覧を取得する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), 'aws_scheduler_list_schedules', {})
})

When(/^エージェントが、グループ ([\w-]+) のスケジュール ([\w-]+) の定義を取得する$/, async function (this: AssertWorld, group: string, name: string) {
  await callTool(sessionOf(this), 'aws_scheduler_get_schedule', { name, group_name: group })
})

Then(/^スケジュール ([\w-]+) と ([\w-]+) の 2 件だけが返る$/, function (this: AssertWorld, first: string, second: string) {
  // テストダブルは条件を判定しないので、awscli に絞り込みの引数が渡っていないことも確認する
  const received = receivedArguments(this, LIST_SUBCOMMAND)
  assert.deepEqual(FILTER_OPTIONS.filter(option => received.includes(option)), [])
  assert.deepEqual(structuredRecords(this, 'Schedules').map(schedule => schedule['Name']), [first, second])
})

Then(/^グループ ([\w-]+) のスケジュール ([\w-]+) の定義が返る$/, function (this: AssertWorld, group: string, name: string) {
  assert.deepEqual([structuredValue(this, 'Name'), structuredValue(this, 'GroupName')], [name, group])
  // テストダブルは名前とグループを判定しないので、awscli に渡った値とも比べる
  assert.deepEqual([receivedOption(this, NAME_OPTION), receivedOption(this, GROUP_OPTION)], [name, group])
})

Then(/^実行の時刻が、毎日 (\d+) 時になる$/, function (this: AssertWorld, hour: number) {
  assert.equal(structuredValue(this, 'ScheduleExpression'), dailyExpression(hour))
})

Then(/^タイムゾーンが、([\w/]+) になる$/, function (this: AssertWorld, expected: string) {
  assert.equal(structuredValue(this, 'ScheduleExpressionTimezone'), expected)
})

Then(/^実行の対象が、関数 ([\w-]+) になる$/, function (this: AssertWorld, functionName: string) {
  assert.equal(structuredValue(this, 'Target.Arn'), lambdaArn(functionName))
})
