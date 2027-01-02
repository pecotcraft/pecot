/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
// 認証の情報を要求するテーマとその依存のリポジトリと、利用者が設定した askpass と Git Credential Manager
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { promisify } from 'node:util'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../tools/scenario-runs/src/cucumber/assert/world.js'
import { assertNoCredentialPrompt, assertNoStoredCredential, placeCredentialManager } from '../../../../../tools/scenario-runs/src/cucumber/doubles/git-credential-manager.js'
import type { CredentialManagerDouble } from '../../../../../tools/scenario-runs/src/cucumber/doubles/git-credential-manager.js'
import { detailOf } from './failure-guidance.js'
import { setThemeUrl, useBuiltServer, useInProcessServer } from './slidev-project.js'
import { PASSWORD, placeUnauthorizedDependency, placeUnauthorizedRepository, USERNAME } from './theme-repository.js'
import { serverSetupOf, setupServer } from './visual.js'

const SSH_URL = 'ssh://git@git.example.com/team/theme.git'

// 認証の情報を要求するリポジトリの URL
const privateUrls = new WeakMap<AssertWorld, string>()
const credentialManagers = new WeakMap<AssertWorld, CredentialManagerDouble>()

function privateUrlOf(world: AssertWorld): string {
  const url = privateUrls.get(world)
  if (url === undefined) throw new Error('認証の情報を要求するリポジトリを作成する Given の step が実行されていない')
  return url
}

function credentialManagerOf(world: AssertWorld): CredentialManagerDouble {
  const double = credentialManagers.get(world)
  if (double === undefined) throw new Error('Git Credential Manager を設定する Given の step が実行されていない')
  return double
}

function promptLogOf(world: AssertWorld): string {
  return path.join(world.runDirectory, 'prompts.log')
}

function writeProgram(world: AssertWorld, name: string, script: string): string {
  const directory = path.join(world.runDirectory, 'programs')
  mkdirSync(directory, { recursive: true })
  const file = path.join(directory, name)
  writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 })
  return file
}

// 入力の画面を表示する代わりに、要求された文をファイルに記録する
function promptingProgram(world: AssertWorld): string {
  return writeProgram(world, 'prompting-askpass', `printf '%s\\n' "$1" >> '${promptLogOf(world)}'\nexit 1`)
}

function addServerEnvironment(world: AssertWorld, environment: Readonly<Record<string, string>>): void {
  const setup = serverSetupOf(world)
  setupServer(world, { ...setup, environment: { ...setup?.environment, ...environment } })
}

// 利用者の設定と認証の情報が無いホームディレクトリ
function emptyHome(world: AssertWorld): { readonly HOME: string, readonly GIT_CONFIG_NOSYSTEM: string } {
  const home = path.join(world.runDirectory, 'home')
  mkdirSync(home)
  return { HOME: home, GIT_CONFIG_NOSYSTEM: '1' }
}

// テストのプロセスの中で起動する MCP サーバは、このプロセスの環境変数を読み取る。removed に一致する環境変数は、先に削除する
function setProcessEnvironment(world: AssertWorld, environment: Readonly<Record<string, string>>, removed?: RegExp): void {
  const before = Object.fromEntries(Object.entries(process.env).filter(([name]) => Object.hasOwn(environment, name) || removed?.test(name) === true))
  for (const name of Object.keys(before)) Reflect.deleteProperty(process.env, name)
  Object.assign(process.env, environment)
  world.afterScenario.push(() => {
    for (const name of Object.keys(environment)) Reflect.deleteProperty(process.env, name)
    Object.assign(process.env, before)
    return Promise.resolve()
  })
}

function assertNoPrompt(world: AssertWorld): void {
  const log = promptLogOf(world)
  assert.equal(existsSync(log) ? readFileSync(log, 'utf8') : '', '')
}

Given('テーマのリポジトリが、ユーザー名とパスワードを要求する', async function (this: AssertWorld) {
  privateUrls.set(this, await placeUnauthorizedRepository(this))
})

Given(/^タグ (v[\d.]+) のテーマに、ユーザー名とパスワードを要求する git のリポジトリへの依存がある$/, async function (this: AssertWorld, tag: string) {
  privateUrls.set(this, await placeUnauthorizedDependency(this, tag))
})

