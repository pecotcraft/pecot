/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリの中 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { After, Before } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

/**
textlint を起動して検査する step の制限時間
*/
export const CHECK_STEP = { timeout: 2 * 60 * 1000 }

export interface Violation {
  readonly file: string
  readonly line: number
  readonly column: number
  readonly ruleId: string
}

export interface CommandResult {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number
}

export interface Report {
  readonly violations: readonly Violation[]
  // コマンドで検査したときだけある
  readonly command?: CommandResult
}

export type Level = 'component' | 'component-integration' | 'system'

/**
text-rules で検査する Scenario の状態
*/
export class TextRulesState {
  private readonly temporaryDirectories: string[] = []
  private root = ''
  // シナリオのテストレベルのタグ。検査の方法を決める
  readonly level: Level
  // 検査するファイルの、作業ディレクトリからのパス
  readonly targets: string[] = []
  // BOM の有無と改行の文字。文書を作成する step が使用する
  documentFormat = { file: 'docs/bad.md', byteOrderMark: '', newline: '\n' }
  slideText = ''
  // ファイルの検査と、スライドの検査の結果
  fileReport: Report | undefined
  slideReport: Report | undefined

  constructor(level: Level) {
    this.level = level
  }

  get directory(): string {
    if (this.root === '') this.root = this.temporaryDirectory()
    return this.root
  }

  temporaryDirectory(): string {
    const created = mkdtempSync(path.join(tmpdir(), 'text-rules-features-'))
    const directory = realpathSync(created)
    this.temporaryDirectories.push(directory)
    return directory
  }

  write(file: string, text: string): void {
    const target = path.join(this.directory, file)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, text)
  }

  read(file: string): string {
    return readFileSync(path.join(this.directory, file), 'utf8')
  }

  // 検査するファイルを作成する
  writeTarget(file: string, text: string): void {
    this.write(file, text)
    if (!this.targets.includes(file)) this.targets.push(file)
  }

  // 前の step で作成した、検査するファイルの内容を変更する
  editTarget(edit: (text: string) => string): void {
    const file = this.targets.at(-1)
    assert.ok(file !== undefined, '検査するファイルを作成する Given の step が実行されていない')
    this.write(file, edit(this.read(file)))
  }

  removeTemporaryDirectories(): void {
    for (const directory of this.temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true })
  }
}

const LEVELS: ReadonlyMap<string, Level> = new Map([['@component', 'component'], ['@component-integration', 'component-integration'], ['@system', 'system']])

const STATES = new WeakMap<World, TextRulesState>()

interface Pickle {
  readonly steps: readonly { readonly text: string }[]
  readonly tags: readonly { readonly name: string }[]
}

/**
text-rules で検査する step がある Scenario か
*/
export function isTextRulesScenario(pickle: Pickle): boolean {
  return pickle.steps.some(step => step.text.endsWith('text-rules で検査する'))
}

Before(function (this: World, { pickle }) {
  if (!isTextRulesScenario(pickle)) return
  const level = pickle.tags.map(tag => LEVELS.get(tag.name)).find(found => found !== undefined)
  assert.ok(level !== undefined, 'Scenario に、検査の方法を決めるテストレベルのタグが無い')
  STATES.set(this, new TextRulesState(level))
})

After(function (this: World) {
  STATES.get(this)?.removeTemporaryDirectories()
})

export function stateOf(world: World): TextRulesState {
  const state = STATES.get(world)
  assert.ok(state !== undefined, 'Scenario に、text-rules で検査する step が無い')
  return state
}

// Cucumber Expression は `/`・`()`・`{}` を特別に読むので、step の文を正規表現にして、文字どおりに一致させる
export function literal(text: string): RegExp {
  // eslint-disable-next-line security/detect-non-literal-regexp -- 引数は step の文の定数
  return new RegExp(`^${text.replaceAll(/[.*+?^${}()|[\]\\/]/g, String.raw`\$&`)}$`)
}
