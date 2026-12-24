/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { awscliCalls, installFakeOutput, lastCallOf, sessionOf, structuredOf } from './session.js'

const PREFIX_OPTION = '--queue-name-prefix'

function queueUrlsOf(names: string): readonly string[] {
  return names.split('・').map(name => `https://sqs.ap-northeast-1.amazonaws.com/123456789012/${name.replaceAll('`', '')}`)
}

function installQueues(world: AssertWorld, names: string): void {
  installFakeOutput(sessionOf(world), { stdout: JSON.stringify({ QueueUrls: queueUrlsOf(names) }) })
}

/**
awscli が受け取った接頭辞を、ツールの入力と比べる。キューを絞り込むのは AWS で、テストダブルは接頭辞を判定しない
*/
function assertPrefixReceived(world: AssertWorld): void {
  const session = sessionOf(world)
  const received = awscliCalls(session).find(arguments_ => arguments_.includes('list-queues'))
  assert.ok(received !== undefined, 'awscli の list-queues が呼び出されていません')
  const index = received.indexOf(PREFIX_OPTION)
  assert.equal(index === -1 ? undefined : received[index + 1], lastCallOf(session).arguments['queue_name_prefix'])
}

Given(/^SQS に、キュー (`.+`) がある$/, function (this: AssertWorld, names: string) {
  installQueues(this, names)
})

Given(/^SQS に、名前が `[\w-]+` で始まるキュー (`.+`) と、キュー `[\w-]+` がある$/, function (this: AssertWorld, matched: string) {
  installQueues(this, matched)
})

Given(/^SQS に、名前が `[\w-]+` で始まるキューが無い$/, function (this: AssertWorld) {
  // awscli は、SQS の空の応答に対して何も出力せずに終了コード 0 で終了する
  installFakeOutput(sessionOf(this), {})
})

Then(/^結果の structuredContent の `QueueUrls` が、(`.+`) の URL の (\d+) 件になる$/, function (this: AssertWorld, names: string, count: string) {
  const structured = structuredOf(lastCallOf(sessionOf(this)))
  const expected = queueUrlsOf(names)
  assert.equal(expected.length, Number(count))
  assert.deepEqual(structured['QueueUrls'], expected)
  assertPrefixReceived(this)
})

Then('結果の structuredContent に `QueueUrls` が無く、`lines` が空の配列になる', function (this: AssertWorld) {
  const structured = structuredOf(lastCallOf(sessionOf(this)))
  assert.deepEqual(structured, { lines: [] })
  assertPrefixReceived(this)
})
