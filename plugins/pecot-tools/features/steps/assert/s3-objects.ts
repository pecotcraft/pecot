/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { accountBucketUri } from './all-operations.js'
import { useAccountProfile } from './aws-profiles.js'
import { awscliCalls, callTool, installFakeOutput, lastCallOf, sessionOf, structuredOf } from './session.js'
import { lookUpAccount } from './sts.js'

const TOOL = 'aws_s3_ls'
const MODIFIED_AT = '2026-09-01 10:00:00'
/**
`s3 ls` が、オブジェクトの行の日時とサイズに使う桁数。プレフィックスの行は、この桁数に `PRE` を右寄せする
*/
const PREFIX_LABEL_WIDTH = 30

interface Listing {
  /**
  awscli が受け取るはずの S3 の URI
  */
  readonly uri: string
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
    { lines: listing.rows, calls: [['s3', 'ls', listing.uri, '--no-cli-pager']] },
  )
}

Given(/^S3 のバケット ([\w-]+) の (\S+) の直下に、オブジェクト (\S+) とプレフィックス (\S+) だけがある$/, function (this: AssertWorld, bucket: string, parent: string, object: string, prefix: string) {
  installListing(this, {
    uri: `s3://${bucket}/${parent}`,
    rows: [`${'PRE'.padStart(PREFIX_LABEL_WIDTH)} ${prefix}`, `${MODIFIED_AT} ${'1024'.padStart(10)} ${object}`],
  })
})

// awscli は、キーを指定して一致するものが無いとき、何も出力せずに終了コード 1 で終了する（awscli 2.39.4 で採取）
Given(/^S3 のバケット ([\w-]+) に、(\S+) で始まるオブジェクトが無い$/, function (this: AssertWorld, bucket: string, prefix: string) {
  installListing(this, { uri: `s3://${bucket}/${prefix}`, rows: [], exitCode: 1 })
})

Given('S3 に、エージェントが一覧を取得できるバケットがある', function (this: AssertWorld) {
  useAccountProfile(sessionOf(this))
})

// テスト用アカウントのバケットには Athena のクエリの結果だけがあり、キーはクエリの ID で始まる
Given(/^そのバケットに、(\S+) で始まるオブジェクトが無い$/, function (this: AssertWorld, key: string) {
  assert.doesNotMatch(key, /^[\da-f]{8}-/)
})

When('エージェントが、バケットの一覧を取得する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), TOOL, {})
})

When(/^エージェントが、プロファイル ([\w-]+) で、バケットの一覧を取得する$/, async function (this: AssertWorld, profile: string) {
  await callTool(sessionOf(this), TOOL, { profile })
})

When(/^エージェントが、プロファイル ([\w-]+) で、アカウント・ロググループ・バケット・インスタンスの情報を、1 つずつ取得する$/, async function (this: AssertWorld, profile: string) {
  for (const name of ['aws_sts_get_caller_identity', 'aws_logs_describe_log_groups', TOOL, 'aws_ec2_describe_instances']) {
    await callTool(sessionOf(this), name, { profile })
  }
})

When(/^エージェントが、バケット ([\w-]+) の (\S+) の一覧を取得する$/, async function (this: AssertWorld, bucket: string, prefix: string) {
  await callTool(sessionOf(this), TOOL, { s3_uri: `s3://${bucket}/${prefix}` })
})

When(/^エージェントが、そのバケットの (\S+) の一覧を取得する$/, async function (this: AssertWorld, key: string) {
  const session = sessionOf(this)
  await callTool(session, TOOL, { s3_uri: `${accountBucketUri(await lookUpAccount(session))}${key}` })
})

Then('一覧が、{int} 件になる', function (this: AssertWorld, count: number) {
  const listing = listings.get(this)
  if (listing === undefined) throw new Error('Given で S3 の一覧を用意していません')
  assert.equal(listing.rows.length, count)
  assertListing(this, listing)
})

Then('一覧が、空になる', function (this: AssertWorld) {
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

Then(/^一覧の 1 件に、(\S+) が含まれる$/, function (this: AssertWorld, name: string) {
  matchedLines.set(this, lineContaining(this, name))
})

Then(/^一覧の別の 1 件に、(\S+) が含まれる$/, function (this: AssertWorld, name: string) {
  assert.notEqual(lineContaining(this, name), matchedLines.get(this))
})
