import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { EVAL_MAX_COST_USD, EVAL_MODEL, EVAL_RUNS, EVAL_THRESHOLD } from '../domain/eval-case.js'

export interface PluginEvalInput {
  readonly pluginCopy: string
  /**
  プラグインの写しからの、eval のディレクトリの相対パス
  */
  readonly evalDirectory: string
  readonly caseName: string
  readonly allowedTools: readonly string[]
  readonly scaffold: boolean
  /**
  --json の出力のファイル
  */
  readonly output: string
  readonly cwd: string
  /**
  Scenario の mock の github のディレクトリ。子の gh api に、その fixture を返す
  */
  readonly ghMocks?: string
}

function childEnvironment(temporaryDirectory: string): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { ...process.env, TMPDIR: temporaryDirectory }
  // 親のセッションが読み込んだプラグインを子に渡さない
  delete environment['CLAUDE_CODE_PLUGIN_DIRS']
  return environment
}

/**
claude plugin eval の引数。プラグインを読み込む 1 通りだけを、固定のモデルと費用の上限で実行する
*/
export function pluginEvalArguments(input: PluginEvalInput): string[] {
  return [
    'plugin', 'eval', input.pluginCopy,
    '--eval-dir', input.evalDirectory,
    '--case', input.caseName,
    '--runs', String(EVAL_RUNS),
    '--ablation', 'none',
    '--concurrency', String(EVAL_RUNS),
    '--threshold', String(EVAL_THRESHOLD),
    '--model', EVAL_MODEL,
    '--judge-model', EVAL_MODEL,
    '--max-cost-usd', String(EVAL_MAX_COST_USD),
    '--json', input.output,
    '--keep-temp',
    '--trust-plugin',
    '--no-publish',
    '--allow-real-servers',
    ...(input.scaffold ? ['--scaffold'] : []),
    ...(input.allowedTools.length > 0 ? ['--allow-tools', ...input.allowedTools] : []),
  ]
}

/**
claude plugin eval を 1 つのケースで実行し、終了コードを返す。閾値の未達は 1、打ち切りは 2 なので、合否は --json の出力で決める。
trace は子の TMPDIR の下にあり、返る前に消えるので、出力を読むときは afterRun の中で読む
*/
export function runPluginEval(input: PluginEvalInput, afterRun?: (status: number | null) => void): number | null {
  // サンドボックスの UNIX ソケットのパスは 107 字まで。子の TMPDIR の下に作られるので、短いパスにする
  const temporaryDirectory = mkdtempSync(path.join(tmpdir(), 'pecot-eval-'))
  try {
    const child = spawnSync('claude', pluginEvalArguments(input), { cwd: input.cwd, stdio: 'inherit', env: childEnvironment(temporaryDirectory) })
    if (child.error !== undefined) throw new Error(`claude を起動できません: ${child.error.message}`)
    afterRun?.(child.status)
    return child.status
  }
  finally {
    rmSync(temporaryDirectory, { recursive: true, force: true })
  }
}
