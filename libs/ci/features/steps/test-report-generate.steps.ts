/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリ */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { ScenarioRecord } from '../../../scenario-runs/src/domain/record.ts'
import { writeScenarioRecord } from '../../../scenario-runs/src/infra/files.ts'
import { featureRun, REPO_ROOT, runCommand } from '../../../scenario-runs/features/steps/feature-run.ts'
import type { FeatureRun } from '../../../scenario-runs/features/steps/feature-run.ts'
import type { CiWorld } from './world.ts'

const GENERATE = path.join(REPO_ROOT, 'libs/ci/src/test_report/generate.py')
const PROJECT = 'pecot-workflow'
const RECORDED_FEATURE = 'plugins/pecot-workflow/features/sample.feature'
const RECORDED_SCENARIO = '記録のあるシナリオ'
const RECORDED_SCENARIO_ID = '@scenario-sample-001'
const COMMIT = 'c'.repeat(40)
const EXECUTED_AT = '2026-12-10T03:04:05.000Z'

function writeFeature(world: FeatureRun, relative: string, lines: readonly string[]): string {
  const file = path.join(world.fixture, relative)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${lines.join('\n')}\n`)
  return file
}

// テストレポートを作る。generate.py の main() を、一時のリポの root と report-lanes.json で呼ぶ。結果のディレクトリは world.results
function writeGenerateWrapper(world: FeatureRun): void {
  mkdirSync(world.fixture, { recursive: true })
  writeFileSync(path.join(world.fixture, 'report-lanes.json'), `${JSON.stringify([{ project: 'sample', target: 'test', results: 'allure-results' }])}\n`)
  writeFileSync(path.join(world.fixture, 'generate-local.py'), [
    'import runpy, sys',
    'from pathlib import Path',
    '',
    'here = Path(__file__).resolve().parent',
    `main = runpy.run_path(${JSON.stringify(GENERATE)})["main"]`,
    'sys.exit(main(["generate.py", "--local", *sys.argv[1:]], root=here.parent, lanes_path=here / "report-lanes.json"))',
    '',
  ].join('\n'))
}

function allureResult(index: number, tag: string): Record<string, unknown> {
  const uuid = `00000000-0000-4000-8000-00000000000${String(index)}`
  return {
    uuid,
    historyId: uuid,
    testCaseId: uuid,
    name: `${tag} のテスト ${String(index)}`,
    fullName: `sample/tests/sample.test.ts#${tag} ${String(index)}`,
    status: 'passed',
    stage: 'finished',
    start: 1_700_000_000_000,
    stop: 1_700_000_000_010,
    labels: [{ name: 'epic', value: 'sample' }, { name: 'tag', value: tag }],
  }
}

function writeResults(world: FeatureRun, tags: readonly string[]): void {
  mkdirSync(world.results, { recursive: true })
  const written = readdirSync(world.results).length
  for (const [index, tag] of tags.entries()) {
    const content = allureResult(written + index, tag)
    writeFileSync(path.join(world.results, `${String(content['uuid'])}-result.json`), JSON.stringify(content))
  }
}

Given('要件 `req-a-001` のテストの結果が、2 件ある', function (this: CiWorld) {
  const state = featureRun(this)
  writeGenerateWrapper(state)
  writeResults(state, ['@req-a-001', '@req-a-001'])
})

Given('要件の識別子ではないタグのテストの結果が、1 件ある', function (this: CiWorld) {
  writeResults(featureRun(this), ['@requirement'])
})

Given('要件 `req-a-002` のテストの結果が無い', function (this: CiWorld) {
  const { results } = featureRun(this)
  const contents = readdirSync(results).map(file => readFileSync(path.join(results, file), 'utf8'))
  if (contents.some(content => content.includes('req-a-002'))) throw new Error('req-a-002 の結果があります')
})

