/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { REPO_ROOT, runCommand, writeFixture } from './world.js'
import type { FeatureRunWorld } from './world.js'

const LEVELS: readonly string[] = ['component', 'component-integration', 'system', 'system-integration']

// check-features にだけ渡す Scenario。実行しないので、Given と Then の文に step 定義は要らない
function checkedScenario(tags: string): string {
  return [
    `  ${tags}`,
    '  Scenario: 書式を確かめる例',
    '    Given 前提がある',
    '    When 利用者が次のコマンドを実行する',
    '      """',
    '      echo ok',
    '      """',
    '    Then 結果が出る',
    '',
  ].join('\n')
}

// 実行する Scenario。共通の step 定義の When だけを持つ
function scenario(tags: string, name: string, command: string): string {
  return [
    `  ${tags}`,
    `  Scenario: ${name}`,
    '    When 利用者が次のコマンドを実行する',
    '      """',
    `      ${command}`,
    '      """',
    '',
  ].join('\n')
}

const TEST_FILE = 'tests/a.bats'

function writeProject(world: FeatureRunWorld, table: string): void {
  const project = path.join(world.fixture, 'alpha')
  mkdirSync(path.join(project, path.dirname(TEST_FILE)), { recursive: true })
  writeFileSync(path.join(project, 'project.json'), '{ "name": "alpha" }\n')
  writeFileSync(path.join(project, 'test-levels.txt'), table)
  writeFileSync(path.join(project, TEST_FILE), '')
}

function git(world: FeatureRunWorld, ...arguments_: string[]): void {
  const run = spawnSync('git', arguments_, { cwd: world.fixture, encoding: 'utf8' })
  if (run.status !== 0) throw new Error(`git ${arguments_.join(' ')} が失敗しました:\n${run.stdout}${run.stderr}`)
}

Given('テストレベルのタグが @system の 1 つだけの Scenario を含む .feature がある', function (this: FeatureRunWorld) {
  writeFixture(this, [checkedScenario('@system')])
})

Given('テストレベルのタグが @e2e だけの Scenario を含む .feature がある', function (this: FeatureRunWorld) {
  writeFixture(this, [checkedScenario('@e2e')])
})

Given('タグが @component と @eval の Scenario を含む .feature がある', function (this: FeatureRunWorld) {
  writeFixture(this, [checkedScenario('@component @eval')])
})

Given('タグ @system の Scenario と、失敗する @component-integration の Scenario が 1 つずつある', function (this: FeatureRunWorld) {
  writeFixture(this, [
    scenario('@system', 'システムテストの例', 'echo ok'),
    scenario('@component-integration', '失敗するコンポーネント統合テストの例', 'exit 1'),
  ])
})

Given('タグ @component-integration の Scenario と、失敗する @system の Scenario が 1 つずつある', function (this: FeatureRunWorld) {
  writeFixture(this, [
    scenario('@component-integration', 'コンポーネント統合テストの例', 'echo ok'),
    scenario('@system', '失敗するシステムテストの例', 'exit 1'),
  ])
})

Given('タグ @component-integration の Scenario と、失敗する @system-integration の Scenario が 1 つずつある', function (this: FeatureRunWorld) {
  writeFixture(this, [
    scenario('@component-integration', 'コンポーネント統合テストの例', 'echo ok'),
    scenario('@system-integration', '失敗するシステム統合テストの例', 'exit 1'),
  ])
})

Given('タグ @system の Scenario と、タグ @system-integration の Scenario が 1 つずつある', function (this: FeatureRunWorld) {
  writeFixture(this, [
    scenario('@system', 'システムテストの例', 'echo ok'),
    scenario('@system-integration', 'システム統合テストの例', 'echo ok'),
  ])
})

Given('タグ @sandbox と @system を持つ Scenario の .feature がある', function (this: FeatureRunWorld) {
  writeFixture(this, [checkedScenario('@system @sandbox')])
})

