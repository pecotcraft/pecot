/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { LIMIT_BYTES } from './limits.js'
import { awscliCalls, callLines, callTool, installFakeOutput, lastCallOf, sessionOf, structuredOf } from './session.js'
import { startSqsServer, writeMockProfile } from './sqs-server.js'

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

const DEFAULT_REGION = 'ap-northeast-1'
const PREFIX_OPTION = '--queue-name-prefix'

function queueUrl(region: string, name: string): string {
  return `https://sqs.${region}.amazonaws.com/123456789012/${name}`
}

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

/**
SQS の ListQueues が、1 回の応答で返すキューの上限
*/
const PAGE_SIZE = 1000
const NEXT_TOKEN_PLACEHOLDER = '<nextToken の値>'

/**
Given で用意したキューの URL の全件
*/
const manyQueueUrls = new WeakMap<AssertWorld, readonly string[]>()

function countOf(text: string): number {
  return Number(text.replaceAll(',', ''))
}

function numberedQueueUrls(prefix: string, count: number): readonly string[] {
  return Array.from({ length: count }, (_, index) =>
    `https://sqs.ap-northeast-1.amazonaws.com/123456789012/${prefix}${String(index + 1).padStart(4, '0')}`)
}

/**
awscli と同じ、インデントが 4 文字の JSON
*/
function queueUrlsOutput(queueUrls: readonly string[]): { readonly stdout: string } {
  return { stdout: JSON.stringify({ QueueUrls: queueUrls }, undefined, 4) }
}

/**
awscli と SQS の動作に合わせて、`--page-size` を受け取らないテストダブルは、先頭の 1,000 件だけを出力する
*/
function installPagedOutput(world: AssertWorld, urls: readonly string[]): void {
  installFakeOutput(sessionOf(world), queueUrlsOutput(urls.slice(0, PAGE_SIZE)), {
    option: '--page-size',
    outputs: { [String(PAGE_SIZE)]: queueUrlsOutput(urls) },
  })
}

Given(/^SQS に、キューが ([\d,]+) 件ある$/, async function (this: AssertWorld, count: string) {
  const urls = numberedQueueUrls('queue-', countOf(count))
  manyQueueUrls.set(this, urls)
  const session = sessionOf(this)
  if (session.level === '@system-integration') {
    const endpoint = await startSqsServer(session, () => urls)
    writeMockProfile(session, 'default', { region: DEFAULT_REGION, endpoint })
  }
  else installPagedOutput(this, urls)
})

Given(/^SQS に、`([\w-]+)` で始まる名前のキュー ([\d,]+) 件と、キュー `[\w-]+` がある$/, function (this: AssertWorld, prefix: string, count: string) {
  const urls = numberedQueueUrls(prefix, countOf(count))
  manyQueueUrls.set(this, urls)
  installPagedOutput(this, urls)
})

Given(/^利用者のエージェントが、`aws_sqs_list_queues` を `\{"max_items": 1000\}` で呼び出した結果の `nextToken` を保存している$/, async function (this: AssertWorld) {
  const call = await callTool(sessionOf(this), 'aws_sqs_list_queues', { max_items: PAGE_SIZE })
  const { nextToken } = structuredOf(call)
  assert.equal(typeof nextToken, 'string', '1 回目の結果に nextToken がありません')
})

When('利用者のエージェントが、その値を `starting_token` に、`1000` を `max_items` に指定して `aws_sqs_list_queues` を呼び出す', async function (this: AssertWorld, block: string) {
  const session = sessionOf(this)
  const { nextToken } = structuredOf(lastCallOf(session))
  await callLines(session, block.replace(NEXT_TOKEN_PLACEHOLDER, () => String(nextToken)))
})

/**
結果の URL を、Given で用意したキューの start 番目から count 件と比べる
*/
function assertManyQueueUrls(world: AssertWorld, start: number, count: number): void {
  const expected = (manyQueueUrls.get(world) ?? []).slice(start, start + count)
  assert.equal(expected.length, count)
  const structured = structuredOf(lastCallOf(sessionOf(world)))
  assert.deepEqual(structured['QueueUrls'], expected)
}

Then(/^結果の structuredContent の `QueueUrls` が、(?:先頭の )?([\d,]+) 件のキューの URL になる$/, function (this: AssertWorld, count: string) {
  assertManyQueueUrls(this, 0, countOf(count))
})

Then(/^結果の structuredContent の `QueueUrls` が、残りの (\d+) 件のキューの URL になる$/, function (this: AssertWorld, count: string) {
  assertManyQueueUrls(this, PAGE_SIZE, Number(count))
})

Then(/^結果の structuredContent の `QueueUrls` が、名前が `[\w-]+` で始まる ([\d,]+) 件のキューの URL になる$/, function (this: AssertWorld, count: string) {
  assertManyQueueUrls(this, 0, countOf(count))
  assertPrefixReceived(this)
})

Then('結果の structuredContent の `output` が、キューの URL の一覧の先頭の 256 KiB になる', function (this: AssertWorld) {
  const { stdout } = queueUrlsOutput(manyQueueUrls.get(this) ?? [])
  const structured = structuredOf(lastCallOf(sessionOf(this)))
  assert.equal(structured['output'], stdout.slice(0, LIMIT_BYTES))
})

interface RegionalQueues {
  readonly endpoint: string
  readonly urls: ReadonlyMap<string, string>
}

const regionalQueues = new WeakMap<AssertWorld, RegionalQueues>()

function regionalQueuesOf(world: AssertWorld): RegionalQueues {
  const found = regionalQueues.get(world)
  if (found === undefined) throw new Error('Given でリージョンごとのキューを用意していません')
  return found
}

Given(/^SQS に、リージョン `([\w-]+)` のキュー `([\w-]+)` と、リージョン `([\w-]+)` のキュー `([\w-]+)` がある$/, async function (this: AssertWorld, first: string, firstName: string, second: string, secondName: string) {
  const byRegion = new Map([[first, queueUrl(first, firstName)], [second, queueUrl(second, secondName)]])
  const endpoint = await startSqsServer(sessionOf(this), (region) => {
    const url = byRegion.get(region)
    return url === undefined ? [] : [url]
  })
  regionalQueues.set(this, { endpoint, urls: new Map([[firstName, queueUrl(first, firstName)], [secondName, queueUrl(second, secondName)]]) })
})

Given(/^プロファイル `([\w-]+)` の設定のリージョンが、`([\w-]+)` になっている$/, function (this: AssertWorld, profile: string, region: string) {
  writeMockProfile(sessionOf(this), profile, { region, endpoint: regionalQueuesOf(this).endpoint })
})

Then(/^結果の `QueueUrls` が、`([\w-]+)` の URL だけになる$/, function (this: AssertWorld, name: string) {
  const structured = structuredOf(lastCallOf(sessionOf(this)))
  assert.deepEqual(structured['QueueUrls'], [regionalQueuesOf(this).urls.get(name)])
})
