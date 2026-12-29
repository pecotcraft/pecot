/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリ */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import { featureRun, writeFixture } from '../../../libs/scenario-runs/features/steps/feature-run.ts'
import type { FeatureRun } from '../../../libs/scenario-runs/features/steps/feature-run.ts'
import type { HookWorld } from './world.ts'

const ALPHA = 'plugins/alpha/features/a.feature'
const BETA = 'libs/beta/features/b.feature'
const BETA_SAME_NAME = 'libs/beta/features/a.feature'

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

function writeFeature(world: FeatureRun, relative: string, lines: readonly string[]): string {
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

const files = new WeakMap<FeatureRun, string>()

function fileOf(world: FeatureRun): string {
  const found = files.get(world)
  if (found === undefined) throw new Error('先に .feature を置いてください')
  return found
}

function failedOutput(world: FeatureRun): void {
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
function hasMessageAt(world: FeatureRun, line: number, message: string): boolean {
  const relative = path.relative(world.fixture, fileOf(world))
  return lineMatcher(`(?:${escapeRegExp(world.fixture)}/)?${escapeRegExp(relative)}:${String(line)}: ${escapeRegExp(message)}`).test(world.output)
}

// Scenario を 1 つ持つ Rule
function simpleRule(tags: readonly string[], title: string): string[] {
  return ruleLines(tags, title, scenarioLines(`${title}の例`))
}

Given('一時のリポの `a.feature` に `@req-a-001` の Rule が 1 つだけあり、その配下に Scenario と Scenario Outline が 1 つずつある', function (this: HookWorld) {
  const state = featureRun(this)
  const rule = ruleLines(['@req-a-001'], '識別子のある Rule', [...scenarioLines('Scenario の例'), '', ...outlineLines(undefined, undefined)])
  files.set(state, writeFeature(state, ALPHA, featureLines(rule)))
  writeFeature(state, BETA, featureLines(simpleRule([], '識別子の無い Rule')))
})

Given('一時のリポの plugins の `a.feature` の Rule に `@req-a-001` があり、libs の `b.feature` の Rule に `@req-b-001` がある', function (this: HookWorld) {
  const state = featureRun(this)
  const lines = featureLines(simpleRule(['@req-a-001'], 'plugins の Rule'))
  files.set(state, writeFeature(state, ALPHA, lines))
  writeFeature(state, BETA, featureLines(simpleRule(['@req-b-001'], 'libs の Rule')))
})

Given('一時のリポの `a.feature` の Rule に `@req-b-001` がある', function (this: HookWorld) {
  const state = featureRun(this)
  const lines = featureLines(simpleRule(['@req-b-001'], 'ファイル名の違う Rule'))
  files.set(state, writeFeature(state, ALPHA, lines))
})

Given('一時のリポの plugins の `a.feature` と libs の `a.feature` の Rule に、同じ `@req-a-003` がある', function (this: HookWorld) {
  const state = featureRun(this)
  const lines = featureLines(simpleRule(['@req-a-003'], 'plugins の Rule'))
  files.set(state, writeFeature(state, ALPHA, lines))
  writeFeature(state, BETA_SAME_NAME, featureLines(simpleRule(['@req-a-003'], 'libs の Rule')))
})

Given('一時のリポの `W-foo.feature` の Rule に `@req-W-foo-001` がある', function (this: HookWorld) {
  const state = featureRun(this)
  const lines = featureLines(simpleRule(['@req-W-foo-001'], '大文字の名前の Rule'))
  files.set(state, writeFeature(state, 'plugins/alpha/features/W-foo.feature', lines))
})

const FORMS: readonly string[] = ['@req-a-7', '@req-a-0007', '@REQ-a-007', '@req-007', '@req-a-1000']
const WRONG_FORMS = FORMS.slice(0, 4)

Given('`a.feature` の Rule に `@req-a-7`・`@req-a-0007`・`@REQ-a-007`・`@req-007`・`@req-a-1000` を 1 つずつ付与している', function (this: HookWorld) {
  const state = featureRun(this)
  const rules = FORMS.flatMap((tag, index) => simpleRule([tag], `形の例 ${String(index)}`))
  files.set(state, writeFeature(state, ALPHA, featureLines(rules)))
})

const OUTSIDE: readonly string[] = ['@req-a-021', '@req-a-022', '@req-a-023']

Given('Feature・Scenario・Examples に `@req-` のタグがあり、1 つの Rule に `@req-a-011` と `@req-a-012` がある', function (this: HookWorld) {
  const state = featureRun(this)
  const [feature, scenario, examples] = OUTSIDE
  const rule = ruleLines(['@req-a-011', '@req-a-012'], '識別子が 2 つある Rule', outlineLines(scenario, examples))
  files.set(state, writeFeature(state, ALPHA, featureLines(rule, feature)))
})

Then('コマンドが失敗し、重なる Rule の 2 つの場所を示す次のメッセージを表示する', function (this: HookWorld, block: string) {
  const state = featureRun(this)
  failedOutput(state)
  const parts = block.trim().split('$FIXTURE/').map(part => escapeRegExp(part))
  const optionalRoot = `(?:${escapeRegExp(state.fixture)}/)?`
  if (!lineMatcher(parts.join(optionalRoot)).test(state.output)) throw new Error(`出力に「${block.trim()}」がありません:\n${state.output}`)
})

function expectFormMessage(world: FeatureRun, tags: readonly string[]): void {
  failedOutput(world)
  const file = fileOf(world)
  for (const tag of tags) {
    if (!hasMessageAt(world, lineOf(file, tag), 'requirement id must be @req-a-<number>')) throw new Error(`${tag} の行に文言がありません:\n${world.output}`)
  }
}

Then('`@req-W-foo-001` の行に `requirement id needs a .feature name of a-z, 0-9, _ and -` と出力し、失敗する', function (this: HookWorld) {
  const state = featureRun(this)
  failedOutput(state)
  const file = fileOf(state)
  if (!hasMessageAt(state, lineOf(file, '@req-W-foo-001'), 'requirement id needs a .feature name of a-z, 0-9, _ and -')) throw new Error(`@req-W-foo-001 の行に文言がありません:\n${state.output}`)
})

Then('`@req-b-001` の行に `requirement id must be @req-a-<number>` と出力し、失敗する', function (this: HookWorld) {
  const state = featureRun(this)
  expectFormMessage(state, ['@req-b-001'])
})

Then('`@req-a-7`・`@req-a-0007`・`@REQ-a-007`・`@req-007` の行に `requirement id must be @req-a-<number>` と出力し、失敗する', function (this: HookWorld) {
  const state = featureRun(this)
  expectFormMessage(state, WRONG_FORMS)
})

Then('`@req-a-1000` の行には出力が無い', function (this: HookWorld) {
  const state = featureRun(this)
  const file = fileOf(state)
  const line = lineOf(file, '@req-a-1000')
  if (state.output.split('\n').some(row => row.includes(`${path.relative(state.fixture, file)}:${String(line)}:`))) throw new Error(`@req-a-1000 の行に出力があります:\n${state.output}`)
})

Then('Feature・Scenario・Examples の行に `requirement id belongs on a Rule` と出力する', function (this: HookWorld) {
  const state = featureRun(this)
  const file = fileOf(state)
  for (const tag of OUTSIDE) {
    if (!hasMessageAt(state, lineOf(file, tag), 'requirement id belongs on a Rule')) throw new Error(`${tag} の行に文言がありません:\n${state.output}`)
  }
})

Then('その Rule の行に `requirement id must be 1 per Rule` と出力し、失敗する', function (this: HookWorld) {
  const state = featureRun(this)
  failedOutput(state)
  const file = fileOf(state)
  const line = readFileSync(file, 'utf8').split('\n').findIndex(row => row.trimStart().startsWith('Rule:')) + 1
  if (!hasMessageAt(state, line, 'requirement id must be 1 per Rule')) throw new Error(`Rule の行 ${String(line)} に文言がありません:\n${state.output}`)
})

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

Given('テストレベルのタグが @system の 1 つだけの Scenario を含む .feature がある', function (this: HookWorld) {
  const state = featureRun(this)
  writeFixture(state, [checkedScenario('@system')])
})

Given('テストレベルのタグが @e2e だけの Scenario を含む .feature がある', function (this: HookWorld) {
  const state = featureRun(this)
  writeFixture(state, [checkedScenario('@e2e')])
})

Given('タグが @component と @eval の Scenario を含む .feature がある', function (this: HookWorld) {
  const state = featureRun(this)
  writeFixture(state, [checkedScenario('@component @eval')])
})

Given('タグ @github と @system を持つ Scenario の .feature がある', function (this: HookWorld) {
  const state = featureRun(this)
  writeFixture(state, [checkedScenario('@system @github')])
})

Given('`project_list.feature` に、`Feature: project_list` と説明文だけがある', function (this: HookWorld) {
  const state = featureRun(this)
  writeFeature(state, 'project_list.feature', ['Feature: project_list', '', '  登録したプロジェクトの一覧を取得するツールです。'])
})

Then('終了コードが 0 になる', function (this: HookWorld) {
  const { exitCode, output } = featureRun(this)
  if (exitCode !== 0) throw new Error(`終了コードが ${String(exitCode)} です:\n${output}`)
})
