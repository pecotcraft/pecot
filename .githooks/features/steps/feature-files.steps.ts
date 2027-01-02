import assert from 'node:assert/strict'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'
import type { DataTable } from '@cucumber/cucumber'

import { codeOf, complete, featureText, lineOf, numbered, placeOf, ruleLineNumbers, ruleLines, scenarioLineNumbers, shownAtLines, stageFeature, STEPS } from './feature-document.ts'
import type { HookWorld } from './world.ts'
import { commit, literal, shown, stage } from './world.ts'

const ISSUE_CHECK = placeOf('pw-mcp-issue-check.feature')
const CODE = codeOf(ISSUE_CHECK)
const RULE = `${CODE}-001`
const SCENARIO = `${RULE}-001`

// Examples は Scenario Outline にだけ置ける。tags は Scenario Outline の行の直前、examplesTag は Examples の行の直前に付ける
function outlineLines(tags: readonly string[], examplesTag?: string): string[] {
  return [
    `    ${['@component-integration', ...tags].join(' ')}`,
    '    Scenario Outline: Scenario Outline の例',
    ...STEPS,
    '',
    ...(examplesTag === undefined ? [] : [`      ${examplesTag}`]),
    '      Examples:',
    '        | 値 |',
    '        | 1 |',
  ]
}

Given('`pw-mcp-issue-check.feature` に、次の識別子を 1 つずつ付与した要件がある', function (this: HookWorld, tags: DataTable) {
  const requirements = tags.raw().flat().map(tag => ({ tag, scenarios: [] }))
  stageFeature(this, ISSUE_CHECK, featureText(requirements))
})

Given('その要件に、識別子を付与した Scenario と Scenario Outline が 1 つずつある', function (this: HookWorld) {
  stageFeature(this, ISSUE_CHECK, `${featureText(complete(RULE))}${outlineLines([`${RULE}-002`]).join('\n')}\n`)
})

const OUTSIDE = { feature: `${CODE}-021`, scenario: `${CODE}-022`, examples: `${CODE}-023` }

// 要件の外に、要件の識別子がある .feature を書く
function writeOutside(world: HookWorld, ruleTags: readonly string[]): void {
  const rule = ruleLines(ruleTags, '例のある要件', outlineLines([OUTSIDE.scenario], OUTSIDE.examples))
  stageFeature(world, ISSUE_CHECK, `${[OUTSIDE.feature, 'Feature: 試しの機能', '', ...rule].join('\n')}\n`)
}

Given('`pw-mcp-issue-check.feature` の Feature とシナリオと Examples に、要件の識別子を付与している', function (this: HookWorld) {
  writeOutside(this, [])
})

Given(/^`pw-mcp-issue-check\.feature` の 1 つの要件に、`(@[\w-]+)` と `(@[\w-]+)` を付与している$/u, function (this: HookWorld, one: string, two: string) {
  writeOutside(this, [one, two])
})

Given(/^`pw-mcp-issue-check\.feature` に、`(@[\w-]+)` を付与した要件が 2 つある$/u, function (this: HookWorld, tag: string) {
  stageFeature(this, ISSUE_CHECK, featureText([...complete(tag), { tag, scenarios: [] }]))
})

Given(/^`pw-mcp-issue-check\.feature` の要件に、`(@[\w-]+)` を付与している$/u, function (this: HookWorld, tag: string) {
  stageFeature(this, ISSUE_CHECK, featureText([{ tag, scenarios: [] }]))
})

Given(/^`pw-mcp-issue-check\.feature` のシナリオに、`(@[\w-]+)` と `(@[\w-]+)` を付与している$/u, function (this: HookWorld, one: string, two: string) {
  stageFeature(this, ISSUE_CHECK, featureText([{ tag: RULE, scenarios: [`${one} ${two}`] }]))
})

Given(/^`pw-mcp-issue-check\.feature` に、`(@[\w-]+)` のシナリオが 2 つある$/u, function (this: HookWorld, tag: string) {
  stageFeature(this, ISSUE_CHECK, featureText([{ tag: RULE, scenarios: [tag, tag] }]))
})

Given('`pw-mcp-project-list.feature` に、機能の名前と説明文だけがある', function (this: HookWorld) {
  stageFeature(this, placeOf('pw-mcp-project-list.feature'), 'Feature: project_list\n\n  登録したプロジェクトの一覧を取得するツールです。\n')
})

