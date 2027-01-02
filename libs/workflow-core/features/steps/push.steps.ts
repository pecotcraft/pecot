import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { After, Given, Then, When } from '@cucumber/cucumber'

import { CancelledError } from '../../src/domain/errors.js'
import { pushWithLease } from '../../src/infra/git.js'
import { commitFile, git, sha } from './git.js'
import { createStack, snapshot } from './stack.js'
import { elapsedOf, errorOf, resultOf, runTool } from './tool.js'
import { literal, outcomeOf, waitUntil } from './world.js'
import type { CoreWorld } from './world.js'

const HOOK_SECONDS = 30

function hookPid(world: CoreWorld): number | undefined {
  const text = existsSync(world.hookPidFile) ? readFileSync(world.hookPidFile, 'utf8').trim() : ''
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

function assertReturnedBeforeHook(world: CoreWorld): void {
  const elapsed = elapsedOf(world)
  assert.ok(elapsed < HOOK_SECONDS * 1000 / 2, `終了までに ${String(elapsed)} ミリ秒かかった`)
}

// 失敗した Scenario のフックのプロセスを残さない。一時ディレクトリを削除する After より先に実行される
After(function (this: CoreWorld) {
  const pid = hookPid(this)
  if (pid !== undefined && isRunning(pid)) process.kill(pid, 'SIGKILL')
})

Given(literal('子ブランチに、push していないコミットがある'), function (this: CoreWorld) {
  const { origin, upper } = createStack(this)
  commitFile(upper, 'local.txt', 'x\n', 'local')
  this.confirmedSha = sha(origin, 'refs/heads/upper')
})

Given(literal('remote の子ブランチの先頭が、ツールが確認したコミットと一致する'), function (this: CoreWorld) {
  this.confirmedSha = sha(this.stack.origin, 'refs/heads/upper')
})

Given(literal('remote の子ブランチの先頭が、ツールが確認したコミットと異なる'), function (this: CoreWorld) {
  const { origin, recordedBase } = this.stack
  assert.notEqual(sha(origin, 'refs/heads/upper'), recordedBase)
  this.confirmedSha = recordedBase
})

Given(literal('push の制限時間が、2 秒になっている'), function (this: CoreWorld) {
  this.timeoutMilliseconds = 2000
})

Given(literal('子ブランチのリポジトリに、終了まで 30 秒かかる pre-push のフックがある'), function (this: CoreWorld) {
  const { upper } = this.stack
  const hooks = path.resolve(upper, git(upper, ['rev-parse', '--git-path', 'hooks']).trim())
  const hook = path.join(hooks, 'pre-push')
  this.hookPidFile = path.join(hooks, 'pre-push.pid')
  mkdirSync(hooks, { recursive: true })
  writeFileSync(hook, `#!/bin/sh\necho $$ > "${this.hookPidFile}"\nexec sleep ${String(HOOK_SECONDS)}\n`)
  chmodSync(hook, 0o755)
})

Given(literal('子ブランチの push が、フックの終了を待っている'), async function (this: CoreWorld) {
  const { upper } = this.stack
  const before = snapshot(this.stack)
  const controller = new AbortController()
  this.before = before
  this.pendingPush = {
    controller,
    outcome: outcomeOf(async () => await pushWithLease(upper, 'origin', 'upper', before.remoteUpper, { signal: controller.signal })),
  }
  await waitUntil(() => hookPid(this) !== undefined, 'pre-push のフックが起動しない')
})

When(literal('ツールが、子ブランチを push する'), async function (this: CoreWorld) {
  const { confirmedSha, timeoutMilliseconds } = this
  assert.ok(confirmedSha !== undefined, 'ツールが確認したコミットを決める Given の step が実行されていない')
  await runTool(this, async () => await pushWithLease(this.stack.upper, 'origin', 'upper', confirmedSha, { timeoutMilliseconds }))
})

When(literal('ツールが、push をキャンセルする'), async function (this: CoreWorld) {
  const { pendingPush } = this
  assert.ok(pendingPush, 'push を開始する Given の step が実行されていない')
  await runTool(this, async () => {
    pendingPush.controller.abort('stop')
    const outcome = await pendingPush.outcome
    if ('error' in outcome) throw outcome.error
    return outcome.value
  })
})

Then(literal('push が成功する'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), { pushed: true })
})

Then(literal('remote の子ブランチの先頭が、手元の子ブランチと同じコミットになる'), function (this: CoreWorld) {
  const { origin, upper } = this.stack
  assert.equal(sha(origin, 'refs/heads/upper'), sha(upper, 'refs/heads/upper'))
  assert.notEqual(sha(origin, 'refs/heads/upper'), this.before?.remoteUpper)
})

Then(literal('push が拒否される'), function (this: CoreWorld) {
  assert.partialDeepStrictEqual(resultOf(this), { pushed: false, reason: 'rejected' })
  assert.match(JSON.stringify(resultOf(this)), /"stderr":".*stale info/)
})

Then(literal('フックの終了を待たずに、時間切れで push が失敗する'), function (this: CoreWorld) {
  assert.partialDeepStrictEqual(resultOf(this), { pushed: false, reason: 'timed-out' })
  assertReturnedBeforeHook(this)
})

Then(literal('フックの終了を待たずに、push がキャンセルで終了する'), function (this: CoreWorld) {
  const error = errorOf(this)
  assert.ok(error instanceof CancelledError, String(error))
  assert.equal(error.message, 'stop')
  assertReturnedBeforeHook(this)
})

Then(literal('フックのプロセスが終了している'), async function (this: CoreWorld) {
  const pid = hookPid(this)
  assert.ok(pid !== undefined, 'pre-push のフックが起動していない')
  await waitUntil(() => !isRunning(pid), 'pre-push のフックのプロセスが残っている')
})

Then(literal('remote の子ブランチの先頭が、push の前と一致する'), function (this: CoreWorld) {
  assert.equal(sha(this.stack.origin, 'refs/heads/upper'), this.before?.remoteUpper)
})
