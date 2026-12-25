/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { calculateParametersHash, calculateRetryHash, calculateTestCaseHash } from '@allurereport/core-api'
import { Given, Then, When } from '@cucumber/cucumber'

import { main } from '../../src/cli.js'
import type { AllureResult } from '../../src/domain/allure.js'
import type { ScenarioRecord } from '../../src/domain/record.js'
import { AT_10, AT_11, createSkillRepository, evalRunRecord, mergeRecordsOfTwoPulls, PR_SCENARIO } from './run-records.js'
import { REPO_ROOT } from './world.js'
import type { FeatureRunWorld } from './world.js'

const PROJECT = 'pecot-workflow'
const FEATURE = 'plugins/pecot-workflow/features/sample.feature'
const COMMIT = 'c'.repeat(40)
const EXECUTED_AT = '2026-12-10T03:04:05.000Z'
const NOW = Date.parse('2026-12-14T00:00:00.000Z')
const NO_RECORD = '実行の記録がありません'
const ASSERT_SCENARIO = 'PR を作る'
const EVAL_SCENARIO = 'PR の本文を書く'

// 記録を Allure の結果にする .feature。Background と And の step を含む
const FEATURE_TEXT = [
  'Feature: w-pr',
  '',
  '  Background:',
  '    Given 作業のブランチに commit がある',
  '',
  '  @system',
  `  Scenario: ${ASSERT_SCENARIO}`,
  '    Given Issue に計画のコメントがある',
  '    When 利用者が PR を作るよう頼む',
  '      """',
  '      PR を作ってください',
  '      """',
  '    Then PR が作られる',
  '    And 本文に Issue を閉じる行がある',
  '',
  '  @system @eval',
  `  Scenario: ${EVAL_SCENARIO}`,
  '    Given Issue に計画のコメントがある',
  '    When 利用者が PR の本文を書くよう頼む',
  '      """',
  '      PR の本文を書いてください',
  '      """',
  '    Then 本文が計画に沿う',
  '',
].join('\n')

interface AllureState {
  readonly repository: string
  readonly scenario: string
  results: readonly AllureResult[]
}

const states = new WeakMap<FeatureRunWorld, AllureState>()

function stateOf(world: FeatureRunWorld): AllureState {
  const found = states.get(world)
  if (found === undefined) throw new Error('先に記録を持つシナリオを置いてください')
  return found
}

function evalRecord(passRate: number, previous: number | null): ScenarioRecord {
  return {
    kind: 'eval',
    result: passRate >= 1 ? 'passed' : 'failed',
    commit: COMMIT,
    executed_at: EXECUTED_AT,
    read_files: { known: true, files: [] },
    eval: { runs: 3, pass_rate: passRate, threshold: 1, previous_pass_rate: previous },
  }
}

function writeRecord(repository: string, record: ScenarioRecord): void {
  write(path.join(repository, path.dirname(FEATURE), 'runs', 'sample.json'), `${JSON.stringify({ schema: 2, feature: FEATURE, scenarios: { [EVAL_SCENARIO]: record } }, undefined, 2)}\n`)
}

// 一時の git のリポに .feature を書き、@eval の Scenario の記録があれば記録のファイルも書く
function placeScenario(world: FeatureRunWorld, record: ScenarioRecord | undefined): void {
  const repository = path.join(world.runDirectory, 'allure-repository')
  write(path.join(repository, FEATURE), FEATURE_TEXT)
  git(repository, 'init', '--quiet')
  if (record !== undefined) writeRecord(repository, record)
  states.set(world, { repository, scenario: EVAL_SCENARIO, results: [] })
}

// scenario-runs の CLI を、一時のリポを作業のディレクトリにして実行し、書いた結果を読む
function runAllure(repository: string, arguments_: readonly string[], out: string): AllureResult[] {
  const output: string[] = []
  const code = main(arguments_, {
    cwd: repository,
    stdout: (text) => {
      output.push(text)
    },
    stderr: (text) => {
      output.push(text)
    },
  })
  if (code !== 0) throw new Error(`scenario-runs allure が失敗しました: ${output.join('')}`)
  const directory = path.resolve(repository, out)
  // eslint-disable-next-line no-restricted-syntax -- scenario-runs allure が書いた Allure の結果の JSON を読む
  return readdirSync(directory).filter(name => name.endsWith('-result.json')).map(name => JSON.parse(readFileSync(path.join(directory, name), 'utf8')) as AllureResult)
}

Given('pecot-workflow に、@eval でない @system の Scenario と、記録のある @eval の Scenario がある', function (this: FeatureRunWorld) {
  placeScenario(this, evalRecord(1, 1))
})

