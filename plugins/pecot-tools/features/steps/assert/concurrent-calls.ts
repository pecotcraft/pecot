/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは awscli のテストダブルの一時ディレクトリの中 */
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { REQUEST_TIMEOUT_MS, waitFor } from './server-process.js'
import { awscliCalls, callLines, callsOf, fakeOf, installFakeAws, resultOf, sessionOf, type Session } from './session.js'

// 上限を超える awscli が遅れて起動しても検出できるように、上限に達してから待つ時間
const SETTLE_MS = 1000

/**
同時に送った呼び出し。すべての結果が返ると完了する
*/
const pendingCalls = new WeakMap<AssertWorld, Promise<unknown>>()

function startedCount(session: Session): number {
  return awscliCalls(session).filter(arguments_ => arguments_[0] === 'sts').length
}

Given('awscli が、すぐには応答を返さない', function (this: AssertWorld) {
  installFakeAws(sessionOf(this), { exitWhenFile: true })
})

When('クライアントが、次の入力の呼び出しを、同時に {int} 件送る', function (this: AssertWorld, count: number, block: string) {
  const session = sessionOf(this)
  pendingCalls.set(this, Promise.all(Array.from({ length: count }, async () => callLines(session, block))))
})

Then('awscli が応答を返すまでの間、実行中の awscli は {int} 件だけになる', async function (this: AssertWorld, limit: number) {
  const session = sessionOf(this)
  await waitFor(`awscli が ${String(limit)} 件起動しません`, REQUEST_TIMEOUT_MS, () => startedCount(session) >= limit || undefined)
  await sleep(SETTLE_MS)
  assert.equal(startedCount(session), limit)
})

Then('awscli が応答を返すと、{int} 件すべての結果が返り、どの結果にも isError が無い', async function (this: AssertWorld, count: number) {
  const session = sessionOf(this)
  writeFileSync(fakeOf(session).releasePath, '')
  await pendingCalls.get(this)
  const calls = callsOf(session)
  assert.equal(calls.length, count)
  assert.deepEqual(calls.filter(call => resultOf(call).isError !== undefined), [])
})