Given('要件 `req-sample-001` の @eval のシナリオに、実行の記録がある', function (this: CiWorld) {
  const state = featureRun(this)
  writeGenerateWrapper(state)
  // 実行の記録を Allure の結果にするのは @eval の Scenario だけ
  writeFeature(state, RECORDED_FEATURE, [
    '@system @eval',
    'Feature: 試しの機能',
    '',
    '  @req-sample-001',
    '  Rule: 記録のある Rule',
    '',
    `    ${RECORDED_SCENARIO_ID}`,
    `    Scenario: ${RECORDED_SCENARIO}`,
    '      Given 前提がある',
    '      When 利用者が次のコマンドを実行する',
    '        """',
    '        echo ok',
    '        """',
    '      Then 結果が出る',
  ])
  // eslint-disable-next-line unicorn/no-null -- 記録の JSON の null（data-model）
  const record: ScenarioRecord = { kind: 'eval', result: 'passed', commit: COMMIT, executed_at: EXECUTED_AT, read_files: { known: true, files: [] }, eval: { runs: 3, pass_rate: 1, threshold: 1, previous_pass_rate: null } }
  // scenario-runs は git のリポの中で動く
  execFileSync('git', ['init', '--quiet'], { cwd: state.fixture })
  writeScenarioRecord(state.fixture, RECORDED_FEATURE, RECORDED_SCENARIO_ID, record)
})

function execute(world: CiWorld, command: string): void {
  const state = featureRun(world)
  const run = runCommand(state, command)
  state.output = run.output
  state.exitCode = run.exitCode
  world.attach(state.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
}

const GENERATE_REPORT = 'python3 "$FIXTURE/generate-local.py" --output "$REPORT"'
const IMPORT_RECORDS = `(cd "$FIXTURE" && node "$OLDPWD/libs/scenario-runs/bin/scenario-runs.mjs" allure --project ${PROJECT} --out "$RESULTS")`

When('開発者が、テストレポートを作成する', function (this: CiWorld) {
  execute(this, GENERATE_REPORT)
})

When('開発者が、@eval のシナリオの記録を含むテストレポートを作成する', function (this: CiWorld) {
  execute(this, `${IMPORT_RECORDS} &&\n${GENERATE_REPORT}`)
})

function requirements(world: FeatureRun): unknown {
  const file = path.join(world.report, 'requirements.json')
  if (!readdirSync(world.report).includes('requirements.json')) throw new Error(`${file} がありません。出力:\n${world.output}`)
  // eslint-disable-next-line no-restricted-syntax -- generate.py が書く requirements.json の形を読む
  return JSON.parse(readFileSync(file, 'utf8')) as unknown
}

function expectEqual(actual: unknown, expected: unknown, what: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what}が違います: ${JSON.stringify(actual)}（期待: ${JSON.stringify(expected)}）`)
}

// requirements.json の、要件ごとの件数
function requirementCounts(world: FeatureRun): ReadonlyMap<string, unknown> {
  const parsed = requirements(world)
  if (typeof parsed !== 'object' || parsed === null) throw new TypeError(`requirements.json がオブジェクトではありません: ${JSON.stringify(parsed)}`)
  return new Map(Object.entries(parsed))
}

Then('`requirements.json` の `{word}` の件数が、{int} 件になる', function (this: CiWorld, requirement: string, count: number) {
  expectEqual(requirementCounts(featureRun(this)).get(requirement), count, `${requirement} の件数`)
})

Then('`requirements.json` に、ほかの要件の件数が無い', function (this: CiWorld) {
  const others = requirementCounts(featureRun(this)).keys().filter(requirement => requirement !== 'req-a-001').toArray()
  expectEqual(others, [], 'ほかの要件')
})

Then('実行の記録の結果が、要件 `req-sample-001` の結果として記録される', function (this: CiWorld) {
  const state = featureRun(this)
  const names = readdirSync(state.results).filter(name => name.endsWith('-result.json'))
  // eslint-disable-next-line no-restricted-syntax -- scenario-runs allure が書いた Allure の結果の JSON を読む
  const results = names.map(name => JSON.parse(readFileSync(path.join(state.results, name), 'utf8')) as { name: string, labels: { name: string, value: string }[] })
  const found = results.find(entry => entry.name === RECORDED_SCENARIO)
  if (found === undefined) throw new Error(`${RECORDED_SCENARIO} の Allure の結果がありません（${PROJECT}）:\n${state.output}`)
  expectEqual(found.labels.filter(entry => entry.name === 'tag').map(entry => entry.value).includes('@req-sample-001'), true, 'tag のラベルに @req-sample-001 を含むか ')
})

const LEVELS: readonly string[] = ['component', 'component-integration', 'system', 'system-integration']

const TEST_FILE = 'tests/a.bats'

function writeProject(world: FeatureRun, table: string): void {
  const project = path.join(world.fixture, 'alpha')
  mkdirSync(path.join(project, path.dirname(TEST_FILE)), { recursive: true })
  writeFileSync(path.join(project, 'project.json'), '{ "name": "alpha" }\n')
  writeFileSync(path.join(project, 'test-levels.txt'), table)
  writeFileSync(path.join(project, TEST_FILE), '')
}

Given('テストのファイルのテストレベルが、system に設定されている', function (this: CiWorld) {
  const state = featureRun(this)
  writeProject(state, `component tests/\nsystem ${TEST_FILE}\n`)
})

Given('4 つのテストレベルのテストの結果が、1 件ずつある', function (this: CiWorld) {
  const state = featureRun(this)
  mkdirSync(state.results, { recursive: true })
  for (const [index, level] of LEVELS.entries()) {
    const uuid = `level-${String(index)}`
    writeFileSync(path.join(state.results, `${uuid}-result.json`), JSON.stringify({
      uuid,
      historyId: uuid,
      testCaseId: uuid,
      name: `${level} のテスト`,
      fullName: `alpha/${level}.test.ts#${level}`,
      status: 'passed',
      stage: 'finished',
      start: 1_700_000_000_000,
      stop: 1_700_000_000_010,
      labels: [{ name: 'layer', value: level }],
    }))
  }
})

