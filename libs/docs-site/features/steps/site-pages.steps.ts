import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { Given, Then, When } from '@cucumber/cucumber'
import { parse } from 'yaml'
import { z } from 'zod'

import { open, readContents, site } from './site-layout.steps.js'
import { literal, REPO_ROOT } from './world.js'
import type { PageContents, PageMeasurement, RequirementsWorld } from './world.js'

// 定義書のディレクトリ。pecot-actions だけが `plugins/` の外にある
const INTERFACES: Readonly<Record<string, string>> = {
  'pecot-actions': 'libs/actions/interface',
  'pecot-tools': 'plugins/pecot-tools/interface',
  'pecot-visual': 'plugins/pecot-visual/interface',
  'pecot-workflow': 'plugins/pecot-workflow/interface',
}
const NARROW = 390
// 左側のメニューに載らないページ
const OUTSIDE_MENU = new Set(['search.html', 'genindex.html'])
// ロゴと GitHub のリンクは、画像だけで文字が無いので、名前の比較から除外する
const HEADER_LINKS = ['はじめに', 'インストール', 'ガイド', 'リファレンス']
const RELEASE_LINK = ['最新リリースを見る', '/pecot/'] as const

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

// サイトの中のパスにしたリンクの先。`#` の後ろは除外する
function pathsOf(links: readonly string[]): readonly string[] {
  return links.filter(link => link.startsWith('file:')).map(link => path.relative(site().output, fileURLToPath(link.split('#', 1)[0] ?? '')))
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

function isWithoutDevelopmentNotice({ notice, noticeLinks }: PageContents): boolean {
  return notice !== '開発バージョンのドキュメントです' || noticeLinks.every(link => link.join(' ') !== RELEASE_LINK.join(' '))
}

function menuPages(): readonly string[] {
  return site().pages.filter(page => !OUTSIDE_MENU.has(page))
}

function missingFromMenu(contents: PageContents): readonly string[] {
  const linked = new Set(pathsOf(contents.menuLinks))
  return menuPages().filter(page => !linked.has(page))
}

async function contentsAfter(world: RequirementsWorld, page: string, operate: (tab: Awaited<ReturnType<typeof open>>) => Promise<void>): Promise<void> {
  const tab = await open(NARROW, page)
  await operate(tab)
  const contents = await readContents(tab)
  world.attach(await tab.screenshot({ animations: 'disabled' }), 'image/png')
  await tab.close()
  world.pageContents = contents
}

Given(literal('定義書の MCP のツール `issue_check` に、使用例・引数・出力・エラーがある'), function () {
  assertDocumented('pecot-workflow', 'issue_check', 'PW-ISSUE-CHECK')
})

Given(literal('定義書の action `board sync` に、使用例・入力・出力・エラーがある'), function () {
  assertDocumented('pecot-actions', 'board sync', 'PA-BOARD-SYNC')
})

// 説明文を持つ `.feature` の場所
const FEATURE_FILES: Readonly<Record<string, string>> = {
  'board-sync.feature': 'libs/actions/features/board-sync.feature',
  'issue_check.feature': 'plugins/pecot-workflow/features/issue_check.feature',
  'pecot-review.feature': 'libs/actions/features/pecot-review.feature',
  'w-active.feature': 'plugins/pecot-workflow/features/w-active.feature',
}

Given(/^`([^`]+\.feature)` の `Feature:` の下に、次の説明文がある$/u, function (this: RequirementsWorld, file: string, documentString: string) {
  const lines = readFileSync(path.join(REPO_ROOT, FEATURE_FILES[file] ?? file), 'utf8').split('\n').map(line => line.trim())
  const start = lines.findIndex(line => line.startsWith('Feature:')) + 1
  const end = lines.findIndex((line, index) => index >= start && /^(?:@|Rule:|Scenario:|Background:)/u.test(line))
  assert.equal(lines.slice(start, end === -1 ? undefined : end).join(''), documentString.trim())
})

When(literal('利用者が、幅 390 px の画面で、MCP のツール `issue_check` のページを開き、ヘッダーのメニューのボタンを押す'), async function (this: RequirementsWorld, documentString: string) {
  await contentsAfter(this, documentString.trim(), async (tab) => {
    await tab.locator('header button').first().click()
    await tab.waitForFunction(() => (document.querySelector('#left-sidebar')?.getBoundingClientRect().left ?? -1) >= 0)
  })
})

When(literal('利用者が、検索に `issue_check` と入力する'), async function (this: RequirementsWorld, documentString: string) {
  const tab = await open(NARROW, 'index.html')
  await tab.setViewportSize({ width: 1440, height: 900 })
  await tab.locator('#search-input').fill(documentString.trim())
  await tab.locator('#search-input').press('Enter')
  await tab.locator('#search-results li a').first().waitFor()
  this.searchResults = await tab.locator('#search-results li a').evaluateAll(links => links.map(link => link instanceof HTMLAnchorElement ? link.href : ''))
  this.attach(await tab.screenshot({ animations: 'disabled' }), 'image/png')
  await tab.close()
})

Then(literal('ページの見出しに、「使用例」「引数」「出力」「エラー」が、この順にある'), function (this: RequirementsWorld) {
  assert.deepEqual(opened(this)[0]?.contents.headings.slice(0, 4), ['使用例', '引数', '出力', 'エラー'])
})

Then(literal('ページの見出しに、「使用例」「入力」「出力」「エラー」が、この順にある'), function (this: RequirementsWorld) {
  assert.deepEqual(opened(this)[0]?.contents.headings.slice(0, 4), ['使用例', '入力', '出力', 'エラー'])
})

Then(literal('「引数」の節に、定義書の `issue_check` のすべての引数の名前がある'), function (this: RequirementsWorld) {
  const shown = opened(this)[0]?.contents.parameters ?? []
  assert.deepEqual(parametersOf('pecot-workflow', 'issue_check').filter(name => !shown.includes(name)), [])
})

Then(literal('ページの右側に、ID `PW-ISSUE-CHECK` と、Group `pecot-workflow` と、Interface `MCP` を表示する'), function (this: RequirementsWorld) {
  assert.deepEqual(opened(this)[0]?.contents.about, ['ID', 'PW-ISSUE-CHECK', 'Group', 'pecot-workflow', 'Interface', 'MCP'])
})

Then(literal('どの一覧にも、その製品の定義書のすべてのツールと action へのリンクがある'), function (this: RequirementsWorld) {
  const missing = opened(this).flatMap(({ contents, page }) => {
    const product = path.basename(page, '-tools.html')
    const linked = new Set(pathsOf(contents.tableLinks))
    const expected = generatedOf(product).entries.filter(entry => entry.hidden !== true).map(entry => `_generated/${product}/${slugOf(entry.name)}.html`)
    return expected.filter(target => !linked.has(target))
  })
  assert.deepEqual(missing, [])
})

Then(literal('どのリンクの先にも、ページがある'), function (this: RequirementsWorld) {
  const targets = opened(this).flatMap(({ contents }) => pathsOf(contents.tableLinks))
  assert.deepEqual(targets.filter(target => !existsSync(path.join(site().output, target))), [])
})

Then(literal('どのページのヘッダーにも、「はじめに」「インストール」「ガイド」「リファレンス」のページへのリンクだけを、この順に表示する'), function (this: RequirementsWorld) {
  assert.deepEqual(failing(this, ({ headerLinks }) => headerLinks.filter(name => name !== '').join(' ') !== HEADER_LINKS.join(' ')), [])
})

Then(literal('どのページの左側のメニューにも、検索のページと索引のページを除く、すべてのページへのリンクがある'), function (this: RequirementsWorld) {
  assert.deepEqual(failing(this, contents => missingFromMenu(contents).length > 0), [])
})

Then(literal('検索のページと索引のページを除く、すべてのページへのリンクがあるメニューを表示する'), function (this: RequirementsWorld) {
  assert.deepEqual(missingFromMenu(this.pageContents), [])
})

Then(literal('メニューに、同じリンクが 2 つ以上無い'), function (this: RequirementsWorld) {
  const { menuLinks } = this.pageContents
  assert.deepEqual(menuLinks.filter((link, index) => menuLinks.indexOf(link) !== index), [])
})

Then(literal('検索の結果に、MCP のツール `issue_check` のページへのリンクがある'), function (this: RequirementsWorld) {
  const results = pathsOf(this.searchResults)
  assert.ok(results.includes('_generated/pecot-workflow/issue_check.html'), `検索の結果: ${results.join(' ')}`)
})

Then(literal('どのページの先頭にも、「開発バージョンのドキュメントです」と、リリース版へのリンクがある'), function (this: RequirementsWorld) {
  assert.deepEqual(failing(this, isWithoutDevelopmentNotice), [])
})

Then(literal('ページの先頭に、「プルリクエスト #123 のプレビューです」と、プルリクエスト #123 へのリンクと、リリース版へのリンクがある'), function (this: RequirementsWorld) {
  const contents = opened(this)[0]?.contents
  assert.deepEqual([contents?.notice, contents?.noticeLinks], [
    'プルリクエスト #123 のプレビューです',
    [['プルリクエストを開く', 'https://github.com/pecotcraft/pecot/pull/123'], RELEASE_LINK],
  ])
})

Then(literal('ページの先頭に、注意書きとリリース版へのリンクが無い'), function (this: RequirementsWorld) {
  const contents = opened(this)[0]?.contents
  assert.deepEqual([contents?.notice, contents?.noticeLinks], ['', []])
})

Then(literal('フッターのテストレポートへのリンクの後に、pecot-tools を含まないことを表示する'), function (this: RequirementsWorld) {
  assert.match(opened(this)[0]?.contents.footer ?? '', /テストレポート\s*（pecot-tools は含みません）/v)
})

Then(literal('画面より幅の広い本文の表は、どれも、表の領域の中で水平スクロールできる'), function (this: RequirementsWorld) {
  const wide = opened(this).flatMap(({ contents }) => contents.tables.filter(table => table.isWide))
  assert.ok(wide.length > 0, '画面より幅の広い表が 1 つも無い')
  assert.deepEqual(failing(this, ({ tables }) => tables.some(table => table.isWide && !table.isScrollable)), [])
})

Then(literal('本文のどの表も、キーボードでフォーカスを移動できる領域の中にある'), function (this: RequirementsWorld) {
  assert.deepEqual(failing(this, ({ tables }) => tables.some(table => !table.isFocusable)), [])
})

Then(literal('その領域が、支援技術が読み上げる名前を持つ'), function (this: RequirementsWorld) {
  assert.deepEqual(failing(this, ({ tables }) => tables.some(table => table.name === '')), [])
})

// 開いたページの本文の一覧にリンクのある、project の名前
function listedProjects(world: RequirementsWorld): readonly string[] {
  return opened(world).flatMap(({ contents }) => pathsOf(contents.listLinks)).map(link => path.basename(link, '.html'))
}

Then(literal('本文の一覧に、docs-site のページと living-docs のページへのリンクがある'), function (this: RequirementsWorld) {
  const listed = listedProjects(this)
  assert.deepEqual(['docs-site', 'living-docs'].filter(name => !listed.includes(name)), [], `一覧: ${listed.join(' ')}`)
})

Then(literal('本文の一覧に、interface-spec のページへのリンクは無い'), function (this: RequirementsWorld) {
  assert.ok(!listedProjects(this).includes('interface-spec'))
})

Then(literal('本文の一覧に、pecot-workflow・pecot-tools・pecot-visual・pecot-actions のページへのリンクがある'), function (this: RequirementsWorld) {
  const listed = opened(this).flatMap(({ contents }) => pathsOf(contents.listLinks))
  const expected = Object.keys(INTERFACES).map(name => `reference/tools/${name}.html`)
  assert.deepEqual(expected.filter(target => !listed.includes(target)), [], `一覧: ${listed.join(' ')}`)
})

function skillsOf(plugin: string): readonly string[] {
  return readdirSync(path.join(REPO_ROOT, 'plugins', plugin, 'skills')).toSorted((a, b) => a.localeCompare(b))
}

function hasConnector(plugin: string): boolean {
  return existsSync(path.join(REPO_ROOT, 'plugins', plugin, 'interface/generated.json'))
}

Given(literal('`plugins/pecot-coordinator/` に、スキルがある'), function () {
  assert.notDeepEqual(skillsOf('pecot-coordinator'), [])
})

Given(literal('`plugins/pecot-workflow/` に、スキルとコネクタがある'), function () {
  assert.notDeepEqual(skillsOf('pecot-workflow'), [])
  assert.equal(hasConnector('pecot-workflow'), true)
})

Given(literal('`plugins/pecot-coordinator/` に、スキルだけがある'), function () {
  assert.notDeepEqual(skillsOf('pecot-coordinator'), [])
  assert.equal(hasConnector('pecot-coordinator'), false)
})

Given(literal('`plugins/pecot-visual/skills/` に、`v-drawio`・`v-evidence`・`v-slidev` がある'), function () {
  assert.deepEqual(skillsOf('pecot-visual'), ['v-drawio', 'v-evidence', 'v-slidev'])
})

Then(literal('本文の一覧に、pecot-coordinator のページへのリンクが表示される'), function (this: RequirementsWorld) {
  const listed = opened(this).flatMap(({ contents }) => pathsOf(contents.listLinks))
  assert.ok(listed.includes('reference/tools/pecot-coordinator.html'), `一覧: ${listed.join(' ')}`)
})

Then(literal('本文に、「共通仕様」「スキル」「コネクタ」へのリンクが、この順に表示される'), function (this: RequirementsWorld) {
  assert.deepEqual(linkNames(this), ['共通仕様', 'スキル', 'コネクタ'])
})

Then(literal('本文に、「スキル」へのリンクだけが表示される'), function (this: RequirementsWorld) {
  assert.deepEqual(linkNames(this), ['スキル'])
})

Then(literal('一覧に、`v-drawio`・`v-evidence`・`v-slidev` のページへのリンクが表示される'), function (this: RequirementsWorld) {
  const targets = opened(this).flatMap(({ contents }) => pathsOf(contents.tableLinks))
  assert.deepEqual(targets, ['v-drawio', 'v-evidence', 'v-slidev'].map(name => `_generated/pecot-visual-skills/${name}.html`))
})

// 開いたページの本文のリンクの文字
function linkNames(world: RequirementsWorld): readonly string[] {
  return opened(world).flatMap(({ contents }) => contents.contentLinks.map(([name]) => name))
}

function assertLinked(world: RequirementsWorld, names: readonly string[]): void {
  const shown = linkNames(world)
  assert.deepEqual(names.filter(name => !shown.includes(name)), [], `本文のリンク: ${shown.join(' ')}`)
}

function assertNotLinked(world: RequirementsWorld, names: readonly string[]): void {
  const shown = linkNames(world)
  assert.deepEqual(names.filter(name => shown.includes(name)), [])
}

Then(literal('本文の一覧に、「インタフェース定義」「ファイル形式」「開発ツール」へのリンクは無い'), function (this: RequirementsWorld) {
  assertNotLinked(this, ['インタフェース定義', 'ファイル形式', '開発ツール'])
})

Then(literal('本文に、「共通仕様」「コネクタ」へのリンクがある'), function (this: RequirementsWorld) {
  assertLinked(this, ['共通仕様', 'コネクタ'])
})

Then(literal('本文に、「ツール一覧」へのリンクは無い'), function (this: RequirementsWorld) {
  assertNotLinked(this, ['ツール一覧'])
})

Then(literal('本文に、「ツール」「リソース」へのリンクがある'), function (this: RequirementsWorld) {
  assertLinked(this, ['ツール', 'リソース'])
})

Then(literal('本文に、「ツール」へのリンクがある'), function (this: RequirementsWorld) {
  assertLinked(this, ['ツール'])
})

Then(literal('本文に、「リソース」へのリンクは無い'), function (this: RequirementsWorld) {
  assertNotLinked(this, ['リソース'])
})

Then(literal('本文に、「共通仕様」「コネクタ」「ファイル形式」へのリンクがある'), function (this: RequirementsWorld) {
  assertLinked(this, ['共通仕様', 'コネクタ', 'ファイル形式'])
})

Then(literal('本文に、EvidenceSpec のページへのリンクがある'), function (this: RequirementsWorld) {
  const targets = opened(this).flatMap(({ contents }) => pathsOf(contents.contentLinks.map(([, href]) => href)))
  assert.ok(targets.includes('reference/tools/pecot-visual-evidence-spec.html'), `本文のリンク: ${targets.join(' ')}`)
})

Then(literal('題の直後の段落に、次の説明文が表示される'), function (this: RequirementsWorld, documentString: string) {
  assert.equal(opened(this)[0]?.contents.lead, documentString.trim())
})

Then(/^`([^`]+)` の行の「説明」に「([^」]+)」だけが表示される$/u, function (this: RequirementsWorld, name: string, description: string) {
  const rows = opened(this).flatMap(({ contents }) => contents.descriptionRows).filter(row => row.cells.includes(name))
  assert.deepEqual(rows.map(row => row.description), [description])
})
