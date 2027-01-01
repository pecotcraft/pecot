/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリ */
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'
import { chromium } from 'playwright'

import { featureRun, REPO_ROOT, runCommand, writeFixture } from '../../../scenario-runs/features/steps/feature-run.ts'
import type { FeatureRun } from '../../../scenario-runs/features/steps/feature-run.ts'
import { literal, writeFile } from './world.ts'
import type { CiWorld } from './world.ts'

const TEST_REPORT = path.join(REPO_ROOT, 'tools/ci/src/test_report')
const OVERLAY = path.join(REPO_ROOT, 'tools/ci/features/steps/overlay-results.py')
const CUCUMBER = 'cucumberjs'
const BEHAVIOR_ID = 'PW-PR-WAIT-01'
const EXTERNAL_INTERFACE = '外部インタフェース'
const FORMAT_HEADING = 'スキルの frontmatter'
const FORMAT_FILE = 'tests/skills/skill-format.test.ts'
const PR_WAIT_FILE = 'cli/tests/interface/pr-wait.test.ts'
const PUBLISH_FILE = 'cli/tests/release/publish-mcp-dist.bats'
const FIRST_START = 1_700_000_000_000

const PROJECT_DIRECTORIES: ReadonlyMap<string, string> = new Map([
  ['ci', 'tools/ci'],
  ['ja-writing', 'tools/ja-writing'],
])

interface Label {
  readonly name: string
  readonly value: string
}

interface Result {
  readonly name: string
  readonly fullName: string
  readonly labels: readonly Label[]
  readonly titlePath?: readonly string[]
}

// シナリオごとの、結果のあるテストスイート（<project>:<target>）
const suites = new WeakMap<CiWorld, Set<string>>()

function suitesOf(world: CiWorld): Set<string> {
  const known = suites.get(world) ?? new Set<string>()
  suites.set(world, known)
  return known
}

function directoryOf(project: string): string {
  return PROJECT_DIRECTORIES.get(project) ?? `plugins/${project}`
}

function resultsOf(world: CiWorld, project: string, target: string): string {
  return path.join(featureRun(world).fixture, directoryOf(project), 'test-results', target, 'allure-results')
}

// 一時のリポに、report-lanes.json と、generate.py の main() をそのリポで呼び出すスクリプトを書く
function writeRepository(world: CiWorld): void {
  const { fixture } = featureRun(world)
  const lanes = Array.from(suitesOf(world), (suite) => {
    const [project = '', target = ''] = suite.split(':', 2)
    return { project, target, results: `${directoryOf(project)}/test-results/${target}/allure-results` }
  })
  writeFile(path.join(fixture, 'report-lanes.json'), JSON.stringify(lanes))
  writeFile(path.join(fixture, 'generate-local.py'), [
    'import runpy, sys',
    'from pathlib import Path',
    '',
    'here = Path(__file__).resolve().parent',
    `main = runpy.run_path(${JSON.stringify(path.join(TEST_REPORT, 'generate.py'))})["main"]`,
    'sys.exit(main(["generate.py", "--local", *sys.argv[1:]], root=here, lanes_path=here / "report-lanes.json"))',
    '',
  ].join('\n'))
}

function addResult(world: CiWorld, project: string, target: string, result: Result): void {
  const suite = suitesOf(world)
  suite.add(`${project}:${target}`)
  const directory = resultsOf(world, project, target)
  const start = FIRST_START + (existsSync(directory) ? readdirSync(directory).length : 0) + suite.size * 1000
  const uuid = randomUUID()
  writeFile(path.join(directory, `${uuid}-result.json`), JSON.stringify({ uuid, status: 'passed', stage: 'finished', start, stop: start + 10, ...result }))
  writeRepository(world)
}

function suiteLabels(framework: string, project: string, target: string): Label[] {
  return [
    { name: 'framework', value: framework },
    { name: 'project', value: project },
    { name: 'lane', value: target },
  ]
}

