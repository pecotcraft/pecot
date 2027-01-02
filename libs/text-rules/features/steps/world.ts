/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリの中 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { After, Before, setDefaultTimeout, setWorldConstructor, World } from '@cucumber/cucumber'

// コマンドは textlint を起動するので、既定の 5 秒では足りない
setDefaultTimeout(2 * 60 * 1000)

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

export class TextRulesWorld extends World {
  private readonly temporaryDirectories: string[] = []
  private root = ''
  // シナリオのテストレベルのタグ。検査の方法を決める
  level: Level | undefined
  // 検査するファイルの、作業ディレクトリからのパス
  readonly targets: string[] = []
  // BOM の有無と改行の文字。文書を作成する step が使用する
  documentFormat = { file: 'docs/bad.md', byteOrderMark: '', newline: '\n' }
  slideText = ''
  // ファイルの検査と、スライドの検査の結果
  fileReport: Report | undefined
  slideReport: Report | undefined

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

setWorldConstructor(TextRulesWorld)

const LEVELS: readonly Level[] = ['component', 'component-integration', 'system']

for (const level of LEVELS) {
  Before({ tags: `@${level}` }, function (this: TextRulesWorld) {
    this.level = level
  })
}

After(function (this: TextRulesWorld) {
  this.removeTemporaryDirectories()
})

// Cucumber Expression は `/`・`()`・`{}` を特別に読むので、step の文を正規表現にして、文字どおりに一致させる
export function literal(text: string): RegExp {
  // eslint-disable-next-line security/detect-non-literal-regexp -- 引数は step の文の定数
  return new RegExp(`^${text.replaceAll(/[.*+?^${}()|[\]\\/]/g, String.raw`\$&`)}$`)
}
