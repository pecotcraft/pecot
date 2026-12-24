/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { awscliCalls, callLines, callTool, installFakeOutput, lastCallOf, sessionOf, structuredOf } from './session.js'
import { fill } from './tools.js'

const MODIFIED_AT = '2026-09-01 10:00:00'
/**
`s3 ls` が、オブジェクトの行の日時とサイズに使う桁数。プレフィックスの行は、この桁数に `PRE` を右寄せする
*/
const PREFIX_LABEL_WIDTH = 30

interface Listing {
  /**
  awscli が受け取るはずの S3 の URI。バケットの一覧では undefined
  */
  readonly uri: string | undefined
  readonly rows: readonly string[]
  /**
  awscli の終了コード。省略すると 0
  */
  readonly exitCode?: number
}

const listings = new WeakMap<AssertWorld, Listing>()

function installListing(world: AssertWorld, listing: Listing): void {
  listings.set(world, listing)
  installFakeOutput(sessionOf(world), {
    stdout: listing.rows.map(row => `${row}\n`).join(''),
    ...(listing.exitCode !== undefined && { exitCode: listing.exitCode }),
  })
}

function linesOf(world: AssertWorld): readonly string[] {
  const lines = structuredOf(lastCallOf(sessionOf(world)))['lines']
  assert.ok(Array.isArray(lines), '結果の structuredContent に lines の配列がありません')
  return lines.map(String)
}

/**
テストダブルは引数を判定しないので、結果の行と一緒に、awscli が受け取った引数も比べる
*/
function assertListing(world: AssertWorld, listing: Listing): void {
  assert.deepEqual(
    { lines: linesOf(world), calls: awscliCalls(sessionOf(world)).filter(arguments_ => arguments_[0] === 's3') },
    { lines: listing.rows, calls: [['s3', 'ls', ...(listing.uri === undefined ? [] : [listing.uri]), '--no-cli-pager']] },
  )
}

Given(/^S3 の `(s3:\/\/[^`]+)` の直下に、オブジェクト `([^`]+)` とプレフィックス `([^`]+)` だけがある$/, function (this: AssertWorld, uri: string, object: string, prefix: string) {
  installListing(this, {
    uri,
    rows: [`${'PRE'.padStart(PREFIX_LABEL_WIDTH)} ${prefix}`, `${MODIFIED_AT} ${'1024'.padStart(10)} ${object}`],
  })
})

Given(/^AWS アカウントに、S3 のバケット `([^`]+)` と `([^`]+)` だけがある$/, function (this: AssertWorld, first: string, second: string) {
  installListing(this, { uri: undefined, rows: [first, second].map(bucket => `${MODIFIED_AT} ${bucket}`) })
})

// awscli は、キーを指定して一致するものが無いとき、何も出力せずに終了コード 1 で終了する（awscli 2.39.4 で採取）
Given(/^S3 のバケット `([^`]+)` に、キーが `([^`]+)` で始まるオブジェクトが無い$/, function (this: AssertWorld, bucket: string, prefix: string) {
  installListing(this, { uri: `s3://${bucket}/${prefix}`, rows: [], exitCode: 1 })
})

// テスト用アカウントのバケットには Athena のクエリの結果だけがあり、キーはクエリの ID で始まる
Given(/^テスト用アカウントのバケットに、キーが `([^`]+)` で始まるオブジェクトが無い$/, function (this: AssertWorld, key: string) {
  assert.doesNotMatch(key, /^[\da-f]{8}-/)
})

When('利用者のエージェントが、MCP のクライアントから、テスト用アカウントのバケットを指定した次の入力でツールを呼び出す', async function (this: AssertWorld, block: string) {
  const session = sessionOf(this)
  const identity = structuredOf(await callTool(session, 'aws_sts_get_caller_identity', { profile: 'pecot' }))
  const account = identity['Account']
  if (typeof account !== 'string') throw new TypeError(`アカウントの ID を読めません: ${JSON.stringify(identity)}`)
  await callLines(session, fill(block, { now: new Date(), account }))
})

Then(/^結果の structuredContent の `lines` が (\d+) 要素になる$/, function (this: AssertWorld, count: string) {
  const listing = listings.get(this)
  if (listing === undefined) throw new Error('Given で S3 の一覧を用意していません')
  assert.equal(listing.rows.length, Number(count))
  assertListing(this, listing)
})

Then('結果の structuredContent の `lines` が、空の配列になる', function (this: AssertWorld) {
  assert.deepEqual(linesOf(this), [])
  // AWS のバケットを使用する Scenario には、テストダブルの一覧が無い
  const listing = listings.get(this)
  if (listing !== undefined) assertListing(this, listing)
})

const matchedLines = new WeakMap<AssertWorld, string>()

/**
name を含む唯一の要素
*/
function lineContaining(world: AssertWorld, name: string): string {
  const [line, ...others] = linesOf(world).filter(candidate => candidate.includes(name))
  if (line === undefined || others.length > 0) throw new Error(`lines に、${name} を含む要素が 1 つだけありません`)
  return line
}

Then(/^`lines` の 1 つの要素が `([^`]+)` を含む$/, function (this: AssertWorld, name: string) {
  matchedLines.set(this, lineContaining(this, name))
})

Then(/^`lines` の別の要素が `([^`]+)` を含む$/, function (this: AssertWorld, name: string) {
  assert.notEqual(lineContaining(this, name), matchedLines.get(this))
})
