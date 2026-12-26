/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'

const MAIN = path.resolve(import.meta.dirname, '../../../cli/src/main.ts')
const TSX_REGISTER = path.resolve(import.meta.dirname, '../../../../../libs/scenario-runs/src/cucumber/tsx-register.mjs')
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

Given(/^利用者の環境の Node\.js のバージョンが、(\d+\.\d+\.\d+) になっている$/, function (this: AssertWorld, version: string) {
  launches.set(this, { version, exitCode: undefined, stderr: '' })
})

When('Claude Code が、次のコマンドで pecot-tools の MCP サーバを起動する', function (this: AssertWorld, command: string) {
  assert.ok(command.includes('@pecot/tools-mcp'))
  const launch = launchOf(this)
  const child = spawnSync(process.execPath, ['--import', TSX_REGISTER, '--input-type=module', '-e', LAUNCH_SCRIPT, MAIN, launch.version], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: LAUNCH_TIMEOUT_MS,
  })
  launch.exitCode = child.status ?? undefined
  launch.stderr = child.stderr
})

Then('MCP サーバが終了コード 1 で終了する', function (this: AssertWorld) {
  const launch = launchOf(this)
  assert.equal(launch.exitCode, 1, launch.stderr)
})

Then(/^標準エラー出力に、`([^`]+)` が表示される$/, function (this: AssertWorld, line: string) {
  const launch = launchOf(this)
  assert.ok(launch.stderr.includes(line), launch.stderr)
})
