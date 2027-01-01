/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { callInOrder, callTool, installFakeOutput, sessionOf } from './session.js'
import { structuredRecords } from './structured-content.js'

const TOOL = 'aws_rds_describe_events'

function installEvents(world: AssertWorld, events: readonly Readonly<Record<string, unknown>>[]): void {
  installFakeOutput(sessionOf(world), { stdout: JSON.stringify({ Events: events }) })
}

Given(/^RDS に、直近 60 分以内に発生した、DB インスタンス ([\w-]+) の「([^」]+)」のイベントがある$/, function (this: AssertWorld, identifier: string, message: string) {
  installEvents(this, [{
    SourceIdentifier: identifier,
    SourceType: 'db-instance',
    Message: message,
    EventCategories: ['availability'],
    Date: new Date().toISOString(),
    SourceArn: `arn:aws:rds:ap-northeast-1:123456789012:db:${identifier}`,
  }])
})

When('エージェントが、RDS の直近のイベントを取得する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), TOOL, {})
})

When('エージェントが、開始の日時と期間の長さ、終了の日時と期間の長さを、1 組ずつ指定して、RDS のイベントを取得する', async function (this: AssertWorld) {
  await callInOrder(sessionOf(this), TOOL, [
    { start_time: '2026-09-01T00:00:00Z', duration: 60 },
    { end_time: '2026-09-01T01:00:00Z', duration: 60 },
  ])
})

Then(/^DB インスタンス ([\w-]+) のイベントが返る$/, function (this: AssertWorld, identifier: string) {
  assert.equal(structuredRecords(this, 'Events')[0]?.['SourceIdentifier'], identifier)
})

Then(/^イベントのメッセージが、「([^」]+)」になる$/, function (this: AssertWorld, message: string) {
  assert.equal(structuredRecords(this, 'Events')[0]?.['Message'], message)
})