// allure-cucumberjs と layer-label.ts が残す結果
function addScenario(world: CiWorld, project: string, target: string, scenario: { readonly feature: string, readonly rule: string, readonly name: string }): void {
  const { feature, rule, name } = scenario
  addResult(world, project, target, {
    name,
    fullName: `@pecot/${project}-plugin:features/${feature}.feature#${name}`,
    labels: [{ name: 'framework', value: CUCUMBER }, { name: 'feature', value: feature }, { name: 'story', value: rule }],
  })
}

// allure-vitest が残す結果。fullName とラベルのパスは、package.json のディレクトリからのパスになる
function addVitest(world: CiWorld, project: string, target: string, test: { readonly file: string, readonly heading?: string, readonly name: string, readonly labels?: readonly Label[] }): void {
  const { file, heading, name, labels = [] } = test
  const root = file.startsWith('cli/') ? 'cli' : '.'
  const packageName = `@pecot/${project}${root === 'cli' ? '-cli' : '-plugin'}`
  const relative = path.posix.relative(root, file)
  writeFile(path.join(featureRun(world).fixture, directoryOf(project), root, 'package.json'), JSON.stringify({ name: packageName }))
  addResult(world, project, target, {
    name,
    fullName: `${packageName}:${relative}#${heading === undefined ? '' : `${heading} `}${name}`,
    labels: [
      ...suiteLabels('vitest', project, target),
      { name: 'parentSuite', value: relative },
      ...(heading === undefined ? [] : [{ name: 'suite', value: heading }]),
      ...labels,
    ],
  })
}

interface Node {
  readonly name: string
  readonly groups?: readonly string[]
  readonly leaves?: readonly string[]
}

interface Tree {
  readonly root: Omit<Node, 'name'>
  readonly groupsById: Readonly<Record<string, Node>>
  readonly leavesById: Readonly<Record<string, { readonly name: string }>>
}

function json(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'))
}

function treeOf(run: FeatureRun): Tree {
  if (run.exitCode !== 0) throw new Error(`テストレポートの作成が失敗しました。出力:\n${run.output}`)
  // eslint-disable-next-line no-restricted-syntax -- Allure が書く tree.json の形を仮定する
  return json(path.join(run.report, 'widgets', 'tree.json')) as Tree
}

function groupsOf(tree: Tree, node: Omit<Node, 'name'>): Node[] {
  const groups = new Map(Object.entries(tree.groupsById))
  return (node.groups ?? []).map(id => groups.get(id)).filter(group => group !== undefined)
}

// 一覧の、名前の並びで指定した項目
function nodeAt(world: CiWorld, names: readonly string[]): { readonly groups: string[], readonly tests: string[] } {
  const tree = treeOf(featureRun(world))
  let node: Omit<Node, 'name'> = tree.root
  for (const name of names) {
    const groups = groupsOf(tree, node)
    const found = groups.filter(group => group.name === name)
    if (found.length !== 1 || found[0] === undefined) throw new Error(`一覧の「${names.join('」→「')}」のうち「${name}」が 1 つではありません: ${groups.map(group => group.name).join(', ')}`)
    node = found[0]
  }
  const leaves = new Map(Object.entries(tree.leavesById))
  return {
    groups: groupsOf(tree, node).map(group => group.name).toSorted((left, right) => left.localeCompare(right)),
    tests: (node.leaves ?? []).map(id => leaves.get(id)?.name ?? '').toSorted((left, right) => left.localeCompare(right)),
  }
}

function expectNode(world: CiWorld, names: readonly string[], expected: { readonly groups?: readonly string[], readonly tests?: readonly string[] }): void {
  const actual = nodeAt(world, names)
  const wanted = { groups: expected.groups ?? [], tests: expected.tests ?? [] }
  if (JSON.stringify(actual) !== JSON.stringify(wanted)) throw new Error(`一覧の「${names.join('」→「')}」が違います: ${JSON.stringify(actual)}（期待: ${JSON.stringify(wanted)}）`)
}

