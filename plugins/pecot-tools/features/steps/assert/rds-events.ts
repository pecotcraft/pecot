/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { awscliCalls, callsOf, installFakeOutput, lastCallOf, sessionOf, structuredOf } from './session.js'

const DURATION_OPTION = '--duration'

function installEvents(world: AssertWorld, events: readonly Readonly<Record<string, unknown>>[]): void {
  installFakeOutput(sessionOf(world), { stdout: JSON.stringify({ Events: events }) })
}

function eventsOf(world: AssertWorld): unknown {
  return structuredOf(lastCallOf(sessionOf(world)))['Events']
}

/**
awscli が受け取った分数を、ツールの入力と比べる。イベントを絞り込むのは AWS で、テストダブルは分数を判定しない
*/
function assertDurationReceived(world: AssertWorld): void {
  const session = sessionOf(world)
  const received = awscliCalls(session).find(arguments_ => arguments_.includes('describe-events'))
  assert.ok(received !== undefined, 'awscli の describe-events が呼び出されていません')
  const index = received.indexOf(DURATION_OPTION)
  assert.notEqual(index, -1, `awscli が ${DURATION_OPTION} を受け取っていません`)
  assert.equal(received[index + 1], String(lastCallOf(session).arguments['duration']))
}

Given(/^RDS に、直近 60 分以内に発生した、DB インスタンス `([\w-]+)` の `([^`]+)` のイベントがある$/, function (this: AssertWorld, identifier: string, message: string) {
  installEvents(this, [{
    SourceIdentifier: identifier,
    SourceType: 'db-instance',
    Message: message,
    EventCategories: ['availability'],
    Date: new Date().toISOString(),
    SourceArn: `arn:aws:rds:ap-northeast-1:123456789012:db:${identifier}`,
  }])
})

Given('RDS に、直近 60 分以内に発生したイベントが無い', function (this: AssertWorld) {
  installEvents(this, [])
})

Then(/^結果の structuredContent の `Events` の 1 件目の `(\w+)` が `([^`]+)` になる$/, function (this: AssertWorld, key: string, expected: string) {
  const events = eventsOf(this)
  const first: unknown = Array.isArray(events) ? events[0] : undefined
  assert.equal(isRecord(first) ? Reflect.get(first, key) : undefined, expected)
})

Then('結果の structuredContent の `Events` が空の配列になる', function (this: AssertWorld) {
  assert.deepEqual(eventsOf(this), [])
  assertDurationReceived(this)
})

Then('どの結果の detail も、同時に指定した 2 つの入力の名前を含む', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) {
    const names = Object.keys(call.arguments)
    assert.equal(names.length, 2)
    const detail = String(structuredOf(call)['detail'])
    for (const name of names) assert.ok(detail.includes(name), `detail に ${name} がありません: ${detail}`)
  }
})
