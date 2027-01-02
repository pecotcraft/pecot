import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import type { Server, Socket } from 'node:net'
import path from 'node:path'
import process from 'node:process'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'

import { After, Given, Then } from '@cucumber/cucumber'
import { z } from 'zod'

import { assertNoCredentialPrompt, assertNoStoredCredential, placeCredentialManager } from '../../../../tools/scenario-runs/src/cucumber/doubles/git-credential-manager.js'
import type { CredentialManagerDouble } from '../../../../tools/scenario-runs/src/cucumber/doubles/git-credential-manager.js'
import { createRepository, git, sha } from './git.js'
import { portOf } from './github.js'
import { addLowerCommit, createStack } from './stack.js'
import { elapsedOf, resultOf } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

const USERNAME = 'octocat'
const PASSWORD = 'correct-password'
const REMOTE_DOUBLE = path.resolve(import.meta.dirname, '../../../../tools/scenario-runs/src/cucumber/doubles/credential-remote.mjs')

const servers = new Set<Server>()
const sockets = new Set<Socket>()
const remotes = new Set<ChildProcess>()
const promptLogs = new WeakMap<CoreWorld, string>()
const credentialManagers = new WeakMap<CoreWorld, CredentialManagerDouble>()

async function listen(server: Server): Promise<string> {
  servers.add(server)
  server.on('connection', (socket: Socket) => {
    sockets.add(socket)
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  return `http://127.0.0.1:${String(portOf(server))}/repo.git`
}

// スタックし直しは、終了まで Node.js のイベントを処理しないので、remote は別のプロセスで応答する
async function startRemote(): Promise<string> {
  const child = spawn(process.execPath, [REMOTE_DOUBLE, USERNAME, PASSWORD], { stdio: ['ignore', 'pipe', 'inherit'] })
  remotes.add(child)
  const { value, done } = await createInterface({ input: child.stdout })[Symbol.asyncIterator]().next()
  if (done === true) throw new Error('remote のテストダブルが、URL を出力せずに終了した')
  return `${value}/repo.git`
}

function repositoryWithOrigin(world: CoreWorld, url: string): void {
  const directory = createRepository(world.temporaryDirectory())
  git(directory, ['remote', 'add', 'origin', url])
  world.directory = directory
}

function writeProgram(file: string, script: string): string {
  writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 })
  return file
}

// 入力の画面を表示する代わりに、要求された文をファイルに記録する
function promptingProgram(world: CoreWorld): string {
  const directory = world.temporaryDirectory()
  const log = path.join(directory, 'prompts.log')
  promptLogs.set(world, log)
  return writeProgram(path.join(directory, 'prompting-askpass'), `printf '%s\\n' "$1" >> '${log}'\nexit 1`)
}

const failedCommand = z.looseObject({ stderr: z.string() })

function stderrOf(world: CoreWorld): string {
  return failedCommand.parse(resultOf(world)).stderr
}

After(async () => {
  for (const child of remotes) child.kill()
  remotes.clear()
  // 応答しないサーバは、接続を切断しないと close が完了しない
  for (const socket of sockets) socket.destroy()
  sockets.clear()
  for (const server of servers) {
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve()
      })
    })
  }
  servers.clear()
})

Given(literal('remote の親ブランチに、手元に無いコミットが 1 件追加されている'), function (this: CoreWorld) {
  const stack = createStack(this)
  this.trackedBefore = sha(stack.upper, 'origin/lower')
  addLowerCommit(stack)
  git(stack.lower, ['push', '-q', 'origin', 'lower'])
  // push が移動した追跡ブランチを、fetch の前の位置に戻す
  git(stack.lower, ['update-ref', 'refs/remotes/origin/lower', this.trackedBefore])
  assert.notEqual(this.trackedBefore, sha(stack.origin, 'refs/heads/lower'))
})

Given(literal('remote が、ユーザー名とパスワードを要求する'), async function (this: CoreWorld) {
  const url = await startRemote()
  if (this.currentStack === undefined) repositoryWithOrigin(this, url)
  else git(this.stack.upper, ['remote', 'set-url', 'origin', url])
})

Given(literal('git に、認証の情報を取得する方法が設定されていない'), function (this: CoreWorld) {
  // GIT_ASKPASS など、GIT_ で始まる環境変数は、world.ts の Before が削除している
  const names = git(this.workingDirectory, ['config', '--list', '--name-only']).split('\n')
  assert.deepEqual(names.filter(name => name === 'core.askpass' || name.startsWith('credential.')), [])
})