function groupNames(world: CiWorld): string[] {
  return Object.values(treeOf(featureRun(world)).groupsById).map(group => group.name)
}

function severities(world: CiWorld): string[] {
  const run = featureRun(world)
  return Object.values(treeOf(run).leavesById).map((leaf) => {
    // eslint-disable-next-line no-restricted-syntax -- Allure が書く一覧の項目の形を仮定する
    return (leaf as { readonly severity?: string }).severity ?? 'なし'
  })
}

const SCENARIO = 'シナリオの例'
const RULE = '例の Rule'

Given(/^(pecot-[a-z]+) の機能(?:「(.+)」| `(.+)` )に、シナリオの結果が 1 件ある$/u, function (this: CiWorld, project: string, quoted: string | undefined, code: string | undefined) {
  addScenario(this, project, 'test-features', { feature: quoted ?? code ?? '', rule: RULE, name: `${project} の${SCENARIO}` })
})

Given(literal(`pecot-coordinator の \`${FORMAT_FILE}\` の見出し「${FORMAT_HEADING}」に、テストの結果が 1 件ある`), function (this: CiWorld) {
  addVitest(this, 'pecot-coordinator', 'test-skills', { file: FORMAT_FILE, heading: FORMAT_HEADING, name: '書式のテスト' })
})

Then(literal('`c-start` のシナリオの結果が、pecot-coordinator の features の `c-start` の下に表示される'), function (this: CiWorld) {
  expectNode(this, ['pecot-coordinator', 'features', 'c-start', RULE], { tests: [`pecot-coordinator の${SCENARIO}`] })
})

Then(literal(`テストの結果が、pecot-coordinator の skills の \`${FORMAT_FILE}\` の「${FORMAT_HEADING}」の下に表示される`), function (this: CiWorld) {
  expectNode(this, ['pecot-coordinator', 'skills', FORMAT_FILE, FORMAT_HEADING], { tests: ['書式のテスト'] })
})

Then(literal('一覧の最上位が、pecot-workflow と pecot-visual の 2 つだけになる'), function (this: CiWorld) {
  expectNode(this, [], { groups: ['pecot-visual', 'pecot-workflow'] })
})

Then(literal(`それぞれの project の「${EXTERNAL_INTERFACE}」に、その project のシナリオだけが表示される`), function (this: CiWorld) {
  for (const project of ['pecot-visual', 'pecot-workflow']) {
    expectNode(this, [project, 'features', EXTERNAL_INTERFACE, RULE], { tests: [`${project} の${SCENARIO}`] })
  }
})

const TWO_RULES = ['1 つ目の Rule', '2 つ目の Rule']

// layer-label.ts が Rule の文を記録することも確かめるため、Cucumber.js を実行して結果を作成する
Given(literal('機能 `issue_check` の 2 つの Rule に、シナリオの結果が 1 件ずつある'), function (this: CiWorld) {
  const state = featureRun(this)
  const results = resultsOf(this, 'pecot-workflow', 'test-features')
  const directory = path.join(state.runDirectory, 'cucumber')
  writeFixture({ ...state, fixture: directory, results }, [], true)
  writeFile(path.join(directory, 'sample.feature'), [
    'Feature: issue_check',
    '',
    ...TWO_RULES.flatMap(rule => [
      `  Rule: ${rule}`,
      '',
      '    @system',
      `    Scenario: ${rule}の例`,
      '      When 利用者が次のコマンドを実行する',
      '        """',
      '        echo ok',
      '        """',
      '',
    ]),
  ].join('\n'))
  const config = path.relative(REPO_ROOT, path.join(directory, 'cucumber.mjs'))
  const run = runCommand(state, 'pnpm exec cucumber-js --config "$CONFIG"', REPO_ROOT, { CONFIG: config })
  if (run.exitCode !== 0) throw new Error(`Cucumber.js の実行が失敗しました:\n${run.output}`)
  suitesOf(this).add('pecot-workflow:test-features')
  writeRepository(this)
})

