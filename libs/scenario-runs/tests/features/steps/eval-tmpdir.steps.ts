/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { After, Given, Then, When } from '@cucumber/cucumber'

import { runPluginEval } from '../../../src/infra/plugin-eval.js'
import type { FeatureRunWorld } from './world.js'

// 起動された TMPDIR と、そのディレクトリがあったかを、自分と同じディレクトリのログに書く claude のテストダブル
const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
fs.writeFileSync(path.join(__dirname, 'claude.log'), JSON.stringify({ tmpdir: process.env.TMPDIR, tmpdirExists: fs.existsSync(process.env.TMPDIR) }))
`

interface ClaudeLog {
  readonly tmpdir: string
  readonly tmpdirExists: boolean
}

function isClaudeLog(value: unknown): value is ClaudeLog {
  return typeof value === 'object' && value !== null && 'tmpdir' in value && typeof value.tmpdir === 'string' && 'tmpdirExists' in value && typeof value.tmpdirExists === 'boolean'
}

interface TmpdirState {
  home: string
  xdgCacheHome?: string
  oldDirectory?: string
  newDirectory?: string
  logged?: ClaudeLog
}

const states = new WeakMap<FeatureRunWorld, TmpdirState>()

function stateOf(world: FeatureRunWorld): TmpdirState {
  const found = states.get(world)
  if (found !== undefined) return found
  const created: TmpdirState = { home: path.join(world.runDirectory, 'home') }
  mkdirSync(created.home, { recursive: true })
  states.set(world, created)
  return created
}

function cacheRoot(state: TmpdirState): string {
  return state.xdgCacheHome ?? path.join(state.home, '.cache')
}

function evalRoot(state: TmpdirState): string {
  return path.join(cacheRoot(state), 'pecot', 'eval')
}

function withEnvironment(changes: Readonly<Record<string, string | undefined>>, run: () => void): void {
  const saved: Record<string, string | undefined> = Object.fromEntries(Object.keys(changes).map(key => [key, Reflect.get<NodeJS.ProcessEnv, string>(process.env, key)]))
  const apply = (values: Readonly<Record<string, string | undefined>>): void => {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) Reflect.deleteProperty(process.env, key)
      else Reflect.set(process.env, key, value)
    }
  }
  apply(changes)
  try {
    run()
  }
  finally {
    apply(saved)
  }
}

function aged(directory: string, hours: number): void {
  mkdirSync(directory, { recursive: true })
  const time = new Date(Date.now() - hours * 60 * 60 * 1000)
  utimesSync(directory, time, time)
}

function expectUnder(actual: string, parent: string): void {
  if (path.dirname(actual) !== path.resolve(parent)) throw new Error(`子の TMPDIR が ${parent} の直下にありません: ${actual}`)
}

After(function (this: FeatureRunWorld) {
  if (states.has(this)) rmSync(this.runDirectory, { recursive: true, force: true })
})

Given('親の TMPDIR が `\\/tmp` で、`XDG_CACHE_HOME` が設定されていない', function (this: FeatureRunWorld) {
  stateOf(this)
})

// 実行のディレクトリを根にして、絶対パスのディレクトリを作成する。テスト環境の /var を書き換えないため
Given('`XDG_CACHE_HOME` に絶対パスの `{}` を設定している', function (this: FeatureRunWorld, absolute: string) {
  const state = stateOf(this)
  state.xdgCacheHome = path.join(this.runDirectory, 'root', absolute)
})

Given('キャッシュのディレクトリの下に `pecot\\/eval\\/` が無い', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  if (existsSync(evalRoot(state))) throw new Error(`${evalRoot(state)} があります`)
})

Given('`pecot\\/eval\\/` の下に、24 時間より前に更新したディレクトリと、1 時間前に更新したディレクトリがある', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  state.oldDirectory = path.join(evalRoot(state), 'old')
  state.newDirectory = path.join(evalRoot(state), 'new')
  aged(state.oldDirectory, 25)
  aged(state.newDirectory, 1)
})

// doc string のコマンドの代わりに、コマンドが呼ぶ runPluginEval を claude のテストダブルで直に起動する
When('開発者が次のコマンドで eval を実行する', function (this: FeatureRunWorld, command: string) {
  if (!command.includes(':test-features-eval')) throw new Error(`eval のコマンドではありません: ${command}`)
  const state = stateOf(this)
  mkdirSync(this.fakeBin, { recursive: true })
  writeFileSync(path.join(this.fakeBin, 'claude'), FAKE_CLAUDE)
  chmodSync(path.join(this.fakeBin, 'claude'), 0o755)
  withEnvironment({
    HOME: state.home,
    XDG_CACHE_HOME: state.xdgCacheHome,
    TMPDIR: '/tmp',
    PATH: `${this.fakeBin}${path.delimiter}${process.env['PATH'] ?? ''}`,
  }, () => {
    runPluginEval({ pluginCopy: '/run/pecot-workflow', evalDirectory: 'scenario-eval', caseName: 'w-pr', allowedTools: [], scaffold: false, output: path.join(this.runDirectory, 'eval.json'), cwd: this.runDirectory })
  })
  const log = path.join(this.fakeBin, 'claude.log')
  if (!existsSync(log)) return
  const parsed: unknown = JSON.parse(readFileSync(log, 'utf8'))
  if (!isClaudeLog(parsed)) throw new TypeError(`claude のテストダブルのログの形ではありません: ${log}`)
  state.logged = parsed
})

Then('子の環境変数の TMPDIR が `~\\/.cache\\/pecot\\/eval\\/` の下のディレクトリになる', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  if (state.logged?.tmpdirExists !== true) throw new Error(`子の TMPDIR がありませんでした: ${JSON.stringify(state.logged)}`)
  expectUnder(state.logged.tmpdir, path.join(state.home, '.cache', 'pecot', 'eval'))
})

Then('実行の後に、そのディレクトリが削除されている', function (this: FeatureRunWorld) {
  const { logged } = stateOf(this)
  if (logged === undefined || existsSync(logged.tmpdir)) throw new Error(`子の TMPDIR が残っています: ${String(logged?.tmpdir)}`)
})

Then(/^子の環境変数の TMPDIR が `(\/[^`]*)` の下のディレクトリになる$/u, function (this: FeatureRunWorld, absolute: string) {
  const { logged } = stateOf(this)
  if (logged?.tmpdirExists !== true) throw new Error(`子の TMPDIR がありませんでした: ${JSON.stringify(logged)}`)
  expectUnder(logged.tmpdir, path.join(this.runDirectory, 'root', absolute))
})

Then('`pecot\\/eval\\/` が作成されている', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  if (!existsSync(evalRoot(state))) throw new Error(`${evalRoot(state)} がありません`)
})

Then('`claude plugin eval` が起動される', function (this: FeatureRunWorld) {
  if (stateOf(this).logged === undefined) throw new Error('claude が起動されていません')
})

Then('24 時間より前に更新したディレクトリが削除されている', function (this: FeatureRunWorld) {
  const { oldDirectory } = stateOf(this)
  if (oldDirectory === undefined || existsSync(oldDirectory)) throw new Error(`24 時間より前に更新したディレクトリが残っています: ${String(oldDirectory)}`)
})

Then('1 時間前に更新したディレクトリが残っている', function (this: FeatureRunWorld) {
  const { newDirectory } = stateOf(this)
  if (newDirectory === undefined || !existsSync(newDirectory)) throw new Error(`1 時間前に更新したディレクトリがありません: ${String(newDirectory)}`)
})
