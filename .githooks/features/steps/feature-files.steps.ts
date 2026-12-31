/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリ */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'
import { commit, literal, REPOSITORY, shown, write } from './world.ts'

const PLUGIN = 'plugins/alpha/features'
const LIBRARY = 'libs/beta/features'
const ALPHA = `${PLUGIN}/a.feature`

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

// Scenario を 1 つ持つ Rule
function simpleRule(tags: readonly string[], title: string): string[] {
  return ruleLines(tags, title, scenarioLines(`${title}の例`))
}

// シナリオの識別子を確認しない例が、識別子の違反で中止されないよう、シナリオの前の行に識別子を追加する
function identified(file: string, lines: readonly string[]): string[] {
  const stem = path.basename(file, '.feature')
  let number = 0
  return lines.flatMap((line) => {
    if (!/^\s*Scenario(?: Outline)?:/u.test(line)) return line
    number += 1
    return [`    @scenario-${stem}-${String(number).padStart(3, '0')}`, line]
  })
}

// .feature を書き、commit で check-features がそのファイルを確認するようにする
function writeFeature(world: HookWorld, file: string, lines: readonly string[], options: readonly string[] = []): void {
  world.repository = path.join(world.directory, 'repository')
  write(world, file, `${lines.join('\n')}\n`)
  world.subject = file
  world.commitHook = {
    command: ['node', '.githooks/pre-commit/check-features.mjs', ...options, path.join(world.repository, file)],
    cwd: REPOSITORY,
    environment: { ...process.env, FORCE_COLOR: '0' },
  }
}

// Rule を並べた .feature を書く。識別子の重複は、一時のリポジトリの中だけで探す
function writeRules(world: HookWorld, file: string, rules: readonly string[], featureTags: readonly string[] = []): void {
  const lines = identified(file, [...featureTags, 'Feature: 試しの機能', '', ...rules])
  writeFeature(world, file, lines, ['--root', path.join(world.directory, 'repository')])
}

function linesOf(world: HookWorld): string[] {
  return readFileSync(path.join(world.repository, world.subject), 'utf8').split('\n')
}

function lineOf(world: HookWorld, text: string): number {
  const index = linesOf(world).findIndex(line => line.trim().split(/\s+/u).includes(text))
  if (index === -1) throw new Error(`${world.subject} に ${text} の行がありません`)
  return index + 1
}

// check-features の出力は `error: <パス>:<行>: <文言> (see ...)`。パスは、リポジトリからの相対か絶対
function messages(world: HookWorld): string[] {
  const lines = world.output.replaceAll(`${world.repository}/`, '').split('\n')
  return lines.filter(line => line !== '').map(line => line.replace(/ \(see .*\)$/u, ''))
}

function shownAtLines(world: HookWorld, lines: readonly number[], message: string): void {
  const all = new Set(messages(world))
  const missing = lines.map(line => `error: ${world.subject}:${String(line)}: ${message}`).filter(expected => !all.has(expected))
  assert.deepEqual(missing, [], world.output)
}

Given(/^`([\w-]+\.feature)` に、`(@req-[\w-]+)` を付与した Rule が(?: 1 つ)?ある$/, function (this: HookWorld, name: string, tag: string) {
  writeRules(this, `${PLUGIN}/${name}`, simpleRule([tag], '識別子のある Rule'))
})

Given('その Rule の下に、Scenario と Scenario Outline が 1 つずつある', function (this: HookWorld) {
  const children = [...scenarioLines('Scenario の例'), '', ...outlineLines(undefined, undefined)]
  writeRules(this, this.subject, ruleLines(['@req-a-001'], '識別子のある Rule', children))
})

Given(/^プラグインの `([\w-]+\.feature)` に、`(@req-[\w-]+)` を付与した Rule がある$/, function (this: HookWorld, name: string, tag: string) {
  writeRules(this, `${PLUGIN}/${name}`, simpleRule([tag], 'プラグインの Rule'))
})

// commit するのはプラグインの .feature なので、hook に渡すファイルは変更しない
Given(/^ライブラリの `([\w-]+\.feature)` に、`(@req-[\w-]+)` を付与した Rule がある$/, function (this: HookWorld, name: string, tag: string) {
  const lines = identified(name, ['Feature: 試しの機能', '', ...simpleRule([tag], 'ライブラリの Rule')])
  write(this, `${LIBRARY}/${name}`, `${lines.join('\n')}\n`)
})

