import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'

import { listCommand, recordCuj, recordEval, selectCommand } from './commands.js'
import { PLUGIN_PROJECTS, pluginProject } from './domain/projects.js'
import type { Kind, PluginProject } from './domain/projects.js'
import type { Result } from './domain/record.js'
import { findRepositoryRoot } from './infra/git.js'
import { pendingRequests, RUNS_ROOT, savedResultText, writeResponse } from './infra/thread-bridge.js'
import type { BridgeResponse } from './infra/thread-bridge.js'

export { recordCuj } from './commands.js'
export type { RecordCujInput } from './commands.js'

export interface CliIo {
  readonly cwd: string
  readonly stdout: (text: string) => void
  readonly stderr: (text: string) => void
}

const USAGE = `scenario-runs ${[
  'list|select --kind cuj|eval [--project <nx project>]...',
  'record cuj --scenario <.feature> --result passed|failed [--stream <file>] [--command <line>]...',
  'bridge pending [--runs <dir>]',
  'bridge respond --request <file> --text <s>|--from <file>|--page <file>... [--session <id>]|--error <s>',
  'record eval --case <ケースのディレクトリ> --json <claude plugin eval の出力> --threshold <0〜1>',
].join(' | ')}`

function kindOf(value: string | undefined): Kind {
  if (value === 'cuj' || value === 'eval') return value
  throw new Error(`--kind は cuj か eval です: ${value ?? '（無し）'}`)
}

function resultOf(value: string | undefined): Result {
  if (value === 'passed' || value === 'failed') return value
  throw new Error(`--result は passed か failed です: ${value ?? '（無し）'}`)
}

function thresholdOf(value: string | undefined): number {
  const threshold = value === undefined || value.trim() === '' ? NaN : Number(value)
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) throw new Error(`--threshold は 0 以上 1 以下の数です: ${value ?? '（無し）'}`)
  return threshold
}

function projectsOf(values: readonly string[] | undefined): PluginProject[] {
  return values === undefined || values.length === 0 ? [...PLUGIN_PROJECTS] : values.map(value => pluginProject(value))
}

function json(value: unknown): string {
  return `${JSON.stringify(value, undefined, 2)}\n`
}

function run(arguments_: readonly string[], cwd: string, repositoryRoot: () => string): string {
  const { values, positionals } = parseArgs({
    args: [...arguments_],
    allowPositionals: true,
    options: {
      kind: { type: 'string' },
      project: { type: 'string', multiple: true },
      release: { type: 'boolean', default: false },
      scenario: { type: 'string' },
      result: { type: 'string' },
      stream: { type: 'string' },
      command: { type: 'string', multiple: true },
      runs: { type: 'string' },
      request: { type: 'string' },
      text: { type: 'string' },
      from: { type: 'string' },
      page: { type: 'string', multiple: true },
      session: { type: 'string' },
      error: { type: 'string' },
      case: { type: 'string' },
      json: { type: 'string' },
      threshold: { type: 'string' },
    },
  })
  const [command, subcommand, ...rest] = positionals
  if (rest.length > 0) throw new Error(`余分な引数があります: ${rest.join(' ')}`)
  if (subcommand === undefined && (command === 'list' || command === 'select')) {
    const kind = kindOf(values.kind)
    const projects = projectsOf(values.project)
    if (command === 'list') return json(listCommand(repositoryRoot(), kind, projects))
    if (kind !== 'eval' && values.release) throw new Error('--release は --kind eval のときだけ使えます')
    return json(selectCommand(repositoryRoot(), kind, projects, values.release))
  }
  if (command === 'record' && subcommand === 'cuj') {
    if (values.scenario === undefined) throw new Error('--scenario で CUJ のテストの .feature を指定してください')
    return json(recordCuj({
      repositoryRoot: repositoryRoot(),
      scenario: values.scenario,
      result: resultOf(values.result),
      stream: values.stream,
      commands: values.command,
    }))
  }
  if (command === 'record' && subcommand === 'eval') {
    if (values.case === undefined) throw new Error('--case で eval のケースのディレクトリを指定してください')
    if (values.json === undefined) throw new Error('--json で claude plugin eval --json の出力のファイルを指定してください')
    const threshold = thresholdOf(values.threshold)
    return json(recordEval({
      repositoryRoot: repositoryRoot(),
      scenario: values.case,
      output: path.resolve(cwd, values.json),
      threshold,
    }))
  }
  if (command === 'bridge' && subcommand === 'pending') return json(pendingRequests(values.runs ?? RUNS_ROOT))
  if (command === 'bridge' && subcommand === 'respond') {
    if (values.request === undefined) throw new Error('--request で頼みのファイルを指定してください')
    return json({ response: writeResponse(values.request, bridgeResponse(values)) })
  }
  throw new Error(`コマンドが違います。使い方: ${USAGE}`)
}

interface RespondOptions {
  readonly text?: string | undefined
  readonly from?: string | undefined
  readonly page?: readonly string[] | undefined
  readonly session?: string | undefined
  readonly error?: string | undefined
}

function bridgeResponse(options: RespondOptions): BridgeResponse {
  const given = [options.text, options.from, options.page, options.error].filter(value => value !== undefined)
  if (given.length !== 1) throw new Error('--text・--from・--page・--error のどれか 1 つを指定してください')
  if (options.session !== undefined && options.page === undefined) throw new Error('--session は --page のときだけ使えます')
  if (options.error !== undefined) return { error: options.error }
  if (options.page !== undefined) {
    const pages = options.page.map(page => path.resolve(page))
    return options.session === undefined ? { pages } : { pages, result: { sessionId: options.session } }
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 記録を取るスレッドが渡すツールの結果のファイル
  return { result: options.from === undefined ? options.text : savedResultText(readFileSync(options.from, 'utf8')) }
}

/**
コマンドラインを実行する。結果の JSON を標準出力に、失敗の理由を標準エラー出力に 1 行で書き、終了コードを返す
*/
export function main(arguments_: readonly string[], io: CliIo): number {
  try {
    io.stdout(run(arguments_, io.cwd, () => findRepositoryRoot(io.cwd)))
    return 0
  }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    io.stderr(`scenario-runs: ${message.split('\n', 1)[0] ?? ''}\n`)
    return 1
  }
}

export const processIo: CliIo = {
  cwd: process.cwd(),
  stdout: text => process.stdout.write(text),
  stderr: text => process.stderr.write(text),
}
