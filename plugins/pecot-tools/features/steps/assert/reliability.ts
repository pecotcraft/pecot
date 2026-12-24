/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { OUTPUT_LIMIT_BYTES } from '../../../cli/src/infra/awscli.js'
import { TOOL_TIMEOUT_MS } from '../../../cli/src/mcp/tools/_shared.js'
import { readPidFile } from '../../../cli/tests/_helpers/fake-aws.js'
import { REQUEST_TIMEOUT_MS } from './server-process.js'
import { assertAwscliTerminated, awscliCalls, callLines, callTool, clientOf, fakeOf, installFakeAws, installFakeOutput, lastCallOf, recordAwscliProcess, removeAws, resultOf, serverOf, sessionOf, structuredOf, textsOf, type Session } from './session.js'

// 120 秒の代わりに使う制限時間
const SHORT_TIMEOUT_MS = 1000
const SELF_EXIT_BUDGET_MS = 2000

/**
応答しない awscli を待つ呼び出しを始める
*/
async function startHangingCall(session: Session): Promise<void> {
  const client = await clientOf(session)
  const controller = new AbortController()
  const settled = (async () => {
    try {
      return await client.callTool(
        { name: 'aws_sts_get_caller_identity', arguments: {} },
        { signal: controller.signal, timeout: REQUEST_TIMEOUT_MS },
      )
    }
    catch (error: unknown) {
      return error
    }
  })()
  session.running = { controller, settled }
  await recordAwscliProcess(session, arguments_ => arguments_[0] === 'sts')
}

async function startPendingLogin(session: Session): Promise<void> {
  installFakeAws(session, { hang: true })
  const call = await callTool(session, 'aws_sso_login', {})
  assert.equal(structuredOf(call)['state'], 'pending')
  await recordAwscliProcess(session, arguments_ => arguments_[0] === 'sso' && arguments_[1] === 'login')
}

Given('クライアントが、protocolVersion が {word} の接続で、サーバに接続している', function (this: AssertWorld, version: string) {
  // サーバには起動するときに awscli の状態を渡すので、接続は、次の Given の後の最初の呼び出しで行う
  const session = sessionOf(this)
  if (version === '2026-07-28') session.protocolVersion = version
  else assert.equal(version, '2025-11-25')
})

Given('awscli が、応答を返さず、終了もしない', function (this: AssertWorld) {
  installFakeAws(sessionOf(this), { hang: true })
})

Given('クライアントの `aws_sts_get_caller_identity` の呼び出しが、awscli の終了を待っている', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await startHangingCall(session)
  const client = await clientOf(session)
  assert.equal(client.getNegotiatedProtocolVersion(), session.protocolVersion ?? '2025-11-25')
})

Given('`aws_sts_get_caller_identity` の呼び出しが、応答を返さない awscli の終了を待っている', async function (this: AssertWorld) {
  installFakeAws(sessionOf(this), { hang: true })
  await startHangingCall(sessionOf(this))
})

Given(/^`aws_sso_login` が承認待ちの状態を返し(?:ている|、`aws sso login` のプロセスが承認を待っている)$/, async function (this: AssertWorld) {
  await startPendingLogin(sessionOf(this))
})

Given('同じ接続で、kind が awscli-missing の失敗、kind が auth-expired の失敗、truncated が true の結果が、順に返っている', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await clientOf(session)
  removeAws(session)
  const missing = await callTool(session, 'aws_sts_get_caller_identity', {})
  assert.equal(structuredOf(missing)['kind'], 'awscli-missing')
  installFakeAws(session, { fixture: 'sso-token-expired' })
  const expired = await callTool(session, 'aws_sts_get_caller_identity', {})
  assert.equal(structuredOf(expired)['kind'], 'auth-expired')
  installFakeOutput(session, { stdout: `{"Functions":["${'x'.repeat(OUTPUT_LIMIT_BYTES)}"]}` })
  const truncated = await callTool(session, 'aws_lambda_list_functions', {})
  assert.equal(structuredOf(truncated)['truncated'], true)
})

Given('同じ接続で、kind が timeout の失敗が返っている', async function (this: AssertWorld) {
  const session = sessionOf(this)
  session.timeoutMs = SHORT_TIMEOUT_MS
  installFakeAws(session, { hang: true })
  const call = await callTool(session, 'aws_sts_get_caller_identity', {})
  assert.equal(structuredOf(call)['kind'], 'timeout')
})

