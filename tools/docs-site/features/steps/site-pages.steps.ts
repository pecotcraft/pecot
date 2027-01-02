import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'
import { parse } from 'yaml'
import { z } from 'zod'

import { INDEX_PAGE, pagePath, SEARCH_PAGE } from './pages.js'
import { DESKTOP, open, pathsOf, readContents, siteOf } from './site-layout.steps.js'
import { literal, REPO_ROOT } from './world.js'
import type { PageContents, PageMeasurement, RequirementsWorld } from './world.js'

// 定義書のディレクトリ。pecot-actions だけが `plugins/` の外にある
const INTERFACES: Readonly<Record<string, string>> = {
  'pecot-actions': 'packages/pecot-actions/interface',
  'pecot-tools': 'plugins/pecot-tools/interface',
  'pecot-visual': 'plugins/pecot-visual/interface',
  'pecot-workflow': 'plugins/pecot-workflow/interface',
}
// 左側のメニューに載らないページ
const OUTSIDE_MENU = new Set([SEARCH_PAGE, INDEX_PAGE])
// ロゴと GitHub のリンクは、画像だけで文字が無いので、名前の比較から除外する
const HEADER_LINKS = ['はじめに', 'インストール', 'ガイド', 'リファレンス']
const RELEASE_LINK = ['最新リリースを見る', '/pecot/'] as const
const PREVIEW_LINK = ['プルリクエストを開く', 'https://github.com/pecotcraft/pecot/pull/123'] as const
const DEVELOPMENT_NOTICE = '開発バージョンのドキュメントです'

const VISUAL_SKILLS = ['v-drawio', 'v-evidence', 'v-slidev']

const unknowns = z.array(z.unknown())
const inputSchema = z.object({ properties: z.record(z.string(), z.unknown()).optional() })
const generatedEntrySchema = z.object({ name: z.string(), hidden: z.boolean().optional(), input: inputSchema.optional() })
const generatedSchema = z.object({ entries: z.array(generatedEntrySchema) })
const authoredEntrySchema = z.object({ examples: unknowns.optional(), exit_status: unknowns.optional(), output: z.unknown().optional(), mcp_output: z.unknown().optional() })
const authoredSchema = z.object({ entries: z.record(z.string(), authoredEntrySchema) })

function generatedOf(product: string): z.infer<typeof generatedSchema> {
  const file = path.join(REPO_ROOT, INTERFACES[product] ?? '', 'generated.json')
  return generatedSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
}

function parametersOf(product: string, name: string): readonly string[] {
  const entry = generatedOf(product).entries.find(candidate => candidate.name === name)
  return Object.keys(entry?.input?.properties ?? {})
}

// 定義書の項目に、使用例・引数・出力・エラーの 4 つがあるかを確認する
function assertDocumented(product: string, name: string, id: string): void {
  const file = path.join(REPO_ROOT, INTERFACES[product] ?? '', 'authored.yaml')
  const entry = authoredSchema.parse(parse(readFileSync(file, 'utf8'))).entries[id]
  const counts = [entry?.examples?.length ?? 0, parametersOf(product, name).length, entry?.exit_status?.length ?? 0]
  assert.ok(counts.every(count => count > 0) && (entry?.output ?? entry?.mcp_output) !== undefined, `${id} の使用例・引数・エラーの数: ${counts.join(' ')}`)
}

// ページの名前（`issue_check.html`）のもとになる、定義書の項目の名前
function slugOf(name: string): string {
  return name.toLowerCase().replaceAll(/[^a-z0-9_.]+/gv, '-')
}

function opened(world: RequirementsWorld): readonly PageMeasurement[] {
  assert.notDeepEqual(world.measurements, [], 'When の step が、ページを 1 つも開いていない')
  return world.measurements
}

// 条件に当てはまるページの一覧
function failing(world: RequirementsWorld, isFailing: (contents: PageContents, page: string) => boolean): readonly string[] {
  return opened(world).filter(({ contents, page }) => isFailing(contents, page)).map(({ page }) => page)
}

function hasReleaseLink({ noticeLinks }: PageContents): boolean {
  return noticeLinks.some(link => link.join(' ') === RELEASE_LINK.join(' '))
}

function missingFromMenu(world: RequirementsWorld, contents: PageContents): readonly string[] {
  const linked = new Set(pathsOf(world, contents.menuLinks))
  return siteOf(world).pages.filter(page => !OUTSIDE_MENU.has(page) && !linked.has(page))
}

