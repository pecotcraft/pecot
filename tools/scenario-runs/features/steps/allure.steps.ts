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
import { writeScenarioRecord } from '../../src/infra/files.js'
import { AT_10, AT_11, commitRecord, createSkillRepository, evalRunRecord, mergeRecordOfPull, renameScenario } from './run-records.js'
import { REPO_ROOT } from './world.js'
import type { FeatureRunWorld } from './world.js'

const PROJECT = 'pecot-workflow'
const FEATURE = 'plugins/pecot-workflow/features/sample.feature'
const COMMIT = 'c'.repeat(40)
const EXECUTED_AT = '2026-12-10T03:04:05.000Z'
const NOW = Date.parse('2026-12-14T00:00:00.000Z')
const ASSERT_SCENARIO = 'PR を作る'
const EVAL_SCENARIO = 'PR の本文を書く'
const EVAL_SCENARIO_ID = '@PW-SKILL-PR-001-001'

const SYSTEM_SCENARIO_TEXT = [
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
]

const EVAL_SCENARIO_TEXT = [
  `  @system @eval ${EVAL_SCENARIO_ID}`,
  `  Scenario: ${EVAL_SCENARIO}`,
  '    Given Issue に計画のコメントがある',
  '    When 利用者が PR の本文を書くよう頼む',
  '      """',
  '      PR の本文を書いてください',
  '      """',
  '    Then 本文が計画に沿う',
  '',
]

interface AllureState {
  readonly repository: string
  readonly scenario: string
  // .feature のシナリオの行
  readonly lines: string[]
  // 前に変換した結果
  previous: readonly AllureResult[]
  results: readonly AllureResult[]
}

const states = new WeakMap<FeatureRunWorld, AllureState>()

