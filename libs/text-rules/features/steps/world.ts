/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリの中 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { After, Before, setDefaultTimeout, setWorldConstructor, World } from '@cucumber/cucumber'

import type { TextFinding } from '../../index.js'
import type { Hit } from '../../tests/helpers/strings.js'

// フックは textlint を起動するので、既定の 5 秒では足りない
setDefaultTimeout(2 * 60 * 1000)

export interface CommandResult {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number
}

export class TextRulesWorld extends World {
  private readonly temporaryDirectories: string[] = []
  private root = ''
  private commandResult: CommandResult | undefined
  // @system の Scenario は、ビルドしたコマンドを子プロセスで実行する
  isSystem = false
  // lintText に渡す文字列。前提の step が用意し、When の doc string と一致することを確かめる
  slideText = ''
  // Markdown の文書と Python の文字列の両方に記載する内容
  content = ''
  findings: readonly TextFinding[] = []

  featureText = ''
  hits: readonly Hit[] = []
  error: unknown = undefined
  repository = ''
  hookOutput = ''
  hookExitCode = 0

  get directory(): string {
    if (this.root === '') this.root = this.temporaryDirectory()
    return this.root
  }

  get result(): CommandResult {
    assert.ok(this.commandResult, 'コマンドを実行する When の step が実行されていない')
    return this.commandResult
  }

  set result(result: CommandResult) {
    this.commandResult = result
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

  // rmSync はシンボリックリンクをたどらないので、リンク先のこのリポの libs/text-rules と node_modules は残る
  removeTemporaryDirectories(): void {
    for (const directory of this.temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true })
  }
}

setWorldConstructor(TextRulesWorld)

Before({ tags: '@system' }, function (this: TextRulesWorld) {
  this.isSystem = true
})

After(function (this: TextRulesWorld) {
  this.removeTemporaryDirectories()
})

// Cucumber Expression は `/`・`()`・`{}` を特別に読むので、step の文を正規表現にして、文字どおりに一致させる
export function literal(text: string): RegExp {
  // eslint-disable-next-line security/detect-non-literal-regexp -- 引数は step の文の定数
  return new RegExp(`^${text.replaceAll(/[.*+?^${}()|[\]\\/]/g, String.raw`\$&`)}$`)
}
