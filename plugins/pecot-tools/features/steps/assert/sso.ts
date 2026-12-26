/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の実行のディレクトリ（リポの外）の中 */
import assert from 'node:assert/strict'
import { appendFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { SSO_PROMPT_TIMEOUT_MS } from '../../../cli/src/infra/sso/login-registry.js'
import { readPidFile } from '../../../cli/tests/_helpers/fake-aws.js'
import { isTerminated } from '../../../cli/tests/_helpers/process.js'
import { assertAwscliTerminated, awscliCalls, callLines, callsOf, callTool, fakeOf, installFakeAws, lastCallOf, scenarioDirectory, sessionOf, startCall, structuredOf, type Session } from './session.js'

const VERIFICATION_URL = 'https://example.awsapps.com/start/#/device'
const FIXTURE = 'pending-login'
// 15 秒の代わりに使う制限時間
const SHORT_PROMPT_TIMEOUT_MS = 1000
// awscli が URL とコードを出力するまでの時間。15 秒の制限時間より短くする
const PROMPT_DELAY_SECONDS = 1
const PROMPT_WAIT_MS = 5000
const POLL_INTERVAL_MS = 50

function promptOutput(url: string, code: string): string {
  return `Browser will not be automatically opened.\nPlease visit the following URL:\n\n${url}\n\nThen enter the code:\n\n${code}\n`
}

function fixturePath(session: Session, name: string): string {
  return path.join(scenarioDirectory(session, 'fixtures'), name)
}

/**
承認の URL を待つ制限時間を短縮する。seconds は製品の既定値
*/
export function shortenPromptTimeout(world: AssertWorld, seconds: number): void {
  assert.equal(SSO_PROMPT_TIMEOUT_MS, seconds * 1000)
  sessionOf(world).promptTimeoutMs = SHORT_PROMPT_TIMEOUT_MS
  world.log(`制限時間を ${String(seconds)} 秒から ${String(SHORT_PROMPT_TIMEOUT_MS)} ミリ秒に短縮して呼び出します`)
}

/**
承認の URL とコードを出力せず、終了もしない awscli のテストダブルにする
*/
export function installLoginWithoutUrl(session: Session): void {
  installFakeAws(session, { fixture: 'sso-login.no-url', hang: true })
}

function isLoginCall(arguments_: readonly string[]): boolean {
  return arguments_[0] === 'sso' && arguments_[1] === 'login'
}

function lastStructured(world: AssertWorld): ReturnType<typeof structuredOf> {
  const call = lastCallOf(sessionOf(world))
  return structuredOf(call)
}

/**
起動の順に outputs を 1 つずつ出力し、承認を待ち続ける awscli のテストダブルにする
*/
function installPendingLogin(session: Session, outputs: readonly string[], sleepSeconds?: number): void {
  for (const [index, output] of outputs.entries()) {
    writeFileSync(fixturePath(session, `${FIXTURE}.${String(index + 1)}.stdout`), output)
  }
  installFakeAws(session, {
    fixture: FIXTURE,
    fixtureDir: scenarioDirectory(session, 'fixtures'),
    hang: true,
    ...(sleepSeconds !== undefined && { sleepSeconds }),
  })
}

Given(/^awscli が承認の URL `(\S+)` とコード `([\w-]+)` を出力し、利用者の承認を待つ$/, function (this: AssertWorld, url: string, code: string) {
  installPendingLogin(sessionOf(this), [promptOutput(url, code)])
})

Given(/^awscli がコードを含む承認の URL `(\S+)` も出力する$/, function (this: AssertWorld, url: string) {
  appendFileSync(
    fixturePath(sessionOf(this), `${FIXTURE}.1.stdout`),
    `\nAlternatively, you may visit the following URL which will autofill the code upon loading:\n${url}\n`,
  )
})

async function startPendingLogin(session: Session, profile: string, code: string): Promise<void> {
  // 2 回目の起動は異なるコードを出力するので、認証を重複して開始すると結果が変わる
  installPendingLogin(session, [promptOutput(VERIFICATION_URL, code), promptOutput(VERIFICATION_URL, 'JKLM-NPQR')])
  const call = await callTool(session, 'aws_sso_login', { profile })
  assert.equal(structuredOf(call)['state'], 'pending')
  assert.equal(structuredOf(call)['userCode'], code)
}

Given(/^プロファイル `([\w-]+)` の `aws_sso_login` が承認の URL とコードを返し、利用者の承認を待っている$/, async function (this: AssertWorld, profile: string) {
  await startPendingLogin(sessionOf(this), profile, 'ABCD-EFGH')
})

Given(/^プロファイル `([\w-]+)` の `aws_sso_login` が承認の URL とコード `([\w-]+)` を返し、利用者の承認を待っている$/, async function (this: AssertWorld, profile: string, code: string) {
  await startPendingLogin(sessionOf(this), profile, code)
})

Given('プロファイル `plain` に、SSO の設定が無い', function (this: AssertWorld) {
  installFakeAws(sessionOf(this), { fixture: 'sso-login.no-config' })
})

Given('awscli の `aws sso login` が、承認の URL とコードを出力せずに、終了コード 0 で終了する', function (this: AssertWorld) {
  installFakeAws(sessionOf(this), { fixture: 'sso-login.cached' })
})

Then(/^結果の `verificationUrlComplete` が `(\S+)` になる$/, function (this: AssertWorld, expected: string) {
  assert.equal(lastStructured(this)['verificationUrlComplete'], expected)
})

Then('結果の structuredContent の `verificationUrl` と `userCode` が、最初の呼び出しの結果と一致する', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  assert.equal(calls.length, 2)
  const [first, second] = calls.map((call) => {
    const { verificationUrl, userCode } = structuredOf(call)
    return { verificationUrl, userCode }
  })
  assert.deepEqual(second, first)
})

