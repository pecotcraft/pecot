/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { awscliCalls, installFakeOutput, lastCallOf, sessionOf, structuredOf } from './session.js'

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
}

const listings = new WeakMap<AssertWorld, Listing>()

function installListing(world: AssertWorld, listing: Listing): void {
  listings.set(world, listing)
  installFakeOutput(sessionOf(world), { stdout: listing.rows.map(row => `${row}\n`).join('') })
}

function linesOf(world: AssertWorld): readonly string[] {
  const lines = structuredOf(lastCallOf(sessionOf(world)))['lines']
  assert.ok(Array.isArray(lines), '結果の structuredContent に lines の配列がありません')
  return lines.map(String)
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

Then(/^結果の structuredContent の `lines` が (\d+) 要素になる$/, function (this: AssertWorld, count: string) {
  const listing = listings.get(this)
  if (listing === undefined) throw new Error('Given で S3 の一覧を用意していません')
  assert.equal(listing.rows.length, Number(count))
  // テストダブルは引数を判定しないので、結果の行と一緒に、awscli が受け取った引数も比べる
  assert.deepEqual(
    { lines: linesOf(this), calls: awscliCalls(sessionOf(this)).filter(arguments_ => arguments_[0] === 's3') },
    { lines: listing.rows, calls: [['s3', 'ls', ...(listing.uri === undefined ? [] : [listing.uri]), '--no-cli-pager']] },
  )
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
