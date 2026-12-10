import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'

import { listCommand, selectCommand } from './commands.js'
import { SCENARIO_PROJECTS, scenarioProject } from './domain/projects.js'
import type { ScenarioProject } from './domain/projects.js'
import { findRepositoryRoot } from './infra/git.js'
import { pendingRequests, RUNS_ROOT, savedResultText, writeResponse } from './infra/thread-bridge.js'
import type { BridgeResponse } from './infra/thread-bridge.js'

export interface CliIo {
  readonly cwd: string
  readonly stdout: (text: string) => void
  readonly stderr: (text: string) => void
}

const USAGE = `scenario-runs ${[
  'list|select [--project <nx project>]... [--release]',
  'bridge pending [--runs <dir>]',
  'bridge respond --request <file> --text <s>|--from <file>|--page <file>... [--session <id>]|--error <s>',
].join(' | ')}`

function projectsOf(values: readonly string[] | undefined): ScenarioProject[] {
  return values === undefined || values.length === 0 ? [...SCENARIO_PROJECTS] : values.map(value => scenarioProject(value))
}

function json(value: unknown): string {
  return `${JSON.stringify(value, undefined, 2)}\n`
}

function run(arguments_: readonly string[], repositoryRoot: () => string): string {
  const { values, positionals } = parseArgs({
    args: [...arguments_],
    allowPositionals: true,
    options: {
      project: { type: 'string', multiple: true },
      release: { type: 'boolean', default: false },
      runs: { type: 'string' },
      request: { type: 'string' },
      text: { type: 'string' },
      from: { type: 'string' },
      page: { type: 'string', multiple: true },
      session: { type: 'string' },
      error: { type: 'string' },
    },
  })
  const [command, ...rest] = positionals
  if (command === 'bridge') return bridgeCommand(rest, values)
  if (rest.length > 0) throw new Error(`余分な引数があります: ${rest.join(' ')}`)
  const projects = projectsOf(values.project)
  if (command === 'list') {
    if (values.release) throw new Error('--release は select のときだけ使えます')
    return json(listCommand(repositoryRoot(), projects))
  }
  if (command === 'select') return json(selectCommand(repositoryRoot(), projects, values.release))
  throw new Error(`コマンドが違います。使い方: ${USAGE}`)
}

interface BridgeOptions {
  readonly runs?: string | undefined
  readonly request?: string | undefined
}

function bridgeCommand(rest: readonly string[], values: BridgeOptions & RespondOptions): string {
  const [subcommand, ...extra] = rest
  if (extra.length > 0) throw new Error(`余分な引数があります: ${extra.join(' ')}`)
  if (subcommand === 'pending') return json(pendingRequests(values.runs ?? RUNS_ROOT))
  if (subcommand === 'respond') {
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
    io.stdout(run(arguments_, () => findRepositoryRoot(io.cwd)))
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
