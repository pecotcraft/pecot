import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import type { Linter } from 'eslint'

import { After, setDefaultTimeout, setWorldConstructor, World } from '@cucumber/cucumber'

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..')

// vitest を子プロセスで動かすので、既定の 5 秒では足りない
setDefaultTimeout(5 * 60 * 1000)

export interface CommandResult {
  readonly status: number | null
  readonly stdout: string
  readonly stderr: string
}

export class LivingDocumentsWorld extends World {
  // vitest を実行する一時の project
  directory = ''
  command: CommandResult | undefined
  // ESLint の flat config のブロックと、検査の報告の文
  lintConfig: readonly Linter.Config[] = []
  lintMessages: readonly string[] = []
}

setWorldConstructor(LivingDocumentsWorld)

After(function (this: LivingDocumentsWorld) {
  if (this.directory !== '') rmSync(this.directory, { recursive: true, force: true })
})

export function temporaryDirectory(): string {
  return mkdtempSync(path.join(tmpdir(), 'living-docs-features-'))
}

export function writeText(root: string, relative: string, text: string): void {
  const target = path.join(root, relative)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, text)
}

// doc string のコマンドを、シェルを通さずに起動する。`KEY=value` の前置きは環境変数にし、`$NAME` は置き換える
export function runDocumentString(documentString: string, variables: Readonly<Record<string, string>>, workingDirectory = REPO_ROOT): CommandResult {
  const tokens = (documentString.match(/"[^"]*"|\S+/g) ?? []).map(token => token.replaceAll(/^"|"$/g, ''))
  const replaced = tokens.map(token => token.replaceAll(/\$([A-Z]+)/g, (whole, name: string) => variables[name] ?? whole))
  const environment: Record<string, string> = {}
  while (replaced[0] !== undefined && /^[A-Z_]+=/.test(replaced[0])) {
    const [key = '', ...value] = (replaced.shift() ?? '').split('=')
    environment[key] = value.join('=')
  }
  const [command = '', ...arguments_] = replaced
  // nx が設定する FORCE_COLOR を渡さない。NO_COLOR と両方があると、Node.js が標準エラーに警告を出力する
  // nx の target の名前も渡さない。vitest のシナリオは、nx を使用するかどうかを doc string で指定する
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'FORCE_COLOR' && !key.startsWith('NX_TASK_TARGET_')))
  const run = spawnSync(command, arguments_, { cwd: workingDirectory, env: { ...inherited, ...environment }, encoding: 'utf8' })
  return { status: run.status, stdout: run.stdout, stderr: run.stderr }
}

// Cucumber Expression は `/`・`()`・`{}` を特別に読むので、step の文を正規表現にして、文字どおりに一致させる
export function literal(text: string): RegExp {
  // eslint-disable-next-line security/detect-non-literal-regexp -- 引数は step の文の定数
  return new RegExp(`^${text.replaceAll(/[.*+?^${}()|[\]\\/]/g, String.raw`\$&`)}$`)
}
