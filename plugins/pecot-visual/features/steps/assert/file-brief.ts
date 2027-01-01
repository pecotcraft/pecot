/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { assertNotWaited } from './concurrency.js'
import { assertNoticed, editOf, editPage, editProjectFile, ensureProject, projectOf, runHook } from './hook-notice.js'
import { isRecord, resultOf, structuredOf } from './tool-call.js'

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
const FLAT_ITEMS = ['- \'1 枚で伝える内容を 1 つに絞る\'', '- \'図に番号を付ける\'']
const FLAT_INNER_COMMENT = '# 図の決まり'
const FLAT_ANTI_PATTERNS = 'anti_patterns:\n- \'見出しに文章を書く\''
const FLAT_COMMENT = '# 避ける書き方'
const MEMO_PRACTICES = 'best_practices:\n  - \'要点を 3 つまでにする\''
const MEMO_ANTI_PATTERNS = 'anti_patterns:\n  - \'本文を貼り付ける\''
const BROKEN_REFERENCE = 'best_practices:\n  - 項目\nanti_patterns\n'
const LONG_PRACTICES = ['best_practices:', ...Array.from({ length: 100 }, (_, index) => `  - '長い規約の項目 ${String(index + 1)} は、上限を超える量の確認に使う'`)]

// Scenario が扱うページと、そのレイアウトの仕様の YAML
interface Target {
  readonly layout: string
  readonly page: string
  readonly yaml: string
}

const targets = new WeakMap<AssertWorld, Target>()
// フックを実行する直前の、レイアウトの仕様の YAML の内容
const yamlBefore = new WeakMap<AssertWorld, string>()

function targetOf(world: AssertWorld): Target {
  const target = targets.get(world)
  if (target === undefined) throw new Error('先に、レイアウトの仕様の YAML を用意する Given を実行してください')
  return target
}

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

async function useThemeLayout(world: AssertWorld, layout: string, page: string, keys: readonly string[]): Promise<void> {
  const yaml = themeReference(await ensureProject(world), layout)
  requireKeys(yaml, keys)
  targets.set(world, { layout, page, yaml })
}

async function useProjectLayout(world: AssertWorld, layout: string, text: string): Promise<void> {
  const yaml = projectReference(await ensureProject(world), layout)
  writeText(yaml, text)
  targets.set(world, { layout, page: `${layout}.md`, yaml })
}