Then(literal('`issue_check` の下に、2 つの Rule の文が表示される'), function (this: CiWorld) {
  expectNode(this, ['pecot-workflow', 'features', 'issue_check'], { groups: TWO_RULES })
})

Then(literal('それぞれの Rule の下に、その Rule のシナリオだけが表示される'), function (this: CiWorld) {
  for (const rule of TWO_RULES) expectNode(this, ['pecot-workflow', 'features', 'issue_check', rule], { tests: [`${rule}の例`] })
})

Given(/^機能 `pr_check` に、テスト環境に接続(する|しない)シナリオの結果が 1 件ある$/u, function (this: CiWorld, connected: string) {
  addScenario(this, 'pecot-workflow', connected === 'する' ? 'test-features-github' : 'test-features', { feature: 'pr_check', rule: RULE, name: `接続${connected}シナリオ` })
})

Then(literal('2 件の結果が、pecot-workflow の features にある 1 つの `pr_check` の下に表示される'), function (this: CiWorld) {
  expectNode(this, ['pecot-workflow'], { groups: ['features'] })
  expectNode(this, ['pecot-workflow', 'features', 'pr_check', RULE], { tests: ['接続しないシナリオ', '接続するシナリオ'].toSorted((left, right) => left.localeCompare(right)) })
})

// 結果は、bats のテストと同じ allure-result.sh で作成する
Given(literal(`pecot-tools の \`${PUBLISH_FILE}\` に、見出しの無いテストの結果が 1 件ある`), function (this: CiWorld) {
  const results = resultsOf(this, 'pecot-tools', 'test-release')
  const script = [
    'source "$ALLURE_RESULT"',
    'allure_result_write "$RESULTS" "$TEST_FILE" bats passed "$TEST_NAME" "" 1700000000000 1700000000010 "" "" "" ""',
  ].join('\n')
  execFileSync('bash', ['-c', script], {
    env: {
      ...process.env,
      ALLURE_RESULT: path.join(TEST_REPORT, 'allure-result.sh'),
      RESULTS: results,
      TEST_NAME: '公開のテスト',
      TEST_FILE: `plugins/pecot-tools/${PUBLISH_FILE}`,
      NX_TASK_TARGET_PROJECT: 'pecot-tools',
      NX_TASK_TARGET_TARGET: 'test-release',
    },
  })
  suitesOf(this).add('pecot-tools:test-release')
  writeRepository(this)
})

Then(literal(`テストの結果が、pecot-tools の release の \`${PUBLISH_FILE}\` の直下に表示される`), function (this: CiWorld) {
  expectNode(this, ['pecot-tools', 'release', PUBLISH_FILE], { tests: ['公開のテスト'] })
})

// 前のコミットで記録した結果。テストの実行中に、項目の名前・ID・重大度をラベルに記録していた
function addBehaviorTest(world: CiWorld): void {
  const labels = [
    { name: 'epic', value: 'pecot-workflow' },
    { name: 'feature', value: BEHAVIOR_ID.replace(/-\d+$/u, '') },
    { name: 'story', value: BEHAVIOR_ID },
    { name: 'tag', value: BEHAVIOR_ID },
    { name: 'severity', value: 'critical' },
  ]
  addVitest(world, 'pecot-workflow', 'test-mcp', { file: PR_WAIT_FILE, name: '振る舞いの項目のテスト', labels })
}

Given(literal(`pecot-workflow の \`${PR_WAIT_FILE}\` に、振る舞いの項目の ID があるテストの結果が 1 件ある`), function (this: CiWorld) {
  addBehaviorTest(this)
})

