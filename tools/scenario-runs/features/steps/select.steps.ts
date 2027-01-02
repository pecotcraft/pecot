/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { cpSync, existsSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { After, Given, Then, When } from '@cucumber/cucumber'

import { installFakeExecutable, printNul, readFakeCalls } from '../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { featuresDirectory, recordPath, scenarioProject } from '../../src/domain/projects.js'
import { selectEvalScenarios } from '../../src/domain/select.js'
import type { ScenarioEntry } from '../../src/domain/select.js'
import type { ProfileRun } from '../../src/infra/cucumber.js'
import { chooseScenarios, profileRuns } from '../../src/test-features.js'
import { AT_10, AT_11, commitAll, commitRecord, createSkillRepository, evalRunRecord, git, mergeTakingTheirs, PR_SKILL, write, writeSkillFiles } from './run-records.js'
import { installGit, REPO_ROOT, runDeveloperCommand } from './world.js'
import type { FeatureRunWorld } from './world.js'

const FEATURES = 'plugins/pecot-workflow/features'
const BRANCH_COMMIT = 'b'.repeat(40)
const MAIN_COMMIT = 'a'.repeat(40)

interface SelectState {
  readonly scenarios: ScenarioEntry[]
  // .feature のパスから、作業ツリーの記録のファイルのパス
  readonly records: Map<string, string[]>
  // main との分岐点の記録のファイルのパス
  readonly baseRecordFiles: Set<string>
  changedFiles: readonly string[]
  // コマンドを起動するシナリオの、一時のリポ
  repository?: string
  chosen: readonly ScenarioEntry[]
  runs: readonly ProfileRun[]
}

// Scenario ごとの World に、ブランチの変更と記録を結びつける
const states = new WeakMap<FeatureRunWorld, SelectState>()

function stateOf(world: FeatureRunWorld): SelectState {
  const found = states.get(world)
  if (found !== undefined) return found
  const created: SelectState = { scenarios: [], records: new Map(), baseRecordFiles: new Set(), changedFiles: [], chosen: [], runs: [] }
  states.set(world, created)
  return created
}

After(function (this: FeatureRunWorld) {
  if (states.get(this)?.repository !== undefined) rmSync(this.runDirectory, { recursive: true, force: true })
})

// スキルの .feature のパス。ファイル名は、スキルの名前から w- を除く
function skillFeature(skill: string): string {
  return `${FEATURES}/pw-skill-${skill.replace(/^w-/u, '')}.feature`
}

function addScenario(world: FeatureRunWorld, skill: string, kind: ScenarioEntry['kind']): ScenarioEntry {
  const state = stateOf(world)
  const entry: ScenarioEntry = { feature: skillFeature(skill), name: `${skill} の Scenario`, line: 4, kind }
  state.scenarios.push(entry)
  return entry
}

const SKILLS = ['w-active', 'w-pr', 'w-pr-review']

// pecot-workflow のスキルごとに、@eval の Scenario を 1 つずつ置く
function addSkillScenarios(world: FeatureRunWorld): void {
  for (const skill of SKILLS) addScenario(world, skill, 'eval')
}

const W_PR_FEATURE = `${FEATURES}/pw-skill-pr.feature`

function recordFile(commit: string, executedAt: string): string {
  return recordPath(W_PR_FEATURE, '@PW-SKILL-PR-001-001', executedAt, commit)
}

function chosenFeatures(state: SelectState): string {
  return JSON.stringify(state.chosen.map(entry => entry.feature))
}

const ACTIVE_FEATURE = `${FEATURES}/pw-skill-active.feature`
const ACTIVE_SKILL = 'plugins/pecot-workflow/skills/w-active/SKILL.md'

// w-active の eval のシナリオとスキルを書く
function writeActiveFiles(repository: string): void {
  write(path.join(repository, ACTIVE_FEATURE), ['Feature: w-active', '', '  @system @eval @PW-SKILL-ACTIVE-001-001', '  Scenario: 計画を承認すると、実装を始める', '    Given 計画がある', ''].join('\n'))
  write(path.join(repository, ACTIVE_SKILL), 'w-active のスキル\n')
}

const MAIN_BASE = 'd'.repeat(40)

// w-pr と w-active の eval のシナリオを持ち、main から changedFiles だけを変更したブランチのディレクトリ。git はテストダブルに置き換える
function branchDirectory(world: FeatureRunWorld, changedFiles: readonly string[]): void {
  const repository = path.join(world.runDirectory, 'select-repository')
  writeSkillFiles(repository)
  writeActiveFiles(repository)
  for (const file of changedFiles) write(path.join(repository, file), '変更したファイル\n')
  installGit(world, [
    { pattern: '\'rev-parse --verify --quiet origin/main^0\'', body: `echo ${MAIN_BASE}` },
    { pattern: '\'merge-base origin/main HEAD\'', body: `echo ${MAIN_BASE}` },
    { pattern: `'diff --name-only -z ${MAIN_BASE}'`, body: printNul(changedFiles) },
    { pattern: '\'ls-files -z --others --exclude-standard\'', body: ':' },
    { pattern: `'ls-tree -r -z --name-only ${MAIN_BASE} -- ${FEATURES}/runs/pw-skill-active ${FEATURES}/runs/pw-skill-pr'`, body: ':' },
  ])
  installFakeExecutable(world.fakeBin, 'claude', 'exit 0\n')
  stateOf(world).repository = repository
}

// 一時のリポの features/ に配置する、cucumber.mjs と step 定義
const RUNNER = path.join(REPO_ROOT, 'tools/scenario-runs/tests/fixtures/eval-runner')
const EVAL_TARGET = /^node (tools\/scenario-runs\/bin\/test-features\.mjs --project [\w-]+ --eval)$/u

// project.json の test-features-eval のコマンドを、一時のリポで起動する
function runEvalTarget(world: FeatureRunWorld, project: string, repository: string, extra: readonly string[]): ScenarioEntry[] {
  const file = path.join(REPO_ROOT, scenarioProject(project).root, 'project.json')
  // eslint-disable-next-line no-restricted-syntax -- nx の project.json の形を仮定する
  const { targets } = JSON.parse(readFileSync(file, 'utf8')) as { readonly targets: Readonly<Record<string, { readonly options?: { readonly command?: string } }>> }
  const command = EVAL_TARGET.exec(targets['test-features-eval']?.options?.command ?? '')?.[1]
  if (command === undefined) throw new Error(`test-features-eval のコマンドが、test-features.mjs の --eval の実行ではありません: ${file}`)
  cpSync(RUNNER, path.join(repository, FEATURES), { recursive: true })
  symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(world.runDirectory, 'node_modules'))
  runDeveloperCommand(world, ['node', `"$REPOSITORY_ROOT"/${command}`, ...extra].join(' '), repository)
  if (world.exitCode !== 0) throw new Error(`コマンドが失敗しました:\n${world.output}`)
  const executed = path.join(repository, FEATURES, 'executed.txt')
  const features = existsSync(executed) ? readFileSync(executed, 'utf8').trim().split('\n') : []
  return features.map(feature => ({ feature, name: feature, line: 0, kind: 'eval' }))
}

