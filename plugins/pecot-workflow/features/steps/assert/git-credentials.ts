// git の認証の情報を要求する remote と、利用者が設定した askpass と Git Credential Manager の step。ツールとフックの Scenario が使う
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World と step の状態は書き換える */
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは Scenario の一時のディレクトリの中 */
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'

import { After, Given, Then, type World } from '@cucumber/cucumber'

import { assertNoCredentialPrompt, assertNoStoredCredential, placeCredentialManager } from '../../../../../tools/scenario-runs/src/cucumber/doubles/git-credential-manager.js'
import type { CredentialManagerDouble } from '../../../../../tools/scenario-runs/src/cucumber/doubles/git-credential-manager.js'
import { attachRemote, git as gitInHook, sessionRepository, stateOf } from './hook-world.js'
import { createRepository, git } from './workflow-core/git.js'
import { coreStateOf, literal } from './workflow-core/state.js'

const REMOTE_DOUBLE = path.resolve(import.meta.dirname, '../doubles/credential-remote.mjs')
const USERNAME = 'octocat'
const PASSWORD = 'correct-password'

const remotes = new Set<ChildProcess>()
const promptLogs = new WeakMap<World, string>()
const credentialManagers = new WeakMap<World, CredentialManagerDouble>()

/**
ツールの Scenario とフックの Scenario で異なる、作業ディレクトリ・git の実行・環境変数の設定
*/
interface Place {
  readonly scratch: string
  readonly git: (...arguments_: string[]) => string
  readonly setEnvironment: (name: string, value: string) => void
}

function placeOf(world: World): Place {
  const core = coreStateOf(world)
  if (core !== undefined) {
    return {
      scratch: core.temporaryDirectory(),
      git: (...arguments_) => git(core.workingDirectory, arguments_),
      setEnvironment: (name, value) => {
        Object.assign(process.env, { [name]: value })
      },
    }
  }
  const state = stateOf(world)
  return {
    scratch: state.root,
    git: (...arguments_) => gitInHook(state, sessionRepository(world), ...arguments_),
    setEnvironment: (name, value) => {
      Object.assign(state.environment, { [name]: value })
    },
  }
}

// フックの step は、フックの終了まで Node.js のイベントを処理しないので、remote は別のプロセスで応答する
async function startRemote(): Promise<string> {
  const child = spawn(process.execPath, [REMOTE_DOUBLE, USERNAME, PASSWORD], { stdio: ['ignore', 'pipe', 'inherit'] })
  remotes.add(child)
  const { value, done } = await createInterface({ input: child.stdout })[Symbol.asyncIterator]().next()
  if (done === true) throw new Error('remote のテストダブルが、URL を出力せずに終了した')
  return value
}

function writeProgram(file: string, script: string): string {
  writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 })
  return file
}

// 入力の画面を表示する代わりに、要求された文をファイルに記録する
function promptingProgram(world: World, scratch: string): string {
  const log = path.join(scratch, 'prompts.log')
  promptLogs.set(world, log)
  return writeProgram(path.join(scratch, 'prompting-askpass'), `printf '%s\\n' "$1" >> '${log}'\nexit 1`)
}

After(() => {
  for (const child of remotes) child.kill()
  remotes.clear()
})

Given(literal('remote が、ユーザー名とパスワードを要求する'), async function (this: World) {
  const origin = await startRemote()
  const url = `${origin}/repo.git`
  const core = coreStateOf(this)
  if (core?.currentStack !== undefined) {
    git(core.workingDirectory, ['remote', 'set-url', 'origin', url])
    return
  }
  if (core !== undefined) {
    core.directory = createRepository(core.temporaryDirectory())
    git(core.directory, ['remote', 'add', 'origin', url])
    return
  }
  const state = stateOf(this)
  const repository = sessionRepository(this)
  attachRemote(state, 'リポジトリ')
  gitInHook(state, repository, 'remote', 'set-url', 'origin', url)
  state.places.set('接続できない remote', origin)
})

Given(literal('環境変数 `GIT_ASKPASS` に、認証の情報の入力を要求するプログラムが設定されている'), function (this: World) {
  const { scratch, setEnvironment } = placeOf(this)
  setEnvironment('GIT_ASKPASS', promptingProgram(this, scratch))
})

Given(literal('git の設定 `core.askPass` に、認証の情報の入力を要求するプログラムが設定されている'), function (this: World) {
  const { scratch, git: run } = placeOf(this)
  run('config', 'core.askPass', promptingProgram(this, scratch))
})

Given(literal('環境変数 `GIT_ASKPASS` に、正しいユーザー名とパスワードを自動で返すプログラムが設定されている'), async function (this: World) {
  const { scratch, git: run, setEnvironment } = placeOf(this)
  const program = writeProgram(path.join(scratch, 'answering-askpass'), `case "$1" in Username*) echo '${USERNAME}' ;; *) echo '${PASSWORD}' ;; esac`)
  setEnvironment('GIT_ASKPASS', program)
  // 返す認証の情報が正しくなければ、askpass を起動しても fetch が失敗し、製品の動作を区別できない。
  // 空の credential.helper で、テストを実行する開発者の credential helper を無効にする。無効にしないと、helper が画面を表示するか、テスト用の認証の情報を保存する
  await promisify(execFile)('git', ['-c', 'credential.helper=', 'ls-remote', run('remote', 'get-url', 'origin').trim()], { env: { ...process.env, GIT_ASKPASS: program } })
})

Given(literal('git に、認証の情報を取得するほかの方法が設定されていない'), function (this: World) {
  const names = placeOf(this).git('config', '--list', '--name-only').split('\n')
  assert.deepEqual(names.filter(name => name.startsWith('credential.')), [])
})

function credentialManagerOf(world: World): CredentialManagerDouble {
  const found = credentialManagers.get(world)
  if (found === undefined) throw new Error('Git Credential Manager を設定する Given の step が実行されていない')
  return found
}

Given(literal('git に、認証の情報を取得する方法として Git Credential Manager が設定されている'), function (this: World) {
  const { scratch, git: run } = placeOf(this)
  const double = placeCredentialManager(path.join(scratch, 'credential-manager'))
  credentialManagers.set(this, double)
  run('config', 'credential.helper', double.program)
})

Given(literal('Git Credential Manager に、remote の認証の情報が保存されていない'), function (this: World) {
  assertNoStoredCredential(credentialManagerOf(this), placeOf(this).git('remote', 'get-url', 'origin').trim())
})

Then(literal('Git Credential Manager の認証の画面が表示されない'), function (this: World) {
  assertNoCredentialPrompt(credentialManagerOf(this))
})

Then(literal('認証の情報の入力が、利用者に要求されない'), function (this: World) {
  const log = promptLogs.get(this)
  assert.ok(log !== undefined, '入力を要求するプログラムを設定する Given の step が実行されていない')
  assert.equal(existsSync(log) ? readFileSync(log, 'utf8') : '', '')
})
