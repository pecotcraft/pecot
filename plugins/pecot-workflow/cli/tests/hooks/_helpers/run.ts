// shell の起動。spawnSync を使う。タイムアウトは 25 秒で、超えたら throw する。
// stdout・stderr は Node の復号のまま返し、改行（\r\n）は直さない。
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { constants } from 'node:os'
import path from 'node:path'

import { attachOutput } from '../../../../../../libs/repo/living-docs/src/vitest/attach.js'
import { scratchDirectory } from './environment.js'
import type { EnvironmentOverrides, HookCase } from './environment.js'
import { hooksDirectory } from './paths.js'
import { jsonDumps } from './text.js'
import { stepSync } from '../../_helpers/step.js'

const TIMEOUT_MS = 25_000
// 既定の 1 MiB を超えると子が止まるので広げる。
const MAX_BUFFER = 64 * 1024 * 1024

export interface RunOptions {
  readonly stdin?: string
  readonly cwd?: string
  readonly env?: EnvironmentOverrides
}

export interface RunResult {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}

function description(command: string, argv: readonly string[]): string {
  return [command, ...argv].join(' ').slice(0, 200)
}

// シグナルで終わった子は、負の値にする。
function exitCodeOf(status: number | null, signal: NodeJS.Signals | null): number {
  if (status !== null) return status
  if (signal === null) return -1
  const entry = Object.entries(constants.signals).find(([name]) => name === signal)
  return -(entry?.[1] ?? 0)
}

// shellFile が書いた手順。名前がハッシュなので、step の名前に出さない。
const shellFiles = new Set<string>()

// git の -C・-c は値を 1 つ取る。
const GIT_OPTIONS_WITH_VALUE = new Set(['-C', '-c'])

function gitSubcommand(argv: readonly string[]): string | undefined {
  let shouldSkipValue = false
  for (const argument of argv) {
    if (shouldSkipValue) shouldSkipValue = false
    else if (GIT_OPTIONS_WITH_VALUE.has(argument)) shouldSkipValue = true
    else if (!argument.startsWith('-')) return argument
  }
  return undefined
}

// 一時のパスを名前に入れないよう、コマンドとスクリプトは basename にする。
function stepName(command: string, argv: readonly string[]): string {
  const name = path.basename(command)
  if (name === 'git') {
    const subcommand = gitSubcommand(argv)
    return subcommand === undefined ? 'git を打つ' : `git ${subcommand} を打つ`
  }
  const script = argv[0]
  if (name !== 'bash' || script === undefined || script.startsWith('-')) return `${name} を起動する`
  return shellFiles.has(script) ? 'bash の手順を動かす' : `${path.basename(script)} を動かす`
}

function runNamed(name: string, hookCase: HookCase, command: string, argv: readonly string[], options: RunOptions): RunResult {
  const result = stepSync(name, () => {
    const spawned = spawnSync(command, argv, {
      input: options.stdin,
      cwd: options.cwd ?? hookCase.temporaryPath,
      env: hookCase.composeEnv(options.env),
      encoding: 'utf8',
      timeout: TIMEOUT_MS,
      killSignal: 'SIGKILL',
      maxBuffer: MAX_BUFFER,
    })
    // 起動の失敗で throw する前に、受けた出力を添付する。
    attachOutput(description(command, argv), exitCodeOf(spawned.status, spawned.signal), spawned.stdout, spawned.stderr)
    return spawned
  })
  // step の中で投げると、失敗を確かめて通るテストに broken の step が残る。
  if (result.error) throw new Error(`起動に失敗しました（${description(command, argv)}）: ${result.error.message}`, { cause: result.error })
  return { exitCode: exitCodeOf(result.status, result.signal), stdout: result.stdout, stderr: result.stderr }
}

export function run(hookCase: HookCase, command: string, argv: readonly string[] = [], options: RunOptions = {}): RunResult {
  return runNamed(stepName(command, argv), hookCase, command, argv, options)
}

// bash <script> [args...]
export function runScript(hookCase: HookCase, script: string, argv: readonly string[] = [], options: RunOptions = {}): RunResult {
  return run(hookCase, 'bash', [script, ...argv], options)
}

// 手順を一時ファイルに書き、そのパスを返す。bash -c に値を渡す形を避けるために使う。
export function shellFile(hookCase: HookCase, snippet: string): string {
  const name = createHash('sha256').update(snippet).digest('hex').slice(0, 16)
  const file = path.join(scratchDirectory(hookCase), `${name}.sh`)
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- ケースの一時ディレクトリ配下
  writeFileSync(file, `${snippet}\n`)
  shellFiles.add(file)
  return file
}

// 手順を bash で起動する。argv は $1 から並ぶ。
export function runShell(hookCase: HookCase, snippet: string, argv: readonly string[] = [], options: RunOptions = {}): RunResult {
  return runScript(hookCase, shellFile(hookCase, snippet), argv, options)
}

// hooks/ 直下のエントリを JSON 入力で起動する。
export function runHookEntry(hookCase: HookCase, entry: string, payload: unknown, options: Omit<RunOptions, 'stdin'> = {}): RunResult {
  return runNamed(`${entry} フックを動かす`, hookCase, 'bash', [path.join(hooksDirectory, entry)], { ...options, stdin: jsonDumps(payload) })
}

const SOURCE_HOOK_INPUT_THEN_EXEC = 'source "$(dirname "$1")/../core/hook-input.sh" && pecot_hook_input_load "$2" && exec bash "$1"'

// サブスクリプトを hook-input.sh を source してから起動する。JSON は argv で渡す。
export function runHookScript(hookCase: HookCase, script: string, json: string, options: Omit<RunOptions, 'stdin'> = {}): RunResult {
  return runNamed(`${path.basename(script)} を動かす`, hookCase, 'bash', [shellFile(hookCase, SOURCE_HOOK_INPUT_THEN_EXEC), script, json], options)
}