const OTHER = `plugins/pecot-visual/features/${path.basename(ISSUE_CHECK)}`

Given('ある project に、`pw-mcp-issue-check.feature` がある', function (this: HookWorld) {
  stage(this, OTHER, 'Feature: issue_check\n\n  起票の内容を検査するツールです。\n')
})

When('開発者が、別の project に `pw-mcp-issue-check.feature` を追加して commit する', function (this: HookWorld) {
  stageFeature(this, ISSUE_CHECK, featureText(complete(RULE)))
  commit(this)
})

When(/^開発者が、`([\w-]+\.feature)` を commit する$/u, function (this: HookWorld, name: string) {
  assert.equal(path.basename(this.subject), name)
  commit(this)
})

When(literal('開発者が、2 つの `.feature` を commit する'), function (this: HookWorld) {
  assert.equal(this.commitHook?.command.filter(each => each.endsWith('.feature')).length, 2)
  commit(this)
})

// check-features にだけ渡すシナリオ。実行しないので、Given と Then の文に step 定義は要らない
When(/^開発者が、(`@.+`) のタグがあるシナリオを commit する$/u, function (this: HookWorld, names: string) {
  const tags = names.replaceAll('`', '').replace(' と ', ' ')
  const scenario = [`    ${tags} ${SCENARIO}`, '    Scenario: 書式を確かめる例', ...STEPS]
  stageFeature(this, ISSUE_CHECK, `${['Feature: 試しの機能', '', ...ruleLines([RULE], '書式の要件', scenario)].join('\n')}\n`)
  commit(this)
})

Then(/^`(@[\w-]+-1000)` の行に、違反が表示されない$/u, function (this: HookWorld, tag: string) {
  const place = `${this.subject}:${String(lineOf(this, tag))}:`
  assert.ok(!this.output.includes(place), this.output)
})

Then('識別子が重複する 2 つの要件の行が表示される', function (this: HookWorld) {
  const [first = 0, second = 0] = ruleLineNumbers(this).map(line => line - 1)
  const [tag = ''] = numbered(CODE, 3).slice(-1)
  const used = `requirement id '${tag}' is also used at ${this.subject}:`
  shownAtLines(this, [first], `${used}${String(second)}`)
  shownAtLines(this, [second], `${used}${String(first)}`)
})

Then('Feature とシナリオと Examples の行に、識別子は要件にだけ付与できることが表示される', function (this: HookWorld) {
  const lines = Object.values(OUTSIDE).map(tag => lineOf(this, tag))
  shownAtLines(this, lines, 'requirement id belongs on a Rule')
})

Then('要件の行に、付与できる識別子は 1 つだけであることが表示される', function (this: HookWorld) {
  shownAtLines(this, ruleLineNumbers(this), 'requirement id must be 1 per Rule')
})

Then('使用できるテストレベルのタグの 4 つの名前が表示される', function (this: HookWorld) {
  shown(this, ['scenario needs exactly 1 test level tag of @component, @component-integration, @system-integration, @system; found none'])
})

Then(/^`(@eval|@github|@aws)` は `(@[a-z-]+)` と一緒にだけ使用できることが表示される$/u, function (this: HookWorld, tag: string, level: string) {
  shown(this, [`${tag} is allowed only with ${level}`])
})

Then('重複している 2 つのシナリオの行が表示される', function (this: HookWorld) {
  const [first = 0, second = 0] = scenarioLineNumbers(this)
  const used = `scenario id '${SCENARIO}' is also used at line`
  shownAtLines(this, [first], `${used} ${String(second)}`)
  shownAtLines(this, [second], `${used} ${String(first)}`)
})

Then(/^`(@[\w-]+)` の行に、識別子はシナリオにだけ付与できることが表示される$/u, function (this: HookWorld, tag: string) {
  shownAtLines(this, [lineOf(this, tag)], 'scenario id belongs on a Scenario')
})

Then('シナリオの行に、付与できる識別子は 1 つだけであることが表示される', function (this: HookWorld) {
  shownAtLines(this, scenarioLineNumbers(this), 'scenario id must be 1 per Scenario')
})

Then(literal('ファイル名が重複している 2 つの `.feature` のパスが表示される'), function (this: HookWorld) {
  shownAtLines(this, [1], `.feature name '${path.basename(ISSUE_CHECK)}' is also used at ${OTHER}`)
})