Given('git に、認証の情報を取得する方法として Git Credential Manager が設定されている', function (this: AssertWorld) {
  const double = placeCredentialManager(path.join(this.runDirectory, 'credential-manager'))
  credentialManagers.set(this, double)
  const home = emptyHome(this)
  writeFileSync(path.join(home.HOME, '.gitconfig'), `[credential]\n\thelper = ${double.program}\n`)
  // テストを実行する環境の git と Git Credential Manager の環境変数を、製品の git に引き継がない
  setProcessEnvironment(this, { ...serverSetupOf(this)?.environment, ...home }, /^(?:GIT|GCM)_/u)
  useInProcessServer(this)
})

Given(/^Git Credential Manager に、(?:テーマ|依存)のリポジトリの認証の情報が保存されていない$/, function (this: AssertWorld) {
  assertNoStoredCredential(credentialManagerOf(this), privateUrlOf(this))
})

Given('環境変数 `GIT_ASKPASS` に、正しいユーザー名とパスワードを自動で返すプログラムが設定されている', async function (this: AssertWorld) {
  const program = writeProgram(this, 'answering-askpass', `case "$1" in Username*) echo '${USERNAME}' ;; *) echo '${PASSWORD}' ;; esac`)
  addServerEnvironment(this, { GIT_ASKPASS: program })
  // 返す認証の情報が正しくなければ、askpass を起動しても接続に失敗し、製品の動作を区別できない。
  // 空の credential.helper で、テストを実行する開発者の credential helper を無効にする。無効にしないと、helper が画面を表示するか、テスト用の認証の情報を保存する
  await promisify(execFile)('git', ['-c', 'credential.helper=', 'ls-remote', privateUrlOf(this)], { env: { ...process.env, ...serverSetupOf(this)?.environment } })
})

Given('環境変数 `GIT_ASKPASS` に、認証の情報の入力を要求するプログラムが設定されている', function (this: AssertWorld) {
  addServerEnvironment(this, { GIT_ASKPASS: promptingProgram(this) })
})

Given('git に、認証の情報を取得するほかの方法が設定されていない', function (this: AssertWorld) {
  useBuiltServer(this, emptyHome(this))
})

// ssh のテストダブル。パスフレーズが必要な鍵を使用する ssh を端末から起動したときと同じ条件で、パスフレーズを要求し、認証の失敗で終了する。
// 条件は ssh(1) の SSH_ASKPASS_REQUIRE の説明にある。端末での要求は、askpass での要求と同じファイルに記録する
Given('テーマのリポジトリ用の SSH の鍵に、パスフレーズが設定されている', function (this: AssertWorld) {
  const ssh = writeProgram(this, 'ssh', [
    'prompt="Enter passphrase for key \'id_ed25519\': "',
    'case "$SSH_ASKPASS_REQUIRE" in',
    '  force|prefer) "$SSH_ASKPASS" "$prompt" ;;',
    String.raw`  *) printf '%s\n' "$prompt" >> '${promptLogOf(this)}' ;;`,
    'esac',
    'echo \'git@git.example.com: Permission denied (publickey).\' >&2',
    'exit 255',
  ].join('\n'))
  setThemeUrl(this, SSH_URL)
  setProcessEnvironment(this, { GIT_SSH: ssh })
})

Given('環境変数 `SSH_ASKPASS` に、パスフレーズの入力を要求するプログラムが設定されている', function (this: AssertWorld) {
  setProcessEnvironment(this, { SSH_ASKPASS: promptingProgram(this) })
})

Given('SSH に、パスフレーズを取得するほかの方法が設定されていない', function (this: AssertWorld) {
  setProcessEnvironment(this, { ...emptyHome(this), SSH_AUTH_SOCK: '' })
  useInProcessServer(this)
})

Then('認証の情報の入力が、利用者に要求されない', function (this: AssertWorld) {
  assertNoPrompt(this)
})

Then('パスフレーズの入力が、利用者に要求されない', function (this: AssertWorld) {
  assertNoPrompt(this)
})

Then('Git Credential Manager の認証の画面が表示されない', function (this: AssertWorld) {
  assertNoCredentialPrompt(credentialManagerOf(this))
})

Then('依存のリポジトリの認証に失敗したことが、理由として返る', function (this: AssertWorld) {
  // pnpm 12 は、エラーの文を枠の中で折り返す
  const detail = detailOf(this).replaceAll(/\n[\s│]*/gu, ' ')
  const { origin } = new URL(privateUrlOf(this))
  assert.ok(detail.includes(`could not read Username for '${origin}': terminal prompts disabled`), detail)
})
