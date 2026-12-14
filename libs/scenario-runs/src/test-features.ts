import path from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'

import { selectCommand } from './commands.js'
import { featuresDirectory, scenarioProject } from './domain/projects.js'
import type { ScenarioProject } from './domain/projects.js'
import { location } from './domain/select.js'
import type { ScenarioEntry } from './domain/select.js'
import { runProfile } from './infra/cucumber.js'
import type { ProfileRun, RunProfile } from './infra/cucumber.js'
import { featureScenarios, listScenarios } from './infra/files.js'
import { findRepositoryRoot } from './infra/git.js'

// 子の CLI を使う Scenario だけを実行する。profile の tags と and で合わさる
const SYSTEM = '@system'
const PROFILES: readonly ProfileRun['profile'][] = ['default', 'eval']

const USAGE = 'test-features --features <ディレクトリ> [--release] | --project <nx project> [--all] [--release] [<feature>:<line>]...'

// <feature>:<line> の Scenario を求める。パスは cwd から読み、リポのルートからのパスにする
function scenarioAt(argument: string, cwd: string, repositoryRoot: string, project: ScenarioProject): ScenarioEntry {
  const match = /^(.+\.feature):(\d+)$/.exec(argument)
  if (match?.[1] === undefined || match[2] === undefined) throw new Error(`Scenario は <feature>:<line> で指定してください: ${argument}`)
  const absolute = path.resolve(cwd, match[1])
  const feature = path.relative(repositoryRoot, absolute).split(path.sep).join('/')
  if (!feature.startsWith(`${featuresDirectory(project)}/`)) throw new Error(`${project.project} の ${featuresDirectory(project)} の下の .feature ではありません: ${argument}`)
  const line = Number(match[2])
  const found = featureScenarios(absolute, feature).find(entry => entry.line === line)
  if (found === undefined) throw new Error(`その行に Scenario がありません: ${argument}`)
  if (!found.tags.has(SYSTEM)) throw new Error(`@system の Scenario ではありません。@system の無い Scenario は ${project.project}:test-features で実行します: ${argument}`)
  return { feature: found.feature, name: found.name, line: found.line, kind: found.kind }
}

interface ProjectOptions {
  readonly project: ScenarioProject
  readonly positionals: readonly string[]
  readonly all: boolean
  readonly release: boolean
}

function projectScenarios(options: ProjectOptions, cwd: string, repositoryRoot: string): readonly ScenarioEntry[] {
  if (options.positionals.length > 0) {
    const entries = options.positionals.map(argument => scenarioAt(argument, cwd, repositoryRoot, options.project))
    const evalEntry = entries.find(entry => entry.kind === 'eval')
    if (evalEntry !== undefined && !options.release) throw new Error(`@eval の Scenario は --release を付けて指定してください: ${location(evalEntry)}`)
    return entries
  }
  return options.all && !options.release
    ? listScenarios(repositoryRoot, options.project).filter(entry => entry.kind === 'assert')
    : selectCommand(repositoryRoot, [options.project], options.release)
}

function runProject(options: ProjectOptions, cwd: string, run: RunProfile): number {
  const repositoryRoot = findRepositoryRoot(cwd)
  const scenarios = projectScenarios(options, cwd, repositoryRoot)
  if (scenarios.length === 0) {
    process.stdout.write(`${options.project.project}: 再実行するシナリオはありません\n`)
    return 0
  }
  const config = path.posix.join(featuresDirectory(options.project), 'cucumber.mjs')
  const statuses = PROFILES.map((profile) => {
    const paths = scenarios.filter(entry => (entry.kind === 'eval') === (profile === 'eval')).map(entry => location(entry))
    return paths.length === 0 ? 0 : run({ config, profile, tags: SYSTEM, paths, cwd: repositoryRoot })
  })
  return statuses.find(status => status !== 0) ?? 0
}

function runDirectory(directory: string, isRelease: boolean, cwd: string, run: RunProfile): number {
  const config = path.join(path.resolve(cwd, directory), 'cucumber.mjs')
  const statuses = [run({ config, profile: 'default', tags: SYSTEM, paths: [], cwd })]
  if (isRelease) statuses.push(run({ config, profile: 'eval', tags: SYSTEM, paths: [], cwd }))
  return statuses.find(status => status !== 0) ?? 0
}

/**
nx の test-features-system から呼ぶ。@system の Scenario を、@eval の無いものは default の profile で、@eval のものは eval の profile で実行し、終了コードを返す
*/
export function testFeatures(arguments_: readonly string[], cwd: string, run: RunProfile = runProfile): number {
  const { values, positionals } = parseArgs({
    args: [...arguments_],
    allowPositionals: true,
    options: {
      features: { type: 'string' },
      project: { type: 'string' },
      all: { type: 'boolean', default: false },
      release: { type: 'boolean', default: false },
    },
  })
  if (values.features !== undefined) {
    if (values.project !== undefined || values.all || positionals.length > 0) throw new Error(`--features には --release だけを付けられます。使い方: ${USAGE}`)
    return runDirectory(values.features, values.release, cwd, run)
  }
  if (values.project === undefined) throw new Error(`--features か --project を指定してください。使い方: ${USAGE}`)
  if (values.all && positionals.length > 0) throw new Error('--all と <feature>:<line> は一緒に指定できません')
  return runProject({ project: scenarioProject(values.project), positionals, all: values.all, release: values.release }, cwd, run)
}

export interface ScenarioSources {
  readonly at: (argument: string) => ScenarioEntry
  readonly list: () => readonly ScenarioEntry[]
  readonly select: () => readonly ScenarioEntry[]
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- 実装の前の仮の関数
export function chooseScenarios(_options: { readonly positionals: readonly string[], readonly all: boolean }, _sources: ScenarioSources): readonly ScenarioEntry[] {
  throw new Error('未実装')
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- 実装の前の仮の関数
export function profileRuns(_scenarios: readonly ScenarioEntry[], _config: string, _cwd: string): ProfileRun[] {
  throw new Error('未実装')
}
