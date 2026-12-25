import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'

import { main, REAL_DEPS } from '../../src/main.js'
import type { CommandResult, TextRulesWorld } from './world.js'

const BIN = path.resolve(import.meta.dirname, '../../dist/bin/pecot-text-lint.js')

export interface Violation {
  readonly file: string
  readonly line: number
  readonly column: number
  readonly ruleId: string
}

/* eslint-disable @typescript-eslint/require-await -- textlint の型に合わせて Promise を返す */
async function isIgnored(): Promise<boolean> {
  return false
}

async function nothingIgnored(): Promise<typeof isIgnored> {
  return isIgnored
}
/* eslint-enable @typescript-eslint/require-await */

function runBin(argv: readonly string[], cwd: string): CommandResult {
  const run = spawnSync(process.execPath, [BIN, ...argv], { cwd, encoding: 'utf8' })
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

export async function runCommand(world: TextRulesWorld, line: string): Promise<void> {
  const [program, ...argv] = line.replaceAll('$DIRECTORY', () => world.directory).split(' ')
  assert.equal(program, 'pecot-text-lint', `doc string のコマンドが一覧に無い: ${line}`)
  world.result = world.isSystem ? runBin(argv, world.directory) : await runMain(argv, world.directory)
}

const LINE = /^(\S+):(\d+):(\d+) (\S+) \S/

/**
標準出力の行を違反として読む。形式に合わない行があると失敗する
*/
export function violationsOf(world: TextRulesWorld): readonly Violation[] {
  return world.result.stdout.split('\n').filter(line => line !== '').map((line) => {
    const [, file = '', row, column, ruleId = ''] = LINE.exec(line) ?? []
    assert.notEqual(file, '', `違反の形式ではない行: ${line}`)
    return { file, line: Number(row), column: Number(column), ruleId }
  })
}
