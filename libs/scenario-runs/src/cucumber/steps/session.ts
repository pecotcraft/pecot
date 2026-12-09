/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { calledSkills, toolCalls } from '../../domain/stream.js'
import { runCopilot } from '../../infra/run-copilot.js'
import { hasObservedSession, runThread } from '../session-run.js'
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

// 試験のスレッドは、clone したリポの plugins/ からプラグインを読み込む。読み込んだかは init で確かめる
Given('利用者がクラウドのスレッドで {word} を読み込んでいる', function (this: ScenarioWorld, plugin: string) {
  this.plugins.push(plugin)
})

// 本番の作業の観測の前提。記録を取るスレッドが場面を選ぶ手がかりで、テストの側は何もしない
Given('本番の作業の前提として、{}', function (this: ScenarioWorld, premise: string) {
  this.attach(premise, { mediaType: 'text/plain', fileName: '本番の作業の前提' })
})

Given('流す先に手元のディレクトリを使う', function (this: ScenarioWorld) {
  mkdirSync(this.childCwd, { recursive: true })
})

When('利用者が次の依頼を送る', async function (this: ScenarioWorld, block: string) {
  const prompt = this.fill(block)
  if (this.cli === 'thread') {
    await runThread(this, prompt)
    return
  }
  this.streamFile = path.join(this.runDirectory, 'stream.jsonl')
  const result = await runCopilot({
    pluginDirs: this.pluginDirs,
    prompt,
    cwd: this.childCwd,
    outputFile: this.streamFile,
    agent: this.copilotAgent,
    useOfficialMcp: this.sandbox !== undefined,
  })
  this.lines = result.lines
  this.attach(prompt, { mediaType: 'text/plain', fileName: '子のセッションへの入力' })
})

// 本番の作業で利用者が送った発言の場面を観測する。場面がまだ無ければ skip にし、記録を作らない
When('利用者が本番の作業で次の発言を順に送った', async function (this: ScenarioWorld, block: string) {
  const utterances = block.split(/^\s*---\s*$/m).map(text => text.trim()).filter(text => text !== '')
  return await hasObservedSession(this, utterances) ? undefined : 'skipped'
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
