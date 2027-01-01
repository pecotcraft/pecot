/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリ */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import type { HookWorld } from './world.ts'

// check-features を通る Scenario の step。Given・When（doc string 付き）・Then を持つ
export const STEPS: readonly string[] = [
  '      Given 前提がある',
  '      When 利用者が次のコマンドを実行する',
  '        """',
  '        echo ok',
  '        """',
  '      Then 結果が出る',
]

export function ruleLines(tags: readonly string[], title: string, children: readonly string[]): string[] {
  return [...tags.map(tag => `  ${tag}`), `  Rule: ${title}`, '', ...children, '']
}

function linesOf(world: HookWorld): string[] {
  return readFileSync(path.join(world.repository, world.subject), 'utf8').split('\n')
}

export function lineOf(world: HookWorld, text: string): number {
  const index = linesOf(world).findIndex(line => line.trim().split(/\s+/u).includes(text))
  if (index === -1) throw new Error(`${world.subject} に ${text} の行がありません`)
  return index + 1
}

// check-features の出力は `error: <パス>:<行>: <文言> (see ...)`。パスは、リポジトリからの相対か絶対
function messages(world: HookWorld): string[] {
  const lines = world.output.replaceAll(`${world.repository}/`, '').split('\n')
  return lines.filter(line => line !== '').map(line => line.replace(/ \(see .*\)$/u, ''))
}

export function shownAtLines(world: HookWorld, lines: readonly number[], message: string): void {
  const all = new Set(messages(world))
  const missing = lines.map(line => `error: ${world.subject}:${String(line)}: ${message}`).filter(expected => !all.has(expected))
  assert.deepEqual(missing, [], world.output)
}

export function scenarioLineNumbers(world: HookWorld): number[] {
  return linesOf(world).flatMap((line, index) => /^\s*Scenario:/u.test(line) ? index + 1 : [])
}
