/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { assertNotWaited } from './concurrency.js'
import { assertNoticed, ensureProject, projectOf, useInstalledHook } from './hook-notice.js'
import { inWork, useInProcess } from './in-process-server.js'
import { invokeTool, isRecord, parseInput, resultOf, structuredOf } from './tool-call.js'
import { createProjectDirectory } from './visual.js'

const PROJECT = '/work/talk'
const THEME_PACKAGE = 'slidev-theme-pecotv-test-declared'
const CONTEXT_MAX_BYTES = 3500

const LEGACY_PANEL_SECTIONS = [
  'status: \'deprecated\'',
  'best_practices:\n  - \'新しい資料では選ばない\'',
  'anti_patterns:\n  - \'候補に数える\'',
]
const PLAIN_SECTIONS = [
  'best_practices:\n  - \'1 枚で伝える内容を 1 つに絞る\'',
  'anti_patterns:\n  - \'見出しに文章を書く\'',
]
const FLAT_PRACTICES = 'best_practices:\n- \'1 枚で伝える内容を 1 つに絞る\'\n# 図の決まり\n- \'図に番号を付ける\''
const FLAT_ANTI_PATTERNS = 'anti_patterns:\n- \'見出しに文章を書く\''
const FLAT_COMMENT = '# 避ける書き方'
const MEMO_PRACTICES = 'best_practices:\n  - \'要点を 3 つまでにする\''
const MEMO_ANTI_PATTERNS = 'anti_patterns:\n  - \'本文を貼り付ける\''
const BROKEN_REFERENCE = 'best_practices:\n  - 項目\nanti_patterns\n'
const NOT_PROVIDED = 'layout conventions not provided'
const LONG_PRACTICES = ['best_practices:', ...Array.from({ length: 100 }, (_, index) => `  - '長い規約の項目 ${String(index + 1)} は、上限を超える量の確認に使う'`)]

// file_brief を呼び出す直前の、ページと参照の YAML の内容
const before = new WeakMap<AssertWorld, ReadonlyMap<string, string>>()

function themeReference(project: string, layout: string): string {
  return path.join(project, 'node_modules', THEME_PACKAGE, 'references', `${layout}.yaml`)
}

function projectReference(project: string, layout: string): string {
  return path.join(project, 'references', `${layout}.yaml`)
}

function writeText(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
}

function writePage(project: string, page: string, layout?: string): void {
  writeText(path.join(project, page), ['---', ...(layout === undefined ? [] : [`layout: ${layout}`]), 'heading: 見出し', '---', ''].join('\n'))
}

async function runFileBrief(world: AssertWorld, block: string): Promise<void> {
  await invokeTool(world, 'file_brief', parseInput(block.includes('<Slidev のプロジェクト>') ? block.replaceAll('<Slidev のプロジェクト>', () => projectOf(world)) : block))
}

// 入力が /work/talk を指す Scenario では、Given が Slidev のプロジェクトをそのディレクトリに作成する
function projectForInput(world: AssertWorld, block: string): string {
  return block.includes('<Slidev のプロジェクト>') ? projectOf(world) : inWork(world, PROJECT)
}

async function createProject(world: AssertWorld): Promise<string> {
  const directory = await createProjectDirectory(world, { name: 'talk', themeName: 'theme' })
  useInProcess(world)
  return directory
}

function contextOf(world: AssertWorld): string {
  const output = structuredOf(world)['hookSpecificOutput']
  const context = isRecord(output) ? output['additionalContext'] : undefined
  if (typeof context !== 'string') throw new TypeError(`additionalContext がありません: ${JSON.stringify(resultOf(world))}`)
  return context
}

// 1 件目が YAML のパス、2 件目からが規約の節
function blocksOf(world: AssertWorld): readonly string[] {
  return contextOf(world).split('\n\n', 10)
}

function linesOf(text: string): readonly string[] {
  return text.split('\n', 1000)
}

function longText(yaml: string): string {
  return brief(yaml, [LONG_PRACTICES.join('\n')])
}

function brief(yaml: string, sections: readonly string[]): string {
  return [`${yaml}:`, ...sections].join('\n\n')
}