Then(literal(`テストの結果が、pecot-workflow の mcp の \`${PR_WAIT_FILE}\` の下に表示される`), function (this: CiWorld) {
  expectNode(this, ['pecot-workflow', 'mcp', PR_WAIT_FILE], { tests: ['振る舞いの項目のテスト'] })
})

Then(literal('振る舞いの項目の ID が、一覧に表示されない'), function (this: CiWorld) {
  const names = groupNames(this)
  if (names.some(name => name.includes('PW-'))) throw new Error(`一覧に ID があります: ${names.join(', ')}`)
})

const OUTSIDE = 'テスト環境に接続するシナリオ'
const OLD_RULE = '変更前の Rule'
const NEW_RULE = '変更後の Rule'
const OUTSIDE_TARGET = 'test-features-github'

function scenarioRules(world: CiWorld): string {
  return path.join(featureRun(world).runDirectory, 'scenarios.json')
}

Given(literal('テスト環境に接続するシナリオの前の結果が、変更前の Rule の文で記録されている'), function (this: CiWorld) {
  addScenario(this, 'pecot-workflow', OUTSIDE_TARGET, { feature: 'pr_check', rule: OLD_RULE, name: OUTSIDE })
})

Given(literal('マージされた PR が、そのシナリオの Rule の文だけを変更している'), function (this: CiWorld) {
  writeFile(scenarioRules(this), JSON.stringify({ [`plugins/pecot-workflow/features/pr_check.feature#${OUTSIDE}`]: NEW_RULE }))
})

When(literal('GitHub が、開発版のテストレポートを作成する'), function (this: CiWorld) {
  const state = featureRun(this)
  const over = this.subdirectory('no-overlay')
  const results = resultsOf(this, 'pecot-workflow', OUTSIDE_TARGET)
  const run = runCommand(state, 'python3 "$OVERLAY" "$BASE" "$OVER" "$RULES" && python3 "$FIXTURE/generate-local.py" --output "$REPORT"', REPO_ROOT, { OVERLAY, BASE: results, OVER: over, RULES: scenarioRules(this) })
  state.output = run.output
  state.exitCode = run.exitCode
})

Then(literal('そのシナリオの前の結果が、変更後の Rule の下に表示される'), function (this: CiWorld) {
  expectNode(this, ['pecot-workflow', 'features', 'pr_check', NEW_RULE], { tests: [OUTSIDE] })
})

Then(literal('変更前の Rule の文が、一覧に表示されない'), function (this: CiWorld) {
  const names = groupNames(this)
  if (names.includes(OLD_RULE)) throw new Error(`一覧に、変更前の Rule の文があります: ${names.join(', ')}`)
})

Given(literal('pecot-workflow のテストの結果が 1 件ある'), function (this: CiWorld) {
  addVitest(this, 'pecot-workflow', 'test-mcp', { file: 'cli/tests/a.test.ts', name: 'pecot-workflow のテスト' })
})

Given(literal('ci に、pecot-workflow のテストより後に実行したテストの結果が 1 件ある'), function (this: CiWorld) {
  addVitest(this, 'ci', 'test-lib', { file: 'tests/b.test.ts', name: 'ci のテスト' })
})

// 一覧の並び順は画面が決めるので、tree.json でなく、Chromium で開いた画面の並びを読む
async function displayedProjects(world: CiWorld): Promise<string[]> {
  const run = featureRun(world)
  treeOf(run)
  const chromiumBrowser = await chromium.launch()
  try {
    const tab = await chromiumBrowser.newPage()
    // レポートはデータを fetch で読むので、file: では開けない。架空のホストへの要求に、レポートのファイルを返す
    await tab.route('**/*', async (route) => {
      const { hostname, pathname } = new URL(route.request().url())
      const file = path.join(run.report, pathname)
      // 画面は、作成されない widgets/metrics.json も要求する
      await route.fulfill(hostname === 'report.test' && existsSync(file) ? { path: file } : { status: 404 })
    })
    await tab.goto('http://report.test/index.html')
    const titles = tab.getByTestId('tree-section-title')
    await titles.first().waitFor()
    world.attach(await tab.screenshot({ fullPage: true, animations: 'disabled' }), 'image/png')
    return await titles.allTextContents()
  }
  finally {
    await chromiumBrowser.close()
  }
}

