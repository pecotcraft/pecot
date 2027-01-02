/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリ */
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'
import { chromium } from 'playwright'

import { featureRun, REPO_ROOT } from '../../../scenario-runs/features/steps/feature-run.ts'
import type { FeatureRun } from '../../../scenario-runs/features/steps/feature-run.ts'
import { literal, writeFile } from './world.ts'
import type { CiWorld } from './world.ts'

const TEST_REPORT = path.join(REPO_ROOT, 'tools/ci/src/test_report')
const CUCUMBER = 'cucumberjs'
const BEHAVIOR_ID = 'PW-PR-WAIT-01'
const ISSUE_CHECK = 'PW-MCP-ISSUE_CHECK'
const PR_CHECK = 'PW-MCP-PR_CHECK'
const RELEASE = 'CI-WORKFLOW-RELEASE'
const LINT_TEXT = 'TEXT_RULES-LIBRARY-LINT_TEXT'
const SANDBOX_CHECK = 'DEV_SKILLS-SKILL-SANDBOX_CHECK'
const COMMON = '共通'
const BY_FEATURE = '機能別'
const MCP = 'コネクタ'
const CUSTOMER_TESTS = 'カスタマーテスト'
const PROGRAMMER_TESTS = 'プログラマーテスト'
const COMPONENT = 'コンポーネントテスト'
const COMPONENT_INTEGRATION = 'コンポーネント統合テスト'
const TEST_FILE = 'cli/tests/a.test.ts'
const HEADING = 'checkIssue'
const RULE = '例の Rule'
const FIRST_START = 1_700_000_000_000

const PROJECT_DIRECTORIES: ReadonlyMap<string, string> = new Map([
  ['ci', 'tools/ci'],
  ['ja-writing', 'tools/ja-writing'],
  ['text-rules', 'libs/text-rules'],
  ['workflow-core', 'libs/workflow-core'],
])

interface Label {
  readonly name: string
  readonly value: string
}

interface Step {
  readonly name: string
  readonly status: string
}

