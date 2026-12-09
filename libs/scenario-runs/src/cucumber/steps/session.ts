/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { calledSkills, toolCalls } from '../../domain/stream.js'
import { copyPlugin } from '../../infra/copy-plugin.js'
import { runClaude } from '../../infra/run-claude.js'
import { runCopilot } from '../../infra/run-copilot.js'
import { REPO_ROOT } from '../world.js'
import type { ScenarioWorld } from '../world.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function resultLine(lines: readonly unknown[]): Record<string, unknown> | undefined {
  return lines.filter(line => isRecord(line)).findLast(line => line['type'] === 'result')
}

function isToolNamed(name: string, tool: string): boolean {
  return name === tool || name.endsWith(`__${tool}`) || name.endsWith(`-${tool}`)
}

Given('利用者がクラウドのスレッドで {word} を読み込んでいる', function (this: ScenarioWorld, plugin: string) {
  this.pluginDirs.push(copyPlugin({ repoRoot: REPO_ROOT, name: plugin, runDirectory: this.runDirectory }))
})

Given('流す先に手元のディレクトリを使う', function (this: ScenarioWorld) {
  mkdirSync(this.childCwd, { recursive: true })
})

When('利用者が次の依頼を送る', async function (this: ScenarioWorld, block: string) {
  const prompt = this.fill(block)
  this.streamFile = path.join(this.runDirectory, 'stream.jsonl')
  const result = this.cli === 'copilot'
    ? await runCopilot({
        pluginDirs: this.pluginDirs,
        prompt,
        cwd: this.childCwd,
        outputFile: this.streamFile,
        agent: this.copilotAgent,
        useOfficialMcp: this.sandbox !== undefined,
        environment: this.copilotEnvironment,
      })
    : await runClaude({ pluginDirs: this.pluginDirs, prompt, cwd: this.childCwd, streamFile: this.streamFile })
  this.lines = result.lines
  this.attach(prompt, { mediaType: 'text/plain', fileName: '子のセッションへの入力' })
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

Then('子のセッションが {word} スキルを呼び出す', function (this: ScenarioWorld, skill: string) {
  const called = calledSkills(this.lines)
  if (called.every(name => !(name === skill || name.endsWith(`:${skill}`)))) {
    throw new Error(`${skill} スキルが呼び出されていません。呼び出したスキル: ${called.join(', ') || 'なし'}`)
  }
})

Then('子のセッションが {word} のツールを呼び出す', function (this: ScenarioWorld, tool: string) {
  const names = toolCalls(this.lines).map(call => call.name)
  if (names.every(name => !isToolNamed(name, tool))) {
    throw new Error(`${tool} のツールが呼び出されていません。呼び出したツール: ${[...new Set(names)].join(', ') || 'なし'}`)
  }
})

Then('子のセッションが {word} のツールを呼び出さない', function (this: ScenarioWorld, tool: string) {
  const called = toolCalls(this.lines).filter(call => isToolNamed(call.name, tool))
  if (called.length > 0) {
    throw new Error(`${tool} のツールが ${String(called.length)} 回呼び出されました: ${JSON.stringify(called.map(call => call.input))}`)
  }
})

Then('子のセッションがエラー無く答える', function (this: ScenarioWorld) {
  const result = resultLine(this.lines)
  if (result === undefined) {
    throw new Error('子のセッションの出力に result がありません')
  }
  // Copilot CLI の result は、成否を持たない終わりの印
  if (this.cli === 'copilot') {
    const failed = this.lines.filter(line => isRecord(line) && line['type'] === 'tool.execution_complete' && isRecord(line['data']) && line['data']['success'] === false)
    if (failed.length > 0) throw new Error(`失敗したツールの実行が ${String(failed.length)} 件あります`)
    return
  }
  if (result['is_error'] !== false || result['subtype'] !== 'success') {
    throw new Error(`子のセッションがエラーで終わりました: ${String(result['subtype'])}`)
  }
})

Then('system\\/init で {word} が connected になる', function (this: ScenarioWorld, server: string) {
  const init = this.lines.find(line => isRecord(line) && line['type'] === 'system' && line['subtype'] === 'init')
  const servers = isRecord(init) && Array.isArray(init['mcp_servers']) ? init['mcp_servers'].filter(entry => isRecord(entry)) : []
  const found = servers.find(entry => entry['name'] === server || String(entry['name']).endsWith(`:${server}`))
  if (found?.['status'] !== 'connected') {
    throw new Error(`${server} が connected でありません: ${JSON.stringify(servers)}`)
  }
})
