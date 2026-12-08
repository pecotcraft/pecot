/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { copyPlugin } from '../../infra/copy-plugin.js'
import { runClaude } from '../../infra/run-claude.js'
import { REPO_ROOT } from '../world.js'
import type { ScenarioWorld } from '../world.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function toolUses(lines: readonly unknown[]): Record<string, unknown>[] {
  const uses: Record<string, unknown>[] = []
  for (const line of lines) {
    if (!isRecord(line) || line['type'] !== 'assistant' || !isRecord(line['message'])) {
      continue
    }
    const content = line['message']['content']
    if (!Array.isArray(content)) {
      continue
    }
    for (const block of content) {
      if (isRecord(block) && block['type'] === 'tool_use') {
        uses.push(block)
      }
    }
  }
  return uses
}

function resultLine(lines: readonly unknown[]): Record<string, unknown> | undefined {
  return lines.filter(line => isRecord(line)).findLast(line => line['type'] === 'result')
}

Given('利用者がクラウドのスレッドで {word} を読み込んでいる', function (this: ScenarioWorld, plugin: string) {
  this.pluginDirs.push(copyPlugin({ repoRoot: REPO_ROOT, name: plugin, runDirectory: this.runDirectory }))
})

Given('流す先に手元のディレクトリを使う', function (this: ScenarioWorld) {
  mkdirSync(this.childCwd, { recursive: true })
})

When('利用者が次の依頼を送る', async function (this: ScenarioWorld, prompt: string) {
  this.streamFile = path.join(this.runDirectory, 'stream.jsonl')
  const result = await runClaude({ pluginDirs: this.pluginDirs, prompt, cwd: this.childCwd, streamFile: this.streamFile })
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
  const called = toolUses(this.lines)
    .filter(use => use['name'] === 'Skill' && isRecord(use['input']))
    .map(use => (isRecord(use['input']) ? String(use['input']['skill']) : ''))
  if (called.every(name => !(name === skill || name.endsWith(`:${skill}`)))) {
    throw new Error(`${skill} スキルが呼び出されていません。呼び出したスキル: ${called.join(', ') || 'なし'}`)
  }
})

Then('子のセッションがエラー無く答える', function (this: ScenarioWorld) {
  const result = resultLine(this.lines)
  if (result === undefined) {
    throw new Error('子のセッションの出力に result がありません')
  }
  if (result['is_error'] !== false || result['subtype'] !== 'success') {
    throw new Error(`子のセッションがエラーで終わりました: ${String(result['subtype'])}`)
  }
})
