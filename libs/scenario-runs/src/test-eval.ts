/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの閾値のファイルと、リポの外の実行のディレクトリ */
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'

import { recordEval, selectCommand } from './commands.js'
import { pluginProject } from './domain/projects.js'
import type { PluginProject } from './domain/projects.js'
import { copyPlugin } from './infra/copy-plugin.js'
import { findRepositoryRoot } from './infra/git.js'

const PECOT_WORKFLOW_TOOLS: readonly string[] = [
  'project_list',
  'board_show',
  'board_check',
  'branch_check',
  'session_start',
  'session_show',
  'issue_check',
  'issue_dependency_check',
  'issue_comment_check',
  'pr_check',
]

// 子に許すツールはケースが使うものだけにする。git の push と、git を書き換える pecot のツールは許さない
const ALLOWED_TOOLS: ReadonlyMap<string, readonly string[]> = new Map([
  ['pecot-workflow', [
    'Write',
    'Edit',
    // pecot-template:// の resource を読むために要る
    'ReadMcpResourceTool',
    'ListMcpResourcesTool',
    ...['status', 'log', 'diff', 'branch', 'rev-parse', 'fetch', 'checkout', 'switch'].map(command => `Bash(git ${command} *)`),
    ...PECOT_WORKFLOW_TOOLS.map(tool => `mcp__plugin_pecot-w_pecot-workflow__${tool}`),
  ]],
])

function runId(): string {
  return `eval-${new Date().toISOString().replaceAll(/[-:]/g, '').replace(/\..*$/, '')}-${randomBytes(4).toString('hex')}`
}

function readThresholds(repositoryRoot: string, project: PluginProject): ReadonlyMap<string, number> {
  const file = path.posix.join(project.tests, 'evals', 'thresholds.json')
  const parsed: unknown = JSON.parse(readFileSync(path.join(repositoryRoot, file), 'utf8'))
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error(`閾値の形ではありません: ${file}`)
  return new Map(Object.entries(parsed).filter((entry): entry is [string, number] => typeof entry[1] === 'number'))
}

function childEnvironment(temporaryDirectory: string): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { ...process.env, TMPDIR: temporaryDirectory }
  // 親のセッションが読み込んだプラグインを子に渡さない
  delete environment['CLAUDE_CODE_PLUGIN_DIRS']
  return environment
}

interface CaseRun {
  readonly repositoryRoot: string
  readonly project: PluginProject
  readonly scenario: string
  readonly threshold: number
  readonly allowedTools: readonly string[]
  readonly pluginCopy: string
  readonly runDirectory: string
}

interface CaseOutcome {
  readonly passed: boolean
  readonly detail: string
}

function messageOf(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).split('\n', 1)[0] ?? ''
}

// claude plugin eval の終了コード（閾値の未達は 1、打ち切りは 2）は使わず、出力の JSON から記録する
function runCase(input: CaseRun): CaseOutcome {
  const name = path.posix.basename(input.scenario)
  const output = path.join(input.runDirectory, `${name}.json`)
  // サンドボックスの UNIX ソケットのパスは 107 字まで。子の TMPDIR の下に作られるので、短いパスにする
  const temporaryDirectory = mkdtempSync(path.join(tmpdir(), 'pecot-eval-'))
  try {
    const child = spawnSync('claude', [
      'plugin', 'eval', input.pluginCopy,
      '--eval-dir', path.posix.relative(input.project.root, path.posix.join(input.project.tests, 'evals')),
      '--case', name,
      '--runs', '3',
      '--threshold', String(input.threshold),
      '--judge-model', 'haiku',
      '--json', output,
      '--keep-temp',
      '--trust-plugin',
      '--no-publish',
      '--scaffold',
      '--allow-real-servers',
      '--allow-tools', ...input.allowedTools,
    ], { cwd: input.runDirectory, stdio: 'inherit', env: childEnvironment(temporaryDirectory) })
    if (child.error !== undefined) throw new Error(`claude を起動できません: ${child.error.message}`)
    const record = recordEval({ repositoryRoot: input.repositoryRoot, scenario: input.scenario, output, threshold: input.threshold })
    const rate = record.eval === null ? '' : `（通過率 ${String(record.eval.pass_rate)}・閾値 ${String(record.eval.threshold)}）`
    return { passed: record.result === 'passed', detail: `${record.result}${rate}` }
  }
  finally {
    rmSync(temporaryDirectory, { recursive: true, force: true })
  }
}

/**
nx の test-eval から呼ぶ。再実行の選択で選んだ eval のケース（--release なら全件）を claude plugin eval で実行して記録し、終了コードを返す
*/
export function testEval(arguments_: readonly string[], cwd: string): number {
  const { values } = parseArgs({
    args: [...arguments_],
    options: { project: { type: 'string' }, release: { type: 'boolean', default: false } },
  })
  const project = pluginProject(values.project ?? '')
  const repositoryRoot = findRepositoryRoot(cwd)
  const scenarios = selectCommand(repositoryRoot, 'eval', [project], values.release).map(selection => selection.scenario)
  if (scenarios.length === 0) {
    process.stdout.write(`${project.project}: 再実行する eval のケースはありません\n`)
    return 0
  }
  const allowedTools = ALLOWED_TOOLS.get(project.project)
  if (allowedTools === undefined) {
    process.stderr.write(`${project.project}: eval の子に許すツールが決まっていません（test-eval.ts の ALLOWED_TOOLS）\n`)
    return 1
  }
  const thresholds = readThresholds(repositoryRoot, project)
  const runDirectory = path.join(homedir(), '.cache', 'pecot', 'scenario-runs', runId())
  const pluginCopy = copyPlugin({ repoRoot: repositoryRoot, name: path.posix.basename(project.root), runDirectory })
  let hasFailure = false
  for (const scenario of scenarios) {
    const threshold = thresholds.get(path.posix.basename(scenario))
    let outcome: CaseOutcome
    if (threshold === undefined) {
      outcome = { passed: false, detail: 'failed（thresholds.json に閾値がありません）' }
    }
    else {
      try {
        outcome = runCase({ repositoryRoot, project, scenario, threshold, allowedTools, pluginCopy, runDirectory })
      }
      catch (error) {
        outcome = { passed: false, detail: `failed（記録できません: ${messageOf(error)}）` }
      }
    }
    if (!outcome.passed) hasFailure = true
    process.stdout.write(`${scenario}: ${outcome.detail}\n`)
  }
  return hasFailure ? 1 : 0
}