function stateOf(world: FeatureRunWorld): AllureState {
  const found = states.get(world)
  if (found === undefined) throw new Error('先に pecot-workflow のシナリオを用意してください')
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

// 一時の git のリポの .feature に、シナリオを追加して commit する
function addScenario(world: FeatureRunWorld, lines: readonly string[]): string {
  const found = states.get(world)
  const repository = path.join(world.runDirectory, 'allure-repository')
  const state = found ?? { repository, scenario: EVAL_SCENARIO, lines: [], previous: [], results: [] }
  if (found === undefined) {
    mkdirSync(repository, { recursive: true })
    git(repository, 'init', '--quiet', '--initial-branch=main')
    states.set(world, state)
  }
  state.lines.push(...lines)
  write(path.join(repository, FEATURE), ['Feature: w-pr', '', '  Background:', '    Given 作業のブランチに commit がある', '', ...state.lines].join('\n'))
  git(repository, 'add', '--all')
  git(repository, 'commit', '--quiet', '--message', 'feature')
  return repository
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

const CONVERT = ['allure', '--project', PROJECT, '--out']

Given('pecot-workflow に、記録がある eval のシナリオがある', function (this: FeatureRunWorld) {
  // eslint-disable-next-line unicorn/no-null -- 記録の JSON の null（data-model）
  writeScenarioRecord(addScenario(this, EVAL_SCENARIO_TEXT), FEATURE, EVAL_SCENARIO_ID, evalRecord(1, null))
})

Given('pecot-workflow に、記録が無いシステムテストのシナリオがある', function (this: FeatureRunWorld) {
  addScenario(this, SYSTEM_SCENARIO_TEXT)
})

Given('pecot-workflow に、記録が無い eval のシナリオがある', function (this: FeatureRunWorld) {
  addScenario(this, EVAL_SCENARIO_TEXT)
})

Given('通過率が 1 の eval の記録を、Allure の結果に変換している', function (this: FeatureRunWorld) {
  const repository = addScenario(this, EVAL_SCENARIO_TEXT)
  // eslint-disable-next-line unicorn/no-null -- 記録の JSON の null（data-model）
  writeScenarioRecord(repository, FEATURE, EVAL_SCENARIO_ID, evalRecord(1, null))
  stateOf(this).previous = runAllure(repository, [...CONVERT, 'previous-results'], 'previous-results')
})

Given('その後に、通過率が 0.67 の eval の記録が追加されている', function (this: FeatureRunWorld) {
  writeScenarioRecord(stateOf(this).repository, FEATURE, EVAL_SCENARIO_ID, { ...evalRecord(0.67, 1), commit: 'd'.repeat(40), executed_at: '2026-12-11T00:00:00.000Z' })
})

When('開発者が、eval の記録を Allure の結果に変換する', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  state.results = runAllure(state.repository, [...CONVERT, 'allure-results'], 'allure-results')
  this.attach(JSON.stringify(state.results, undefined, 2), { mediaType: 'application/json', fileName: 'Allure の結果' })
})

function resultOf(state: AllureState, results: readonly AllureResult[]): AllureResult {
  const result = results.find(entry => entry.name === state.scenario)
  if (result === undefined) throw new Error(`${state.scenario} の Allure の結果がありません: ${JSON.stringify(results.map(entry => entry.name))}`)
  return result
}

function scenarioResult(world: FeatureRunWorld): AllureResult {
  const state = stateOf(world)
  return resultOf(state, state.results)
}

function parameter(result: AllureResult, name: string): string | undefined {
  return result.parameters.find(entry => entry.name === name)?.value
}

function expectEqual(actual: unknown, expected: unknown, what: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what}が違います: ${JSON.stringify(actual)}（期待: ${JSON.stringify(expected)}）`)
}

Then('Allure の結果が、eval のシナリオにだけ作成される', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  expectEqual(state.results.map(entry => entry.name), [EVAL_SCENARIO], '結果の Scenario の名前')
})

Then('Allure の結果に、通過率・前回の通過率・実行の回数・合格の閾値が記載される', function (this: FeatureRunWorld) {
  const result = scenarioResult(this)
  const names = ['通過率', '前回の通過率', '実行の回数', '閾値']
  expectEqual(names.map(name => parameter(result, name)), ['0.67', '1', '3', '1'], 'parameters ')
})

// Allure 3 が同じテストの履歴を結ぶ鍵（retryHash）を、Allure 自身の関数で求める
function historyKey(result: AllureResult): string | null {
  const parameters = result.parameters.map(entry => ({ name: entry.name, value: entry.value, excluded: entry.excluded ?? false, hidden: false, masked: false }))
  return calculateRetryHash({ testCaseHash: calculateTestCaseHash(undefined, result.fullName), parametersHash: calculateParametersHash(parameters) })
}

Then('Allure が、変換した結果を、前回の結果と同じテストの履歴として扱う', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  const key = historyKey(resultOf(state, state.previous))
  if (key === null) throw new Error('Allure の履歴の鍵を求められません')
  expectEqual(historyKey(scenarioResult(this)), key, '履歴の鍵')
})

Then('eval の結果がスキップになる', function (this: FeatureRunWorld) {
  expectEqual(scenarioResult(this).status, 'skipped', 'status ')
})

Then(/^スキップの理由が「([^」]+)」になる$/u, function (this: FeatureRunWorld, reason: string) {
  expectEqual(scenarioResult(this).statusDetails.message, reason, 'statusDetails.message ')
})

// リリース版のテストレポートの材料を、一時のリポのタグのコミットで作る

// eval の記録を Allure の結果にする target
const EVAL_RECORDS = 'eval-records'
const TAG = 'pecot-workflow-v1.0.0'
const FEATURES = 'plugins/pecot-workflow/features'
const RECORDED_SCENARIO = '記録がある eval の例'
const RECORDED_SCENARIO_ID = EVAL_SCENARIO_ID
const AUTOMATED_TEST = '自動テストの例'
const AUTOMATED_TEST_FEATURE = 'PW-SKILL-PR'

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

function evalRecordsLane(): LaneEntry {
  // eslint-disable-next-line no-restricted-syntax -- このリポの report-lanes.json の形を読む
  const lanes = JSON.parse(readFileSync(path.join(REPO_ROOT, 'tools/ci/src/test_report/report-lanes.json'), 'utf8')) as readonly LaneEntry[]
  const found = lanes.find(entry => entry.project === PROJECT && entry.target === EVAL_RECORDS)
  if (found?.results === undefined) throw new Error(`report-lanes.json に ${PROJECT}:${EVAL_RECORDS} の結果のテストスイートがありません`)
  return found
}

// eval-records の target のコマンド。scenario-runs の bin は、このリポのものを env の SCENARIO_RUNS_ROOT で渡す
function evalRecordsCommand(): string {
  // eslint-disable-next-line no-restricted-syntax -- このリポの project.json の形を読む
  const definition = JSON.parse(readFileSync(path.join(REPO_ROOT, 'plugins', PROJECT, 'project.json'), 'utf8')) as { readonly targets: Readonly<Record<string, { readonly options?: { readonly command?: string } }>> }
  const command = new Map(Object.entries(definition.targets)).get(EVAL_RECORDS)?.options?.command
  if (command === undefined) throw new Error(`plugins/${PROJECT}/project.json に ${EVAL_RECORDS} の target がありません`)
  return command.replaceAll('node tools/scenario-runs/', 'node "$SCENARIO_RUNS_ROOT"/')
}

Given('pecot-workflow をリリースしたコミットに、eval の記録がある', function (this: FeatureRunWorld) {
  const repository = path.join(this.runDirectory, 'repository')
  mkdirSync(repository, { recursive: true })
  git(repository, 'init', '--quiet', '--initial-branch=main')
  write(path.join(repository, FEATURES, 'sample.feature'), [
    '@system @eval',
    'Feature: 例の機能',
    '',
    `  ${RECORDED_SCENARIO_ID}`,
    `  Scenario: ${RECORDED_SCENARIO}`,
    '    Given 前提がある',
    '    When 利用者が操作する',
    '    Then 結果が出る',
    '',
  ].join('\n'))
  const record = evalRecord(1, 1)
  writeScenarioRecord(repository, `${FEATURES}/sample.feature`, RECORDED_SCENARIO_ID, record)
  git(repository, 'add', '--all')
  git(repository, 'commit', '--quiet', '--message', 'release')
  git(repository, 'tag', TAG)
  rmSync(path.join(repository, FEATURES, 'runs'), { recursive: true })
  git(repository, 'commit', '--quiet', '--all', '--message', 'after release')
  releases.set(this, { repository, results: [] })
})

// generate.py の main() を、一時のリポジトリの root と report-lanes.json で呼び出す。公開するレポートと同じ処理で作成する
const GENERATE_LOCAL = [
  'import runpy, sys',
  'from pathlib import Path',
  'script, root, lanes, output = sys.argv[1:]',
  'main = runpy.run_path(script)["main"]',
  'sys.exit(main(["generate.py", "--local", "--output", output], root=Path(root), lanes_path=Path(lanes)))',
].join('\n')
const AUTOMATED_LANE: LaneEntry = { project: PROJECT, target: 'test-mcp', results: `plugins/${PROJECT}/test-results/test-mcp/allure-results` }

// test-report.yml の tests の job と同じく、タグのコミットでテストスイートの nx の target のコマンドを実行する
When('GitHub Actions が、リリース版のテストレポートを作成する', function (this: FeatureRunWorld) {
  const release = releases.get(this)
  if (release === undefined) throw new Error('先に、リリースしたコミットを用意してください')
  git(release.repository, 'checkout', '--quiet', TAG)
  const entry = evalRecordsLane()
  const run = spawnSync('bash', ['-c', evalRecordsCommand()], { cwd: release.repository, encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '0', SCENARIO_RUNS_ROOT: path.join(REPO_ROOT, 'tools/scenario-runs') } })
  this.attach(`${run.stdout}${run.stderr}`, { mediaType: 'text/plain', fileName: 'テストスイートの出力' })
  if (run.status !== 0) throw new Error(`${PROJECT}:${EVAL_RECORDS} が失敗しました:\n${run.stdout}${run.stderr}`)
  const automated = path.join(release.repository, AUTOMATED_LANE.results ?? '')
  write(path.join(automated, '00000000-0000-4000-8000-0000000000aa-result.json'), JSON.stringify({
    uuid: '00000000-0000-4000-8000-0000000000aa',
    name: AUTOMATED_TEST,
    fullName: `${PROJECT}:test tests/example.test.ts#${AUTOMATED_TEST}`,
    status: 'passed',
    stage: 'finished',
    start: NOW,
    stop: NOW,
    labels: [{ name: 'framework', value: 'vitest' }, { name: 'parentSuite', value: 'tests/example.test.ts' }, { name: 'layer', value: 'component' }, { name: 'feature', value: AUTOMATED_TEST_FEATURE }],
  }))
  const recorded = path.join(release.repository, entry.results ?? '')
  const lanes = path.join(this.runDirectory, 'report-lanes.json')
  write(lanes, JSON.stringify([AUTOMATED_LANE, entry]))
  const script = path.join(REPO_ROOT, 'tools/ci/src/test_report/generate.py')
  const generate = spawnSync('python3', ['-c', GENERATE_LOCAL, script, release.repository, lanes, this.report], { cwd: REPO_ROOT, encoding: 'utf8' })
  this.attach(`${generate.stdout}${generate.stderr}`, { mediaType: 'text/plain', fileName: 'generate.py の出力' })
  if (generate.status !== 0) throw new Error(`generate.py が失敗しました:\n${generate.stdout}${generate.stderr}`)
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

