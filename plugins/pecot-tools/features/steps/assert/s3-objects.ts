/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { awscliCalls, installFakeOutput, sessionOf } from './session.js'
import { structuredValue } from './structured-content.js'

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
  const lines = structuredValue(world, 'lines')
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

Then(/^`lines` の 1 つの要素が `([^`]+)` を含む$/, function (this: AssertWorld, name: string) {
  assert.equal(linesOf(this).filter(line => line.includes(name)).length, 1)
})

Then(/^`lines` の別の要素が `([^`]+)` を含む$/, function (this: AssertWorld, name: string) {
  // どの要素も名前を 1 つだけ含むので、一致する要素が 1 つなら、前の step の要素とは別になる
  assert.equal(linesOf(this).filter(line => line.includes(name)).length, 1)
})
