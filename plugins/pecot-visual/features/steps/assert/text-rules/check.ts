import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'

import { lintText } from '../../../../../../libs/text-rules/index.js'
import { main, REAL_DEPS } from '../../../../../../libs/text-rules/src/main.js'
import { lintAll } from '../../../../../../libs/text-rules/tests/helpers/strings.js'
import type { CommandResult, Report, TextRulesState, Violation } from './state.js'

const BIN = path.resolve(import.meta.dirname, '../../../../../../libs/text-rules/dist/bin/pecot-text-lint.js')

/* eslint-disable @typescript-eslint/require-await -- textlint の型に合わせて Promise を返す */
async function isIgnored(): Promise<boolean> {
  return false
}

async function nothingIgnored(): Promise<typeof isIgnored> {
  return isIgnored
}
/* eslint-enable @typescript-eslint/require-await */

function runBin(argv: readonly string[], cwd: string): CommandResult {
  // nx が設定する FORCE_COLOR を渡さない。NO_COLOR と両方があると、Node.js が標準エラーに警告を出力する
  const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'FORCE_COLOR'))
  const run = spawnSync(process.execPath, [BIN, ...argv], { cwd, env: environment, encoding: 'utf8' })
  assert.equal(run.error, undefined)
  return { stdout: run.stdout, stderr: run.stderr, exitCode: run.status ?? -1 }
}

// 作業ディレクトリを変更せずに、一時ディレクトリのファイルを読ませる。除外の判定は @system の Scenario が確かめる
async function runMain(argv: readonly string[], cwd: string): Promise<CommandResult> {
  let stdout = ''
  let stderr = ''
  const exitCode = await main(argv, {
    ...REAL_DEPS,
    readFile: async file => await REAL_DEPS.readFile(path.resolve(cwd, file)),
    ignoreCheck: nothingIgnored,
    stdout: (text) => {
      stdout += text
    },
    stderr: (text) => {
      stderr += text
    },
  })
  return { stdout, stderr, exitCode }
}

const LINE = /^(\S+):(\d+):(\d+) (\S+) \S/

// 標準出力の行を違反として読む。形式に合わない行があると失敗する
function violationsIn(stdout: string): readonly Violation[] {
  return stdout.split('\n').filter(line => line !== '').map((line) => {
    const [, file = '', row, column, ruleId = ''] = LINE.exec(line) ?? []
    assert.notEqual(file, '', `違反の形式ではない行: ${line}`)
    return { file, line: Number(row), column: Number(column), ruleId }
  })
}

async function lintStrings(state: TextRulesState): Promise<Report> {
  const [file, ...rest] = state.targets
  assert.ok(file !== undefined && rest.length === 0, '@component の Scenario では、1 つのファイルだけを検査する')
  const hits = await lintAll(state.read(file), path.extname(file))
  return { violations: hits.map(({ line, column, ruleId }) => ({ file, line, column, ruleId })) }
}

/**
検査するファイルを、シナリオのテストレベルの方法で検査する
*/
export async function checkFiles(state: TextRulesState, argv: readonly string[] = state.targets): Promise<void> {
  assert.notEqual(argv.length, 0, '検査するファイルを作成する Given の step が実行されていない')
  if (state.level === 'component') {
    state.fileReport = await lintStrings(state)
    return
  }
  const command = state.level === 'system' ? runBin(argv, state.directory) : await runMain(argv, state.directory)
  state.fileReport = { violations: violationsIn(command.stdout), command }
}

/**
スライドの検査と同じ関数で、文字列を検査する
*/
export async function checkSlide(state: TextRulesState, text: string, mode: 'fragment' | 'markdown'): Promise<void> {
  const findings = await lintText(text, mode)
  state.slideReport = { violations: findings.map(({ line, column, ruleId }) => ({ file: '', line, column, ruleId })) }
}
