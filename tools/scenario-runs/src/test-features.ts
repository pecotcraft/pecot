import path from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'

import { selectEvalCommand } from './commands.js'
import { featuresDirectory, scenarioProject } from './domain/projects.js'
import type { ScenarioProject } from './domain/projects.js'
import { location } from './domain/select.js'
import type { ScenarioEntry } from './domain/select.js'
import { runProfile } from './infra/cucumber.js'
import type { ProfileRun, RunProfile } from './infra/cucumber.js'
import { featureScenarios, isOutsideScenario, listScenarios } from './infra/files.js'
import { findRepositoryRoot } from './infra/git.js'

// システムテストとシステム統合テストの Scenario だけを実行する。profile の tags と and で合わさる
const SYSTEM = '@system or @system-integration'
const PROFILES: readonly ProfileRun['profile'][] = ['default', 'eval']

const USAGE = 'test-features --features <dir> [--eval] | --project <nx project> [--tag <タグ>] [--eval [--rerun] [--all]] [<feature>:<line>]...'

// <feature>:<line> の Scenario を求める。パスは cwd から読み、リポのルートからのパスにする
function scenarioAt(argument: string, cwd: string, repositoryRoot: string, { project, tag }: Pick<ProjectOptions, 'project' | 'tag'>): ScenarioEntry {
  const match = /^(.+\.feature):(\d+)$/.exec(argument)
  if (match?.[1] === undefined || match[2] === undefined) throw new Error(`Scenario は <feature>:<line> で指定してください: ${argument}`)
  const absolute = path.resolve(cwd, match[1])
  const feature = path.relative(repositoryRoot, absolute).split(path.sep).join('/')
  if (!feature.startsWith(`${featuresDirectory(project)}/`)) throw new Error(`${project.project} の ${featuresDirectory(project)} の下の .feature ではありません: ${argument}`)
  const line = Number(match[2])
  const found = featureScenarios(absolute, feature).find(entry => entry.line === line)
  if (found === undefined) throw new Error(`その行に Scenario がありません: ${argument}`)
  const outside = tag === undefined ? '' : `${tag} のある `
  if (!isOutsideScenario(found.tags, project, tag)) throw new Error(`${outside}@system か @system-integration の Scenario ではありません。ほかの Scenario は ${project.project}:test-features で実行します: ${argument}`)
  return { feature: found.feature, id: found.id, name: found.name, line: found.line, kind: found.kind }
}

/**
実行する Scenario の求め方。at は <feature>:<line> の 1 つ、list は @system の全件、selectEval はスキルのディレクトリの変わった @eval の選択
*/
export interface ScenarioSources {
  readonly at: (argument: string) => ScenarioEntry
  readonly list: () => readonly ScenarioEntry[]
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
  /**
  CI が渡す、実行する Scenario のキー（<feature>#<Scenario 名>）。undefined なら絞らない
  */
  readonly only?: readonly string[] | undefined
}

const ONLY = 'PECOT_TEST_FEATURES_SCENARIOS'

// CI は、変更した Scenario のキーの配列の JSON を環境変数で渡す。空文字と未設定は、全件の実行
function onlyOf(environment: Readonly<Record<string, string | undefined>>): readonly string[] | undefined {
  // eslint-disable-next-line security/detect-object-injection -- 上の定数の名前
  const value = environment[ONLY]
  if (value === undefined || value === '') return undefined
  const parsed: unknown = JSON.parse(value)
  const keys = Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === 'string') : []
  if (!Array.isArray(parsed) || keys.length === 0 || keys.length !== parsed.length) throw new Error(`${ONLY} は、Scenario のキーの空でない配列の JSON にします: ${value}`)
  return keys
}

// Scenario Outline の名前の <列名> は、キーでは Examples の行の値に置き換わっている
function isOutlineName(template: string, name: string): boolean {
  const parts = template.split(/<[^<>]+>/v)
  const first = parts[0] ?? ''
  const last = parts.at(-1) ?? ''
  if (parts.length < 2 || !name.startsWith(first) || !name.endsWith(last) || name.length < first.length + last.length) return false
  let from = first.length
  const middle = parts.slice(1, -1)
  for (const part of middle) {
    const found = name.indexOf(part, from)
    if (found === -1) return false
    from = found + part.length
  }
  return from <= name.length - last.length
}