Given('通過率 0.67・前回の通過率 1.0 の記録を持つ @eval のシナリオがある', function (this: FeatureRunWorld) {
  placeScenario(this, evalRecord(0.67, 1))
})

Given('pecot-workflow に、記録の無い @eval の Scenario がある', function (this: FeatureRunWorld) {
  placeScenario(this, undefined)
})

When('利用者が次のコマンドで記録を Allure の結果にする', function (this: FeatureRunWorld, block: string) {
  const match = /^scenario-runs (allure --project [\w-]+ --out )<dir>$/u.exec(block.trim())
  if (match?.[1] === undefined) throw new Error(`scenario-runs allure --project <p> --out <dir> ではありません: ${block}`)
  const state = stateOf(this)
  const arguments_ = `${match[1]}allure-results`.split(' ')
  state.results = runAllure(state.repository, arguments_, 'allure-results')
  this.attach(JSON.stringify(state.results, undefined, 2), { mediaType: 'application/json', fileName: 'Allure の結果' })
})

function scenarioResult(world: FeatureRunWorld): AllureResult {
  const state = stateOf(world)
  const result = state.results.find(entry => entry.name === state.scenario)
  if (result === undefined) throw new Error(`${state.scenario} の Allure の結果がありません: ${JSON.stringify(state.results.map(entry => entry.name))}`)
  return result
}

function parameter(result: AllureResult, name: string): string | undefined {
  return result.parameters.find(entry => entry.name === name)?.value
}

