/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
// 認証の情報を要求するテーマのリポジトリと、利用者が設定した askpass
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../tools/scenario-runs/src/cucumber/assert/world.js'
import { setThemeUrl, useBuiltServer, useInProcessServer } from './slidev-project.js'
import { placeUnauthorizedRepository } from './theme-repository.js'
import { serverSetupOf, setupServer } from './visual.js'

const SSH_URL = 'ssh://git@git.example.com/team/theme.git'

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
function emptyHome(world: AssertWorld): Readonly<Record<string, string>> {
  const home = path.join(world.runDirectory, 'home')
  mkdirSync(home)
  return { HOME: home, GIT_CONFIG_NOSYSTEM: '1' }
}

// テストのプロセスの中で起動する MCP サーバは、このプロセスの環境変数を読み取る
function setProcessEnvironment(world: AssertWorld, environment: Readonly<Record<string, string>>): void {
  const before = Object.fromEntries(Object.entries(process.env).filter(([name]) => Object.hasOwn(environment, name)))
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
  await placeUnauthorizedRepository(this)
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
