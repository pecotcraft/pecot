/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の実行のディレクトリ（リポの外）の中 */
import assert from 'node:assert/strict'
import { appendFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { awscliCalls, callsOf, callTool, installFakeAws, lastCallOf, scenarioDirectory, sessionOf, structuredOf, type Session } from './session.js'

const VERIFICATION_URL = 'https://example.awsapps.com/start/#/device'
const FIXTURE = 'pending-login'

function promptOutput(url: string, code: string): string {
  return `Browser will not be automatically opened.\nPlease visit the following URL:\n\n${url}\n\nThen enter the code:\n\n${code}\n`
}

function fixturePath(session: Session, name: string): string {
  return path.join(scenarioDirectory(session, 'fixtures'), name)
}

function lastStructured(world: AssertWorld): ReturnType<typeof structuredOf> {
  const call = lastCallOf(sessionOf(world))
  return structuredOf(call)
}

/**
起動の順に outputs を 1 つずつ出力し、承認を待ち続ける awscli のテストダブルにする
*/
function installPendingLogin(session: Session, outputs: readonly string[]): void {
  for (const [index, output] of outputs.entries()) {
    writeFileSync(fixturePath(session, `${FIXTURE}.${String(index + 1)}.stdout`), output)
  }
  installFakeAws(session, { fixture: FIXTURE, fixtureDir: scenarioDirectory(session, 'fixtures'), hang: true })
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

Given(/^プロファイル `([\w-]+)` の `aws_sso_login` が承認の URL とコードを返し、利用者の承認を待っている$/, async function (this: AssertWorld, profile: string) {
  const session = sessionOf(this)
  // 2 回目の起動は異なるコードを出力するので、認証を重複して開始すると結果が変わる
  installPendingLogin(session, [promptOutput(VERIFICATION_URL, 'ABCD-EFGH'), promptOutput(VERIFICATION_URL, 'JKLM-NPQR')])
  const call = await callTool(session, 'aws_sso_login', { profile })
  assert.equal(structuredOf(call)['state'], 'pending')
  assert.equal(structuredOf(call)['userCode'], 'ABCD-EFGH')
})

Given('プロファイル `plain` に、SSO の設定が無い', function (this: AssertWorld) {
  installFakeAws(sessionOf(this), { fixture: 'sso-login.no-config' })
})

Given('awscli の `aws sso login` が、承認の URL とコードを出力せずに、終了コード 0 で終了する', function (this: AssertWorld) {
  installFakeAws(sessionOf(this), { fixture: 'sso-login.cached' })
})

Then(/^結果の structuredContent の `verificationUrl` が `(\S+)` になる$/, function (this: AssertWorld, expected: string) {
  assert.equal(lastStructured(this)['verificationUrl'], expected)
})

Then(/^結果の `verificationUrlComplete` が `(\S+)` になる$/, function (this: AssertWorld, expected: string) {
  assert.equal(lastStructured(this)['verificationUrlComplete'], expected)
})

Then(/^結果の structuredContent の `userCode` が `(\w+-\w+)` になる$/, function (this: AssertWorld, expected: string) {
  assert.equal(lastStructured(this)['userCode'], expected)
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
  const logins = awscliCalls(sessionOf(this)).filter(arguments_ => arguments_[0] === 'sso' && arguments_[1] === 'login')
  assert.equal(logins.length, 1)
})

Then('結果の structuredContent の `detail` が `aws configure sso` を含む', function (this: AssertWorld) {
  const detail = String(lastStructured(this)['detail'])
  assert.ok(detail.includes('aws configure sso'), detail)
})

Then('結果の structuredContent に `verificationUrl` と `userCode` が無い', function (this: AssertWorld) {
  const structured = lastStructured(this)
  assert.ok(!('verificationUrl' in structured))
  assert.ok(!('userCode' in structured))
})
