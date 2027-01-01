/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { MINIMUM_NODE_VERSIONS } from '../../../cli/src/node-runtime.js'

const REGISTRATION = path.resolve(import.meta.dirname, '../../../.mcp.json')
const LAUNCH_COMMAND = '"command": "npx", "args": [ "--prefix=${CLAUDE_PLUGIN_DATA}", "-y", "@pecot/tools-mcp@'
const MAIN = path.resolve(import.meta.dirname, '../../../cli/src/main.ts')
const TSX_REGISTER = path.resolve(import.meta.dirname, '../../../../../libs/repo/scenario-runs/src/cucumber/tsx-register.mjs')
const LAUNCH_TIMEOUT_MS = 60_000
// 起動ファイルの main に、Scenario が指定したバージョンを渡す。起動を許可するバージョンでは、標準入力が閉じているのでサーバが終了コード 0 で終了する
const LAUNCH_SCRIPT = [
  'import { pathToFileURL } from "node:url"',
  'const { main } = await import(pathToFileURL(process.argv[1]).href)',
  'await main(process.argv[2])',
].join('\n')

export interface Launch {
  readonly version: string
  exitCode: number | undefined
  stderr: string
}

const launches = new WeakMap<AssertWorld, Launch>()

/**
Scenario が指定した Node.js のバージョンと、起動の結果
*/
export function launchOf(world: AssertWorld): Launch {
  const launch = launches.get(world)
  assert.ok(launch, 'Given で Node.js のバージョンを指定していません')
  return launch
}

/**
最小バージョンの 1 つ前のバージョン。パッチが 0 のときは、1 つ前のマイナーバージョンにする
*/
function versionBefore(major: number): string {
  const minimum = new Map(Object.entries(MINIMUM_NODE_VERSIONS)).get(String(major))
  assert.ok(minimum, `${String(major)} 系の最小バージョンの定義がありません`)
  const [, minor = 0, patch = 0] = minimum.split('.').map(Number)
  assert.ok(minor > 0 || patch > 0, `${minimum} より古い ${String(major)} 系のバージョンがありません`)
  const before = patch > 0 ? [minor, patch - 1] : [minor - 1, 0]
  return [major, ...before].map(String).join('.')
}

/**
必要なバージョンの案内に含まれる、メジャーバージョンごとの最小バージョンの文
*/
export function minimumLines(): string[] {
  return Object.entries(MINIMUM_NODE_VERSIONS).map(([major, version]) => `${major}.x: ${version} or later`)
}

Given(/^利用者の環境の Node\.js が、(\d+) 系の最小バージョンの 1 つ前のバージョンになっている$/, function (this: AssertWorld, major: number) {
  launches.set(this, { version: versionBefore(major), exitCode: undefined, stderr: '' })
})

When('Claude Code が、pecot-tools の MCP サーバを起動する', function (this: AssertWorld) {
  // Claude Code は、この登録のコマンドで起動する。Scenario では、コマンドが実行する main に Node.js のバージョンを渡す
  const registration = readFileSync(REGISTRATION, 'utf8').replaceAll(/\s+/g, ' ')
  assert.ok(registration.includes(LAUNCH_COMMAND), registration)
  const launch = launchOf(this)
  const child = spawnSync(process.execPath, ['--import', TSX_REGISTER, '--input-type=module', '-e', LAUNCH_SCRIPT, MAIN, launch.version], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: LAUNCH_TIMEOUT_MS,
  })
  launch.exitCode = child.status ?? undefined
  launch.stderr = child.stderr
})

Then('MCP サーバが、起動に失敗して終了する', function (this: AssertWorld) {
  const launch = launchOf(this)
  assert.equal(launch.exitCode, 1, launch.stderr)
})

Then('標準エラー出力に、メジャーバージョンごとの最小バージョンが表示される', function (this: AssertWorld) {
  const launch = launchOf(this)
  for (const line of minimumLines()) assert.ok(launch.stderr.includes(line), launch.stderr)
})
