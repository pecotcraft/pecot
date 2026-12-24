/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { awscliCalls, installFakeOutput, lastCallOf, sessionOf, structuredOf } from './session.js'

interface Queue {
  readonly url: string
  readonly attributes: Readonly<Record<string, string>>
}

const queues = new WeakMap<AssertWorld, Queue>()

function installQueue(world: AssertWorld, name: string, attributes: Readonly<Record<string, string>>): void {
  queues.set(world, { url: `https://sqs.ap-northeast-1.amazonaws.com/123456789012/${name}`, attributes })
  installFakeOutput(sessionOf(world), { stdout: JSON.stringify({ Attributes: attributes }) })
}

function queueOf(world: AssertWorld): Queue {
  const queue = queues.get(world)
  if (queue === undefined) throw new Error('Given でキューを用意していません')
  return queue
}

/**
テストダブルは引数を判定しないので、結果の属性と一緒に、awscli が受け取った引数も比べる
*/
function assertAttributes(world: AssertWorld, attributeNames: string): void {
  const { url, attributes } = queueOf(world)
  const session = sessionOf(world)
  assert.deepEqual(
    {
      attributes: structuredOf(lastCallOf(session))['Attributes'],
      calls: awscliCalls(session).filter(arguments_ => arguments_[0] === 'sqs'),
    },
    {
      attributes,
      calls: [[
        'sqs', 'get-queue-attributes',
        '--queue-url', url,
        '--attribute-names', attributeNames,
        '--output', 'json', '--no-cli-pager',
      ]],
    },
  )
}

Given(/^SQS のキュー `([\w-]+)` に、処理を待つメッセージが (\d+) 件ある$/, function (this: AssertWorld, name: string, count: number) {
  // SQS は属性の値を文字列で返す
  installQueue(this, name, { ApproximateNumberOfMessages: String(count) })
})

Given(/^SQS に、`(\w+)` が `(\w+)`、`(\w+)` が `(\w+)` のキュー `([\w-]+)` がある$/, function (this: AssertWorld, first: string, firstValue: string, second: string, secondValue: string, name: string) {
  installQueue(this, name, { [first]: firstValue, [second]: secondValue })
})

Then(/^結果の structuredContent の `Attributes` の属性が、`(\w+)` だけになる$/, function (this: AssertWorld, attributeName: string) {
  assert.deepEqual(Object.keys(queueOf(this).attributes), [attributeName])
  assertAttributes(this, attributeName)
})

Then('結果の structuredContent の `Attributes` が、キューの 2 つの属性と一致する', function (this: AssertWorld) {
  assertAttributes(this, 'All')
})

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
