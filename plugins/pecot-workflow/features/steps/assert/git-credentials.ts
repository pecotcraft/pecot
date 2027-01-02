// git の認証の情報を要求する remote と、利用者が設定した askpass と Git Credential Manager の step。フックの Scenario が使う
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは Scenario の一時のディレクトリの中 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { createInterface } from 'node:readline'

import { After, Given, Then, type World } from '@cucumber/cucumber'

import { assertNoCredentialPrompt, assertNoStoredCredential, placeCredentialManager } from '../../../../../tools/scenario-runs/src/cucumber/doubles/git-credential-manager.js'
import type { CredentialManagerDouble } from '../../../../../tools/scenario-runs/src/cucumber/doubles/git-credential-manager.js'
import { attachRemote, git, sessionRepository, stateOf } from './hook-world.js'

const REMOTE_DOUBLE = path.resolve(import.meta.dirname, '../../../../../tools/scenario-runs/src/cucumber/doubles/credential-remote.mjs')

const remotes = new Set<ChildProcess>()
const promptLogs = new WeakMap<World, string>()
const credentialManagers = new WeakMap<World, CredentialManagerDouble>()

// フックの step は、フックの終了まで Node.js のイベントを処理しないので、remote は別のプロセスで応答する
async function startRemote(): Promise<string> {
  const child = spawn(process.execPath, [REMOTE_DOUBLE, 'octocat', 'correct-password'], { stdio: ['ignore', 'pipe', 'inherit'] })
  remotes.add(child)
  const { value, done } = await createInterface({ input: child.stdout })[Symbol.asyncIterator]().next()
  if (done === true) throw new Error('remote のテストダブルが、URL を出力せずに終了した')
  return value
}

// 入力の画面を表示する代わりに、要求された文をファイルに記録する
function promptingProgram(world: World, scratch: string): string {
  const log = path.join(scratch, 'prompts.log')
  promptLogs.set(world, log)
  const program = path.join(scratch, 'prompting-askpass')
  writeFileSync(program, `#!/bin/sh\nprintf '%s\\n' "$1" >> '${log}'\nexit 1\n`, { mode: 0o755 })
  return program
}

After(() => {
  for (const child of remotes) child.kill()
  remotes.clear()
})

Given('remote が、ユーザー名とパスワードを要求する', async function (this: World) {
  const origin = await startRemote()
  const url = `${origin}/repo.git`
  const state = stateOf(this)
  const repository = sessionRepository(this)
  attachRemote(state, 'リポジトリ')
  git(state, repository, 'remote', 'set-url', 'origin', url)
  state.places.set('接続できない remote', origin)
})

Given('環境変数 `GIT_ASKPASS` に、認証の情報の入力を要求するプログラムが設定されている', function (this: World) {
  const state = stateOf(this)
  Object.assign(state.environment, { GIT_ASKPASS: promptingProgram(this, state.root) })
})

Given('git に、認証の情報を取得するほかの方法が設定されていない', function (this: World) {
  const names = git(stateOf(this), sessionRepository(this), 'config', '--list', '--name-only').split('\n')
  assert.deepEqual(names.filter(name => name.startsWith('credential.')), [])
})

function credentialManagerOf(world: World): CredentialManagerDouble {
  const found = credentialManagers.get(world)
  if (found === undefined) throw new Error('Git Credential Manager を設定する Given の step が実行されていない')
  return found
}

Given('git に、認証の情報を取得する方法として Git Credential Manager が設定されている', function (this: World) {
  const state = stateOf(this)
  const double = placeCredentialManager(path.join(state.root, 'credential-manager'))
  credentialManagers.set(this, double)
  git(state, sessionRepository(this), 'config', 'credential.helper', double.program)
})

Given('Git Credential Manager に、remote の認証の情報が保存されていない', function (this: World) {
  assertNoStoredCredential(credentialManagerOf(this), git(stateOf(this), sessionRepository(this), 'remote', 'get-url', 'origin').trim())
})

Then('Git Credential Manager の認証の画面が表示されない', function (this: World) {
  assertNoCredentialPrompt(credentialManagerOf(this))
})

Then('認証の情報の入力が、利用者に要求されない', function (this: World) {
  const log = promptLogs.get(this)
  assert.ok(log !== undefined, '入力を要求するプログラムを設定する Given の step が実行されていない')
  assert.equal(existsSync(log) ? readFileSync(log, 'utf8') : '', '')
})