function expectEqual(actual: unknown, expected: unknown, what: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what}が違います: ${JSON.stringify(actual)}（期待: ${JSON.stringify(expected)}）`)
}

Then('@eval の Scenario の結果だけが書かれ、@system の Scenario の結果は書かれない', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  expectEqual(state.results.map(entry => entry.name), [EVAL_SCENARIO], '結果の Scenario の名前')
})

Then('結果の `parameters` に、2 つの通過率と実行の回数・閾値が書かれる', function (this: FeatureRunWorld) {
  const result = scenarioResult(this)
  const names = ['通過率', '前回の通過率', '実行の回数', '閾値']
  expectEqual(names.map(name => parameter(result, name)), ['0.67', '1', '3', '1'], 'parameters ')
})

// Allure 3 が同じテストの履歴を結ぶ鍵（retryHash）を、Allure 自身の関数で求める
function historyKey(result: AllureResult): string | null {
  const parameters = result.parameters.map(entry => ({ name: entry.name, value: entry.value, excluded: entry.excluded ?? false, hidden: false, masked: false }))
  return calculateRetryHash({ testCaseHash: calculateTestCaseHash(undefined, result.fullName), parametersHash: calculateParametersHash(parameters) })
}

Then('2 回目の実行で通過率が変わっても、Allure が同じテストの履歴として読む', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  const first = scenarioResult(this)
  if (historyKey(first) === null) throw new Error('Allure の履歴の鍵を求められません')
  writeRecord(state.repository, { ...evalRecord(0.33, 0.67), commit: 'd'.repeat(40), executed_at: '2026-12-11T00:00:00.000Z' })
  const second = runAllure(state.repository, ['allure', '--project', PROJECT, '--out', 'allure-results-2'], 'allure-results-2').find(entry => entry.name === state.scenario)
  if (second === undefined) throw new Error('2 回目の Allure の結果がありません')
  expectEqual(parameter(second, '通過率'), '0.33', '2 回目の通過率 ')
  expectEqual(historyKey(second), historyKey(first), '履歴の鍵')
})

Then('そのシナリオの結果が `status` `skipped` で、`statusDetails.message` が「実行の記録がありません」になる', function (this: FeatureRunWorld) {
  const result = scenarioResult(this)
  expectEqual(result.status, 'skipped', 'status ')
  expectEqual(result.statusDetails.message, NO_RECORD, 'statusDetails.message ')
})

// リリース版のテストレポートの材料を、一時のリポのタグのコミットで作る

const TAG = 'pecot-workflow-v1.0.0'
const FEATURES = 'plugins/pecot-workflow/features'
const RECORDED_SCENARIO = '記録のあるシナリオ'
const AUTOMATED_TEST = '自動テストの例'

interface ReleaseState {
  readonly repository: string
  readonly results: readonly string[]
}

const releases = new WeakMap<FeatureRunWorld, ReleaseState>()

function git(repository: string, ...arguments_: readonly string[]): string {
  return execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...arguments_], { cwd: repository, encoding: 'utf8' })
}

function write(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

interface LaneEntry {
  readonly project: string
  readonly target: string
  readonly results?: string
}

function lane(project: string, target: string): LaneEntry {
  // eslint-disable-next-line no-restricted-syntax -- このリポの report-lanes.json の形を読む
  const lanes = JSON.parse(readFileSync(path.join(REPO_ROOT, 'libs/ci/src/test_report/report-lanes.json'), 'utf8')) as readonly LaneEntry[]
  const found = lanes.find(entry => entry.project === project && entry.target === target)
  if (found?.results === undefined) throw new Error(`report-lanes.json に ${project}:${target} の結果のテストスイートがありません`)
  return found
}

// nx の target のコマンド。scenario-runs の bin は、このリポのものを env の SCENARIO_RUNS_ROOT で渡す
function laneCommand(project: string, target: string): string {
  // eslint-disable-next-line no-restricted-syntax -- このリポの project.json の形を読む
  const definition = JSON.parse(readFileSync(path.join(REPO_ROOT, 'plugins', project, 'project.json'), 'utf8')) as { readonly targets: Readonly<Record<string, { readonly options?: { readonly command?: string } }>> }
  const command = new Map(Object.entries(definition.targets)).get(target)?.options?.command
  if (command === undefined) throw new Error(`plugins/${project}/project.json に ${target} の target がありません`)
  return command.replaceAll('node libs/scenario-runs/', 'node "$SCENARIO_RUNS_ROOT"/')
}

Given('pecot-workflow のタグのコミットに、@eval のシナリオの記録がある', function (this: FeatureRunWorld) {
  const repository = path.join(this.runDirectory, 'repository')
  mkdirSync(repository, { recursive: true })
  git(repository, 'init', '--quiet', '--initial-branch=main')
  write(path.join(repository, FEATURES, 'sample.feature'), [
    '@system @eval',
    'Feature: 試しの機能',
    '',
    `  Scenario: ${RECORDED_SCENARIO}`,
    '    Given 前提がある',
    '    When 利用者が操作する',
    '    Then 結果が出る',
    '',
  ].join('\n'))
  const record = evalRecord(1, 1)
  write(path.join(repository, FEATURES, 'runs', 'sample.json'), `${JSON.stringify({ schema: 2, feature: `${FEATURES}/sample.feature`, scenarios: { [RECORDED_SCENARIO]: record } }, undefined, 2)}\n`)
  git(repository, 'add', '--all')
  git(repository, 'commit', '--quiet', '--message', 'release')
  git(repository, 'tag', TAG)
  rmSync(path.join(repository, FEATURES, 'runs'), { recursive: true })
  git(repository, 'commit', '--quiet', '--all', '--message', 'after release')
  releases.set(this, { repository, results: [] })
})

// test-report.yml の tests の job と同じく、タグのコミットでテストスイートの nx の target のコマンドを実行する
When('test-report.yml が、タグのコミットで次のテストスイートを実行してリリース版のテストレポートを作る', function (this: FeatureRunWorld, block: string) {
  const match = /^pnpm exec nx run ([\w-]+):([\w-]+)$/u.exec(block.trim())
  if (match?.[1] === undefined || match[2] === undefined) throw new Error(`pnpm exec nx run <p>:<target> ではありません: ${block}`)
  const [, project, target] = match
  const release = releases.get(this)
  if (release === undefined) throw new Error('先にタグのコミットを置いてください')
  git(release.repository, 'checkout', '--quiet', TAG)
  const entry = lane(project, target)
  const run = spawnSync('bash', ['-c', laneCommand(project, target)], { cwd: release.repository, encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '0', SCENARIO_RUNS_ROOT: path.join(REPO_ROOT, 'libs/scenario-runs') } })
  this.attach(`${run.stdout}${run.stderr}`, { mediaType: 'text/plain', fileName: 'テストスイートの出力' })
  if (run.status !== 0) throw new Error(`${project}:${target} が失敗しました:\n${run.stdout}${run.stderr}`)
  const automated = path.join(this.runDirectory, 'automated-results')
  write(path.join(automated, '00000000-0000-4000-8000-0000000000aa-result.json'), JSON.stringify({
    uuid: '00000000-0000-4000-8000-0000000000aa',
    name: AUTOMATED_TEST,
    fullName: `${PROJECT}:test tests/example.test.ts#${AUTOMATED_TEST}`,
    status: 'passed',
    stage: 'finished',
    start: NOW,
    stop: NOW,
    labels: [{ name: 'epic', value: PROJECT }, { name: 'feature', value: 'tests' }, { name: 'layer', value: 'component' }],
  }))
  const recorded = path.join(release.repository, entry.results ?? '')
  const generate = spawnSync('pnpm', ['exec', 'allure', 'generate', '--config', 'libs/ci/src/test_report/allurerc.mjs', '--output', this.report, '--clean', automated, recorded], { cwd: REPO_ROOT, encoding: 'utf8' })
  this.attach(`${generate.stdout}${generate.stderr}`, { mediaType: 'text/plain', fileName: 'allure generate の出力' })
  if (generate.status !== 0) throw new Error(`allure generate が失敗しました:\n${generate.stdout}${generate.stderr}`)
  releases.set(this, { ...release, results: readdirSync(recorded) })
})