Then('`aws sso login` の起動は最初の呼び出しの 1 件だけになる', function (this: AssertWorld) {
  const logins = awscliCalls(sessionOf(this)).filter(arguments_ => isLoginCall(arguments_))
  assert.equal(logins.length, 1)
})

Then('結果の structuredContent に `verificationUrl` と `userCode` が無い', function (this: AssertWorld) {
  const structured = lastStructured(this)
  assert.ok(!('verificationUrl' in structured))
  assert.ok(!('userCode' in structured))
})

Given('awscli の `aws sso login` が、承認の URL とコードを出力せず、終了もしない', function (this: AssertWorld) {
  installLoginWithoutUrl(sessionOf(this))
})

Given('クライアントの `aws_sso_login` の呼び出しが、awscli が承認の URL とコードを出力するのを待っている', async function (this: AssertWorld) {
  const session = sessionOf(this)
  installPendingLogin(session, [promptOutput(VERIFICATION_URL, 'ABCD-EFGH')], PROMPT_DELAY_SECONDS)
  await startCall(session, 'aws_sso_login', isLoginCall)
})

When('利用者のエージェントが、MCP のクライアントから、次の入力でツールを呼び出し、{int} 秒が過ぎる', async function (this: AssertWorld, seconds: number, block: string) {
  shortenPromptTimeout(this, seconds)
  await callLines(sessionOf(this), block)
})

When('awscli が URL とコードを出力した後に、クライアントが、同じ接続で `aws_sso_login_status` を呼び出す', async function (this: AssertWorld, block: string) {
  const session = sessionOf(this)
  const deadline = performance.now() + PROMPT_WAIT_MS
  for (;;) {
    await callLines(session, block)
    const { state, userCode } = lastStructured(this)
    if (state !== 'pending' || userCode !== undefined || performance.now() > deadline) return
    await sleep(POLL_INTERVAL_MS)
  }
})

Then('結果の detail が、`aws_sso_login` をもう一度呼び出す案内を含む', function (this: AssertWorld) {
  assert.match(String(lastStructured(this)['detail']), /Call aws_sso_login again/)
})

Then('`aws sso login` のプロセスが終了する', async function (this: AssertWorld) {
  const session = sessionOf(this)
  assert.ok(awscliCalls(session).some(arguments_ => isLoginCall(arguments_)), '`aws sso login` が起動していません')
  session.awscliPid = readPidFile(fakeOf(session).pidFilePath)
  await assertAwscliTerminated(session)
})

Then(/^`([\w-]+)` の `(\w+)` の結果が、状態 pending と.*コード `([\w-]+)` を返す$/, function (this: AssertWorld, profile: string, tool: string, code: string) {
  const call = callsOf(sessionOf(this)).findLast(({ name, arguments: input }) => name === tool && input['profile'] === profile)
  assert.ok(call !== undefined, `${tool} を ${profile} で呼び出していません`)
  const { state, userCode } = structuredOf(call)
  assert.deepEqual({ state, userCode }, { state: 'pending', userCode: code })
})

Then('結果が、状態 pending と、その URL とコードを返す', function (this: AssertWorld) {
  const { state, verificationUrl, userCode } = lastStructured(this)
  assert.deepEqual({ state, verificationUrl, userCode }, { state: 'pending', verificationUrl: VERIFICATION_URL, userCode: 'ABCD-EFGH' })
})

Then('`aws sso login` のプロセスは終了していない', function (this: AssertWorld) {
  const { awscliPid } = sessionOf(this)
  assert.ok(awscliPid !== undefined && !isTerminated(awscliPid), `aws sso login のプロセスが終了しています: ${String(awscliPid)}`)
})
