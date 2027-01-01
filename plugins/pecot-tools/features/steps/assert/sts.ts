/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスはテストダブルの fixture */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { TOOL_TIMEOUT_MS } from '../../../cli/src/mcp/tools/_shared.js'
import { compareStrings } from '../../../cli/tests/_helpers/compare-strings.js'
import { FAKE_AWS_FIXTURE_DIR } from '../../../cli/tests/_helpers/fake-aws.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { callForEachFailure, callInOrder, callTool, clientOf, installFakeAws, installFakeOutput, lastCallOf, operationCalls, sessionOf, startCall, structuredOf, textsOf, type Session } from './session.js'
import { assertSucceeded, structuredValue } from './structured-content.js'

const TOOL = 'aws_sts_get_caller_identity'
const USER_ID = 'AIDAEXAMPLEUSERID'
const REGION = 'ap-northeast-1'
const TOOL_TIMEOUT_SECONDS = 120
// 製品の 120 秒の代わりに使う制限時間
const SHORT_TIMEOUT_MS = 1000

/**
アカウントの確認の結果から、アカウントの ID を取得する
*/
export async function lookUpAccount(session: Session): Promise<string> {
  const call = await callTool(session, TOOL, {})
  const { Account: account } = structuredOf(call)
  if (typeof account !== 'string') throw new TypeError(`アカウントの ID を取得できません: ${JSON.stringify(call.result)}`)
  return account
}

function fixtureIdentity(): unknown {
  return JSON.parse(readFileSync(path.join(FAKE_AWS_FIXTURE_DIR, 'sts-get-caller-identity.stdout'), 'utf8'))
}

function userArn(account: number, user: string): string {
  return `arn:aws:iam::${String(account)}:user/${user}`
}

async function lookUpUntilTimeout(session: Session): Promise<void> {
  assert.equal(TOOL_TIMEOUT_MS, TOOL_TIMEOUT_SECONDS * 1000)
  session.timeoutMs = SHORT_TIMEOUT_MS
  session.world.log(`制限時間を ${String(TOOL_TIMEOUT_MS)} ミリ秒から ${String(SHORT_TIMEOUT_MS)} ミリ秒に短縮して呼び出します`)
  await callTool(session, TOOL, {})
}

Given(/^既定のプロファイルに、アカウント (\d+) の IAM ユーザー ([\w-]+) の認証情報がある$/, function (this: AssertWorld, account: number, user: string) {
  // fixture を固定せず、awscli が受け取ったサブコマンドの名前の fixture を出力させる
  installFakeAws(sessionOf(this))
  assert.deepEqual(fixtureIdentity(), { UserId: USER_ID, Account: String(account), Arn: userArn(account, user) })
})

Given(/^既定のプロファイルに、アカウント (\d+) の認証情報がある$/, function (this: AssertWorld, account: number) {
  installFakeAws(sessionOf(this))
  const identity = fixtureIdentity()
  assert.ok(isRecord(identity))
  assert.equal(identity['Account'], String(account))
})

Given('AWS が、アカウントの情報を返す', function (this: AssertWorld) {
  installFakeAws(sessionOf(this))
})

Given(/^AWS が返すアカウントの情報に、定義されていない項目 (\w+) がある$/, function (this: AssertWorld, key: string) {
  installFakeOutput(sessionOf(this), {
    stdout: JSON.stringify({ UserId: 'AIDAEXAMPLE', Account: '123456789012', Arn: 'arn:aws:iam::123456789012:user/dev', [key]: 'x' }),
  })
})

Given('エージェントのアカウントの確認が、AWS の応答を待っている', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await startCall(session, TOOL, arguments_ => arguments_[0] === 'sts')
  const client = await clientOf(session)
  assert.equal(client.getNegotiatedProtocolVersion(), session.protocolVersion ?? '2025-11-25')
})

Given('同じ接続で、タイムアウトが発生している', async function (this: AssertWorld) {
  const session = sessionOf(this)
  installFakeAws(session, { hang: true })
  await lookUpUntilTimeout(session)
  assert.equal(structuredOf(lastCallOf(session))['kind'], 'timeout')
})

When('エージェントが、アカウントを確認する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), TOOL, {})
})

When(/^エージェントが、リージョン ([\w-]+) を指定して、アカウントを確認する$/, async function (this: AssertWorld, region: string) {
  await callTool(sessionOf(this), TOOL, { region })
})

When(/^エージェントが、プロファイル ([\w-]+) のアカウントを確認する$/, async function (this: AssertWorld, profile: string) {
  await callTool(sessionOf(this), TOOL, { profile })
})

When(/^エージェントが、空白を含むプロファイルとリージョン (\w+) を、1 つずつ指定して、アカウントを確認する$/, async function (this: AssertWorld, region: string) {
  await callInOrder(sessionOf(this), TOOL, [{ profile: 'dev account' }, { region }])
})

When('エージェントが、定義されていない項目を追加して、アカウントを確認する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), TOOL, { region: REGION, unexpected_key: 'x' })
})

When('エージェントが、形式ごとに、アカウントを確認する', async function (this: AssertWorld) {
  await callForEachFailure(sessionOf(this), TOOL, {})
})

When('エージェントが、アカウントを確認し、制限時間が過ぎる', async function (this: AssertWorld) {
  await lookUpUntilTimeout(sessionOf(this))
})

When('エージェントが、アカウントを確認し、{int} 秒が過ぎる', async function (this: AssertWorld, seconds: number) {
  assert.equal(seconds, TOOL_TIMEOUT_SECONDS)
  await lookUpUntilTimeout(sessionOf(this))
})

Then(/^アカウント (\d+) の情報が返る$/, function (this: AssertWorld, account: number) {
  const call = lastCallOf(sessionOf(this))
  assertSucceeded(call)
  assert.equal(structuredOf(call)['Account'], String(account))
  assert.ok(!('ok' in structuredOf(call)))
})

Then(/^アカウントが、(\d+) になる$/, function (this: AssertWorld, account: number) {
  assert.equal(structuredValue(this, 'Account'), String(account))
})

Then('ユーザー ID が、IAM ユーザー dev の ID になる', function (this: AssertWorld) {
  assert.equal(structuredValue(this, 'UserId'), USER_ID)
})

Then(/^ARN が、IAM ユーザー ([\w-]+) の ARN になる$/, function (this: AssertWorld, user: string) {
  assert.equal(structuredValue(this, 'Arn'), userArn(123_456_789_012, user))
})

Then('AWS への要求に、定義されていない項目が含まれない', function (this: AssertWorld) {
  const calls = operationCalls(sessionOf(this))
  assert.equal(calls.length, 1)
  assert.deepEqual(calls.flat().filter(argument => argument.includes('unexpected') || argument === 'x'), [])
})

Then('`content` に、`structuredContent` と同じ内容のテキストがある', function (this: AssertWorld) {
  const call = lastCallOf(sessionOf(this))
  const [, text = ''] = textsOf(call)
  assert.deepEqual(JSON.parse(text), structuredOf(call))
})

Then('定義されている項目だけが返る', function (this: AssertWorld) {
  const call = lastCallOf(sessionOf(this))
  assertSucceeded(call)
  assert.deepEqual(Object.keys(structuredOf(call)).toSorted(compareStrings), ['Account', 'Arn', 'UserId', 'warnings'])
})

Then(/^項目 (\w+) を除いたことが通知される$/, function (this: AssertWorld, key: string) {
  assert.deepEqual(structuredValue(this, 'warnings'), [`Dropped undeclared top-level keys: ${key}`])
})
