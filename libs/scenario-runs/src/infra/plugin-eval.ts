/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはキャッシュのディレクトリの下の、eval の一時ディレクトリだけ */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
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

const STALE_MS = 24 * 60 * 60 * 1000

/**
子の TMPDIR を作るディレクトリ。claude plugin eval は子の Bash に /tmp への書き込みを禁じ、その下の作業ディレクトリも書き込めなくなる。Claude Code の修正の後に os.tmpdir() へ戻す（#1227）
*/
function evalTemporaryRoot(environment: NodeJS.ProcessEnv = process.env): string {
  const xdg = environment['XDG_CACHE_HOME']
  const cache = xdg !== undefined && path.isAbsolute(xdg) ? xdg : path.join(homedir(), '.cache')
  return path.join(cache, 'pecot', 'eval')
}

// 異常終了で finally が動かなかった実行の TMPDIR を消す
function removeStale(root: string, now: number): void {
  const entries = readdirSync(root, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const directory = path.join(root, entry.name)
    // 並列の実行が先に消したディレクトリは飛ばす
    const stats = statSync(directory, { throwIfNoEntry: false })
    if (stats !== undefined && now - stats.mtimeMs > STALE_MS) rmSync(directory, { recursive: true, force: true })
  }
}

/**
claude plugin eval を 1 つのケースで実行し、終了コードを返す。閾値の未達は 1、打ち切りは 2 なので、合否は --json の出力で決める。
trace は子の TMPDIR の下にあり、返る前に消えるので、出力を読むときは afterRun の中で読む
*/
export function runPluginEval(input: PluginEvalInput, afterRun?: (status: number | null) => void): number | null {
  const root = evalTemporaryRoot()
  mkdirSync(root, { recursive: true })
  removeStale(root, Date.now())
  // サンドボックスの UNIX ソケットのパスは 107 字まで。子の TMPDIR の下に作られるので、接頭辞を短くする。長さは HOME と XDG_CACHE_HOME で変わる
  const temporaryDirectory = mkdtempSync(path.join(root, 'r-'))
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
