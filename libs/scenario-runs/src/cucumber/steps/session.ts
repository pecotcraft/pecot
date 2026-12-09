/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { runThread } from '../session-run.js'
import { REPO_ROOT } from '../world.js'
import type { ScenarioWorld } from '../world.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// 試験のスレッドは、clone したリポの plugins/ からプラグインを読み込む。読み込んだかは init で確かめる
Given('利用者がクラウドのスレッドで {word} を読み込んでいる', function (this: ScenarioWorld, plugin: string) {
  this.plugins.push(plugin)
})

Given('流す先に手元のディレクトリを使う', function (this: ScenarioWorld) {
  mkdirSync(this.childCwd, { recursive: true })
})

When('利用者が次の依頼を送る', async function (this: ScenarioWorld, block: string) {
  await runThread(this, this.fill(block))
})

When('利用者が次のコマンドを実行する', function (this: ScenarioWorld, block: string) {
  const lines = block.split('\n').map(text => text.trim()).filter(text => text !== '')
  mkdirSync(this.runDirectory, { recursive: true })
  for (const [index, line] of lines.entries()) {
    this.commands.push(line)
    const script = path.join(this.runDirectory, `command-${String(index + 1)}.sh`)
    writeFileSync(script, `${line}\n`)
    const run = spawnSync('bash', [script], { cwd: REPO_ROOT, encoding: 'utf8' })
    this.commandOutput += `${run.stdout}${run.stderr}`
    this.commandExitCode = run.status ?? 1
    // 失敗した行の終了コードを Then に残す
    if (this.commandExitCode !== 0) {
      break
    }
  }
  this.attach(this.commandOutput, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
})

Then('system\\/init で {word} が connected になる', function (this: ScenarioWorld, server: string) {
  const init = this.lines.find(line => isRecord(line) && line['type'] === 'system' && line['subtype'] === 'init')
  const servers = isRecord(init) && Array.isArray(init['mcp_servers']) ? init['mcp_servers'].filter(entry => isRecord(entry)) : []
  const found = servers.find(entry => entry['name'] === server || String(entry['name']).endsWith(`:${server}`))
  if (found?.['status'] !== 'connected') {
    throw new Error(`${server} が connected でありません: ${JSON.stringify(servers)}`)
  }
})
