import process from 'node:process'
import { parseArgs } from 'node:util'

import { listCommand, selectCommand } from './commands.js'
import { SCENARIO_PROJECTS, scenarioProject } from './domain/projects.js'
import type { ScenarioProject } from './domain/projects.js'
import { findRepositoryRoot } from './infra/git.js'

export interface CliIo {
  readonly cwd: string
  readonly stdout: (text: string) => void
  readonly stderr: (text: string) => void
}

const USAGE = 'scenario-runs list|select [--project <nx project>]... [--release]'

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
    },
  })
  const [command, ...rest] = positionals
  if (rest.length > 0) throw new Error(`余分な引数があります: ${rest.join(' ')}`)
  const projects = projectsOf(values.project)
  if (command === 'list') {
    if (values.release) throw new Error('--release は select のときだけ使えます')
    return json(listCommand(repositoryRoot(), projects))
  }
  if (command === 'select') return json(selectCommand(repositoryRoot(), projects, values.release))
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