interface TreeNode {
  readonly name?: string
  readonly leaves?: readonly string[]
  readonly groups?: readonly string[]
}

interface Tree {
  readonly root: TreeNode
  readonly leavesById: Readonly<Record<string, { readonly name: string }>>
  readonly groupsById: Readonly<Record<string, TreeNode>>
}

// awesome のレポートが epic・feature・story で束ねた木から、epic の下のテストの名前を集める
function testsUnderEpic(tree: Tree, epic: string): string[] {
  const groups = new Map(Object.entries(tree.groupsById))
  const leaves = new Map(Object.entries(tree.leavesById))
  const topGroups = tree.root.groups ?? []
  const group = topGroups.map(id => groups.get(id)).find(node => node?.name === epic)
  if (group === undefined) return []
  const names: string[] = []
  const visit = (node: TreeNode): void => {
    const leafIds = node.leaves ?? []
    for (const leaf of leafIds) names.push(leaves.get(leaf)?.name ?? leaf)
    const childIds = node.groups ?? []
    for (const child of childIds) {
      const found = groups.get(child)
      if (found !== undefined) visit(found)
    }
  }
  visit(group)
  return names
}

Then('レポートの epic「pecot-workflow」の下に、自動テストと並んで、@eval のシナリオのテストが出る', function (this: FeatureRunWorld) {
  // eslint-disable-next-line no-restricted-syntax -- allure generate が書く tree.json の形を読む
  const tree = JSON.parse(readFileSync(path.join(this.report, 'widgets', 'tree.json'), 'utf8')) as Tree
  const names = testsUnderEpic(tree, PROJECT)
  for (const expected of [AUTOMATED_TEST, RECORDED_SCENARIO]) {
    if (!names.includes(expected)) throw new Error(`epic「${PROJECT}」の下に「${expected}」がありません: ${JSON.stringify(names)}`)
  }
})

function mergedRepository(world: FeatureRunWorld): string {
  return path.join(world.runDirectory, 'merged-repository')
}

// 11 時の記録を先にマージする。実行した順と、マージした順は別
Given('main に w-pr の @eval の記録が 2 つあり、10 時に実行した記録の通過率は 1、11 時に実行した記録の通過率は 0.67 になっている', function (this: FeatureRunWorld) {
  const repository = mergedRepository(this)
  createSkillRepository(repository)
  mergeRecordsOfTwoPulls(repository, [
    evalRunRecord({ commit: '2'.repeat(40), executedAt: AT_11, passRate: 0.67 }),
    evalRunRecord({ commit: '1'.repeat(40), executedAt: AT_10, passRate: 1 }),
  ])
})

When('開発者が次のコマンドで eval-records を実行する', function (this: FeatureRunWorld, block: string) {
  const match = /^pnpm exec nx run ([\w-]+):(eval-records)$/u.exec(block.trim())
  if (match?.[1] === undefined || match[2] === undefined) throw new Error(`pnpm exec nx run <p>:eval-records ではありません: ${block}`)
  const [, project, target] = match
  const repository = mergedRepository(this)
  const run = spawnSync('bash', ['-c', laneCommand(project, target)], { cwd: repository, encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '0', SCENARIO_RUNS_ROOT: path.join(REPO_ROOT, 'libs/scenario-runs') } })
  this.output = `${run.stdout}${run.stderr}`
  this.exitCode = run.status ?? 1
  this.attach(this.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
})

Then('w-pr の @eval の結果は失敗になり、通過率は 0.67 になる', function (this: FeatureRunWorld) {
  if (this.exitCode !== 0) throw new Error(`eval-records が失敗しました:\n${this.output}`)
  const directory = path.join(mergedRepository(this), lane(PROJECT, 'eval-records').results ?? '')
  // eslint-disable-next-line no-restricted-syntax -- scenario-runs allure が書いた Allure の結果の JSON を読む
  const results = readdirSync(directory).filter(name => name.endsWith('-result.json')).map(name => JSON.parse(readFileSync(path.join(directory, name), 'utf8')) as AllureResult)
  expectEqual(results.map(result => [result.name, result.status, parameter(result, '通過率')]), [[PR_SCENARIO, 'failed', '0.67']], '結果の名前・status・通過率 ')
})