Given(literal('インタフェース定義書の `issue_check` の項目に、使用例・引数・出力・エラーがある'), function () {
  assertDocumented('pecot-workflow', 'issue_check', 'PW-ISSUE-CHECK')
})

Given(literal('インタフェース定義書の `board sync` の項目に、使用例・入力・出力・エラーがある'), function () {
  assertDocumented('pecot-actions', 'board sync', 'PA-BOARD-SYNC')
})

// 説明文を持つ `.feature` の場所
const FEATURE_FILES: Readonly<Record<string, string>> = {
  'board sync': 'packages/pecot-actions/features/pa-action-board-sync.feature',
  'issue_check': 'plugins/pecot-workflow/features/pw-mcp-issue-check.feature',
  'pecot-review': 'packages/pecot-actions/features/pa-workflow-pecot-review.feature',
  'w-active': 'plugins/pecot-workflow/features/pw-skill-active.feature',
}

function descriptionOf(name: string): string {
  const file = FEATURE_FILES[name]
  assert.ok(file, `${name} の .feature の場所が無い`)
  const lines = readFileSync(path.join(REPO_ROOT, file), 'utf8').split('\n').map(line => line.trim())
  const start = lines.findIndex(line => line.startsWith('Feature:')) + 1
  const end = lines.findIndex((line, index) => index >= start && /^(?:@|Rule:|Scenario:|Background:)/u.test(line))
  return lines.slice(start, end === -1 ? undefined : end).join('')
}