Given('main から分岐したブランチで、スキル以外のファイルだけを変更している', function (this: FeatureRunWorld) {
  branchDirectory(this, ['libs/workflow-core/src/domain/template-violations.ts', 'plugins/pecot-workflow/cli/templates/comment/plan.md'])
})

Given('main から分岐したブランチで、w-pr のスキルの手順書だけを変更している', function (this: FeatureRunWorld) {
  branchDirectory(this, ['plugins/pecot-workflow/skills/w-pr/references/pr-attachments.md'])
})

// main で実行した記録の上に、ブランチで実行した記録を重ねる。記録の commit は、記録を書いたときの HEAD
Given('w-pr のスキルを変更したブランチに、そのブランチで実行した w-pr の eval の記録がある', function (this: FeatureRunWorld) {
  addSkillScenarios(this)
  const state = stateOf(this)
  state.changedFiles = [PR_SKILL]
  const onMain = recordFile(MAIN_COMMIT, '2026-12-01T00:00:00.000Z')
  state.baseRecordFiles.add(onMain)
  state.records.set(W_PR_FEATURE, [onMain, recordFile(BRANCH_COMMIT, '2026-12-14T00:00:00.000Z')])
})

// rebase すると記録の commit はどのブランチからも辿れなくなるが、記録のファイルは変わらない
Given('記録の後に、ブランチを main の先頭に rebase している', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  const merged = recordFile('c'.repeat(40), '2026-12-10T00:00:00.000Z')
  state.baseRecordFiles.add(merged)
  state.records.get(W_PR_FEATURE)?.push(merged)
})

