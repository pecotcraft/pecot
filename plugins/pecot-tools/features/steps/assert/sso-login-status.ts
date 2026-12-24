/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは awscli のテストダブルの一時ディレクトリの中 */
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { SSO_LOGIN_TIMEOUT_MS } from '../../../cli/src/infra/sso/login-registry.js'
import { callsOf, callTool, fakeOf, installFakeAws, lastCallOf, sessionOf, structuredOf, type Session } from './session.js'

// 10 分の代わりに使う制限時間
const SHORT_LOGIN_TIMEOUT_MS = 1000
const STATE_TIMEOUT_MS = 5000
const POLL_INTERVAL_MS = 50

/**
承認を待つログインを開始する。awscli のテストダブルは、releasePath のファイルが作成されると、承認されたときの出力をして終了する
*/
async function startLogin(session: Session): Promise<void> {
  installFakeAws(session, { exitWhenFile: true })
  const call = await callTool(session, 'aws_sso_login', {})
  assert.equal(structuredOf(call)['state'], 'pending')
}

async function waitForState(session: Session, expected: string): Promise<void> {
  const deadline = performance.now() + STATE_TIMEOUT_MS
  for (;;) {
    const { state } = structuredOf(await callTool(session, 'aws_sso_login_status', {}))
    if (state === expected) return
    if (performance.now() > deadline) throw new Error(`${String(STATE_TIMEOUT_MS)} ミリ秒待っても、state が ${expected} になりません: ${String(state)}`)
    await sleep(POLL_INTERVAL_MS)
  }
}

Given('利用者のエージェントが `aws_sso_login` でログインを開始し、利用者はそのログインをまだ承認していない', async function (this: AssertWorld) {
  await startLogin(sessionOf(this))
})

Given('利用者のエージェントが `aws_sso_login` でログインを開始し、利用者がそのログインを承認して、ログインが完了している', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await startLogin(session)
  writeFileSync(fakeOf(session).releasePath, '')
  await waitForState(session, 'completed')
})

Given('SSO の設定が無いプロファイル `{word}` で、`aws_sso_login` のログインが失敗している', async function (this: AssertWorld, profile: string) {
  const session = sessionOf(this)
  installFakeAws(session, { fixture: 'sso-login.no-config' })
  const call = await callTool(session, 'aws_sso_login', { profile })
  assert.equal(structuredOf(call)['state'], 'failed')
})

Given('`aws_sso_login` でログインを開始してから、利用者がそのログインを承認しないまま {int} 分が過ぎている', async function (this: AssertWorld, minutes: number) {
  assert.equal(SSO_LOGIN_TIMEOUT_MS, minutes * 60_000)
  const session = sessionOf(this)
  session.loginTimeoutMs = SHORT_LOGIN_TIMEOUT_MS
  this.log(`制限時間を ${String(minutes)} 分から ${String(SHORT_LOGIN_TIMEOUT_MS)} ミリ秒に短縮してログインを開始します`)
  await startLogin(session)
  await waitForState(session, 'timed-out')
})

Given('利用者のエージェントが、`aws_sso_login` をまだ呼び出していない', function (this: AssertWorld) {
  const session = sessionOf(this)
  installFakeAws(session)
  assert.throws(() => callsOf(session))
})

Then('結果の structuredContent の `detail` が、先に `aws_sso_login` を呼び出す案内を含む', function (this: AssertWorld) {
  const call = lastCallOf(sessionOf(this))
  assert.match(String(structuredOf(call)['detail']), /Call aws_sso_login first/)
})