Given('タグ @system の Scenario があり、Allure の結果を書く設定がある', function (this: FeatureRunWorld) {
  writeFixture(this, [scenario('@system', 'システムテストの例', 'echo ok')], true)
})

Given('project の test-levels.txt に、テストのファイルのテストレベルを system とする行がある', function (this: FeatureRunWorld) {
  writeProject(this, `component tests/\nsystem ${TEST_FILE}\n`)
})

Given('project の test-levels.txt に、テストレベルが e2e の行がある', function (this: FeatureRunWorld) {
  writeProject(this, 'e2e tests/\n')
  git(this, 'init', '--quiet')
  git(this, 'add', '.')
})

Given('$RESULTS に、4 つのテストレベルのテストの結果が 1 件ずつある', function (this: FeatureRunWorld) {
  mkdirSync(this.results, { recursive: true })
  for (const [index, level] of LEVELS.entries()) {
    const uuid = `level-${String(index)}`
    writeFileSync(path.join(this.results, `${uuid}-result.json`), JSON.stringify({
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

Then('コマンドがエラーを表示せずに終了する', function (this: FeatureRunWorld) {
  if (this.exitCode !== 0 || this.output.trim() !== '') throw new Error(`終了コード ${String(this.exitCode)}。出力:\n${this.output}`)
})

Then('コマンドが失敗し、次のメッセージを表示する', function (this: FeatureRunWorld, message: string) {
  if (this.exitCode === 0) throw new Error(`コマンドが成功しました。出力:\n${this.output}`)
  if (!this.output.includes(message.trim())) throw new Error(`出力に「${message.trim()}」がありません:\n${this.output}`)
})

Then('1 つの Scenario だけが実行され、パスする', function (this: FeatureRunWorld) {
  if (this.exitCode !== 0) throw new Error(`コマンドが失敗しました。出力:\n${this.output}`)
  if (!this.output.includes('1 scenario (1 passed)')) throw new Error(`1 つの Scenario だけがパスした出力ではありません:\n${this.output}`)
})

Then('2 つの Scenario が実行され、パスする', function (this: FeatureRunWorld) {
  if (this.exitCode !== 0) throw new Error(`コマンドが失敗しました。出力:\n${this.output}`)
  if (!this.output.includes('2 scenarios (2 passed)')) throw new Error(`2 つの Scenario がパスした出力ではありません:\n${this.output}`)
})

interface TargetCommand {
  readonly project: string
  readonly command: string
  readonly cwd: string
}

const FEATURES_TARGET = 'test-features'

// リポの project.json のうち、sandboxTargets のどれかと test-features を持つものの、test-features の command と cwd を集める
function featuresCommands(sandboxTargets: readonly string[]): readonly TargetCommand[] {
  const listed = spawnSync('git', ['ls-files', '*project.json'], { cwd: REPO_ROOT, encoding: 'utf8' })
  const found: TargetCommand[] = []
  for (const file of listed.stdout.split('\n')) {
    if (file === '') continue
    // eslint-disable-next-line no-restricted-syntax -- nx の project.json の形を仮定する
    const json = JSON.parse(readFileSync(path.join(REPO_ROOT, file), 'utf8')) as { name?: string, targets?: Record<string, { options?: { command?: string, cwd?: string } } | undefined> }
    const targets = Object.entries(json.targets ?? {})
    if (targets.every(([name]) => !sandboxTargets.includes(name))) continue
    const options = targets.find(([name]) => name === FEATURES_TARGET)?.[1]?.options
    if (options?.command !== undefined) found.push({ project: json.name ?? path.dirname(file), command: options.command, cwd: path.join(REPO_ROOT, options.cwd ?? '.') })
  }
  return found
}

// target の command のうち cucumber-js を起動する部分を取り出し、--config だけを試しの設定に替える
function withFixtureConfig(world: FeatureRunWorld, target: TargetCommand): string {
  const cucumber = target.command.split('&&').find(part => part.includes('cucumber-js'))
  if (cucumber === undefined) throw new Error(`${target.project} の command に cucumber-js がありません: ${target.command}`)
  if (!/--config\s+\S+/u.test(cucumber)) throw new Error(`${target.project} の command に --config がありません: ${cucumber}`)
  const config = path.relative(target.cwd, path.join(world.fixture, 'cucumber.mjs'))
  return cucumber.replace(/--config\s+\S+/u, () => `--config '${config}'`).trim()
}

When('開発者が、次の target のどれかを持つ各 project で、test-features のコマンドを設定のファイルだけ試しのものに替えて実行する', function (this: FeatureRunWorld, names: string) {
  const sandboxTargets = names.split('\n').map(name => name.trim()).filter(name => name !== '')
  const targets = featuresCommands(sandboxTargets)
  if (targets.length === 0) throw new Error(`${sandboxTargets.join('・')} のどれかと ${FEATURES_TARGET} を持つ project がありません`)
  this.targetRuns = targets.map((item) => {
    const command = withFixtureConfig(this, item)
    const run = runCommand(this, command, item.cwd)
    this.attach(`$ ${command}\n${run.output}`, { mediaType: 'text/plain', fileName: `${item.project} の出力` })
    return { project: item.project, ...run }
  })
})

Then('どの project でも、1 つの Scenario だけが実行され、パスする', function (this: FeatureRunWorld) {
  const failed = this.targetRuns.filter(run => run.exitCode !== 0 || !run.output.includes('1 scenario (1 passed)'))
  if (failed.length > 0) throw new Error(failed.map(run => `${run.project}（終了コード ${String(run.exitCode)}）:\n${run.output}`).join('\n'))
})

Then('layer のラベルの値として system を出力する', function (this: FeatureRunWorld) {
  if (this.exitCode !== 0 || this.output !== 'system') throw new Error(`終了コード ${String(this.exitCode)}。出力:\n${this.output}`)
})

interface AllureLabel {
  readonly name: string
  readonly value: string
}

Then('Allure の結果の layer のラベルが system になる', function (this: FeatureRunWorld) {
  if (this.exitCode !== 0) throw new Error(`コマンドが失敗しました。出力:\n${this.output}`)
  const files = readdirSync(this.results).filter(name => name.endsWith('-result.json'))
  if (files.length !== 1 || files[0] === undefined) throw new Error(`Allure の結果が 1 つではありません: ${files.join(', ')}`)
  // eslint-disable-next-line no-restricted-syntax -- Allure の結果のファイルの形を仮定する
  const result = JSON.parse(readFileSync(path.join(this.results, files[0]), 'utf8')) as { readonly labels: readonly AllureLabel[] }
  const layers = result.labels.filter(label => label.name === 'layer').map(label => label.value)
  if (layers.join(',') !== 'system') throw new Error(`layer のラベルが system ではありません: ${layers.join(', ')}`)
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

Then('テストピラミッドのグラフのデータが、下から component・component-integration・system・system-integration の 4 段になる', function (this: FeatureRunWorld) {
  if (this.exitCode !== 0) throw new Error(`allure generate が失敗しました。出力:\n${this.output}`)
  const pyramids = charts(this.report).filter(chart => chart.type === 'testingPyramid')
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
Then('Allure の既定のほかのグラフも生成される', function (this: FeatureRunWorld) {
  const defaults = path.join(this.runDirectory, 'default-report')
  const run = spawnSync('pnpm', ['exec', 'allure', 'generate', '--output', defaults, '--clean', this.results], { cwd: REPO_ROOT, encoding: 'utf8' })
  if (run.status !== 0) throw new Error(`既定の設定の allure generate が失敗しました:\n${run.stdout}${run.stderr}`)
  const expected = otherCharts(defaults)
  const actual = otherCharts(this.report)
  if (actual !== expected) throw new Error(`テストピラミッドのほかのグラフが既定と違います。\n既定:\n${expected}\n実際:\n${actual}`)
})
