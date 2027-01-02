import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { Given, Then } from '@cucumber/cucumber'
import type { DataTable } from '@cucumber/cucumber'

import { codeOf, commitToMain, complete, featureText, lineOf, linesOf, numbered, numberedFeature, placeOf, ruleLineNumbers, scenarioLineNumbers, shownAtLines, stageFeature } from './feature-document.ts'
import type { HookWorld } from './world.ts'
import { git, literal, shown } from './world.ts'

const RELEASE = placeOf('ci-workflow-release.feature')

// world.subject の .feature の、番号が 001 の要件
function first(world: HookWorld): string {
  return `${codeOf(world.subject)}-001`
}

// ファイル名と同じ形の識別子なら、1 つ前の番号までの要件を並べる。形の異なる識別子なら、002 までの要件を並べる
Given(/^`([\w-]+\.feature)` に、`(@[\w-]+)` を付与した要件が追加されている$/u, function (this: HookWorld, name: string, tag: string) {
  const file = placeOf(name)
  const code = codeOf(file)
  const count = tag.startsWith(`${code}-`) ? Number(tag.slice(code.length + 1)) - 1 : 2
  stageFeature(this, file, numberedFeature(file, count, [{ tag, scenarios: [] }]))
})

// project の名前か、project のディレクトリ
const DIRECTORIES = new Map([
  ['pecot-actions', 'packages/pecot-actions'],
  ['pecot-tools', 'plugins/pecot-tools'],
  ['pecot-workflow', 'plugins/pecot-workflow'],
  ['text-rules', 'libs/text-rules'],
  ['`tools/ci`', 'tools/ci'],
  ['`tools/docs-site`', 'tools/docs-site'],
])

Given(/^(pecot-[a-z]+|text-rules|`tools\/[\w-]+`) に、`([\w-]+\.feature)` が追加されている$/u, function (this: HookWorld, project: string, name: string) {
  const directory = DIRECTORIES.get(project)
  if (directory === undefined) throw new Error(`${project} のディレクトリが決まっていません`)
  stageFeature(this, `${directory}/features/${name}`, numberedFeature(name, 1))
})

Given(/^`([\w-]+\.feature)` に、番号が 001 (?:と|から) (\d{3}) (?:の|までの)要件がある$/u, function (this: HookWorld, name: string, last: string) {
  const file = placeOf(name)
  commitToMain(this, file, numberedFeature(file, Number(last)))
})

Given(/^`[\w-]+\.feature` に、識別子の無い要件が追加されている$/u, function (this: HookWorld) {
  const { length } = ruleLineNumbers(this)
  stageFeature(this, this.subject, numberedFeature(this.subject, length, [{ tag: '', scenarios: [] }]))
})

Given(/^`([\w-]+\.feature)` に、要件 `@[\w-]+-001` がある$/u, function (this: HookWorld, name: string) {
  const file = placeOf(name)
  commitToMain(this, file, numberedFeature(file, 1))
})

Given(/^その要件のシナリオに、`(@[\w-]+)` を付与している$/u, function (this: HookWorld, tag: string) {
  stageFeature(this, this.subject, featureText([{ tag: first(this), scenarios: [tag] }]))
})

Given('要件 `@CI-WORKFLOW-RELEASE-001` に、番号が 001 と 002 のシナリオがある', function (this: HookWorld) {
  const tag = `${codeOf(RELEASE)}-001`
  commitToMain(this, RELEASE, featureText([{ tag, scenarios: numbered(tag, 2) }]))
})

Given(/^`([\w-]+\.feature)` に、`@[\w-]+-001-001` と `@[\w-]+-001-002` のシナリオがある$/u, function (this: HookWorld, name: string) {
  const file = placeOf(name)
  const tag = `${codeOf(file)}-001`
  commitToMain(this, file, featureText([{ tag, scenarios: numbered(tag, 2) }]))
})

Given(/^(?:その要件|`[\w-]+\.feature`) ?に、識別子の無いシナリオが追加されている$/u, function (this: HookWorld) {
  const tag = first(this)
  stageFeature(this, this.subject, featureText([{ tag, scenarios: [...numbered(tag, 2), ''] }]))
})

Given(/^`([\w-]+\.feature)` の要件の外に、シナリオが追加されている$/u, function (this: HookWorld, name: string) {
  const file = placeOf(name)
  stageFeature(this, file, featureText([], [`${codeOf(file)}-001-001`]))
})

Given(/^以前にマージされた PR で、`([\w-]+\.feature)` の最後の要件 `@[\w-]+-(\d{3})` が削除されている$/u, function (this: HookWorld, name: string, last: string) {
  const file = placeOf(name)
  commitToMain(this, file, numberedFeature(file, Number(last)))
  commitToMain(this, file, numberedFeature(file, Number(last) - 1))
})