Then(literal('一覧で、ci が pecot-workflow より上に表示される'), async function (this: CiWorld) {
  const projects = await displayedProjects(this)
  if (projects.join(',') !== 'ci,pecot-workflow') throw new Error(`一覧の最上位の並びが、ci、pecot-workflow の順ではありません: ${projects.join(', ')}`)
})

Given(literal('pecot-workflow の分類 mcp に、振る舞いの項目の ID があるテストの結果が 1 件ある'), function (this: CiWorld) {
  addBehaviorTest(this)
})

Given(literal('pecot-workflow の分類 mcp に、ID の無いテストの結果が 1 件ある'), function (this: CiWorld) {
  addVitest(this, 'pecot-workflow', 'test-mcp', { file: 'cli/tests/a.test.ts', name: 'ID の無いテスト' })
})

Given(literal('ja-writing に、テストの結果が 1 件ある'), function (this: CiWorld) {
  addVitest(this, 'ja-writing', 'test-lib', { file: 'tests/rule.test.ts', name: '規則のテスト' })
})

function expectSeverities(world: CiWorld, expected: readonly string[]): void {
  const actual = severities(world)
  if (actual.join(',') !== expected.join(',')) throw new Error(`重大度が ${expected.join(', ')} ではありません: ${actual.join(', ')}`)
}

Then(literal('3 件の結果の重大度が、すべて normal になる'), function (this: CiWorld) {
  expectSeverities(this, ['normal', 'normal', 'normal'])
})

Then(literal('テストの結果の重大度が、minor になる'), function (this: CiWorld) {
  expectSeverities(this, ['minor'])
})

const TRUNCATED = { file: 'cli/tests/a.test.ts', name: 'step の名前が切り詰められたテスト' }
const COMPLETE = { file: 'cli/tests/b.test.ts', name: 'ほかのテスト' }

Given(literal('テストの結果が 2 件ある'), function (this: CiWorld) {
  for (const test of [TRUNCATED, COMPLETE]) addVitest(this, 'pecot-workflow', 'test-mcp', test)
})

// allure-vitest は、expect の値を slice で切り詰めて step の名前にする。JSON.stringify は、絵文字の前半だけの文字を \ud83d と書く
Given(literal('1 件のテストの step の名前が、「😀」の途中で切り詰められている'), function (this: CiWorld) {
  const directory = resultsOf(this, 'pecot-workflow', 'test-mcp')
  const files = readdirSync(directory).map(name => path.join(directory, name))
  const file = files.find(candidate => readFileSync(candidate, 'utf8').includes(TRUNCATED.name))
  if (file === undefined) throw new Error(`「${TRUNCATED.name}」の結果がありません: ${files.join(', ')}`)
  const steps = [{ name: `expect("${'😀'.slice(0, 1)}... <truncated>")`, status: 'passed', stage: 'finished', start: FIRST_START, stop: FIRST_START }]
  const result = json(file)
  if (typeof result !== 'object') throw new TypeError(`結果の形が違います: ${file}`)
  writeFile(file, JSON.stringify({ ...result, steps }))
})

Then(literal('2 件のテストの結果が、どちらも表示される'), function (this: CiWorld) {
  const shown = Object.values(treeOf(featureRun(this)).leavesById).map(leaf => leaf.name).toSorted((left, right) => left.localeCompare(right))
  const expected = [TRUNCATED.name, COMPLETE.name].toSorted((left, right) => left.localeCompare(right))
  if (shown.join(',') !== expected.join(',')) throw new Error(`一覧のテストが ${expected.join(', ')} ではありません: ${shown.join(', ')}`)
})
