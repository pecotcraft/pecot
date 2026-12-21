/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import { REPO_ROOT } from './world.js'
import type { FeatureRunWorld } from './world.js'

const ALPHA = 'plugins/alpha/tests/features/a.feature'
const BETA = 'libs/beta/tests/features/b.feature'
const BETA_SAME_NAME = 'libs/beta/tests/features/a.feature'
const GENERATE = path.join(REPO_ROOT, '.githooks/scripts/test_report/generate.py')
const PROJECT = 'pecot-workflow'
const RECORDED_FEATURE = 'plugins/pecot-workflow/cli/tests/features/sample.feature'
const RECORDED_SCENARIO = '記録のあるシナリオ'
const COMMIT = 'c'.repeat(40)
const EXECUTED_AT = '2026-12-10T03:04:05.000Z'

// check-features を通る Scenario の step。Given・When（doc string 付き）・Then を持つ
const STEPS: readonly string[] = [
  '      Given 前提がある',
  '      When 利用者が次のコマンドを実行する',
  '        """',
  '        echo ok',
  '        """',
  '      Then 結果が出る',
]

function scenarioLines(name: string): string[] {
  return ['    @component-integration', `    Scenario: ${name}`, ...STEPS]
}

// Examples は Scenario Outline にだけ置ける。scenarioTag は Scenario Outline の行の直前、examplesTag は Examples の行の直前に付ける
function outlineLines(scenarioTag: string | undefined, examplesTag: string | undefined): string[] {
  return [
    ['    @component-integration', scenarioTag].filter(tag => tag !== undefined).join(' '),
    '    Scenario Outline: Scenario Outline の例',
    ...STEPS,
    '',
    ...(examplesTag === undefined ? [] : [`      ${examplesTag}`]),
    '      Examples:',
    '        | 値 |',
    '        | 1 |',
  ]
}

function ruleLines(tags: readonly string[], title: string, children: readonly string[]): string[] {
  return [...tags.map(tag => `  ${tag}`), `  Rule: ${title}`, '', ...children, '']
}

function writeFeature(world: FeatureRunWorld, relative: string, lines: readonly string[]): string {
  const file = path.join(world.fixture, relative)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${lines.join('\n')}\n`)
  return file
}

// 1 行目の Feature の行から Rule を並べた .feature の中身
function featureLines(rules: readonly string[], featureTags?: string): string[] {
  return [...(featureTags === undefined ? [] : [featureTags]), 'Feature: 試しの機能', '', ...rules]
}

function lineOf(file: string, text: string): number {
  const index = readFileSync(file, 'utf8').split('\n').findIndex(line => line.trim().split(/\s+/u).includes(text))
  if (index === -1) throw new Error(`${file} に ${text} の行がありません`)
  return index + 1
}

const files = new WeakMap<FeatureRunWorld, string>()

function fileOf(world: FeatureRunWorld): string {
  const found = files.get(world)
  if (found === undefined) throw new Error('先に .feature を置いてください')
  return found
}

function failedOutput(world: FeatureRunWorld): void {
  if (world.exitCode === 0) throw new Error(`コマンドが成功しました。出力:\n${world.output}`)
}

function escapeRegExp(text: string): string {
  return text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`)
}

function lineMatcher(source: string): RegExp {
  // eslint-disable-next-line security/detect-non-literal-regexp -- source は escapeRegExp を通した固定の文言
  return new RegExp(`^error: ${source}(?: ${String.raw`\(see .*\)`})?$`, 'mu')
}

// check-features の出力は `error: <パス>:<行>: <文言> (see ...)`。パスは $FIXTURE からの相対か絶対
function hasMessageAt(world: FeatureRunWorld, line: number, message: string): boolean {
  const relative = path.relative(world.fixture, fileOf(world))
  return lineMatcher(`(?:${escapeRegExp(world.fixture)}/)?${escapeRegExp(relative)}:${String(line)}: ${escapeRegExp(message)}`).test(world.output)
}

// Scenario を 1 つ持つ Rule
function simpleRule(tags: readonly string[], title: string): string[] {
  return ruleLines(tags, title, scenarioLines(`${title}の例`))
}

Given('一時のリポの `a.feature` に `@req-a-001` の Rule が 1 つだけあり、その配下に Scenario と Scenario Outline が 1 つずつある', function (this: FeatureRunWorld) {
  const rule = ruleLines(['@req-a-001'], '識別子のある Rule', [...scenarioLines('Scenario の例'), '', ...outlineLines(undefined, undefined)])
  files.set(this, writeFeature(this, ALPHA, featureLines(rule)))
  writeFeature(this, BETA, featureLines(simpleRule([], '識別子の無い Rule')))
})

Given('一時のリポの plugins の `a.feature` の Rule に `@req-a-001` があり、libs の `b.feature` の Rule に `@req-b-001` がある', function (this: FeatureRunWorld) {
  const lines = featureLines(simpleRule(['@req-a-001'], 'plugins の Rule'))
  files.set(this, writeFeature(this, ALPHA, lines))
  writeFeature(this, BETA, featureLines(simpleRule(['@req-b-001'], 'libs の Rule')))
})