Given('以前にマージされた PR で、要件 `@CI-WORKFLOW-RELEASE-001` の最後のシナリオ `@CI-WORKFLOW-RELEASE-001-002` が削除されている', function (this: HookWorld) {
  const tag = `${codeOf(RELEASE)}-001`
  commitToMain(this, RELEASE, featureText([{ tag, scenarios: numbered(tag, 2) }]))
  commitToMain(this, RELEASE, featureText(complete(tag)))
})

Given('その要件に、`@CI-WORKFLOW-RELEASE-001-002` を付与したシナリオが追加されている', function (this: HookWorld) {
  const tag = first(this)
  stageFeature(this, RELEASE, featureText([{ tag, scenarios: numbered(tag, 2) }]))
})

Given('リポジトリに、main の最近の履歴だけがある', function (this: HookWorld) {
  commitToMain(this, RELEASE, numberedFeature(RELEASE, 1))
  commitToMain(this, RELEASE, numberedFeature(RELEASE, 2))
  const clone = path.join(this.directory, 'clone')
  git(this, ['clone', '-q', '--depth', '1', '--branch', 'main', pathToFileURL(this.repository).href, clone])
  this.repository = clone
  git(this, ['switch', '-q', '-c', 'topic'])
})

Given('`ci-workflow-release.feature` に、新しい番号の要件が追加されている', function (this: HookWorld) {
  stageFeature(this, RELEASE, numberedFeature(RELEASE, 3))
})

// 番号で終わる識別子の後の番号は、シナリオの番号
function shownForm(world: HookWorld, tags: readonly string[], prefix: string): void {
  const kind = /-\d{3}$/u.test(prefix) ? 'scenario' : 'requirement'
  shownAtLines(world, tags.map(tag => lineOf(world, tag)), `${kind} id must be ${prefix}-<number>`)
}

Then(/^`(@[\w-]+)` の行に、正しい形の `(@[\w-]+)-<番号>` が表示される$/u, function (this: HookWorld, tag: string, prefix: string) {
  shownForm(this, [tag], prefix)
})

Then(/^次の識別子の行に、正しい形の `(@[\w-]+)-<番号>` が表示される$/u, function (this: HookWorld, prefix: string, tags: DataTable) {
  shownForm(this, tags.raw().flat(), prefix)
})

Then(/^`[\w-]+\.feature` のパスの行に、正しい形の `([\w-]+)-<適用する範囲>-<機能>\.feature` が表示される$/u, function (this: HookWorld, project: string) {
  shownAtLines(this, [1], `.feature name must be ${project}-<scope>-<function>.feature`)
})

Then(literal('`ci-yml-release.feature` のパスの行に、使用できる種類の一覧が表示される'), function (this: HookWorld) {
  shownAtLines(this, [1], '.feature name has an unknown scope \'yml\'; use one of skill, mcp, workflow, action, hook, command, screen, function, all')
})

Then(/^`[\w-]+\.feature` のパスの行に、正しい配置先の `([\w/-]+)` が表示される$/u, function (this: HookWorld, directory: string) {
  shownAtLines(this, [1], `libs/ must have no .feature; move it to ${directory}`)
})

// 最後の要件に、削除済みの番号を付与しているか、識別子を付与していないかで、表示する文が異なる
Then(/^追加した要件に付与できる識別子として、`(@[\w-]+)` が表示される$/u, function (this: HookWorld, expected: string) {
  const line = ruleLineNumbers(this).at(-1) ?? 0
  const tag = linesOf(this).at(line - 2)?.trim() ?? ''
  if (tag === '') shownAtLines(this, [line], `requirement has no id; add ${expected}`)
  else shownAtLines(this, [line - 1], `requirement id '${tag}' was deleted from main; use ${expected}`)
})

Then(/^追加したシナリオに付与できる識別子として、`(@[\w-]+)` が表示される$/u, function (this: HookWorld, expected: string) {
  shownAtLines(this, scenarioLineNumbers(this).slice(-1), `scenario has no id; add ${expected}`)
})

Then('追加したシナリオの行に、シナリオが要件に属していないことが表示される', function (this: HookWorld) {
  shownAtLines(this, scenarioLineNumbers(this), 'scenario must be under a Rule')
})

Then('追加したシナリオに付与できる識別子として、`@CI-WORKFLOW-RELEASE-001-003` が、削除済みの識別子の行に表示される', function (this: HookWorld) {
  const tag = `${first(this)}-002`
  shownAtLines(this, [lineOf(this, tag)], `scenario id '${tag}' was deleted from main; use ${first(this)}-003`)
})

Then('main の履歴をすべて取得するコマンドが表示される', function (this: HookWorld) {
  shown(this, ['git fetch --unshallow origin +refs/heads/main:refs/remotes/origin/main'])
})
