import path from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'

import { selectCommand, selectEvalCommand } from './commands.js'
import { featuresDirectory, scenarioProject } from './domain/projects.js'
import type { ScenarioProject } from './domain/projects.js'
import { location } from './domain/select.js'
import type { ScenarioEntry } from './domain/select.js'
import { runProfile } from './infra/cucumber.js'
import type { ProfileRun, RunProfile } from './infra/cucumber.js'
import { featureScenarios, isSystemLevel, listScenarios } from './infra/files.js'
import { findRepositoryRoot } from './infra/git.js'

// システムテストとシステム統合テストの Scenario だけを実行する。profile の tags と and で合わさる
const SYSTEM = '@system or @system-integration'
const PROFILES: readonly ProfileRun['profile'][] = ['default', 'eval']

const USAGE = 'test-features --features <ディレクトリ> [--eval] | --project <nx project> [--eval [--rerun]] [--all] [<feature>:<line>]...'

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
  if (!isSystemLevel(found.tags)) throw new Error(`@system か @system-integration の Scenario ではありません。ほかの Scenario は ${project.project}:test-features で実行します: ${argument}`)
  return { feature: found.feature, name: found.name, line: found.line, kind: found.kind }
}

/**
実行する Scenario の求め方。at は <feature>:<line> の 1 つ、list は @system の全件、select は再実行の選択、selectEval はスキルのディレクトリの変わった @eval の選択
*/
export interface ScenarioSources {
  readonly at: (argument: string) => ScenarioEntry
  readonly list: () => readonly ScenarioEntry[]
  readonly select: () => readonly ScenarioEntry[]
  readonly selectEval: () => readonly ScenarioEntry[]
}

/**
system は @eval の無い Scenario を、eval は @eval の Scenario を実行する
*/
export type RunMode = 'system' | 'eval'

export interface ChooseOptions {
  readonly mode: RunMode
  readonly positionals: readonly string[]
  readonly all: boolean
}

function kindOf(mode: RunMode): ScenarioEntry['kind'] {
  return mode === 'eval' ? 'eval' : 'assert'
}

function atOfMode(entry: ScenarioEntry, mode: RunMode): ScenarioEntry {
  if (entry.kind === kindOf(mode)) return entry
  throw new Error(mode === 'eval'
    ? `@eval の Scenario ではありません。test-features-system で実行します: ${location(entry)}`
    : `@eval の Scenario は test-features-eval で実行します: ${location(entry)}`)
}

/**
実行する Scenario を選ぶ。<feature>:<line> があればそれだけ、--all なら mode の全件、どちらも無ければ mode の選び方で選ぶ
*/
export function chooseScenarios(options: ChooseOptions, sources: ScenarioSources): readonly ScenarioEntry[] {
  if (options.positionals.length > 0) return options.positionals.map(argument => atOfMode(sources.at(argument), options.mode))
  const kind = kindOf(options.mode)
  if (options.all) return sources.list().filter(entry => entry.kind === kind)
  return options.mode === 'eval' ? sources.selectEval() : sources.select().filter(entry => entry.kind === kind)
}

/**
Scenario を profile ごとの実行に分ける。@eval の無いものは default（1 回の実行）、@eval のものは eval（claude plugin eval）
*/
export function profileRuns(scenarios: readonly ScenarioEntry[], config: string, cwd: string): ProfileRun[] {
  return PROFILES
    .map(profile => ({ config, profile, tags: SYSTEM, paths: scenarios.filter(entry => (entry.kind === 'eval') === (profile === 'eval')).map(entry => location(entry)), cwd }))
    .filter(profileRun => profileRun.paths.length > 0)
}

interface ProjectOptions extends ChooseOptions {
  readonly project: ScenarioProject
  readonly rerun: boolean
}

function runProject(options: ProjectOptions, cwd: string, run: RunProfile): number {
  const repositoryRoot = findRepositoryRoot(cwd)
  const scenarios = chooseScenarios(options, {
    at: argument => scenarioAt(argument, cwd, repositoryRoot, options.project),
    list: () => listScenarios(repositoryRoot, options.project),
    select: () => selectCommand(repositoryRoot, [options.project]),
    selectEval: () => selectEvalCommand(repositoryRoot, options.project, options.rerun),
  })
  if (scenarios.length === 0) {
    process.stdout.write(`${options.project.project}: ${options.mode === 'eval' ? '流す @eval はありません' : '再実行するシナリオはありません'}\n`)
    return 0
  }
  const config = path.posix.join(featuresDirectory(options.project), 'cucumber.mjs')
  const statuses = profileRuns(scenarios, config, repositoryRoot).map(profileRun => run(profileRun))
  return statuses.find(status => status !== 0) ?? 0
}

function runDirectory(directory: string, mode: RunMode, cwd: string, run: RunProfile): number {
  const config = path.join(path.resolve(cwd, directory), 'cucumber.mjs')
  return run({ config, profile: mode === 'eval' ? 'eval' : 'default', tags: SYSTEM, paths: [], cwd })
}

/**
nx の test-features-system と test-features-eval から呼び、終了コードを返す。--eval が無ければ、@eval の無い @system と @system-integration の Scenario を 1 回の実行で実行する。--eval なら、@eval の Scenario を claude plugin eval で実行する
*/
export function testFeatures(arguments_: readonly string[], cwd: string, run: RunProfile = runProfile): number {
  const { values, positionals } = parseArgs({
    args: [...arguments_],
    allowPositionals: true,
    options: {
      features: { type: 'string' },
      project: { type: 'string' },
      all: { type: 'boolean', default: false },
      eval: { type: 'boolean', default: false },
      rerun: { type: 'boolean', default: false },
    },
  })
  if (values.rerun && !values.eval) throw new Error(`--rerun は --eval と一緒に指定します。使い方: ${USAGE}`)
  const mode: RunMode = values.eval ? 'eval' : 'system'
  if (values.features !== undefined) {
    if (values.project !== undefined || positionals.length > 0 || values.all || values.rerun) throw new Error(`--features には --eval だけを付けられます。使い方: ${USAGE}`)
    return runDirectory(values.features, mode, cwd, run)
  }
  if (values.project === undefined) throw new Error(`--features か --project を指定してください。使い方: ${USAGE}`)
  if (values.all && positionals.length > 0) throw new Error('--all と <feature>:<line> は一緒に指定できません')
  return runProject({ project: scenarioProject(values.project), mode, positionals, all: values.all, rerun: values.rerun }, cwd, run)
}
