import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { After, Given, Then, When } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { CancelledError } from '../../../../../../libs/workflow-core/src/domain/errors.js'
import { pushWithLease } from '../../../../../../libs/workflow-core/src/infra/git.js'
import { commitFile, git, sha } from './git.js'
import { createStack, snapshot } from './stack.js'
import { elapsedOf, errorOf, resultOf, runTool } from './tool.js'
import { coreOf, coreStateOf, literal, outcomeOf, TOOL_STEP, waitUntil } from './state.js'
import type { CoreState } from './state.js'

const HOOK_SECONDS = 30

function hookPid(core: CoreState): number | undefined {
  const text = existsSync(core.hookPidFile) ? readFileSync(core.hookPidFile, 'utf8').trim() : ''
  return text === '' ? undefined : Number(text)
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  }
  catch {
    return false
  }
}

function assertReturnedBeforeHook(core: CoreState): void {
  const elapsed = elapsedOf(core)
  assert.ok(elapsed < HOOK_SECONDS * 1000 / 2, `終了までに ${String(elapsed)} ミリ秒かかった`)
}

// 失敗した Scenario のフックのプロセスを残さない。一時ディレクトリを削除する After より先に実行される
After(function (this: World) {
  const core = coreStateOf(this)
  const pid = core === undefined ? undefined : hookPid(core)
  if (pid !== undefined && isRunning(pid)) process.kill(pid, 'SIGKILL')
})

Given(literal('子ブランチに、push していないコミットがある'), function (this: World) {
  const core = coreOf(this)
  const { origin, upper } = createStack(core)
  commitFile(upper, 'local.txt', 'x\n', 'local')
  core.confirmedSha = sha(origin, 'refs/heads/upper')
})

Given(literal('remote の子ブランチの先頭が、ツールが確認したコミットと一致する'), function (this: World) {
  const core = coreOf(this)
  core.confirmedSha = sha(core.stack.origin, 'refs/heads/upper')
})

Given(literal('remote の子ブランチの先頭が、ツールが確認したコミットと異なる'), function (this: World) {
  const core = coreOf(this)
  const { origin, recordedBase } = core.stack
  assert.notEqual(sha(origin, 'refs/heads/upper'), recordedBase)
  core.confirmedSha = recordedBase
})

Given(literal('push の制限時間が、2 秒になっている'), function (this: World) {
  const core = coreOf(this)
  core.timeoutMilliseconds = 2000
})

Given(literal('子ブランチのリポジトリに、終了まで 30 秒かかる pre-push のフックがある'), function (this: World) {
  const core = coreOf(this)
  const { upper } = core.stack
  const hooks = path.resolve(upper, git(upper, ['rev-parse', '--git-path', 'hooks']).trim())
  const hook = path.join(hooks, 'pre-push')
  core.hookPidFile = path.join(hooks, 'pre-push.pid')
  mkdirSync(hooks, { recursive: true })
  writeFileSync(hook, `#!/bin/sh\necho $$ > "${core.hookPidFile}"\nexec sleep ${String(HOOK_SECONDS)}\n`)
  chmodSync(hook, 0o755)
})

Given(literal('子ブランチの push が、フックの終了を待っている'), async function (this: World) {
  const core = coreOf(this)
  const { upper } = core.stack
  const before = snapshot(core.stack)
  const controller = new AbortController()
  core.before = before
  core.pendingPush = {
    controller,
    outcome: outcomeOf(async () => await pushWithLease(upper, 'origin', 'upper', before.remoteUpper, { signal: controller.signal })),
  }
  await waitUntil(() => hookPid(core) !== undefined, 'pre-push のフックが起動しない')
})

When(literal('ツールが、子ブランチを push する'), TOOL_STEP, async function (this: World) {
  const core = coreOf(this)
  const { confirmedSha, timeoutMilliseconds } = core
  assert.ok(confirmedSha !== undefined, 'ツールが確認したコミットを決める Given の step が実行されていない')
  await runTool(core, async () => await pushWithLease(core.stack.upper, 'origin', 'upper', confirmedSha, { timeoutMilliseconds }))
})

When(literal('ツールが、push をキャンセルする'), TOOL_STEP, async function (this: World) {
  const core = coreOf(this)
  const { pendingPush } = core
  assert.ok(pendingPush, 'push を開始する Given の step が実行されていない')
  await runTool(core, async () => {
    pendingPush.controller.abort('stop')
    const outcome = await pendingPush.outcome
    if ('error' in outcome) throw outcome.error
    return outcome.value
  })
})

Then(literal('push が成功する'), function (this: World) {
  const core = coreOf(this)
  assert.deepEqual(resultOf(core), { pushed: true })
})

Then(literal('remote の子ブランチの先頭が、手元の子ブランチと同じコミットになる'), function (this: World) {
  const core = coreOf(this)
  const { origin, upper } = core.stack
  assert.equal(sha(origin, 'refs/heads/upper'), sha(upper, 'refs/heads/upper'))
  assert.notEqual(sha(origin, 'refs/heads/upper'), core.before?.remoteUpper)
})

Then(literal('push が拒否される'), function (this: World) {
  const core = coreOf(this)
  assert.partialDeepStrictEqual(resultOf(core), { pushed: false, reason: 'rejected' })
  assert.match(JSON.stringify(resultOf(core)), /"stderr":".*stale info/)
})

Then(literal('フックの終了を待たずに、時間切れで push が失敗する'), function (this: World) {
  const core = coreOf(this)
  assert.partialDeepStrictEqual(resultOf(core), { pushed: false, reason: 'timed-out' })
  assertReturnedBeforeHook(core)
})

Then(literal('フックの終了を待たずに、push がキャンセルで終了する'), function (this: World) {
  const core = coreOf(this)
  const error = errorOf(core)
  assert.ok(error instanceof CancelledError, String(error))
  assert.equal(error.message, 'stop')
  assertReturnedBeforeHook(core)
})

Then(literal('フックのプロセスが終了している'), async function (this: World) {
  const core = coreOf(this)
  const pid = hookPid(core)
  assert.ok(pid !== undefined, 'pre-push のフックが起動していない')
  await waitUntil(() => !isRunning(pid), 'pre-push のフックのプロセスが残っている')
})

Then(literal('remote の子ブランチの先頭が、push の前と一致する'), function (this: World) {
  const core = coreOf(this)
  assert.equal(sha(core.stack.origin, 'refs/heads/upper'), core.before?.remoteUpper)
})
