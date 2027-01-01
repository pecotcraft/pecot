/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは awscli のテストダブルの一時ディレクトリの中 */
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { SSO_LOGIN_TIMEOUT_MS } from '../../../cli/src/infra/sso/login-registry.js'
import { callsOf, callTool, fakeOf, installFakeAws, sessionOf, structuredOf, type Session } from './session.js'
import { structuredValue } from './structured-content.js'

const LOGIN_TOOL = 'aws_sso_login'
const STATUS_TOOL = 'aws_sso_login_status'

const LOGIN_TIMEOUT_MINUTES = 10
// 10 分の代わりに使う制限時間
const SHORT_LOGIN_TIMEOUT_MS = 1000
const STATE_TIMEOUT_MS = 5000
const POLL_INTERVAL_MS = 50

/**
承認を待つログインを開始する。awscli のテストダブルは、releasePath のファイルが作成されると、承認されたときの出力をして終了する
*/
async function startLogin(session: Session): Promise<void> {
  installFakeAws(session, { exitWhenFile: true })
  const call = await callTool(session, LOGIN_TOOL, {})
  assert.equal(structuredOf(call)['state'], 'pending')
}

async function waitForState(session: Session, expected: string): Promise<void> {
  const deadline = performance.now() + STATE_TIMEOUT_MS
  for (;;) {
    const { state } = structuredOf(await callTool(session, STATUS_TOOL, {}))
    if (state === expected) return
    if (performance.now() > deadline) throw new Error(`${String(STATE_TIMEOUT_MS)} ミリ秒待っても、state が ${expected} になりません: ${String(state)}`)
    await sleep(POLL_INTERVAL_MS)
  }
}

Given('エージェントの開始したログインを、利用者がまだ承認していない', async function (this: AssertWorld) {
  await startLogin(sessionOf(this))
})

Given('エージェントの開始したログインを、利用者が承認している', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await startLogin(session)
  writeFileSync(fakeOf(session).releasePath, '')
  await waitForState(session, 'completed')
})

Given('SSO の設定が無いプロファイル {word} のログインが、失敗している', async function (this: AssertWorld, profile: string) {
  const session = sessionOf(this)
  installFakeAws(session, { fixture: 'sso-login.no-config' })
  const call = await callTool(session, LOGIN_TOOL, { profile })
  assert.equal(structuredOf(call)['state'], 'failed')
})

Given('エージェントの開始したログインを、利用者が承認しないまま、制限時間が過ぎている', async function (this: AssertWorld) {
  assert.equal(SSO_LOGIN_TIMEOUT_MS, LOGIN_TIMEOUT_MINUTES * 60_000)
  const session = sessionOf(this)
  session.loginTimeoutMs = SHORT_LOGIN_TIMEOUT_MS
  this.log(`制限時間を ${String(LOGIN_TIMEOUT_MINUTES)} 分から ${String(SHORT_LOGIN_TIMEOUT_MS)} ミリ秒に短縮してログインを開始します`)
  await startLogin(session)
  await waitForState(session, 'timed-out')
})

Given('エージェントが、ログインをまだ開始していない', function (this: AssertWorld) {
  const session = sessionOf(this)
  installFakeAws(session)
  assert.throws(() => callsOf(session))
})

When('エージェントが、ログインの状態を確認する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), STATUS_TOOL, {})
})

When(/^エージェントが、プロファイル ([\w-]+) のログインの状態を確認する$/, async function (this: AssertWorld, profile: string) {
  await callTool(sessionOf(this), STATUS_TOOL, { profile })
})

Then('ログインが完了している', function (this: AssertWorld) {
  assert.equal(structuredValue(this, 'state'), 'completed')
})

Then('ログインが失敗している', function (this: AssertWorld) {
  assert.equal(structuredValue(this, 'state'), 'failed')
})

Then('ログインが時間切れになっている', function (this: AssertWorld) {
  assert.equal(structuredValue(this, 'state'), 'timed-out')
})

Then('失敗の原因として、SSO の設定の不足が返る', function (this: AssertWorld) {
  assert.ok(String(structuredValue(this, 'log')).includes('Missing the following required SSO configuration'))
})