function editTargetPage(world: AssertWorld, ...body: readonly string[]): void {
  const { layout, page } = targetOf(world)
  editPage(world, page, ['---', `layout: ${layout}`, 'heading: 見出し', '---', ...body])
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

// ---- 規約の節 ----

function requireKeys(yaml: string, keys: readonly string[]): void {
  const source = readFileSync(yaml, 'utf8')
  const missing = keys.filter(key => !source.includes(`\n${key}:`))
  if (missing.length > 0) throw new Error(`${yaml} に ${missing.join('・')} の節がありません`)
}

Given('テーマのレイアウトの仕様の YAML に、規約の節が記述されている', async function (this: AssertWorld) {
  await useThemeLayout(this, 'legacy-panel', 'panel.md', ['status', 'best_practices', 'anti_patterns'])
})

Given('同じ YAML に、規約ではない節も記述されている', function (this: AssertWorld) {
  requireKeys(targetOf(this).yaml, ['props', 'examples'])
})

Given('レイアウトの仕様の YAML の規約の節に、字下げの無い箇条書きの項目が 2 つある', async function (this: AssertWorld) {
  await useProjectLayout(this, 'flat', `layout: 'flat'\nbest_practices:\n${FLAT_ITEMS.join('\n')}\n`)
})

Given('2 つの項目の間に、行頭からのコメントがある', function (this: AssertWorld) {
  const { yaml } = targetOf(this)
  const [first = '', second = ''] = FLAT_ITEMS
  writeText(yaml, readFileSync(yaml, 'utf8').replace(second, () => `${FLAT_INNER_COMMENT}\n${second}`))
  assert.ok(readFileSync(yaml, 'utf8').includes(`${first}\n${FLAT_INNER_COMMENT}\n${second}`))
})

Given('その節の後ろに、行頭からのコメントと、別の規約の節が続く', function (this: AssertWorld) {
  appendFileSync(targetOf(this).yaml, `\n${FLAT_COMMENT}\n${FLAT_ANTI_PATTERNS}\n`)
})

Given('レイアウトの仕様の YAML に、規約の節が 1 つだけ記述されている', async function (this: AssertWorld) {
  await useProjectLayout(this, 'memo', `layout: 'memo'\n\n${MEMO_PRACTICES}\n`)
})

Given('フックが、そのレイアウトのページの編集で、規約の節を 1 回取得している', async function (this: AssertWorld) {
  editTargetPage(this)
  await runHook(this, 'file_brief')
  if (contextOf(this) !== brief(targetOf(this).yaml, [MEMO_PRACTICES])) throw new Error(`1 回目の結果が 1 つの節だけではありません: ${contextOf(this)}`)
})

Given('その後に、MCP サーバを再起動せずに、同じ YAML に別の規約の節が追加されている', function (this: AssertWorld) {
  appendFileSync(targetOf(this).yaml, `\n${MEMO_ANTI_PATTERNS}\n`)
})

Given('レイアウトの仕様の YAML に、3500 バイトを超える規約の節が記述されている', async function (this: AssertWorld) {
  const section = LONG_PRACTICES.join('\n')
  if (Buffer.byteLength(section) <= CONTEXT_MAX_BYTES) throw new Error('規約の節が 3500 バイトを超えていません')
  await useProjectLayout(this, 'long', `layout: 'long'\n\n${section}\n`)
})

Given('編集するページのレイアウトの仕様の YAML に、規約の節が記述されている', async function (this: AssertWorld) {
  await useThemeLayout(this, 'plain', 'cover.md', ['best_practices', 'anti_patterns'])
})

// ---- 規約を取得できないページと YAML ----

Given('Slidev のプロジェクトに、レイアウトを指定していないページがある', async function (this: AssertWorld) {
  await ensureProject(this)
  editPage(this, 'no-layout.md', ['---', 'heading: 見出し', '---'])
})

Given('Slidev のプロジェクトに、仕様の YAML が無いレイアウトのページがある', async function (this: AssertWorld) {
  const project = await ensureProject(this)
  const found = [themeReference(project, 'no-such-layout'), projectReference(project, 'no-such-layout')].filter(file => existsSync(file))
  if (found.length > 0) throw new Error(`レイアウトの仕様の YAML があります: ${found.join('・')}`)
  editPage(this, 'unknown.md', ['---', 'layout: no-such-layout', 'heading: 見出し', '---'])
})

Given('Slidev のプロジェクトに、テーマのレイアウトのページがある', async function (this: AssertWorld) {
  await useThemeLayout(this, 'plain', 'plain.md', ['best_practices', 'anti_patterns'])
  editTargetPage(this)
})

Given(/^(?:別の)?レイアウトの仕様の YAML に、構文の誤りがある$/, async function (this: AssertWorld) {
  await useProjectLayout(this, 'broken', BROKEN_REFERENCE)
})

Given('テーマの設定のファイルに、JSON の構文の誤りがある', async function (this: AssertWorld) {
  writeText(path.join(await ensureProject(this), 'node_modules', THEME_PACKAGE, 'pecot-theme.json'), '{ "layouts": ')
})

// ---- 編集とフック ----

When('エージェントが、そのレイアウトのページを作成する', function (this: AssertWorld) {
  editTargetPage(this)
})

When(/^エージェントが、(?:そのページを編集|同じページをもう一度編集)する$/, function (this: AssertWorld) {
  const { file, text } = editOf(this)
  editProjectFile(this, path.relative(projectOf(this), file), `${text}\n追記した本文です。\n`)
})

When('エージェントが、`slides.md` を編集する', function (this: AssertWorld) {
  const text = readFileSync(path.join(projectOf(this), 'slides.md'), 'utf8')
  editProjectFile(this, 'slides.md', `${text}\n追記した本文です。\n`)
})

When('フックが、ページのレイアウトの規約を取得する', async function (this: AssertWorld) {
  const yaml = targets.get(this)?.yaml
  if (yaml !== undefined) yamlBefore.set(this, readFileSync(yaml, 'utf8'))
  await runHook(this, 'file_brief')
})

// ---- 通知 ----

Then('レイアウトの仕様の YAML のパスが、エージェントに通知される', function (this: AssertWorld) {
  assert.equal(linesOf(contextOf(this))[0], `${targetOf(this).yaml}:`)
})

Then('規約の節が、YAML の記述と同じ文字列でエージェントに通知される', function (this: AssertWorld) {
  assert.deepEqual(blocksOf(this).slice(1), LEGACY_PANEL_SECTIONS)
})

Then('規約ではない節は通知されない', function (this: AssertWorld) {
  assert.doesNotMatch(contextOf(this), /^(?:props|examples):/m)
})

Then('レイアウトの仕様の YAML の内容は変わらない', function (this: AssertWorld) {
  assert.equal(readFileSync(targetOf(this).yaml, 'utf8'), yamlBefore.get(this))
})

Then('2 つの項目とその間のコメントが、YAML の記述と同じ文字列でエージェントに通知される', function (this: AssertWorld) {
  assert.equal(blocksOf(this)[1], ['best_practices:', FLAT_ITEMS[0], FLAT_INNER_COMMENT, FLAT_ITEMS[1]].join('\n'))
})

Then('別の規約の節も通知される', function (this: AssertWorld) {
  assert.equal(blocksOf(this)[2], FLAT_ANTI_PATTERNS)
})

Then('別の規約の節の直前のコメントは通知されない', function (this: AssertWorld) {
  assert.equal(contextOf(this).includes(FLAT_COMMENT), false)
})

Then('前からある節と追加された節の両方が、エージェントに通知される', function (this: AssertWorld) {
  assert.equal(contextOf(this), brief(targetOf(this).yaml, [MEMO_PRACTICES, MEMO_ANTI_PATTERNS]))
})

// 上限に収まる行を、実装とは別に、全文の先頭からの行の合計で求める
function expectedLongBody(yaml: string): readonly string[] {
  const lines = linesOf(longText(yaml))
  return lines.filter((_, index) => Buffer.byteLength(lines.slice(0, index + 1).join('\n')) <= CONTEXT_MAX_BYTES)
}

Then('3500 バイトに収まる行までが、YAML の記述と同じ文字列でエージェントに通知される', function (this: AssertWorld) {
  assert.deepEqual(linesOf(contextOf(this)).slice(0, -1), expectedLongBody(targetOf(this).yaml))
})

Then('通知の最後の行に、省略した行数が記載される', function (this: AssertWorld) {
  const { yaml } = targetOf(this)
  const omitted = linesOf(longText(yaml)).length - expectedLongBody(yaml).length
  assert.equal(linesOf(contextOf(this)).at(-1), `Truncated at 3500 bytes: ${String(omitted)} more lines not shown.`)
})

Then('編集したページのレイアウトの規約の節が、エージェントに通知される', function (this: AssertWorld) {
  assert.equal(contextOf(this), brief(targetOf(this).yaml, PLAIN_SECTIONS))
})

Then('実行中のツールが完了する前に、ページのレイアウトの規約がエージェントに通知される', function (this: AssertWorld) {
  assertNotWaited(this)
  assert.equal(contextOf(this), brief(targetOf(this).yaml, PLAIN_SECTIONS))
})

// ---- 規約を取得できない理由の通知 ----

Then('誤りのある YAML のパスが、エージェントに通知される', function (this: AssertWorld) {
  assertNoticed(this, [targetOf(this).yaml])
})

Then('YAML の誤りの内容が、エージェントに通知される', function (this: AssertWorld) {
  assertNoticed(this, ['Implicit map keys need to be followed by map values at line 3'])
})

Then('誤りのあるページのパスが、エージェントに通知される', function (this: AssertWorld) {
  assertNoticed(this, [editOf(this).file])
})

Then('誤りの行番号と内容が、エージェントに通知される', function (this: AssertWorld) {
  assertNoticed(this, ['line 3: bad indentation of a mapping entry'])
})

Then('テーマの設定のファイルの誤りが、理由としてエージェントに通知される', function (this: AssertWorld) {
  assertNoticed(this, ['pecot-theme.json', 'JSON'])
})