// テストレポートの一覧から、最上位の項目（project）の下にあるテストの名前を集める
function testsUnder(tree: Tree, item: string): string[] {
  const groups = new Map(Object.entries(tree.groupsById))
  const leaves = new Map(Object.entries(tree.leavesById))
  const topGroups = tree.root.groups ?? []
  const group = topGroups.map(id => groups.get(id)).find(node => node?.name === item)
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

Then('テストレポートの pecot-workflow の項目に、自動テストと eval のシナリオが並んで表示される', function (this: FeatureRunWorld) {
  // eslint-disable-next-line no-restricted-syntax -- allure generate が書く tree.json の形を読む
  const tree = JSON.parse(readFileSync(path.join(this.report, 'widgets', 'tree.json'), 'utf8')) as Tree
  const names = testsUnder(tree, PROJECT)
  for (const expected of [AUTOMATED_TEST, RECORDED_SCENARIO]) {
    if (!names.includes(expected)) throw new Error(`項目「${PROJECT}」の下に「${expected}」がありません: ${JSON.stringify(names)}`)
  }
})

function mergedRepository(world: FeatureRunWorld): string {
  return path.join(world.runDirectory, 'merged-repository')
}

// 実行した順と、マージした順は別
Given('11 時に実行した、通過率が 0.67 の w-pr の eval の記録が、main にマージされている', function (this: FeatureRunWorld) {
  const repository = mergedRepository(this)
  createSkillRepository(repository)
  mergeRecordOfPull(repository, 'pr-1', evalRunRecord({ commit: '2'.repeat(40), executedAt: AT_11, passRate: 0.67 }))
})

Given('その後に、10 時に実行した、通過率が 1 の w-pr の eval の記録が、main にマージされている', function (this: FeatureRunWorld) {
  mergeRecordOfPull(mergedRepository(this), 'pr-2', evalRunRecord({ commit: '1'.repeat(40), executedAt: AT_10, passRate: 1 }))
})

Given('w-pr の eval に、合格の記録がある', function (this: FeatureRunWorld) {
  const repository = mergedRepository(this)
  createSkillRepository(repository)
  commitRecord(repository, evalRunRecord({ commit: '1'.repeat(40), executedAt: AT_10, passRate: 1 }))
})

Given('w-pr の eval のシナリオの名前が、記録の後に変更されている', function (this: FeatureRunWorld) {
  renameScenario(mergedRepository(this), 'PR の作成を依頼すると、Issue を閉じる PR を作成する')
})

When(/^開発者が、(?:main の eval の記録を Allure |eval の記録をテストレポート)の結果に変換する$/u, function (this: FeatureRunWorld) {
  const repository = mergedRepository(this)
  const run = spawnSync('bash', ['-c', evalRecordsCommand()], { cwd: repository, encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '0', SCENARIO_RUNS_ROOT: path.join(REPO_ROOT, 'tools/scenario-runs') } })
  this.output = `${run.stdout}${run.stderr}`
  this.exitCode = run.status ?? 1
  this.attach(this.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
})

// main の記録から変換した、w-pr の eval の結果
function mergedResult(world: FeatureRunWorld): AllureResult {
  if (world.exitCode !== 0) throw new Error(`${EVAL_RECORDS} が失敗しました:\n${world.output}`)
  const directory = path.join(mergedRepository(world), evalRecordsLane().results ?? '')
  // eslint-disable-next-line no-restricted-syntax -- scenario-runs allure が書いた Allure の結果の JSON を読む
  const results = readdirSync(directory).filter(name => name.endsWith('-result.json')).map(name => JSON.parse(readFileSync(path.join(directory, name), 'utf8')) as AllureResult)
  const [result, ...others] = results
  if (result === undefined || others.length > 0) throw new Error(`w-pr の eval の結果が 1 つではありません: ${JSON.stringify(results.map(found => found.name))}`)
  return result
}

Then('w-pr の eval の結果が失敗になる', function (this: FeatureRunWorld) {
  expectEqual(mergedResult(this).status, 'failed', 'status ')
})

Then('w-pr の eval の結果が合格になる', function (this: FeatureRunWorld) {
  expectEqual(mergedResult(this).status, 'passed', 'status ')
})

Then('w-pr の eval の通過率が 0.67 になる', function (this: FeatureRunWorld) {
  expectEqual(parameter(mergedResult(this), '通過率'), '0.67', '通過率')
})
