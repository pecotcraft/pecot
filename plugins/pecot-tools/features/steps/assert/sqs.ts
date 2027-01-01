/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { LIMIT_BYTES } from './limits.js'
import { awscliCalls, callTool, installFakeOutput, lastCallOf, sessionOf, structuredOf } from './session.js'
import { startSqsServer, writeMockProfile } from './sqs-server.js'
import { structuredValue } from './structured-content.js'

const ATTRIBUTES_TOOL = 'aws_sqs_get_queue_attributes'
const LIST_TOOL = 'aws_sqs_list_queues'
const DEFAULT_REGION = 'ap-northeast-1'
const PREFIX_OPTION = '--queue-name-prefix'
const MESSAGE_COUNT = 'ApproximateNumberOfMessages'

interface Queue {
  readonly url: string
  readonly attributes: Readonly<Record<string, string>>
}

function queueUrl(region: string, name: string): string {
  return `https://sqs.${region}.amazonaws.com/123456789012/${name}`
}

const queues = new WeakMap<AssertWorld, Queue>()

function installQueue(world: AssertWorld, name: string, attributes: Readonly<Record<string, string>>): void {
  queues.set(world, { url: queueUrl(DEFAULT_REGION, name), attributes })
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

Given(/^SQS のキュー ([\w-]+) に、処理を待つメッセージが (\d+) 件ある$/, function (this: AssertWorld, name: string, count: number) {
  // SQS は属性の値を文字列で返す
  installQueue(this, name, { [MESSAGE_COUNT]: String(count) })
})

Given(/^SQS に、処理を待つメッセージが (\d+) 件で、可視性タイムアウトが (\d+) 秒のキュー ([\w-]+) がある$/, function (this: AssertWorld, count: number, seconds: number, name: string) {
  installQueue(this, name, { [MESSAGE_COUNT]: String(count), VisibilityTimeout: String(seconds) })
})

When(/^エージェントが、キュー ([\w-]+) の処理を待つメッセージの件数だけを取得する$/, async function (this: AssertWorld, name: string) {
  await callTool(sessionOf(this), ATTRIBUTES_TOOL, { queue_url: queueUrl(DEFAULT_REGION, name), attribute_names: [MESSAGE_COUNT] })
})

When(/^エージェントが、属性を指定せずに、キュー ([\w-]+) の属性を取得する$/, async function (this: AssertWorld, name: string) {
  await callTool(sessionOf(this), ATTRIBUTES_TOOL, { queue_url: queueUrl(DEFAULT_REGION, name) })
})

When(/^エージェントが、暗号化されない通信の URL で、キュー ([\w-]+) の属性を取得する$/, async function (this: AssertWorld, name: string) {
  await callTool(sessionOf(this), ATTRIBUTES_TOOL, { queue_url: queueUrl(DEFAULT_REGION, name).replace('https:', 'http:') })
})

Then('処理を待つメッセージの件数だけが返る', function (this: AssertWorld) {
  assert.deepEqual(Object.keys(queueOf(this).attributes), [MESSAGE_COUNT])
  assertAttributes(this, MESSAGE_COUNT)
})

Then(/^処理を待つメッセージが、(\d+) 件になる$/, function (this: AssertWorld, count: number) {
  assert.equal(structuredValue(this, `Attributes.${MESSAGE_COUNT}`), String(count))
})

Then('メッセージの件数と可視性タイムアウトの、2 つの属性がすべて返る', function (this: AssertWorld) {
  assertAttributes(this, 'All')
})

function queueUrlsOf(names: string): readonly string[] {
  return names.split(/・| と /).map(name => queueUrl(DEFAULT_REGION, name))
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

Given('SQS に、キュー orders-events・orders-events-dlq・payments-events がある', function (this: AssertWorld) {
  // SQS が、検索の条件に一致するキューだけを返した出力にする
  installQueues(this, 'orders-events・orders-events-dlq')
})

Given(/^SQS に、名前が [\w-]+ で始まるキューが無い$/, function (this: AssertWorld) {
  // awscli は、SQS の空の応答に対して何も出力せずに終了コード 0 で終了する
  installFakeOutput(sessionOf(this), {})
})

When('エージェントが、キューの一覧を取得する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), LIST_TOOL, {})
})

When(/^エージェントが、名前が ([\w-]+) で始まるキューを検索する$/, async function (this: AssertWorld, prefix: string) {
  await callTool(sessionOf(this), LIST_TOOL, { queue_name_prefix: prefix })
})

When(/^エージェントが、プロファイル ([\w-]+) で、リージョン ([\w-]+) のキューの一覧を取得する$/, async function (this: AssertWorld, profile: string, region: string) {
  await callTool(sessionOf(this), LIST_TOOL, { profile, region })
})

Then(/^キュー ([\w-]+ と [\w-]+) の URL の 2 件が返る$/, function (this: AssertWorld, names: string) {
  assert.deepEqual(structuredValue(this, 'QueueUrls'), queueUrlsOf(names))
  assertPrefixReceived(this)
})

Then('キューの URL が 1 件も返らない', function (this: AssertWorld) {
  const structured = structuredOf(lastCallOf(sessionOf(this)))
  assert.deepEqual(structured, { lines: [] })
  assertPrefixReceived(this)
})

/**
SQS の ListQueues が、1 回の応答で返すキューの上限
*/
const PAGE_SIZE = 1000

/**
Given で用意したキューの URL の全件
*/
const manyQueueUrls = new WeakMap<AssertWorld, readonly string[]>()

function countOf(text: string): number {
  return Number(text.replaceAll(',', ''))
}

function numberedQueueUrls(prefix: string, count: number): readonly string[] {
  return Array.from({ length: count }, (_, index) =>
    queueUrl(DEFAULT_REGION, `${prefix}${String(index + 1).padStart(4, '0')}`))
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

Given(/^SQS に、名前が ([\w-]+) で始まるキュー ([\d,]+) 件と、キュー [\w-]+ がある$/, function (this: AssertWorld, prefix: string, count: string) {
  const urls = numberedQueueUrls(prefix, countOf(count))
  manyQueueUrls.set(this, urls)
  installPagedOutput(this, urls)
})

/**
先頭の 1,000 件のキューを取得する
*/
async function listFirstPage(world: AssertWorld): Promise<void> {
  await callTool(sessionOf(world), LIST_TOOL, { max_items: PAGE_SIZE })
}

Given('エージェントが、先頭の 1,000 件のキューを取得している', async function (this: AssertWorld) {
  await listFirstPage(this)
  assert.equal(typeof structuredValue(this, 'nextToken'), 'string', '1 回目の結果に nextToken がありません')
})

When('エージェントが、先頭の 1,000 件のキューを取得する', async function (this: AssertWorld) {
  await listFirstPage(this)
})

When('エージェントが、続きのキューを取得する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), LIST_TOOL, { max_items: PAGE_SIZE, starting_token: String(structuredValue(this, 'nextToken')) })
})

/**
結果の URL を、Given で用意したキューの start 番目から count 件と比べる
*/
function assertManyQueueUrls(world: AssertWorld, start: number, count: number): void {
  const expected = (manyQueueUrls.get(world) ?? []).slice(start, start + count)
  assert.equal(expected.length, count)
  assert.deepEqual(structuredValue(world, 'QueueUrls'), expected)
}

Then(/^(?:先頭の )?([\d,]+) 件のキューの URL が返る$/, function (this: AssertWorld, count: string) {
  assertManyQueueUrls(this, 0, countOf(count))
})

Then('残りの {int} 件のキューの URL が返る', function (this: AssertWorld, count: number) {
  assertManyQueueUrls(this, PAGE_SIZE, count)
})

Then(/^名前が [\w-]+ で始まる ([\d,]+) 件のキューの URL が返る$/, function (this: AssertWorld, count: string) {
  assertManyQueueUrls(this, 0, countOf(count))
  assertPrefixReceived(this)
})

Then('キューの URL の一覧の先頭の 256 KiB だけが返る', function (this: AssertWorld) {
  const { stdout } = queueUrlsOutput(manyQueueUrls.get(this) ?? [])
  assert.equal(structuredValue(this, 'output'), stdout.slice(0, LIMIT_BYTES))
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

Given(/^SQS に、リージョン ([\w-]+) のキュー ([\w-]+) と、リージョン ([\w-]+) のキュー ([\w-]+) がある$/, async function (this: AssertWorld, first: string, firstName: string, second: string, secondName: string) {
  const byRegion = new Map([[first, queueUrl(first, firstName)], [second, queueUrl(second, secondName)]])
  const endpoint = await startSqsServer(sessionOf(this), (region) => {
    const url = byRegion.get(region)
    return url === undefined ? [] : [url]
  })
  regionalQueues.set(this, { endpoint, urls: new Map([[firstName, queueUrl(first, firstName)], [secondName, queueUrl(second, secondName)]]) })
})

Given(/^プロファイル ([\w-]+) のリージョンが、([\w-]+) になっている$/, function (this: AssertWorld, profile: string, region: string) {
  writeMockProfile(sessionOf(this), profile, { region, endpoint: regionalQueuesOf(this).endpoint })
})

Then(/^キュー ([\w-]+) の URL だけが返る$/, function (this: AssertWorld, name: string) {
  assert.deepEqual(structuredValue(this, 'QueueUrls'), [regionalQueuesOf(this).urls.get(name)])
})