Given('一時のリポの `a.feature` の Rule に `@req-b-001` がある', function (this: FeatureRunWorld) {
  const lines = featureLines(simpleRule(['@req-b-001'], 'ファイル名の違う Rule'))
  files.set(this, writeFeature(this, ALPHA, lines))
})

Given('一時のリポの plugins の `a.feature` と libs の `a.feature` の Rule に、同じ `@req-a-003` がある', function (this: FeatureRunWorld) {
  const lines = featureLines(simpleRule(['@req-a-003'], 'plugins の Rule'))
  files.set(this, writeFeature(this, ALPHA, lines))
  writeFeature(this, BETA_SAME_NAME, featureLines(simpleRule(['@req-a-003'], 'libs の Rule')))
})

Given('一時のリポの `W-foo.feature` の Rule に `@req-W-foo-001` がある', function (this: FeatureRunWorld) {
  const lines = featureLines(simpleRule(['@req-W-foo-001'], '大文字の名前の Rule'))
  files.set(this, writeFeature(this, 'plugins/alpha/tests/features/W-foo.feature', lines))
})

const FORMS: readonly string[] = ['@req-a-7', '@req-a-0007', '@REQ-a-007', '@req-007', '@req-a-1000']
const WRONG_FORMS = FORMS.slice(0, 4)

Given('`a.feature` の Rule に `@req-a-7`・`@req-a-0007`・`@REQ-a-007`・`@req-007`・`@req-a-1000` を 1 つずつ付与している', function (this: FeatureRunWorld) {
  const rules = FORMS.flatMap((tag, index) => simpleRule([tag], `形の例 ${String(index)}`))
  files.set(this, writeFeature(this, ALPHA, featureLines(rules)))
})

const OUTSIDE: readonly string[] = ['@req-a-021', '@req-a-022', '@req-a-023']

Given('Feature・Scenario・Examples に `@req-` のタグがあり、1 つの Rule に `@req-a-011` と `@req-a-012` がある', function (this: FeatureRunWorld) {
  const [feature, scenario, examples] = OUTSIDE
  const rule = ruleLines(['@req-a-011', '@req-a-012'], '識別子が 2 つある Rule', outlineLines(scenario, examples))
  files.set(this, writeFeature(this, ALPHA, featureLines(rule, feature)))
})

Then('コマンドが失敗し、重なる Rule の 2 つの場所を示す次のメッセージを表示する', function (this: FeatureRunWorld, block: string) {
  failedOutput(this)
  const parts = block.trim().split('$FIXTURE/').map(part => escapeRegExp(part))
  const optionalRoot = `(?:${escapeRegExp(this.fixture)}/)?`
  if (!lineMatcher(parts.join(optionalRoot)).test(this.output)) throw new Error(`出力に「${block.trim()}」がありません:\n${this.output}`)
})

function expectFormMessage(world: FeatureRunWorld, tags: readonly string[]): void {
  failedOutput(world)
  const file = fileOf(world)
  for (const tag of tags) {
    if (!hasMessageAt(world, lineOf(file, tag), 'requirement id must be @req-a-<number>')) throw new Error(`${tag} の行に文言がありません:\n${world.output}`)
  }
}

Then('`@req-W-foo-001` の行に `requirement id needs a .feature name of a-z, 0-9, _ and -` と出力し、失敗する', function (this: FeatureRunWorld) {
  failedOutput(this)
  const file = fileOf(this)
  if (!hasMessageAt(this, lineOf(file, '@req-W-foo-001'), 'requirement id needs a .feature name of a-z, 0-9, _ and -')) throw new Error(`@req-W-foo-001 の行に文言がありません:\n${this.output}`)
})

Then('`@req-b-001` の行に `requirement id must be @req-a-<number>` と出力し、失敗する', function (this: FeatureRunWorld) {
  expectFormMessage(this, ['@req-b-001'])
})

Then('`@req-a-7`・`@req-a-0007`・`@REQ-a-007`・`@req-007` の行に `requirement id must be @req-a-<number>` と出力し、失敗する', function (this: FeatureRunWorld) {
  expectFormMessage(this, WRONG_FORMS)
})

Then('`@req-a-1000` の行には出力が無い', function (this: FeatureRunWorld) {
  const file = fileOf(this)
  const line = lineOf(file, '@req-a-1000')
  if (this.output.split('\n').some(row => row.includes(`${path.relative(this.fixture, file)}:${String(line)}:`))) throw new Error(`@req-a-1000 の行に出力があります:\n${this.output}`)
})

Then('Feature・Scenario・Examples の行に `requirement id belongs on a Rule` と出力する', function (this: FeatureRunWorld) {
  const file = fileOf(this)
  for (const tag of OUTSIDE) {
    if (!hasMessageAt(this, lineOf(file, tag), 'requirement id belongs on a Rule')) throw new Error(`${tag} の行に文言がありません:\n${this.output}`)
  }
})