Given(/^`([^`]+)` の説明文の最初に、「([^」]+)」の文がある$/u, function (this: RequirementsWorld, name: string, sentence: string) {
  assert.ok(descriptionOf(name).startsWith(sentence), `${name} の説明文: ${descriptionOf(name)}`)
  this.description = sentence
})

Given(/^`([^`]+)` の説明文の 2 番目に、「([^」]+)」の文がある$/u, function (this: RequirementsWorld, name: string, sentence: string) {
  this.description += sentence
  assert.equal(descriptionOf(name), this.description)
})

When(literal('利用者が、ヘッダーのメニューのボタンを押す'), async function (this: RequirementsWorld) {
  const [opened] = this.openTabs
  assert.ok(opened, 'Given の step が、ページを開いていない')
  await opened.tab.locator('header button').first().click()
  await opened.tab.waitForFunction(() => (document.querySelector('#left-sidebar')?.getBoundingClientRect().left ?? -1) >= 0)
  this.pageContents = await readContents(opened.tab)
  this.attach(await opened.tab.screenshot({ animations: 'disabled' }), 'image/png')
})

When(literal('利用者が、ドキュメントサイトで `issue_check` を検索する'), async function (this: RequirementsWorld) {
  const tab = await open(siteOf(this), DESKTOP, pagePath('トップページ'))
  await tab.locator('#search-input').fill('issue_check')
  await tab.locator('#search-input').press('Enter')
  await tab.locator('#search-results li a').first().waitFor()
  this.searchResults = await tab.locator('#search-results li a').evaluateAll(links => links.map(link => link instanceof HTMLAnchorElement ? link.href : ''))
  this.attach(await tab.screenshot({ animations: 'disabled' }), 'image/png')
  await tab.close()
})

Then(/^(「.+」)の見出しが、この順に表示される$/u, function (this: RequirementsWorld, names: string) {
  const expected = quoted(names)
  assert.deepEqual(opened(this)[0]?.contents.headings.slice(0, expected.length), expected)
})

Then(literal('「引数」の見出しの下に、`issue_check` のすべての引数の名前が表示される'), function (this: RequirementsWorld) {
  const shown = opened(this)[0]?.contents.parameters ?? []
  assert.deepEqual(parametersOf('pecot-workflow', 'issue_check').filter(name => !shown.includes(name)), [])
})

// ページの右側の、項目の名前と値
function aboutOf(world: RequirementsWorld): readonly (readonly string[])[] {
  const about = opened(world)[0]?.contents.about ?? []
  return Array.from({ length: Math.ceil(about.length / 2) }, (_, index) => about.slice(index * 2, index * 2 + 2))
}

Then(literal('ページの右側に、「ID」「Group」「Interface」の 3 つの項目だけが表示される'), function (this: RequirementsWorld) {
  assert.deepEqual(aboutOf(this).map(([name]) => name), ['ID', 'Group', 'Interface'])
})

Then(/^ページの右側の「([^」]+)」に、`([^`]+)` が表示される$/u, function (this: RequirementsWorld, name: string, value: string) {
  assert.deepEqual(aboutOf(this).filter(([shown]) => shown === name), [[name, value]])
})

Then(literal('どの一覧にも、その製品の定義書にあるすべてのツールと action へのリンクが表示される'), function (this: RequirementsWorld) {
  const missing = opened(this).flatMap(({ contents, page }) => {
    const product = path.basename(page, '-tools.html')
    const linked = new Set(pathsOf(this, contents.tableLinks))
    const expected = generatedOf(product).entries.filter(entry => entry.hidden !== true).map(entry => `_generated/${product}/${slugOf(entry.name)}.html`)
    return expected.filter(target => !linked.has(target))
  })
  assert.deepEqual(missing, [])
})

Then(literal('どのリンクの先にも、ページがある'), function (this: RequirementsWorld) {
  const targets = opened(this).flatMap(({ contents }) => pathsOf(this, contents.tableLinks))
  assert.deepEqual(targets.filter(target => !existsSync(path.join(siteOf(this).output, target))), [])
})

Then(literal('どのページのヘッダーにも、「はじめに」「インストール」「ガイド」「リファレンス」へのリンクだけが、この順に表示される'), function (this: RequirementsWorld) {
  assert.deepEqual(failing(this, ({ headerLinks }) => headerLinks.filter(name => name !== '').join(' ') !== HEADER_LINKS.join(' ')), [])
})

Then(literal('どのページの左側のメニューにも、検索と索引のページを除く、すべてのページへのリンクが表示される'), function (this: RequirementsWorld) {
  assert.deepEqual(failing(this, contents => missingFromMenu(this, contents).length > 0), [])
})

Then(literal('メニューに、検索と索引のページを除く、すべてのページへのリンクが表示される'), function (this: RequirementsWorld) {
  assert.deepEqual(missingFromMenu(this, this.pageContents), [])
})

Then(literal('メニューに、同じリンクが 2 つ以上表示されない'), function (this: RequirementsWorld) {
  const { menuLinks } = this.pageContents
  assert.deepEqual(menuLinks.filter((link, index) => menuLinks.indexOf(link) !== index), [])
})

Then(literal('検索の結果に、MCP のツール `issue_check` のページへのリンクが表示される'), function (this: RequirementsWorld) {
  const results = pathsOf(this, this.searchResults)
  assert.ok(results.includes(pagePath('MCP のツール `issue_check` のページ')), `検索の結果: ${results.join(' ')}`)
})

Then(literal('どのページの先頭にも、「開発バージョンのドキュメントです」が表示される'), function (this: RequirementsWorld) {
  assert.deepEqual(failing(this, ({ notice }) => notice !== DEVELOPMENT_NOTICE), [])
})

Then(literal('どのページの先頭にも、リリース版へのリンクが表示される'), function (this: RequirementsWorld) {
  assert.deepEqual(failing(this, contents => !hasReleaseLink(contents)), [])
})

Then(literal('ページの先頭に、「プルリクエスト #123 のプレビューです」が表示される'), function (this: RequirementsWorld) {
  assert.equal(opened(this)[0]?.contents.notice, 'プルリクエスト #123 のプレビューです')
})

Then(literal('ページの先頭に、プルリクエスト #123 へのリンクが表示される'), function (this: RequirementsWorld) {
  assert.deepEqual(opened(this)[0]?.contents.noticeLinks[0], PREVIEW_LINK)
})

Then(literal('ページの先頭に、リリース版へのリンクが表示される'), function (this: RequirementsWorld) {
  assert.deepEqual(opened(this)[0]?.contents.noticeLinks.slice(1), [RELEASE_LINK])
})

Then(literal('ページの先頭に、リリース版でないことの注意書きが表示されない'), function (this: RequirementsWorld) {
  assert.equal(opened(this)[0]?.contents.notice, '')
})

Then(literal('ページの先頭に、リリース版へのリンクが表示されない'), function (this: RequirementsWorld) {
  assert.deepEqual(opened(this)[0]?.contents.noticeLinks, [])
})

Then(literal('フッターのテストレポートへのリンクの後に、「pecot-tools は含みません」が表示される'), function (this: RequirementsWorld) {
  assert.match(opened(this)[0]?.contents.footer ?? '', /テストレポート\s*（pecot-tools は含みません）/v)
})

Then(literal('画面より幅の広い本文の表は、どれも、表の領域の中で水平スクロールできる'), function (this: RequirementsWorld) {
  const wide = opened(this).flatMap(({ contents }) => contents.tables.filter(table => table.isWide))
  assert.ok(wide.length > 0, '画面より幅の広い表が 1 つも無い')
  assert.deepEqual(failing(this, ({ tables }) => tables.some(table => table.isWide && !table.isScrollable)), [])
})

Then(literal('本文のどの表の領域にも、キーボードでフォーカスを移動できる'), function (this: RequirementsWorld) {
  assert.deepEqual(failing(this, ({ tables }) => tables.some(table => !table.isFocusable)), [])
})

Then(literal('本文のどの表の領域にも、支援技術の読み上げに使用される名前がある'), function (this: RequirementsWorld) {
  assert.deepEqual(failing(this, ({ tables }) => tables.some(table => table.name === '')), [])
})

function skillsOf(plugin: string): readonly string[] {
  return readdirSync(path.join(REPO_ROOT, 'plugins', plugin, 'skills')).toSorted((a, b) => a.localeCompare(b))
}

function hasConnector(plugin: string): boolean {
  return existsSync(path.join(REPO_ROOT, 'plugins', plugin, 'interface/generated.json'))
}

Given(/^(pecot-[a-z]+) に、スキルがある$/u, function (plugin: string) {
  assert.notDeepEqual(skillsOf(plugin), [])
})

Given(/^(pecot-[a-z]+) に、コネクタが(ある|無い)$/u, function (plugin: string, state: string) {
  assert.equal(hasConnector(plugin), state === 'ある')
})

Given(literal('pecot-visual に、スキル `v-drawio`・`v-evidence`・`v-slidev` がある'), function () {
  assert.deepEqual(skillsOf('pecot-visual'), VISUAL_SKILLS)
})

Then(literal('一覧に、`v-drawio`・`v-evidence`・`v-slidev` のページへのリンクが表示される'), function (this: RequirementsWorld) {
  const targets = opened(this).flatMap(({ contents }) => pathsOf(this, contents.tableLinks))
  assert.deepEqual(targets, VISUAL_SKILLS.map(name => `_generated/pecot-visual-skills/${name}.html`))
})

// 「A」「B」の形の文字を、名前の一覧にする
function quoted(text: string): readonly string[] {
  return text.matchAll(/「([^」]+)」/gu).map(match => match[1] ?? '').toArray()
}

// 開いたページの本文のリンクの文字
function linkNames(world: RequirementsWorld): readonly string[] {
  return opened(world).flatMap(({ contents }) => contents.contentLinks.map(([name]) => name))
}

Then(/^本文に、(「.+」)へのリンクが表示される$/u, function (this: RequirementsWorld, names: string) {
  const shown = linkNames(this)
  assert.deepEqual(quoted(names).filter(name => !shown.includes(name)), [], `本文のリンク: ${shown.join(' ')}`)
})

Then(/^本文に、(「.+」)へのリンクが表示されない$/u, function (this: RequirementsWorld, names: string) {
  const shown = linkNames(this)
  assert.deepEqual(quoted(names).filter(name => shown.includes(name)), [])
})

Then(/^本文に、(「.+」)へのリンクだけが(?:、この順に)?表示される$/u, function (this: RequirementsWorld, names: string) {
  assert.deepEqual(linkNames(this), quoted(names))
})

Then(literal('本文に、EvidenceSpec のページへのリンクが表示される'), function (this: RequirementsWorld) {
  const targets = opened(this).flatMap(({ contents }) => pathsOf(this, contents.contentLinks.map(([, href]) => href)))
  assert.ok(targets.includes(pagePath('EvidenceSpec のページ')), `本文のリンク: ${targets.join(' ')}`)
})

Then(literal('題の直後に、説明文の 2 つの文が表示される'), function (this: RequirementsWorld) {
  assert.notEqual(this.description, '', 'Given の step が、説明文を確認していない')
  assert.equal(opened(this)[0]?.contents.lead, this.description)
})

Then(/^`([^`]+)` の行の「説明」に、「([^」]+)」だけが表示される$/u, function (this: RequirementsWorld, name: string, description: string) {
  const rows = opened(this).flatMap(({ contents }) => contents.descriptionRows).filter(row => row.cells.includes(name))
  assert.deepEqual(rows.map(row => row.description), [description])
})