When('開発者が、そのファイルのテストの結果を記録する', function (this: CiWorld) {
  execute(this, `source libs/ci/src/test_report/allure-result.sh && allure_result_layer alpha/${TEST_FILE} "$FIXTURE"`)
})

When('開発者が、テストレポートのグラフを作成する', function (this: CiWorld) {
  execute(this, 'pnpm exec allure generate --config libs/ci/src/test_report/allurerc.mjs --output "$REPORT" --clean "$RESULTS"')
})

Then('テストの結果のテストレベルが、system になる', function (this: CiWorld) {
  const state = featureRun(this)
  if (state.exitCode !== 0 || state.output !== 'system') throw new Error(`終了コード ${String(state.exitCode)}。出力:\n${state.output}`)
})

interface Chart {
  readonly type: string
  readonly title?: string
  readonly data?: readonly { readonly layer?: string, readonly testCount?: number }[]
}

function charts(report: string): readonly Chart[] {
  // eslint-disable-next-line no-restricted-syntax -- charts.json の形を仮定する
  const widget = JSON.parse(readFileSync(path.join(report, 'widgets', 'charts.json'), 'utf8')) as { readonly general: Readonly<Record<string, Chart>> }
  return Object.values(widget.general)
}

Then('テストピラミッドに、下から component・component-integration・system・system-integration の順にテストレベルが表示される', function (this: CiWorld) {
  const state = featureRun(this)
  if (state.exitCode !== 0) throw new Error(`allure generate が失敗しました。出力:\n${state.output}`)
  const pyramids = charts(state.report).filter(chart => chart.type === 'testingPyramid')
  if (pyramids.length !== 1 || pyramids[0] === undefined) throw new Error(`テストピラミッドのグラフが 1 つではありません: ${String(pyramids.length)}`)
  const tiers = (pyramids[0].data ?? []).map(tier => `${tier.layer ?? ''}=${String(tier.testCount ?? 0)}`)
  const expected = LEVELS.map(level => `${level}=1`)
  if (tiers.join(',') !== expected.join(',')) throw new Error(`テストピラミッドの段が ${expected.join(', ')} ではありません: ${tiers.join(', ')}`)
})

function otherCharts(report: string): string {
  return charts(report)
    .filter(chart => chart.type !== 'testingPyramid')
    .map(chart => `${chart.type}:${chart.title ?? ''}`)
    .toSorted((left, right) => left.localeCompare(right))
    .join('\n')
}

// 設定ファイルを渡さない allure generate は、Allure の既定のグラフを作る
Then('テストピラミッドのほかのグラフが表示される', function (this: CiWorld) {
  const state = featureRun(this)
  const defaults = path.join(state.runDirectory, 'default-report')
  const run = spawnSync('pnpm', ['exec', 'allure', 'generate', '--output', defaults, '--clean', state.results], { cwd: REPO_ROOT, encoding: 'utf8' })
  if (run.status !== 0) throw new Error(`既定の設定の allure generate が失敗しました:\n${run.stdout}${run.stderr}`)
  const expected = otherCharts(defaults)
  const actual = otherCharts(state.report)
  if (actual !== expected) throw new Error(`テストピラミッドのほかのグラフが既定と違います。\n既定:\n${expected}\n実際:\n${actual}`)
})