// ---- 規約の節を返す ----

function requireKeys(yaml: string, keys: readonly string[]): void {
  const source = readFileSync(yaml, 'utf8')
  const missing = keys.filter(key => !source.includes(`\n${key}:`))
  if (missing.length > 0) throw new Error(`${yaml} に ${missing.join('・')} の節がありません`)
}

Given('テーマの `legacy-panel` の参照の YAML に、規約の節の `status`・`best_practices`・`anti_patterns` が記述されている', async function (this: AssertWorld) {
  const project = await ensureProject(this)
  useInstalledHook(this)
  requireKeys(themeReference(project, 'legacy-panel'), ['status', 'best_practices', 'anti_patterns'])
})

Given('同じ YAML に、規約ではない節の `props` と `examples` も記述されている', function (this: AssertWorld) {
  requireKeys(themeReference(projectOf(this), 'legacy-panel'), ['props', 'examples'])
})

Given(/^Slidev のプロジェクトの `references\/flat\.yaml` の `best_practices` に、字下げの無い箇条書きの項目が 2 つあり、項目の間に行頭からのコメントがある$/, async function (this: AssertWorld) {
  writeText(projectReference(await ensureProject(this), 'flat'), `layout: 'flat'\n${FLAT_PRACTICES}\n`)
})

Given('`best_practices` の後ろに、行頭からのコメントと、`anti_patterns` の節が続く', function (this: AssertWorld) {
  appendFileSync(projectReference(projectOf(this), 'flat'), `\n${FLAT_COMMENT}\n${FLAT_ANTI_PATTERNS}\n`)
})

Given(/^Slidev のプロジェクトの `references\/memo\.yaml` に、規約の節は `best_practices` だけが記述されている$/, async function (this: AssertWorld) {
  writeText(projectReference(await ensureProject(this), 'memo'), `layout: 'memo'\n\n${MEMO_PRACTICES}\n`)
})

Given(/^`layout: memo` のページ `pages\/memo\.md` の編集で、`file_brief` が 1 回実行されている$/, async function (this: AssertWorld) {
  const project = projectOf(this)
  writePage(project, 'pages/memo.md', 'memo')
  await runFileBrief(this, '{"file_path": "<Slidev のプロジェクト>/pages/memo.md", "cwd": "<Slidev のプロジェクト>"}')
  if (contextOf(this) !== brief(projectReference(project, 'memo'), [MEMO_PRACTICES])) throw new Error(`1 回目の結果が best_practices だけではありません: ${contextOf(this)}`)
})

Given(/^その後に、MCP サーバを再起動せずに、`references\/memo\.yaml` に `anti_patterns` の節が追加されている$/, function (this: AssertWorld) {
  appendFileSync(projectReference(projectOf(this), 'memo'), `\n${MEMO_ANTI_PATTERNS}\n`)
})

Given(/^Slidev のプロジェクトの `references\/long\.yaml` の `best_practices` に、合計で 3500 バイトを超える項目が記述されている$/, async function (this: AssertWorld) {
  const section = LONG_PRACTICES.join('\n')
  if (Buffer.byteLength(section) <= CONTEXT_MAX_BYTES) throw new Error('項目の合計が 3500 バイトを超えていません')
  writeText(projectReference(await ensureProject(this), 'long'), `layout: 'long'\n\n${section}\n`)
})

// ---- 規約の無いファイル ----

Given('Slidev のプロジェクトに `slides.md` がある', async function (this: AssertWorld) {
  if (!existsSync(path.join(await ensureProject(this), 'slides.md'))) throw new Error('Slidev のプロジェクトに slides.md がありません')
})

Given(/^Slidev のプロジェクトのページ `pages\/no-layout\.md` のフロントマターに `layout` が無い$/, async function (this: AssertWorld) {
  writePage(await ensureProject(this), 'pages/no-layout.md')
})