Given('w-pr のスキルを変更したブランチに、main で実行した w-pr の eval の記録だけがある', function (this: FeatureRunWorld) {
  addSkillScenarios(this)
  const state = stateOf(this)
  state.changedFiles = [PR_SKILL]
  const record = recordFile(MAIN_COMMIT, '2026-12-01T00:00:00.000Z')
  state.baseRecordFiles.add(record)
  state.records.set(W_PR_FEATURE, [record])
})

// main とのマージを確かめるシナリオのために、w-pr のスキルの変更と記録を commit したブランチを、git の実物で作る
function recordedBranchRepository(world: FeatureRunWorld): string {
  const state = stateOf(world)
  if (!state.records.has(W_PR_FEATURE)) throw new Error('先に、ブランチの記録を用意してください')
  const repository = path.join(world.runDirectory, 'select-repository')
  createSkillRepository(repository)
  git(repository, 'switch', '--quiet', '--create', 'feature')
  write(path.join(repository, PR_SKILL), 'このブランチのスキル\n')
  commitAll(repository, 'skill')
  commitRecord(repository, evalRunRecord({ commit: git(repository, 'rev-parse', 'HEAD').trim(), executedAt: AT_10 }))
  state.repository = repository
  return repository
}

Given('別の PR で後から実行した w-pr の eval の記録が、main にマージされている', function (this: FeatureRunWorld) {
  const repository = recordedBranchRepository(this)
  git(repository, 'switch', '--quiet', '--create', 'other', 'main')
  write(path.join(repository, path.dirname(PR_SKILL), 'references', 'other.md'), '別の PR\n')
  commitAll(repository, 'other skill')
  commitRecord(repository, evalRunRecord({ commit: git(repository, 'rev-parse', 'HEAD').trim(), executedAt: AT_11 }))
  git(repository, 'switch', '--quiet', 'main')
  git(repository, 'merge', '--quiet', '--no-ff', '--no-edit', 'other')
  git(repository, 'switch', '--quiet', 'feature')
})

Given('ブランチに、main を取り込んでいる', function (this: FeatureRunWorld) {
  const { repository } = stateOf(this)
  if (repository === undefined) throw new Error('先に、main にマージされた記録を用意してください')
  mergeTakingTheirs(repository, 'main')
})

// w-pr と w-active の eval のシナリオとスキルを持つ main から、ブランチを作成する
function branchRepository(world: FeatureRunWorld): string {
  const repository = path.join(world.runDirectory, 'select-repository')
  createSkillRepository(repository)
  writeActiveFiles(repository)
  commitAll(repository, 'w-active')
  git(repository, 'switch', '--quiet', '--create', 'feature')
  stateOf(world).repository = repository
  return repository
}

Given('main から分岐したブランチで、w-pr のスキルを変更してコミットしている', function (this: FeatureRunWorld) {
  const repository = branchRepository(this)
  write(path.join(repository, PR_SKILL), 'このブランチのスキル\n')
  commitAll(repository, 'skill')
})

Given('分岐の後に、main で w-active のスキルを変更してコミットしている', function (this: FeatureRunWorld) {
  const { repository } = stateOf(this)
  if (repository === undefined) throw new Error('先にブランチを作成してください')
  git(repository, 'switch', '--quiet', 'main')
  write(path.join(repository, ACTIVE_SKILL), 'main で変更したスキル\n')
  commitAll(repository, 'main skill')
  git(repository, 'switch', '--quiet', 'feature')
})

Given('main から分岐したブランチの w-pr のスキルに、未追跡のファイルがある', function (this: FeatureRunWorld) {
  const repository = branchRepository(this)
  write(path.join(repository, path.dirname(PR_SKILL), 'references', 'new.md'), '未追跡のファイル\n')
})

Given('main から分岐したブランチで、どのスキルも変更していない', function (this: FeatureRunWorld) {
  addSkillScenarios(this)
})