function isKeyOf(entry: ScenarioEntry, key: string): boolean {
  const prefix = `${entry.feature}#`
  if (!key.startsWith(prefix)) return false
  const name = key.slice(prefix.length)
  return name === entry.name || isOutlineName(entry.name, name)
}

function kindOf(mode: RunMode): ScenarioEntry['kind'] {
  return mode === 'eval' ? 'eval' : 'assert'
}

function atOfMode(entry: ScenarioEntry, mode: RunMode): ScenarioEntry {
  if (entry.kind === kindOf(mode)) return entry
  throw new Error(mode === 'eval'
    ? `@eval の Scenario ではありません。--eval を付けずに実行します: ${location(entry)}`
    : `@eval の Scenario は test-features-eval で実行します: ${location(entry)}`)
}

/**
実行する Scenario を選ぶ。<feature>:<line> があればそれだけを選ぶ。system は @eval の無い全件か、only のキーの Scenario。eval は --all なら全件、無ければスキルの変わったものを選ぶ
*/
export function chooseScenarios(options: ChooseOptions, sources: ScenarioSources): readonly ScenarioEntry[] {
  if (options.positionals.length > 0) return options.positionals.map(argument => atOfMode(sources.at(argument), options.mode))
  if (options.mode === 'eval' && !options.all) return sources.selectEval()
  const kind = kindOf(options.mode)
  const listed = sources.list().filter(entry => entry.kind === kind)
  const { only } = options
  if (only === undefined || options.mode === 'eval') return listed
  const chosen = listed.filter(entry => only.some(key => isKeyOf(entry, key)))
  if (chosen.length === 0) throw new Error(`${ONLY} の Scenario が 1 つもありません: ${only.join(', ')}`)
  return chosen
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
  readonly tag: string | undefined
  readonly rerun: boolean
}

function runProject(options: ProjectOptions, cwd: string, run: RunProfile): number {
  const repositoryRoot = findRepositoryRoot(cwd)
  const scenarios = chooseScenarios(options, {
    at: argument => scenarioAt(argument, cwd, repositoryRoot, options),
    list: () => listScenarios(repositoryRoot, options.project, options.tag),
    selectEval: () => selectEvalCommand(repositoryRoot, options.project, options.rerun),
  })
  if (scenarios.length === 0) {
    process.stdout.write(`${options.project.project}: ${options.mode === 'eval' ? '流す @eval はありません' : '実行するシナリオはありません'}\n`)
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
nx の test-features-github・test-features-aws と test-features-eval から呼び、終了コードを返す。--eval が無ければ、@eval の無い @system と @system-integration の Scenario を 1 回の実行で実行する。--eval なら、@eval の Scenario を claude plugin eval で実行する
*/
export function testFeatures(arguments_: readonly string[], cwd: string, run: RunProfile = runProfile, environment: Readonly<Record<string, string | undefined>> = process.env): number {
  const { values, positionals } = parseArgs({
    args: [...arguments_],
    allowPositionals: true,
    options: {
      features: { type: 'string' },
      project: { type: 'string' },
      tag: { type: 'string' },
      all: { type: 'boolean', default: false },
      eval: { type: 'boolean', default: false },
      rerun: { type: 'boolean', default: false },
    },
  })
  if (values.rerun && !values.eval) throw new Error(`--rerun は --eval と一緒に指定します。使い方: ${USAGE}`)
  const mode: RunMode = values.eval ? 'eval' : 'system'
  if (values.features !== undefined) {
    if (values.project !== undefined || values.tag !== undefined || positionals.length > 0 || values.all || values.rerun) throw new Error(`--features には --eval だけを付けられます。使い方: ${USAGE}`)
    return runDirectory(values.features, mode, cwd, run)
  }
  if (values.project === undefined) throw new Error(`--features か --project を指定してください。使い方: ${USAGE}`)
  if (values.all && !values.eval) throw new Error(`--all は --eval と一緒に指定します。@eval の無い Scenario は、いつも全件を実行します。使い方: ${USAGE}`)
  if (values.all && positionals.length > 0) throw new Error('--all と <feature>:<line> は一緒に指定できません')
  const project = scenarioProject(values.project)
  if (!values.eval && values.tag === undefined && project.outsideTags !== undefined) throw new Error(`${project.project} では、--tag に ${project.outsideTags.join(' か ')} を指定します。使い方: ${USAGE}`)
  return runProject({ project, tag: values.tag, mode, positionals, all: values.all, rerun: values.rerun, only: onlyOf(environment) }, cwd, run)
}