Given('テーマと Slidev のプロジェクトのどちらにも、`no-such-layout.yaml` は無い', function (this: AssertWorld) {
  const project = projectOf(this)
  const found = [themeReference(project, 'no-such-layout'), projectReference(project, 'no-such-layout')].filter(file => existsSync(file))
  if (found.length > 0) throw new Error(`参照の YAML があります: ${found.join('・')}`)
})

Given(/^Slidev のプロジェクトに `layout: ([\w-]+)` のページ `(pages\/[\w-]+\.md)` がある$/, async function (this: AssertWorld, layout: string, page: string) {
  writePage(await ensureProject(this), page, layout)
})

// ---- 規約を取得できない原因 ----

Given(/^`\/work\/talk` に `layout: ([\w-]+)` のページ `(pages\/[\w-]+\.md)` がある$/, function (this: AssertWorld, layout: string, page: string) {
  writePage(inWork(this, PROJECT), page, layout)
})

Given(/^Slidev のプロジェクト `\/work\/talk` の `references\/broken\.yaml` に、構文の誤りがある$/, async function (this: AssertWorld) {
  writeText(projectReference(await createProject(this), 'broken'), BROKEN_REFERENCE)
})

Given('テーマの `plain` の参照の YAML に、規約の節が記述されている', function (this: AssertWorld) {
  requireKeys(themeReference(inWork(this, PROJECT), 'plain'), ['best_practices', 'anti_patterns'])
})

Given(/^Slidev のプロジェクト `\/work\/talk` のテーマの `pecot-theme\.json` に、JSON の構文の誤りがある$/, async function (this: AssertWorld) {
  const project = await createProject(this)
  writePage(project, 'pages/cover.md', 'plain')
  writeText(path.join(project, 'node_modules', THEME_PACKAGE, 'pecot-theme.json'), '{ "layouts": ')
})

// ---- 編集とフックの実行 ----

When(/^エージェントが ?(.*)`([\w/-]+\.md)` を(作成|編集|もう一度編集)し、フックが次の入力で `file_brief` を実行する$/, async function (this: AssertWorld, page: string, file: string, action: string, block: string) {
  const project = projectForInput(this, block)
  const layout = /layout: ([\w-]+)/.exec(page)?.[1]
  const edited = path.join(project, file)
  if (action === '作成') writePage(project, file, layout)
  else appendFileSync(edited, '\n追記した本文です。\n')
  const watched = [edited, ...(layout === undefined ? [] : [themeReference(project, layout), projectReference(project, layout)])].filter(candidate => existsSync(candidate))
  before.set(this, new Map(watched.map(candidate => [candidate, readFileSync(candidate, 'utf8')])))
  await runFileBrief(this, block)
})