Given('pecot-workflow に、実行の記録が無い eval のシナリオがある', function (this: FeatureRunWorld) {
  addScenario(this, 'w-pr', 'eval')
})

Given('pecot-workflow に、システムテストのシナリオがある', function (this: FeatureRunWorld) {
  addScenario(this, 'w-help', 'assert')
})

const PROJECT = scenarioProject('pecot-workflow')

interface EvalArguments {
  // <feature>:<line>
  readonly positionals?: readonly string[]
  readonly rerun?: boolean
}

// test-features-eval を、一時のリポがあれば起動し、無ければ eval のシナリオの選び方と profile の分け方の関数で求める
function runEval(world: FeatureRunWorld, { positionals = [], rerun = false }: EvalArguments): void {
  const state = stateOf(world)
  if (state.repository !== undefined) {
    state.chosen = runEvalTarget(world, PROJECT.project, state.repository, [...rerun ? ['--rerun'] : [], ...positionals])
    return
  }
  state.chosen = chooseScenarios({ mode: 'eval', positionals, all: false }, {
    at: (argument) => {
      const found = state.scenarios.find(entry => `${entry.feature}:${String(entry.line)}` === argument)
      if (found === undefined) throw new Error(`その行に Scenario がありません: ${argument}`)
      return found
    },
    list: () => state.scenarios,
    selectEval: () => selectEvalScenarios({
      scenarios: state.scenarios,
      project: PROJECT,
      changedFiles: state.changedFiles,
      featureNameOf: ({ feature }) => SKILLS.find(skill => skillFeature(skill) === feature) ?? '',
      recordFilesOf: ({ feature }) => state.records.get(feature) ?? [],
      baseRecordFiles: state.baseRecordFiles,
      rerun,
    }),
  })
  state.runs = profileRuns(state.chosen, `${featuresDirectory(PROJECT)}/cucumber.mjs`, '/repository')
}

When('開発者が、変更したスキルの eval を実行する', function (this: FeatureRunWorld) {
  runEval(this, {})
})

When('開発者が、再実行を指定して、変更したスキルの eval を実行する', function (this: FeatureRunWorld) {
  runEval(this, { rerun: true })
})

When('開発者が、w-pr のシナリオを指定して、eval を実行する', function (this: FeatureRunWorld) {
  runEval(this, { positionals: [`${W_PR_FEATURE}:4`] })
})

// test-features-github を、シナリオの選び方と profile の分け方の関数で求める
When('開発者が、pecot-workflow のテスト環境につなぐ target を実行する', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  state.chosen = chooseScenarios({ mode: 'system', positionals: [], all: false }, {
    at: (argument) => { throw new Error(`<feature>:<line> は渡していません: ${argument}`) },
    list: () => state.scenarios,
    selectEval: () => { throw new Error('eval 以外のシナリオの実行は、eval の選択を使いません') },
  })
  state.runs = profileRuns(state.chosen, `${featuresDirectory(PROJECT)}/cucumber.mjs`, '/repository')
})

Then('eval が 1 つも実行されない', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  if (state.chosen.length > 0) throw new Error(`eval が選ばれました: ${chosenFeatures(state)}`)
})

Then('Claude による評価が開始されない', function (this: FeatureRunWorld) {
  const evalRuns = stateOf(this).runs.filter(run => run.profile === 'eval')
  if (evalRuns.length > 0) throw new Error(`eval の profile の実行があります: ${JSON.stringify(evalRuns)}`)
  const calls = readFakeCalls(this.fakeBin, 'claude')
  if (calls.length > 0) throw new Error(`claude が起動されました: ${JSON.stringify(calls)}`)
})

Then('w-pr の eval だけが実行される', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  if (chosenFeatures(state) !== JSON.stringify([W_PR_FEATURE])) throw new Error(`選ばれた eval が違います: ${chosenFeatures(state)}`)
})

Then('システムテストのシナリオだけが実行される', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  const paths = state.runs.flatMap(run => run.paths)
  if (JSON.stringify(paths) !== JSON.stringify([`${FEATURES}/pw-skill-help.feature:4`])) throw new Error(`実行されるシナリオが違います: ${JSON.stringify(paths)}`)
})