interface Result {
  readonly name: string
  readonly fullName: string
  readonly labels: readonly Label[]
  readonly titlePath?: readonly string[]
  readonly steps?: readonly Step[]
  readonly uuid?: string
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

// 同じ uuid の結果があれば、置き換える
function addResult(world: CiWorld, project: string, target: string, result: Result): void {
  const suite = suitesOf(world)
  suite.add(`${project}:${target}`)
  const directory = resultsOf(world, project, target)
  const start = FIRST_START + (existsSync(directory) ? readdirSync(directory).length : 0) + suite.size * 1000
  const { uuid = randomUUID() } = result
  writeFile(path.join(directory, `${uuid}-result.json`), JSON.stringify({ status: 'passed', stage: 'finished', start, stop: start + 10, ...result, uuid }))
  writeRepository(world)
}

function suiteLabels(framework: string, project: string, target: string): Label[] {
  return [
    { name: 'framework', value: framework },
    { name: 'project', value: project },
    { name: 'lane', value: target },
  ]
}

type Level = 'component' | 'component-integration' | 'system' | 'system-integration'

// allure-cucumberjs・layer-label.ts・allure-reporter.mjs が残す結果。id はシナリオの識別子。story の Rule の文は、前のコミットの結果にある
function addScenario(world: CiWorld, project: string, target: string, scenario: { readonly id: string, readonly name: string, readonly level?: Level }): void {
  const { id, name, level = 'system' } = scenario
  const requirement = id.replace(/-\d+$/u, '')
  const feature = requirement.replace(/-\d+$/u, '')
  addResult(world, project, target, {
    name,
    fullName: `@pecot/${project}-plugin:features/${feature.toLowerCase()}.feature#${name}`,
    labels: [
      { name: 'framework', value: CUCUMBER },
      { name: 'feature', value: '機能の名前' },
      { name: 'story', value: RULE },
      { name: 'layer', value: level },
      ...[requirement, id, feature].map(tag => ({ name: 'tag', value: `@${tag}` })),
    ],
  })
}

interface DeveloperTest {
  readonly feature: string
  readonly name: string
  readonly file?: string
  readonly heading?: string
  readonly level?: Level
  readonly labels?: readonly Label[]
  readonly status?: string
  readonly steps?: readonly Step[]
  readonly uuid?: string
}

// allure-vitest が残す結果。feature は、テストのファイルが指定した機能の識別子
function addVitest(world: CiWorld, project: string, target: string, test: DeveloperTest): void {
  const { feature, name, file = TEST_FILE, heading, level = 'component', labels = [], ...rest } = test
  addResult(world, project, target, {
    name,
    fullName: `@pecot/${project}:${file}#${heading === undefined ? '' : `${heading} `}${name}`,
    labels: [
      ...suiteLabels('vitest', project, target),
      { name: 'parentSuite', value: file },
      ...(heading === undefined ? [] : [{ name: 'suite', value: heading }]),
      { name: 'feature', value: feature },
      { name: 'layer', value: level },
      ...labels,
    ],
    ...rest,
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

function byName(left: string, right: string): number {
  return left.localeCompare(right)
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
    groups: groupsOf(tree, node).map(group => group.name).toSorted(byName),
    tests: (node.leaves ?? []).map(id => leaves.get(id)?.name ?? '').toSorted(byName),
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

Given(/^(pecot-[a-z]+|text-rules) の `([A-Z_-]+)` に、シナリオの結果が 1 件ある$/u, function (this: CiWorld, project: string, feature: string) {
  addScenario(this, project, 'test-features', { id: `${feature}-001-001`, name: `${project} のシナリオ` })
})

Given(/^(pecot-[a-z]+|workflow-core) に、機能 `([A-Z_-]+)` を指定したテストの結果が 1 件ある$/u, function (this: CiWorld, project: string, feature: string) {
  // 同じ project の 2 件の結果が、同じテストの再実行と判定されないように、見出しを機能ごとに変える
  addVitest(this, project, 'test-mcp', { feature, heading: `${HEADING} ${feature}`, name: `${project} のテスト` })
})

Then(literal('シナリオの結果が、pecot-coordinator の「機能別」の「スキル」にある `PC-SKILL-START` の下に表示される'), function (this: CiWorld) {
  expectNode(this, ['pecot-coordinator', BY_FEATURE, 'スキル', 'PC-SKILL-START', CUSTOMER_TESTS, 'PC-SKILL-START-001', 'PC-SKILL-START-001-001'], { tests: ['pecot-coordinator のシナリオ'] })
})

Then(literal('テストの結果が、pecot-coordinator の「機能別」の「スキル」にある `PC-SKILL-COMMON` の下に表示される'), function (this: CiWorld) {
  expectNode(this, ['pecot-coordinator', BY_FEATURE, 'スキル', 'PC-SKILL-COMMON', PROGRAMMER_TESTS, COMPONENT], { tests: ['pecot-coordinator のテスト'] })
})

Then(literal('pecot-workflow の「共通」の `PW-ALL-RELIABILITY` に、pecot-workflow の結果だけが表示される'), function (this: CiWorld) {
  expectNode(this, ['pecot-workflow', COMMON, 'PW-ALL-RELIABILITY'], { groups: [PROGRAMMER_TESTS] })
  expectNode(this, ['pecot-workflow', COMMON, 'PW-ALL-RELIABILITY', PROGRAMMER_TESTS, COMPONENT], { tests: ['pecot-workflow のテスト'] })
})

Then(literal('pecot-visual の「共通」の `PV-ALL-RELIABILITY` に、pecot-visual の結果だけが表示される'), function (this: CiWorld) {
  expectNode(this, ['pecot-visual', COMMON, 'PV-ALL-RELIABILITY'], { groups: [CUSTOMER_TESTS] })
  expectNode(this, ['pecot-visual', COMMON, 'PV-ALL-RELIABILITY', CUSTOMER_TESTS, 'PV-ALL-RELIABILITY-001', 'PV-ALL-RELIABILITY-001-001'], { tests: ['pecot-visual のシナリオ'] })
})

Then(literal('「共通」の下に、`PW-ALL-RELIABILITY` だけが表示される'), function (this: CiWorld) {
  expectNode(this, ['pecot-workflow', COMMON], { groups: ['PW-ALL-RELIABILITY'] })
})

Then(literal('「機能別」の下に、「コネクタ」だけが表示される'), function (this: CiWorld) {
  expectNode(this, ['pecot-workflow', BY_FEATURE], { groups: [MCP] })
})

Given(/^機能 `pr_check` に、テスト環境に接続(する|しない)シナリオの結果が 1 件ある$/u, function (this: CiWorld, connected: string) {
  const isConnected = connected === 'する'
  addScenario(this, 'pecot-workflow', isConnected ? 'test-features-github' : 'test-features', { id: `${PR_CHECK}-001-00${isConnected ? '2' : '1'}`, name: `接続${connected}シナリオ` })
})

Then(literal('2 件の結果が、pecot-workflow の「機能別」の「コネクタ」にある 1 つの `PW-MCP-PR_CHECK` の下に表示される'), function (this: CiWorld) {
  expectNode(this, ['pecot-workflow', BY_FEATURE, MCP], { groups: [PR_CHECK] })
  expectNode(this, ['pecot-workflow', BY_FEATURE, MCP, PR_CHECK, CUSTOMER_TESTS, `${PR_CHECK}-001`, `${PR_CHECK}-001-001`], { tests: ['接続しないシナリオ'] })
  expectNode(this, ['pecot-workflow', BY_FEATURE, MCP, PR_CHECK, CUSTOMER_TESTS, `${PR_CHECK}-001`, `${PR_CHECK}-001-002`], { tests: ['接続するシナリオ'] })
})

Given(literal('pecot-workflow の `issue_check` に、シナリオの結果が 1 件ある'), function (this: CiWorld) {
  addScenario(this, 'pecot-workflow', 'test-features', { id: `${ISSUE_CHECK}-002-001`, name: 'pecot-workflow のシナリオ' })
})

Then(literal('pecot-workflow の「機能別」の「コネクタ」の下に、`PW-MCP-ISSUE_CHECK` が 1 つだけ表示される'), function (this: CiWorld) {
  expectNode(this, ['pecot-workflow', BY_FEATURE, MCP], { groups: [ISSUE_CHECK] })
})

Then(literal('2 件の結果が、どちらもその下に表示される'), function (this: CiWorld) {
  expectNode(this, ['pecot-workflow', BY_FEATURE, MCP, ISSUE_CHECK, CUSTOMER_TESTS, `${ISSUE_CHECK}-002`, `${ISSUE_CHECK}-002-001`], { tests: ['pecot-workflow のシナリオ'] })
  expectNode(this, ['pecot-workflow', BY_FEATURE, MCP, ISSUE_CHECK, PROGRAMMER_TESTS, COMPONENT], { tests: ['workflow-core のテスト'] })
})

Then(literal('一覧の最上位に、workflow-core が表示されない'), function (this: CiWorld) {
  expectNode(this, [], { groups: ['pecot-workflow'] })
})

Then(literal('テストのファイルのパスと関数の名前が、一覧に表示されない'), function (this: CiWorld) {
  const names = groupNames(this)
  if (names.some(name => name.includes(TEST_FILE) || name.includes(HEADING))) throw new Error(`一覧に、ファイルのパスか関数の名前があります: ${names.join(', ')}`)
})

Then(literal('テストの結果が、ci の「機能別」の「ワークフロー」にある `CI-WORKFLOW-RELEASE` の下に表示される'), function (this: CiWorld) {
  expectNode(this, ['ci', BY_FEATURE, 'ワークフロー', RELEASE, PROGRAMMER_TESTS, COMPONENT], { tests: ['pecot-tools のテスト'] })
})

Then(literal('pecot-tools の下に、そのテストの結果が表示されない'), function (this: CiWorld) {
  expectNode(this, [], { groups: ['ci'] })
})

Then(literal('シナリオの結果が、text-rules の「機能別」の「ライブラリ」にある `TEXT_RULES-LIBRARY-LINT_TEXT` の下に表示される'), function (this: CiWorld) {
  expectNode(this, ['text-rules', BY_FEATURE, 'ライブラリ', LINT_TEXT, CUSTOMER_TESTS, `${LINT_TEXT}-001`, `${LINT_TEXT}-001-001`], { tests: ['text-rules のシナリオ'] })
})

Then(literal('pecot-visual の下に、そのシナリオの結果が表示されない'), function (this: CiWorld) {
  expectNode(this, [], { groups: ['text-rules'] })
})

Then(literal('開発スキルの下に、「機能別」だけが表示される'), function (this: CiWorld) {
  expectNode(this, ['開発スキル'], { groups: [BY_FEATURE] })
})

Then(literal('テストの結果が、開発スキルの「機能別」の「スキル」にある `DEV_SKILLS-SKILL-SANDBOX_CHECK` の下に表示される'), function (this: CiWorld) {
  expectNode(this, ['開発スキル', BY_FEATURE, 'スキル', SANDBOX_CHECK, PROGRAMMER_TESTS, COMPONENT], { tests: ['pecot-workflow のテスト'] })
})

const FAILED_PROJECTS: readonly string[] = ['pecot-workflow', 'workflow-core']

Given(literal('pecot-workflow と workflow-core に、pecot-workflow の機能を指定した、重大度が同じテストの失敗の結果が 1 件ずつある'), function (this: CiWorld) {
  for (const project of FAILED_PROJECTS) addVitest(this, project, 'test-mcp', { feature: ISSUE_CHECK, name: `${project} の失敗`, status: 'failed' })
})

interface Category {
  readonly name: string
  readonly childrenIds?: readonly string[]
}

interface Categories {
  readonly roots: readonly string[]
  readonly nodes: Readonly<Record<string, Category>>
}

// 失敗の分類「製品の不具合」の、直下の項目ごとの結果の名前
function productErrors(world: CiWorld): Record<string, string[]> {
  const run = featureRun(world)
  treeOf(run)
  // eslint-disable-next-line no-restricted-syntax -- Allure が書く categories.json の形を仮定する
  const { roots, nodes: byId } = json(path.join(run.report, 'widgets', 'categories.json')) as Categories
  const nodes = new Map(Object.entries(byId))
  const childrenOf = (id: string): readonly string[] => nodes.get(id)?.childrenIds ?? []
  const nameOf = (id: string): string => nodes.get(id)?.name ?? ''
  const leavesOf = (id: string): string[] => childrenOf(id).length === 0 ? [nameOf(id)] : childrenOf(id).flatMap(child => leavesOf(child))
  const root = roots.find(id => nameOf(id) === '製品の不具合') ?? ''
  return Object.fromEntries(childrenOf(root).map(id => [nameOf(id), leavesOf(id).toSorted(byName)]))
}

Then(literal('失敗の分類の「製品の不具合」に、pecot-workflow が 1 つだけ表示される'), function (this: CiWorld) {
  const names = Object.keys(productErrors(this))
  if (names.join(',') !== 'epic: pecot-workflow') throw new Error(`「製品の不具合」の項目が pecot-workflow の 1 つではありません: ${names.join(', ')}`)
})

Then(literal('2 件の結果が、その下に表示される'), function (this: CiWorld) {
  const found = Object.values(productErrors(this)).flat()
  const expected = FAILED_PROJECTS.map(project => `${project} の失敗`).toSorted(byName)
  if (found.join(',') !== expected.join(',')) throw new Error(`「製品の不具合」の結果が違います: ${found.join(', ')}`)
})

// 一覧の並び順は画面が決めるので、tree.json でなく、Chromium で開いた画面の並びを読む。opened の項目を、上から順に開く
async function displayedTitles(world: CiWorld, opened: readonly string[] = []): Promise<string[]> {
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
    for (const name of opened) await titles.getByText(name, { exact: true }).click()
    world.attach(await tab.screenshot({ fullPage: true, animations: 'disabled' }), 'image/png')
    return await titles.allTextContents()
  }
  finally {
    await chromiumBrowser.close()
  }
}

const REQUIREMENT = `${ISSUE_CHECK}-002`
const NUMBERS: readonly string[] = ['001', '002', '003']

// 実行した順と識別子の順が異なる結果にする
Given(literal('`PW-MCP-ISSUE_CHECK-002` の 3 件のシナリオに、結果が 1 件ずつある'), function (this: CiWorld) {
  for (const number of NUMBERS.toReversed()) addScenario(this, 'pecot-workflow', 'test-features', { id: `${REQUIREMENT}-${number}`, name: `${number} のシナリオ` })
})

Then(literal('`PW-MCP-ISSUE_CHECK` の「カスタマーテスト」の下に、`PW-MCP-ISSUE_CHECK-002` が 1 つだけ表示される'), function (this: CiWorld) {
  expectNode(this, ['pecot-workflow', BY_FEATURE, MCP, ISSUE_CHECK, CUSTOMER_TESTS], { groups: [REQUIREMENT] })
})

Then(literal('その下に、3 件のシナリオの識別子が、識別子の順に表示される'), async function (this: CiWorld) {
  const opened = ['pecot-workflow', BY_FEATURE, MCP, ISSUE_CHECK, CUSTOMER_TESTS, REQUIREMENT]
  const titles = await displayedTitles(this, opened)
  const order = titles.slice(titles.indexOf(REQUIREMENT) + 1)
  const expected = NUMBERS.map(number => `${REQUIREMENT}-${number}`)
  if (order.join(',') !== expected.join(',')) throw new Error(`シナリオの識別子の並びが違います: ${order.join(', ')}`)
})

Then(literal('それぞれの識別子の下に、そのシナリオの結果だけが表示される'), function (this: CiWorld) {
  for (const number of NUMBERS) expectNode(this, ['pecot-workflow', BY_FEATURE, MCP, ISSUE_CHECK, CUSTOMER_TESTS, REQUIREMENT, `${REQUIREMENT}-${number}`], { tests: [`${number} のシナリオ`] })
})

Then(literal('要件の行に、Rule の文が表示されない'), function (this: CiWorld) {
  const names = groupNames(this)
  if (names.some(name => name.includes(RULE))) throw new Error(`一覧に、Rule の文があります: ${names.join(', ')}`)
})

Given(literal('1 つの要件に、コンポーネントテストのシナリオの結果が 1 件ある'), function (this: CiWorld) {
  addScenario(this, 'pecot-workflow', 'test-features', { id: `${REQUIREMENT}-001`, name: COMPONENT, level: 'component' })
})

Given(literal('同じ要件に、システム統合テストのシナリオの結果が 1 件ある'), function (this: CiWorld) {
  addScenario(this, 'pecot-workflow', 'test-features-github', { id: `${REQUIREMENT}-002`, name: 'システム統合テスト', level: 'system-integration' })
})

Then(literal('2 件の結果が、「カスタマーテスト」の 1 つの要件の下に表示される'), function (this: CiWorld) {
  expectNode(this, ['pecot-workflow', BY_FEATURE, MCP, ISSUE_CHECK, CUSTOMER_TESTS], { groups: [REQUIREMENT] })
  expectNode(this, ['pecot-workflow', BY_FEATURE, MCP, ISSUE_CHECK, CUSTOMER_TESTS, REQUIREMENT, `${REQUIREMENT}-001`], { tests: [COMPONENT] })
  expectNode(this, ['pecot-workflow', BY_FEATURE, MCP, ISSUE_CHECK, CUSTOMER_TESTS, REQUIREMENT, `${REQUIREMENT}-002`], { tests: ['システム統合テスト'] })
})

Then(literal('「プログラマーテスト」の下に、2 件の結果が表示されない'), function (this: CiWorld) {
  expectNode(this, ['pecot-workflow', BY_FEATURE, MCP, ISSUE_CHECK], { groups: [CUSTOMER_TESTS] })
})

Given(literal('機能 `PW-MCP-ISSUE_CHECK` を指定した、コンポーネントテストの結果が 1 件ある'), function (this: CiWorld) {
  addVitest(this, 'pecot-workflow', 'test-mcp', { feature: ISSUE_CHECK, name: '部品のテスト', level: 'component' })
})

Given(literal('同じ機能を指定した、コンポーネント統合テストの結果が 1 件ある'), function (this: CiWorld) {
  addVitest(this, 'pecot-workflow', 'test-mcp', { feature: ISSUE_CHECK, name: '部品の間のテスト', level: 'component-integration' })
})

Then(literal('`PW-MCP-ISSUE_CHECK` の「プログラマーテスト」の下に、「コンポーネントテスト」と「コンポーネント統合テスト」が表示される'), function (this: CiWorld) {
  expectNode(this, ['pecot-workflow', BY_FEATURE, MCP, ISSUE_CHECK, PROGRAMMER_TESTS], { groups: [COMPONENT, COMPONENT_INTEGRATION] })
})

Then(literal('それぞれの下に、そのテストレベルの結果だけが表示される'), function (this: CiWorld) {
  expectNode(this, ['pecot-workflow', BY_FEATURE, MCP, ISSUE_CHECK, PROGRAMMER_TESTS, COMPONENT], { tests: ['部品のテスト'] })
  expectNode(this, ['pecot-workflow', BY_FEATURE, MCP, ISSUE_CHECK, PROGRAMMER_TESTS, COMPONENT_INTEGRATION], { tests: ['部品の間のテスト'] })
})

Given(literal('pecot-workflow のテストの結果が 1 件ある'), function (this: CiWorld) {
  addVitest(this, 'pecot-workflow', 'test-mcp', { feature: ISSUE_CHECK, name: 'pecot-workflow のテスト' })
})

Given(literal('ci に、pecot-workflow のテストより後に実行したテストの結果が 1 件ある'), function (this: CiWorld) {
  addVitest(this, 'ci', 'test-lib', { feature: RELEASE, name: 'ci のテスト' })
})

Then(literal('一覧で、ci が pecot-workflow より上に表示される'), async function (this: CiWorld) {
  const projects = await displayedTitles(this)
  if (projects.join(',') !== 'ci,pecot-workflow') throw new Error(`一覧の最上位の並びが、ci、pecot-workflow の順ではありません: ${projects.join(', ')}`)
})

// テストの実行中に、項目の名前・ID・重大度をラベルに記録していた、前のコミットの結果
Given(literal('pecot-workflow の分類 mcp に、振る舞いの項目の ID があるテストの結果が 1 件ある'), function (this: CiWorld) {
  const labels = [
    { name: 'epic', value: 'pecot-workflow' },
    { name: 'tag', value: BEHAVIOR_ID },
    { name: 'severity', value: 'critical' },
  ]
  addVitest(this, 'pecot-workflow', 'test-mcp', { feature: 'PW-MCP-PR_WAIT', name: '振る舞いの項目のテスト', labels })
})

Given(literal('pecot-workflow の分類 mcp に、ID の無いテストの結果が 1 件ある'), function (this: CiWorld) {
  addVitest(this, 'pecot-workflow', 'test-mcp', { feature: 'PW-MCP-PR_WAIT', name: 'ID の無いテスト' })
})

Given(literal('ja-writing に、テストの結果が 1 件ある'), function (this: CiWorld) {
  addVitest(this, 'ja-writing', 'test-lib', { feature: 'JA_WRITING-COMMAND-LINT', name: '規則のテスト' })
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

const TRUNCATED = { feature: ISSUE_CHECK, name: 'step の名前が切り詰められたテスト', uuid: randomUUID() }
const COMPLETE = { feature: ISSUE_CHECK, name: 'ほかのテスト' }

Given(literal('テストの結果が 2 件ある'), function (this: CiWorld) {
  for (const test of [TRUNCATED, COMPLETE]) addVitest(this, 'pecot-workflow', 'test-mcp', test)
})

// allure-vitest は、expect の値を slice で切り詰めて step の名前にする。JSON.stringify は、絵文字の前半だけの文字を \ud83d と書く
Given(literal('1 件のテストの step の名前が、「😀」の途中で切り詰められている'), function (this: CiWorld) {
  const steps = [{ name: `expect("${'😀'.slice(0, 1)}... <truncated>")`, status: 'passed' }]
  addVitest(this, 'pecot-workflow', 'test-mcp', { ...TRUNCATED, steps })
})

Then(literal('2 件のテストの結果が、どちらも表示される'), function (this: CiWorld) {
  const shown = Object.values(treeOf(featureRun(this)).leavesById).map(leaf => leaf.name).toSorted((left, right) => left.localeCompare(right))
  const expected = [TRUNCATED.name, COMPLETE.name].toSorted((left, right) => left.localeCompare(right))
  if (shown.join(',') !== expected.join(',')) throw new Error(`一覧のテストが ${expected.join(', ')} ではありません: ${shown.join(', ')}`)
})
