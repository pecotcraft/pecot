/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
// @system の Scenario で、外部のソフトウェアの代わりに、build した MCP サーバへ渡すテストダブル
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Before } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../tools/scenario-runs/src/cucumber/assert/world.js'
import { isTextRulesScenario } from './text-rules/state.js'

const DOUBLES = path.resolve(import.meta.dirname, '../doubles')
const COMMANDS: ReadonlyMap<string, string> = new Map([
  ['git', path.resolve(import.meta.dirname, '../../../../../tools/ci/features/steps/doubles/git.mjs')],
  ['jq', path.join(DOUBLES, 'jq.mjs')],
  ['npm', path.join(DOUBLES, 'npm.mjs')],
  ['pnpm', path.join(DOUBLES, 'pnpm.mjs')],
])
// 製品が @system の Scenario で実行しないコマンド。実行すると、終了コード 97 で失敗する
const REFUSED = ['npx', 'corepack', 'soffice', 'libreoffice', 'google-chrome', 'chromium']

export interface GitResponse {
  readonly stdout?: string
  readonly stderr?: string
  readonly status?: number
  /**
  fetch で取得する内容があるディレクトリ
  */
  readonly fetched?: string
  /**
  直前の fetch で取得した内容を、作業ディレクトリに写す
  */
  readonly checksOut?: boolean
}

const directories = new WeakMap<AssertWorld, string>()

export function isSystem(world: AssertWorld): boolean {
  return directories.has(world)
}

function directoryOf(world: AssertWorld): string {
  const directory = directories.get(world)
  if (directory === undefined) throw new Error('テストダブルは @system の Scenario だけで使用できます')
  return directory
}

/**
MCP サーバに渡す環境変数。@system の Scenario でなければ空にする
*/
export function doubledEnvironment(world: AssertWorld): Readonly<Record<string, string>> {
  if (!isSystem(world)) return {}
  const root = directoryOf(world)
  return {
    PATH: [path.join(root, 'bin'), path.dirname(process.execPath), '/usr/bin', '/bin'].join(path.delimiter),
    NODE_OPTIONS: `--import=${path.join(DOUBLES, 'chromium-hook.mjs')}`,
    LAUNCH_EDITOR: path.join(root, 'bin', 'editor'),
    CHROMIUM_DOUBLE: path.join(root, 'chromium'),
    CHROMIUM_DOUBLE_PROJECT: path.join(world.childCwd, 'talk'),
    GIT_DOUBLE: path.join(root, 'git'),
    NPM_DOUBLE: path.join(root, 'npm'),
  }
}

/**
git のコマンドの引数の行ごとの応答を、今の応答に追加する。同じ行の応答は置き換える
*/
export function respondGit(world: AssertWorld, responses: Readonly<Record<string, readonly GitResponse[]>>): void {
  const file = path.join(directoryOf(world), 'git', 'responses.json')
  const current: unknown = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, JSON.stringify({ ...(typeof current === 'object' && current), ...responses }))
}

/**
headless shell をダウンロードしていない状態にする
*/
export function removeChromium(world: AssertWorld): void {
  rmSync(path.join(directoryOf(world), 'chromium', 'installed'))
}

/**
テストダブルが記録した、npm・playwright・エディタのコマンドの引数の行
*/
export function callsOf(world: AssertWorld, double: 'npm/calls.log' | 'chromium/cli-calls.log' | 'editor/calls.log'): readonly string[] {
  return readFileSync(path.join(directoryOf(world), double), 'utf8').split('\n').filter(line => line !== '')
}

function writeCommand(file: string, script: string): void {
  writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 })
}

Before({ tags: '@system and not @eval', name: '外部のソフトウェアをテストダブルに替える' }, function (this: AssertWorld, { pickle }) {
  // pecot-text-lint は、テストダブルに替えるソフトウェアを使用しない
  if (isTextRulesScenario(pickle)) return
  const root = path.join(this.runDirectory, 'doubles')
  const bin = path.join(root, 'bin')
  for (const name of ['bin', 'chromium', 'editor', 'git', 'npm']) mkdirSync(path.join(root, name), { recursive: true })
  for (const [name, file] of COMMANDS) writeCommand(path.join(bin, name), `exec "${process.execPath}" "${file}" "$@"`)
  for (const name of REFUSED) writeCommand(path.join(bin, name), `echo "@system の Scenario で ${name} を実行した" >&2\nexit 97`)
  writeCommand(path.join(bin, 'editor'), `echo "$@" >> "${path.join(root, 'editor', 'calls.log')}"`)
  writeFileSync(path.join(root, 'editor', 'calls.log'), '')
  writeFileSync(path.join(root, 'git', 'responses.json'), '{}')
  writeFileSync(path.join(root, 'chromium', 'installed'), '')
  directories.set(this, root)
  // step 定義が起動するコマンドも、テストダブルにする
  const saved = process.env['PATH'] ?? ''
  process.env['PATH'] = `${bin}${path.delimiter}${saved}`
  this.afterScenario.push(() => {
    process.env['PATH'] = saved
    return Promise.resolve()
  })
})