const FORMS: readonly string[] = ['@req-a-7', '@req-a-0007', '@REQ-a-007', '@req-007', '@req-a-1000']

Given(literal(`\`a.feature\` に、${FORMS.map(tag => `\`${tag}\``).join('・')} を 1 つずつ付与した Rule がある`), function (this: HookWorld) {
  writeRules(this, ALPHA, FORMS.flatMap((tag, index) => simpleRule([tag], `形の例 ${String(index)}`)))
})

const OUTSIDE = { feature: '@req-a-021', scenario: '@req-a-022', examples: '@req-a-023' }

// Rule の外に識別子がある .feature を書く
function writeOutside(world: HookWorld, ruleTags: readonly string[]): void {
  const rule = ruleLines(ruleTags, '例のある Rule', outlineLines(OUTSIDE.scenario, OUTSIDE.examples))
  writeRules(world, ALPHA, rule, [OUTSIDE.feature])
}

Given('`a.feature` の Feature とシナリオと Examples に、識別子を付与している', function (this: HookWorld) {
  writeOutside(this, [])
})

Given('`a.feature` の 1 つの Rule に、`@req-a-011` と `@req-a-012` を付与している', function (this: HookWorld) {
  writeOutside(this, ['@req-a-011', '@req-a-012'])
})

Given('`project_list.feature` に、機能の名前と説明文だけがある', function (this: HookWorld) {
  writeFeature(this, 'project_list.feature', ['Feature: project_list', '', '  登録したプロジェクトの一覧を取得するツールです。'])
})

const ORDER_HISTORY = `${PLUGIN}/order-history.feature`

// tags の要素ごとに、その要素のタグを付与したシナリオを 1 つ書く。識別子は追加しない
function writeOrderHistory(world: HookWorld, tags: readonly string[], ruleTags: readonly string[] = []): void {
  const scenarios = tags.flatMap((tag, index) => [
    `    @component-integration ${tag}`.trimEnd(),
    `    Scenario: 注文の履歴の例 ${String(index + 1)}`,
    ...STEPS,
    '',
  ])
  const lines = ['Feature: 注文の履歴', '', ...ruleLines(ruleTags, '注文を新しい順に表示する', scenarios)]
  writeFeature(world, ORDER_HISTORY, lines, ['--root', path.join(world.directory, 'repository')])
}

Given('`order-history.feature` に、`@scenario-order-history-001` と `@scenario-order-history-002` のシナリオがある', function (this: HookWorld) {
  writeOrderHistory(this, ['@scenario-order-history-001', '@scenario-order-history-002'])
})

Given('`order-history.feature` に、識別子の無いシナリオが追加されている', function (this: HookWorld) {
  writeOrderHistory(this, ['@scenario-order-history-001', '@scenario-order-history-002', ''])
})

Given('`order-history.feature` に、`@scenario-returns-001` のシナリオがある', function (this: HookWorld) {
  writeOrderHistory(this, ['@scenario-returns-001'])
})

Given('`order-history.feature` に、`@scenario-order-history-001` のシナリオが 2 つある', function (this: HookWorld) {
  writeOrderHistory(this, ['@scenario-order-history-001', '@scenario-order-history-001'])
})

Given('`order-history.feature` の Rule に、`@scenario-order-history-001` を付与している', function (this: HookWorld) {
  writeOrderHistory(this, ['@scenario-order-history-002'], ['@scenario-order-history-001'])
})

Given('`order-history.feature` の 1 つのシナリオに、`@scenario-order-history-001` と `@scenario-order-history-002` を付与している', function (this: HookWorld) {
  writeOrderHistory(this, ['@scenario-order-history-001 @scenario-order-history-002'])
})

Given('ある project に、`order-history.feature` がある', function (this: HookWorld) {
  this.repository = path.join(this.directory, 'repository')
  write(this, `${LIBRARY}/order-history.feature`, 'Feature: 注文の履歴\n\n  注文の履歴を表示する画面です。\n')
})

When('開発者が、別の project に `order-history.feature` を追加して commit する', function (this: HookWorld) {
  writeOrderHistory(this, ['@scenario-order-history-001'])
  commit(this)
})

When(/^開発者が、(?:プラグインの )?`([\w-]+\.feature)` を commit する$/, function (this: HookWorld, name: string) {
  assert.equal(path.basename(this.subject), name)
  commit(this)
})

// check-features にだけ渡すシナリオ。実行しないので、Given と Then の文に step 定義は要らない
When(/^開発者が、(`@.+`) のタグがあるシナリオを commit する$/, function (this: HookWorld, names: string) {
  const tags = names.replaceAll('`', '').replace(' と ', ' ')
  const steps = STEPS.map(step => step.slice(2))
  writeFeature(this, 'sample.feature', identified('sample.feature', ['Feature: 試しの機能', '', `  ${tags}`, '  Scenario: 書式を確かめる例', ...steps]))
  commit(this)
})