When(/^エージェントが `(pages\/sales\.md)` のフロントマターに `(heading: [^`]+)` と記述し、フックが次の入力で `file_brief` を実行する$/, async function (this: AssertWorld, page: string, heading: string, block: string) {
  writeText(path.join(projectForInput(this, block), page), `---\nlayout: plain\n${heading}\n---\n`)
  await runFileBrief(this, block)
})

Then('結果の `hookSpecificOutput.additionalContext` に、参照の YAML のパスが記載される', function (this: AssertWorld) {
  assert.equal(linesOf(contextOf(this))[0], `${themeReference(projectOf(this), 'legacy-panel')}:`)
})

Then('`status`・`best_practices`・`anti_patterns` の節が、YAML の記述と同じ文字列で記載される', function (this: AssertWorld) {
  assert.deepEqual(blocksOf(this).slice(1), LEGACY_PANEL_SECTIONS)
})

Then('`props` と `examples` の節は記載されない', function (this: AssertWorld) {
  assert.doesNotMatch(contextOf(this), /^(?:props|examples):/m)
})

Then('ページと参照の YAML の内容は変わらない', function (this: AssertWorld) {
  const saved = before.get(this) ?? new Map<string, string>()
  assert.notEqual(saved.size, 0)
  assert.deepEqual(new Map(saved.keys().map(file => [file, readFileSync(file, 'utf8')])), saved)
})

Then('結果の `additionalContext` に、`best_practices` の 2 つの項目とその間のコメントが、YAML の記述と同じ文字列で記載される', function (this: AssertWorld) {
  assert.equal(blocksOf(this)[1], FLAT_PRACTICES)
})

Then('`anti_patterns` の節も記載され、その直前のコメントは記載されない', function (this: AssertWorld) {
  assert.deepEqual({ section: blocksOf(this)[2], comment: contextOf(this).includes(FLAT_COMMENT) }, { section: FLAT_ANTI_PATTERNS, comment: false })
})

Then('結果の `additionalContext` に、`best_practices` と `anti_patterns` の両方の節が記載される', function (this: AssertWorld) {
  const yaml = projectReference(projectOf(this), 'memo')
  assert.equal(contextOf(this), brief(yaml, [MEMO_PRACTICES, MEMO_ANTI_PATTERNS]))
})

// 上限に収まる行を、実装とは別に、全文の先頭からの行の合計で求める
function expectedLongBody(yaml: string): readonly string[] {
  const lines = linesOf(longText(yaml))
  return lines.filter((_, index) => Buffer.byteLength(lines.slice(0, index + 1).join('\n')) <= CONTEXT_MAX_BYTES)
}

Then('結果の `additionalContext` に、参照の YAML のパスと、3500 バイトに収まる行までが、YAML の記述と同じ文字列で記載される', function (this: AssertWorld) {
  const yaml = projectReference(projectOf(this), 'long')
  assert.deepEqual(linesOf(contextOf(this)).slice(0, -1), expectedLongBody(yaml))
})

Then('`additionalContext` の最後の行に、省略した行数が記載される', function (this: AssertWorld) {
  const yaml = projectReference(projectOf(this), 'long')
  const omitted = linesOf(longText(yaml)).length - expectedLongBody(yaml).length
  assert.equal(linesOf(contextOf(this)).at(-1), `Truncated at 3500 bytes: ${String(omitted)} more lines not shown.`)
})

Then(/^結果の `isError` が `true` にならず、`structuredContent` が `\{\}` になる$/, function (this: AssertWorld) {
  assert.deepEqual({ failed: resultOf(this)['isError'] === true, structured: structuredOf(this) }, { failed: false, structured: {} })
})

Then('実行中のツールが完了する前に、結果の `additionalContext` に `plain` の規約の節が記載される', function (this: AssertWorld) {
  assertNotWaited(this)
  const yaml = themeReference(projectOf(this), 'plain')
  assert.equal(contextOf(this), brief(yaml, PLAIN_SECTIONS))
})

Then('結果の `additionalContext` に、`plain` の規約の節が記載される', function (this: AssertWorld) {
  const yaml = themeReference(inWork(this, PROJECT), 'plain')
  assert.equal(contextOf(this), brief(yaml, PLAIN_SECTIONS))
})

// ---- 規約を取得できない理由の通知 ----

Then('結果の `additionalContext` に、規約を取得できないこと・理由 `theme-unlinked`・`slide_sync` の実行の案内が記載される', function (this: AssertWorld) {
  assertNoticed(this, [NOT_PROVIDED, '(reason: theme-unlinked)', 'Relinking node_modules with slide_sync (node_modules_only: true) restores it.'])
})

Then(/^結果の `additionalContext` に、規約を取得できないこと・`references\/broken\.yaml` のパス・YAML の誤りの内容が記載される$/, function (this: AssertWorld) {
  assertNoticed(this, [NOT_PROVIDED, projectReference(inWork(this, PROJECT), 'broken'), 'Implicit map keys need to be followed by map values at line 3'])
})

Then(/^結果の `additionalContext` に、規約を取得できないこと・`pages\/sales\.md` のパス・行番号と誤りの内容が記載される$/, function (this: AssertWorld) {
  assertNoticed(this, [NOT_PROVIDED, path.join(inWork(this, PROJECT), 'pages', 'sales.md'), 'line 3: bad indentation of a mapping entry'])
})

Then('結果の `additionalContext` に、`pecot-theme.json` の誤りが記載される', function (this: AssertWorld) {
  assertNoticed(this, [NOT_PROVIDED, 'pecot-theme.json', 'JSON'])
})
