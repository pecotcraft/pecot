import process from 'node:process'
import { parseArgs } from 'node:util'

import { listCommand, recordCuj, selectCommand } from './commands.js'
import { PLUGIN_PROJECTS, pluginProject } from './domain/projects.js'
import type { Kind, PluginProject } from './domain/projects.js'
import type { Result } from './domain/record.js'
import { findRepositoryRoot } from './infra/git.js'

export { recordCuj } from './commands.js'
export type { RecordCujInput } from './commands.js'

export interface CliIo {
  readonly cwd: string
  readonly stdout: (text: string) => void
  readonly stderr: (text: string) => void
}

const USAGE = 'scenario-runs list|select --kind cuj|eval [--project <nx project>]... | record cuj --scenario <.feature> --result passed|failed [--stream <file>] [--command <line>]...'

function kindOf(value: string | undefined): Kind {
  if (value === 'cuj' || value === 'eval') return value
  throw new Error(`--kind は cuj か eval です: ${value ?? '（無し）'}`)
}

function resultOf(value: string | undefined): Result {
  if (value === 'passed' || value === 'failed') return value
  throw new Error(`--result は passed か failed です: ${value ?? '（無し）'}`)
}

function projectsOf(values: readonly string[] | undefined): PluginProject[] {
  return values === undefined || values.length === 0 ? [...PLUGIN_PROJECTS] : values.map(value => pluginProject(value))
}

function json(value: unknown): string {
  return `${JSON.stringify(value, undefined, 2)}\n`
}

function run(arguments_: readonly string[], repositoryRoot: () => string): string {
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
  throw new Error(`コマンドが違います。使い方: ${USAGE}`)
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