Given(literal('環境変数 `GIT_ASKPASS` に、認証の情報の入力を要求するプログラムが設定されている'), function (this: CoreWorld) {
  Object.assign(process.env, { GIT_ASKPASS: promptingProgram(this) })
})

Given(literal('git の設定 `core.askPass` に、認証の情報の入力を要求するプログラムが設定されている'), function (this: CoreWorld) {
  git(this.workingDirectory, ['config', 'core.askPass', promptingProgram(this)])
})

Given(literal('環境変数 `GIT_ASKPASS` に、正しいユーザー名とパスワードを自動で返すプログラムが設定されている'), async function (this: CoreWorld) {
  const program = writeProgram(path.join(this.temporaryDirectory(), 'answering-askpass'), `case "$1" in Username*) echo '${USERNAME}' ;; *) echo '${PASSWORD}' ;; esac`)
  Object.assign(process.env, { GIT_ASKPASS: program })
  // 返す認証の情報が正しくなければ、askpass を起動しても fetch が失敗し、製品の動作を区別できない。
  // 空の credential.helper で、テストを実行する開発者の credential helper を無効にする。無効にしないと、helper が画面を表示するか、テスト用の認証の情報を保存する
  await promisify(execFile)('git', ['-c', 'credential.helper=', 'ls-remote', git(this.workingDirectory, ['remote', 'get-url', 'origin']).trim()])
})

Given(literal('git に、認証の情報を取得するほかの方法が設定されていない'), function (this: CoreWorld) {
  const names = git(this.workingDirectory, ['config', '--list', '--name-only']).split('\n')
  assert.deepEqual(names.filter(name => name.startsWith('credential.')), [])
})

function credentialManagerOf(world: CoreWorld): CredentialManagerDouble {
  const found = credentialManagers.get(world)
  if (found === undefined) throw new Error('Git Credential Manager を設定する Given の step が実行されていない')
  return found
}

Given(literal('git に、認証の情報を取得する方法として Git Credential Manager が設定されている'), function (this: CoreWorld) {
  const double = placeCredentialManager(path.join(this.temporaryDirectory(), 'credential-manager'))
  credentialManagers.set(this, double)
  git(this.workingDirectory, ['config', 'credential.helper', double.program])
})

Given(literal('Git Credential Manager に、remote の認証の情報が保存されていない'), function (this: CoreWorld) {
  assertNoStoredCredential(credentialManagerOf(this), git(this.workingDirectory, ['remote', 'get-url', 'origin']).trim())
})

Given(literal('remote が、接続を受け付けた後に応答しない'), async function (this: CoreWorld) {
  repositoryWithOrigin(this, await listen(createServer()))
})

Then(literal('追加されたコミットの SHA が返る'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), { isReachable: true, sha: sha(this.stack.origin, 'refs/heads/lower') })
})

Then(literal('手元の追跡ブランチの指すコミットが、確認の前と一致する'), function (this: CoreWorld) {
  assert.equal(sha(this.stack.upper, 'origin/lower'), this.trackedBefore)
})

Then(literal('入力を待たずに、fetch が失敗する'), function (this: CoreWorld) {
  assert.partialDeepStrictEqual(resultOf(this), { succeeded: false })
  assert.ok(elapsedOf(this) < 5000, `${String(elapsedOf(this))} ms`)
})

Then(literal('認証の情報の入力が、利用者に要求されない'), function (this: CoreWorld) {
  const log = promptLogs.get(this)
  assert.ok(log !== undefined, '入力を要求するプログラムを設定する Given の step が実行されていない')
  assert.equal(existsSync(log) ? readFileSync(log, 'utf8') : '', '')
})

Then(literal('Git Credential Manager の認証の画面が表示されない'), function (this: CoreWorld) {
  assertNoCredentialPrompt(credentialManagerOf(this))
})

Then(literal('git のエラーメッセージに、remote の名前が含まれる'), function (this: CoreWorld) {
  assert.ok(stderrOf(this).includes(this.remote), stderrOf(this))
})

Then(literal('git のエラーメッセージに、端末での入力を無効にしている説明が含まれる'), function (this: CoreWorld) {
  assert.ok(stderrOf(this).includes('terminal prompts disabled'), stderrOf(this))
})

Then(literal('10 秒から 15 秒の間に、remote に接続できないことが返る'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), { isReachable: false })
  const elapsed = elapsedOf(this)
  assert.ok(elapsed >= 10_000 && elapsed < 15_000, `${String(elapsed)} ms`)
})