Then('その Rule の行に `requirement id must be 1 per Rule` と出力し、失敗する', function (this: FeatureRunWorld) {
  failedOutput(this)
  const file = fileOf(this)
  const line = readFileSync(file, 'utf8').split('\n').findIndex(row => row.trimStart().startsWith('Rule:')) + 1
  if (!hasMessageAt(this, line, 'requirement id must be 1 per Rule')) throw new Error(`Rule の行 ${String(line)} に文言がありません:\n${this.output}`)
})

// テストレポートを作る。generate.py の main() を、一時のリポの root と report-lanes.json で呼ぶ。結果のディレクトリは world.results
function writeGenerateWrapper(world: FeatureRunWorld): void {
  mkdirSync(world.fixture, { recursive: true })
  writeFileSync(path.join(world.fixture, 'report-lanes.json'), `${JSON.stringify([{ project: 'sample', target: 'test-unit', results: 'allure-results' }])}\n`)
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

Given('Allure の結果に、`@req-a-001` のタグの結果が 2 件、`@requirement` のタグの結果が 1 件あり、`@req-a-002` の結果が無い', function (this: FeatureRunWorld) {
  writeGenerateWrapper(this)
  mkdirSync(this.results, { recursive: true })
  for (const [index, tag] of ['@req-a-001', '@req-a-001', '@requirement'].entries()) {
    const content = allureResult(index, tag)
    writeFileSync(path.join(this.results, `${String(content['uuid'])}-result.json`), JSON.stringify(content))
  }
})

Given('`@req-sample-001` の Rule の配下の `@eval` のシナリオに、実行の記録がある', function (this: FeatureRunWorld) {
  writeGenerateWrapper(this)
  // 実行の記録を Allure の結果にするのは @eval の Scenario だけ
  writeFeature(this, RECORDED_FEATURE, [
    '@system @eval',
    'Feature: 試しの機能',
    '',
    '  @req-sample-001',
    '  Rule: 記録のある Rule',
    '',
    `    Scenario: ${RECORDED_SCENARIO}`,
    '      Given 前提がある',
    '      When 利用者が次のコマンドを実行する',
    '        """',
    '        echo ok',
    '        """',
    '      Then 結果が出る',
  ])
  // eslint-disable-next-line unicorn/no-null -- 記録の JSON の null（data-model）
  const record = { kind: 'eval', result: 'passed', commit: COMMIT, executed_at: EXECUTED_AT, read_files: { known: true, files: [] }, eval: { runs: 3, pass_rate: 1, threshold: 1, previous_pass_rate: null } }
  // scenario-runs は git のリポの中で動く
  execFileSync('git', ['init', '--quiet'], { cwd: this.fixture })
  const runs = path.join(this.fixture, path.dirname(RECORDED_FEATURE), 'runs')
  mkdirSync(runs, { recursive: true })
  writeFileSync(path.join(runs, 'sample.json'), `${JSON.stringify({ schema: 2, feature: RECORDED_FEATURE, scenarios: { [RECORDED_SCENARIO]: record } }, undefined, 2)}\n`)
})

function requirements(world: FeatureRunWorld): unknown {
  const file = path.join(world.report, 'requirements.json')
  if (!readdirSync(world.report).includes('requirements.json')) throw new Error(`${file} がありません。出力:\n${world.output}`)
  // eslint-disable-next-line no-restricted-syntax -- generate.py が書く requirements.json の形を読む
  return JSON.parse(readFileSync(file, 'utf8')) as unknown
}

function expectEqual(actual: unknown, expected: unknown, what: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${what}が違います: ${JSON.stringify(actual)}（期待: ${JSON.stringify(expected)}）`)
}

Then('テストレポートの `requirements.json` が次の内容になる', function (this: FeatureRunWorld, block: string) {
  // eslint-disable-next-line no-restricted-syntax -- doc string の JSON
  const expected = JSON.parse(block) as unknown
  expectEqual(requirements(this), expected, 'requirements.json ')
})

Then('実行の記録の結果の `tag` のラベルが `@req-sample-001` になる', function (this: FeatureRunWorld) {
  const names = readdirSync(this.results).filter(name => name.endsWith('-result.json'))
  // eslint-disable-next-line no-restricted-syntax -- scenario-runs allure が書いた Allure の結果の JSON を読む
  const results = names.map(name => JSON.parse(readFileSync(path.join(this.results, name), 'utf8')) as { name: string, labels: { name: string, value: string }[] })
  const found = results.find(entry => entry.name === RECORDED_SCENARIO)
  if (found === undefined) throw new Error(`${RECORDED_SCENARIO} の Allure の結果がありません（${PROJECT}）:\n${this.output}`)
  expectEqual(found.labels.filter(entry => entry.name === 'tag').map(entry => entry.value).includes('@req-sample-001'), true, 'tag のラベルに @req-sample-001 を含むか ')
})

Then('テストレポートの `requirements.json` の `req-sample-001` が 1 になる', function (this: FeatureRunWorld) {
  // eslint-disable-next-line no-restricted-syntax -- requirements.json の形を読む
  const counts = requirements(this) as Record<string, unknown>
  expectEqual(counts['req-sample-001'], 1, 'req-sample-001 ')
})