Then(/^(`@.+`) の行に、正しい形の `@req-a-<番号>` が表示される$/, function (this: HookWorld, tags: string) {
  const lines = tags.split('・').map(tag => lineOf(this, tag.replaceAll('`', '')))
  shownAtLines(this, lines, 'requirement id must be @req-a-<number>')
})

Then(literal('`@req-W-foo-001` の行に、`.feature` の名前に使用できる文字が表示される'), function (this: HookWorld) {
  shownAtLines(this, [lineOf(this, '@req-W-foo-001')], 'requirement id needs a .feature name of a-z, 0-9, _ and -')
})

Then('`@req-a-1000` の行に、違反が表示されない', function (this: HookWorld) {
  const place = `${this.subject}:${String(lineOf(this, '@req-a-1000'))}:`
  assert.ok(!this.output.includes(place), this.output)
})

Then('識別子が重複する 2 つの Rule の位置が表示される', function (this: HookWorld) {
  shownAtLines(this, [3], `requirement id '@req-a-003' is also used at ${LIBRARY}/a.feature:3`)
})

Then('Feature とシナリオと Examples の行に、識別子は Rule にだけ付与できることが表示される', function (this: HookWorld) {
  const lines = Object.values(OUTSIDE).map(tag => lineOf(this, tag))
  shownAtLines(this, lines, 'requirement id belongs on a Rule')
})

Then('Rule の行に、付与できる識別子は 1 つだけであることが表示される', function (this: HookWorld) {
  shownAtLines(this, [lineOf(this, 'Rule:')], 'requirement id must be 1 per Rule')
})

Then('使用できるテストレベルのタグの 4 つの名前が表示される', function (this: HookWorld) {
  shown(this, ['scenario needs exactly 1 test level tag of @component, @component-integration, @system-integration, @system; found none'])
})

Then(/^`(@eval|@github)` は `(@[a-z-]+)` と一緒にだけ使用できることが表示される$/, function (this: HookWorld, tag: string, level: string) {
  shown(this, [`${tag} is allowed only with ${level}`])
})

function scenarioLineNumbers(world: HookWorld): number[] {
  return linesOf(world).flatMap((line, index) => /^\s*Scenario:/u.test(line) ? index + 1 : [])
}

Then('追加したシナリオに付与できる識別子として、`@scenario-order-history-003` が表示される', function (this: HookWorld) {
  shownAtLines(this, scenarioLineNumbers(this).slice(-1), 'scenario has no id; add @scenario-order-history-003')
})

Then('`@scenario-returns-001` の行に、識別子の形の誤りが表示される', function (this: HookWorld) {
  shownAtLines(this, [lineOf(this, '@scenario-returns-001')], 'scenario id must be @scenario-order-history-<number>')
})

Then('重複している 2 つのシナリオの行が表示される', function (this: HookWorld) {
  const [first = 0, second = 0] = scenarioLineNumbers(this)
  const used = 'scenario id \'@scenario-order-history-001\' is also used at line'
  shownAtLines(this, [first], `${used} ${String(second)}`)
  shownAtLines(this, [second], `${used} ${String(first)}`)
})

Then('`@scenario-order-history-001` の行に、識別子はシナリオにだけ付与できることが表示される', function (this: HookWorld) {
  shownAtLines(this, [lineOf(this, '@scenario-order-history-001')], 'scenario id belongs on a Scenario')
})

Then('シナリオの行に、付与できる識別子は 1 つだけであることが表示される', function (this: HookWorld) {
  shownAtLines(this, scenarioLineNumbers(this), 'scenario id must be 1 per Scenario')
})

Then(literal('ファイル名が重複している 2 つの `.feature` のパスが表示される'), function (this: HookWorld) {
  shownAtLines(this, [1], `.feature name 'order-history.feature' is also used at ${LIBRARY}/order-history.feature`)
})
