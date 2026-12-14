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

const USAGE = 'test-features --features <ディレクトリ> [--all] | --project <nx project> [--all] [<feature>:<line>]...'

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

/**
実行する Scenario の求め方。at は <feature>:<line> の 1 つ、list は @system の全件、select は再実行の選択
*/
export interface ScenarioSources {
  readonly at: (argument: string) => ScenarioEntry
  readonly list: () => readonly ScenarioEntry[]
  readonly select: () => readonly ScenarioEntry[]
}

export interface ChooseOptions {
  readonly positionals: readonly string[]
  readonly all: boolean
}

/**
実行する Scenario を選ぶ。<feature>:<line> があればそれだけ、--all なら @eval を含む全件、どちらも無ければ再実行の選択で選ぶ
*/
export function chooseScenarios(options: ChooseOptions, sources: ScenarioSources): readonly ScenarioEntry[] {
  if (options.positionals.length > 0) return options.positionals.map(argument => sources.at(argument))
  return options.all ? sources.list() : sources.select()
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
}

function runProject(options: ProjectOptions, cwd: string, run: RunProfile): number {
  const repositoryRoot = findRepositoryRoot(cwd)
  const scenarios = chooseScenarios(options, {
    at: argument => scenarioAt(argument, cwd, repositoryRoot, options.project),
    list: () => listScenarios(repositoryRoot, options.project),
    select: () => selectCommand(repositoryRoot, [options.project]),
  })
  if (scenarios.length === 0) {
    process.stdout.write(`${options.project.project}: 再実行するシナリオはありません\n`)
    return 0
  }
  const config = path.posix.join(featuresDirectory(options.project), 'cucumber.mjs')
  const statuses = profileRuns(scenarios, config, repositoryRoot).map(profileRun => run(profileRun))
  return statuses.find(status => status !== 0) ?? 0
}

function runDirectory(directory: string, shouldRunEval: boolean, cwd: string, run: RunProfile): number {
  const config = path.join(path.resolve(cwd, directory), 'cucumber.mjs')
  const statuses = [run({ config, profile: 'default', tags: SYSTEM, paths: [], cwd })]
  if (shouldRunEval) statuses.push(run({ config, profile: 'eval', tags: SYSTEM, paths: [], cwd }))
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
    },
  })
  if (values.features !== undefined) {
    if (values.project !== undefined || positionals.length > 0) throw new Error(`--features には --all だけを付けられます。使い方: ${USAGE}`)
    return runDirectory(values.features, values.all, cwd, run)
  }
  if (values.project === undefined) throw new Error(`--features か --project を指定してください。使い方: ${USAGE}`)
  if (values.all && positionals.length > 0) throw new Error('--all と <feature>:<line> は一緒に指定できません')
  return runProject({ project: scenarioProject(values.project), positionals, all: values.all }, cwd, run)
}
