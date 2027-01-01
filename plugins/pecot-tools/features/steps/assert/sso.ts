/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の実行のディレクトリ（リポの外）の中 */
import assert from 'node:assert/strict'
import { appendFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { SSO_PROMPT_TIMEOUT_MS } from '../../../cli/src/infra/sso/login-registry.js'
import { isTerminated } from '../../../cli/tests/_helpers/process.js'
import { writeSsoProfile } from './aws-profiles.js'
import { assertAwscliTerminated, awscliCalls, callsOf, callTool, installFakeAws, installFakeOutput, lastCallOf, recordAwscliProcess, scenarioDirectory, sessionOf, startCall, structuredOf, type Session } from './session.js'
import { assertSucceeded } from './structured-content.js'

const VERIFICATION_URL = 'https://example.awsapps.com/start/#/device'
const COMPLETE_URL = `${VERIFICATION_URL}?user_code=ABCD-EFGH`
const FIRST_CODE = 'ABCD-EFGH'
const LOGIN_TOOL = 'aws_sso_login'
const STATUS_TOOL = 'aws_sso_login_status'
const PROMPT_TIMEOUT_SECONDS = 15
const FIXTURE = 'pending-login'
// 15 秒の代わりに使う制限時間
const SHORT_PROMPT_TIMEOUT_MS = 1000
// awscli が URL とコードを出力するまでの時間。15 秒の制限時間より短くする
const PROMPT_DELAY_SECONDS = 1
const PROMPT_WAIT_MS = 5000
const POLL_INTERVAL_MS = 50

function promptOutput(code: string): string {
  return `Browser will not be automatically opened.\nPlease visit the following URL:\n\n${VERIFICATION_URL}\n\nThen enter the code:\n\n${code}\n`
}

function fixturePath(session: Session, name: string): string {
  return path.join(scenarioDirectory(session, 'fixtures'), name)
}

/**
承認の URL を待つ制限時間を短縮する
*/
function shortenPromptTimeout(world: AssertWorld): void {
  assert.equal(SSO_PROMPT_TIMEOUT_MS, PROMPT_TIMEOUT_SECONDS * 1000)
  sessionOf(world).promptTimeoutMs = SHORT_PROMPT_TIMEOUT_MS
  world.log(`制限時間を ${String(PROMPT_TIMEOUT_SECONDS)} 秒から ${String(SHORT_PROMPT_TIMEOUT_MS)} ミリ秒に短縮して呼び出します`)
}

/**
承認の URL とコードを出力せず、終了もしない awscli のテストダブルにする
*/
function installLoginWithoutUrl(session: Session): void {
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

Given(/^IAM Identity Center が、承認の URL とコード ([\w-]+) を発行し、利用者の承認を待つ$/, function (this: AssertWorld, code: string) {
  installPendingLogin(sessionOf(this), [promptOutput(code)])
})

Given('IAM Identity Center が、コードを入力せずに承認できる URL も発行する', function (this: AssertWorld) {
  appendFileSync(
    fixturePath(sessionOf(this), `${FIXTURE}.1.stdout`),
    `\nAlternatively, you may visit the following URL which will autofill the code upon loading:\n${COMPLETE_URL}\n`,
  )
})

async function startPendingLogin(session: Session, profile: string, code: string): Promise<void> {
  // 2 回目の起動は異なるコードを出力するので、認証を重複して開始すると結果が変わる
  installPendingLogin(session, [promptOutput(code), promptOutput('JKLM-NPQR')])
  const call = await callTool(session, LOGIN_TOOL, { profile })
  assert.equal(structuredOf(call)['state'], 'pending')
  assert.equal(structuredOf(call)['userCode'], code)
}

Given(/^プロファイル ([\w-]+) のログインが、利用者の承認を待っている$/, async function (this: AssertWorld, profile: string) {
  await startPendingLogin(sessionOf(this), profile, FIRST_CODE)
})

Given(/^プロファイル ([\w-]+) のログインが、コード ([\w-]+) の承認を待っている$/, async function (this: AssertWorld, profile: string, code: string) {
  await startPendingLogin(sessionOf(this), profile, code)
})

Given(/^プロファイル ([\w-]+) に、IAM Identity Center の設定がある$/, function (this: AssertWorld, profile: string) {
  writeSsoProfile(sessionOf(this), profile)
})

Given('エージェントの開始したログインが、利用者の承認を待っている', async function (this: AssertWorld) {
  const session = sessionOf(this)
  installFakeAws(session, { hang: true })
  const call = await callTool(session, LOGIN_TOOL, {})
  assert.equal(structuredOf(call)['state'], 'pending')
  await recordAwscliProcess(session, isLoginCall)
})

Given('同じ接続で、ログインの開始が、認証情報の不足で失敗している', async function (this: AssertWorld) {
  const session = sessionOf(this)
  installFakeAws(session, { fixture: 'sso-login.no-config' })
  const call = await callTool(session, LOGIN_TOOL, {})
  assert.equal(structuredOf(call)['kind'], 'auth-missing')
})

Given('IAM Identity Center が、承認の URL とコードを発行できる状態に戻っている', function (this: AssertWorld) {
  installFakeAws(sessionOf(this), { hang: true })
})

Given('利用者の環境から、IAM Identity Center に接続できない', function (this: AssertWorld) {
  installFakeOutput(sessionOf(this), {
    stderr: '\naws: [ERROR]: Could not connect to the endpoint URL: "https://oidc.ap-northeast-9.amazonaws.com/client/register"\n',
    exitCode: 255,
  })
})

Given(/^プロファイル [\w-]+ に、SSO の設定が無い$/, function (this: AssertWorld) {
  installFakeAws(sessionOf(this), { fixture: 'sso-login.no-config' })
})

// 以前の承認が有効なら、awscli は URL とコードを出力せずに終了コード 0 で終了する
Given(/^プロファイル [\w-]+ の以前のログインの承認が、まだ有効になっている$/, function (this: AssertWorld) {
  installFakeAws(sessionOf(this), { fixture: 'sso-login.cached' })
})

Then('コードを入力せずに承認できる URL が返る', function (this: AssertWorld) {
  assert.equal(lastStructured(this)['verificationUrlComplete'], COMPLETE_URL)
})

Then('最初のログインと同じ承認の URL とコードが返る', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  assert.equal(calls.length, 2)
  const [first, second] = calls.map((call) => {
    const { verificationUrl, userCode } = structuredOf(call)
    return { verificationUrl, userCode }
  })
  assert.deepEqual(second, first)
})

Then('新しいログインは開始されない', function (this: AssertWorld) {
  const logins = awscliCalls(sessionOf(this)).filter(arguments_ => isLoginCall(arguments_))
  assert.equal(logins.length, 1)
})

Then('ログインは開始されない', function (this: AssertWorld) {
  assert.deepEqual(awscliCalls(sessionOf(this)), [['--version']])
})

Then('承認の URL とコードは返らない', function (this: AssertWorld) {
  const structured = lastStructured(this)
  assert.ok(!('verificationUrl' in structured))
  assert.ok(!('userCode' in structured))
})

Given('IAM Identity Center が、承認の URL を発行しない', function (this: AssertWorld) {
  installLoginWithoutUrl(sessionOf(this))
})

Given('エージェントの開始したログインが、承認の URL とコードの発行を待っている', async function (this: AssertWorld) {
  const session = sessionOf(this)
  installPendingLogin(session, [promptOutput(FIRST_CODE)], PROMPT_DELAY_SECONDS)
  await startCall(session, LOGIN_TOOL, isLoginCall)
})

When(/^エージェントが、プロファイル ([\w-]+) のログインを(?:もう一度)?開始する$/, async function (this: AssertWorld, profile: string) {
  await callTool(sessionOf(this), LOGIN_TOOL, { profile })
})

When('エージェントが、ログインを開始する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), LOGIN_TOOL, {})
})