Given('`aws_sso_login` が、kind が auth-missing の失敗を返している', async function (this: AssertWorld) {
  const session = sessionOf(this)
  installFakeAws(session, { fixture: 'sso-login.no-config' })
  const call = await callTool(session, 'aws_sso_login', {})
  assert.equal(structuredOf(call)['kind'], 'auth-missing')
  // 次の呼び出しでは、awscli が URL とコードを出力して承認を待つ
  installFakeAws(session, { hang: true })
})

When('クライアントが、その呼び出しをキャンセルする', async function (this: AssertWorld, block: string) {
  assert.equal(block, 'notifications/cancelled')
  const { running } = sessionOf(this)
  assert.ok(running !== undefined, '実行中の呼び出しがありません')
  running.controller.abort()
  const settled = await running.settled
  assert.ok(settled instanceof Error, 'キャンセルした呼び出しが結果を返しました')
})

When('クライアントが、サーバに SIGTERM を送る', async function (this: AssertWorld, block: string) {
  assert.equal(block, 'SIGTERM')
  await serverOf(sessionOf(this)).kill('SIGTERM')
})

When('クライアントが、サーバの標準入力を閉じる', async function (this: AssertWorld, block: string) {
  assert.equal(block, 'EOF')
  await serverOf(sessionOf(this)).closeInput()
})

When('クライアントが、`aws_sts_get_caller_identity` を呼び出し、{int} 秒が過ぎる', async function (this: AssertWorld, seconds: number, block: string) {
  assert.equal(TOOL_TIMEOUT_MS, seconds * 1000)
  const session = sessionOf(this)
  session.timeoutMs = SHORT_TIMEOUT_MS
  this.log(`制限時間を ${String(seconds)} 秒から ${String(SHORT_TIMEOUT_MS)} ミリ秒に短縮して呼び出します`)
  await callLines(session, block)
})

When('awscli が JSON を出力する状態にしてから、クライアントが `aws_sts_get_caller_identity` を呼び出す', async function (this: AssertWorld, block: string) {
  const session = sessionOf(this)
  installFakeAws(session)
  await callLines(session, block)
})

When('クライアントが、同じ接続で `aws_sso_login` をもう一度呼び出す', async function (this: AssertWorld, block: string) {
  await callLines(sessionOf(this), block)
})

Then(/^(?:awscli|`aws sso login`) のプロセスが 5 秒以内に終了する$/, async function (this: AssertWorld) {
  await assertAwscliTerminated(sessionOf(this))
})

Then(/^同じ接続で `aws_sso_login_status` を `\{\}` で呼び出すと、kind が invalid-input の結果を返す$/, async function (this: AssertWorld) {
  const call = await callTool(sessionOf(this), 'aws_sso_login_status', {})
  assert.equal(structuredOf(call)['kind'], 'invalid-input')
})

Then('サーバが終了コード {int} で終了する', function (this: AssertWorld, code: number) {
  const server = serverOf(sessionOf(this))
  assert.equal(server.exit?.code, code, server.stderr())
})

Then('サーバが 2 秒未満で、終了コード 0 で終了する', function (this: AssertWorld) {
  const server = serverOf(sessionOf(this))
  assert.equal(server.exit?.code, 0, server.stderr())
  assert.ok(server.exit.elapsedMs < SELF_EXIT_BUDGET_MS, `終了までに ${String(server.exit.elapsedMs)} ミリ秒かかりました`)
})

Then('awscli のプロセスが終了する', async function (this: AssertWorld) {
  const session = sessionOf(this)
  assert.ok(awscliCalls(session).some(arguments_ => arguments_[0] === 'sts'), 'awscli が起動していません')
  session.awscliPid = readPidFile(fakeOf(session).pidFilePath)
  await assertAwscliTerminated(session)
})

Then('isError が無く、state が pending で、userCode を返す', function (this: AssertWorld) {
  const call = lastCallOf(sessionOf(this))
  assert.equal(resultOf(call).isError, undefined, textsOf(call).join('\n'))
  assert.equal(structuredOf(call)['state'], 'pending')
  assert.equal(structuredOf(call)['userCode'], 'ABCD-EFGH')
})