When(/^エージェントが、プロファイル ([\w-]+) のログインを開始し、制限時間が過ぎる$/, async function (this: AssertWorld, profile: string) {
  shortenPromptTimeout(this)
  await callTool(sessionOf(this), LOGIN_TOOL, { profile })
})

When('エージェントが、ログインを開始し、制限時間が過ぎる', async function (this: AssertWorld) {
  shortenPromptTimeout(this)
  await callTool(sessionOf(this), LOGIN_TOOL, {})
})

When('エージェントが、承認の URL とコードの発行の後に、ログインの状態を確認する', async function (this: AssertWorld) {
  const session = sessionOf(this)
  const deadline = performance.now() + PROMPT_WAIT_MS
  for (;;) {
    await callTool(session, STATUS_TOOL, {})
    const { state, userCode } = lastStructured(this)
    if (state !== 'pending' || userCode !== undefined || performance.now() > deadline) return
    await sleep(POLL_INTERVAL_MS)
  }
})

Then('開始したログインが終了する', async function (this: AssertWorld) {
  const session = sessionOf(this)
  assert.ok(awscliCalls(session).some(arguments_ => isLoginCall(arguments_)), '`aws sso login` が起動していません')
  await assertAwscliTerminated(session)
})

/**
tool をプロファイルに指定した最後の呼び出しが、コードの承認待ちを返したことを確かめる
*/
function assertPending(world: AssertWorld, tool: string, profile: string, code: string): void {
  const call = callsOf(sessionOf(world)).findLast(({ name, arguments: input }) => name === tool && input['profile'] === profile)
  assert.ok(call !== undefined, `${tool} を ${profile} で呼び出していません`)
  const { state, userCode } = structuredOf(call)
  assert.deepEqual({ state, userCode }, { state: 'pending', userCode: code })
}

Then(/^プロファイル ([\w-]+) の開始したログインが、[\w-]+ と異なるコード ([\w-]+) の承認待ちになる$/, function (this: AssertWorld, profile: string, code: string) {
  assertPending(this, LOGIN_TOOL, profile, code)
})

Then(/^プロファイル ([\w-]+) の確認したログインが、コード ([\w-]+) の承認待ちになる$/, function (this: AssertWorld, profile: string, code: string) {
  assertPending(this, STATUS_TOOL, profile, code)
})

Then('ログインが、利用者の承認待ちになる', function (this: AssertWorld) {
  assert.equal(lastStructured(this)['state'], 'pending')
})

Then('承認の URL が返る', function (this: AssertWorld) {
  const session = sessionOf(this)
  const url = String(lastStructured(this)['verificationUrl'])
  // 実物の IAM Identity Center が発行する URL は、実行のたびに変わる
  if (session.level === '@system-integration') assert.ok(url.startsWith('https://'), url)
  else assert.equal(url, VERIFICATION_URL)
})

Then(/^コード ([\w-]+) が返る$/, function (this: AssertWorld, code: string) {
  assert.equal(lastStructured(this)['userCode'], code)
})

Then('ログインの状態を確認しても、利用者の承認待ちになっている', async function (this: AssertWorld) {
  const session = sessionOf(this)
  const call = await callTool(session, STATUS_TOOL, { profile: lastCallOf(session).arguments['profile'] })
  assertSucceeded(call)
  assert.equal(structuredOf(call)['state'], 'pending')
})

Then('開始したログインは終了していない', function (this: AssertWorld) {
  const { awscliPid } = sessionOf(this)
  assert.ok(awscliPid !== undefined && !isTerminated(awscliPid), `aws sso login のプロセスが終了しています: ${String(awscliPid)}`)
})
