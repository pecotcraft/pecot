/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { createProject } from './deck-lint.js'
import { inWork } from './in-process-server.js'
import { isRecord, resultOf, structuredOf } from './tool-call.js'

const THEME_PACKAGE = 'slidev-theme-pecotv-test-declared'
const SELECTABLE_LAYOUTS = ['cover', 'end', 'legacy-panel', 'link', 'marked', 'panel', 'plain', 'section']
const PROJECT_DESCRIPTION = '利用者が記述した、文章だけのページの説明'
// 誤りのある description は 2 行目に書く
const BROKEN_LINE = 2

type JsonObject = Readonly<Record<string, unknown>>

function inTheme(world: AssertWorld, ...names: readonly string[]): string {
  return path.join(inWork(world, '/work/theme'), ...names)
}

function readDeclaration(world: AssertWorld): JsonObject {
  const declaration: unknown = JSON.parse(readFileSync(inTheme(world, 'pecot-theme.json'), 'utf8'))
  if (!isRecord(declaration)) throw new Error('pecot-theme.json がオブジェクトではありません')
  return declaration
}

function objectIn(parent: JsonObject, key: string): JsonObject {
  const value = new Map(Object.entries(parent)).get(key)
  if (!isRecord(value)) throw new Error(`${key} がありません: ${JSON.stringify(parent)}`)
  return value
}

function entriesIn(world: AssertWorld, key: string): readonly JsonObject[] {
  const value = new Map(Object.entries(structuredOf(world))).get(key)
  const entries: readonly unknown[] = Array.isArray(value) ? value : []
  return entries.filter(entry => isRecord(entry))
}

function writeReference(directory: string, layout: string, description: string): void {
  mkdirSync(directory, { recursive: true })
  writeFileSync(path.join(directory, `${layout}.yaml`), `layout: ${layout}\n${description}\ncategory: text\n`)
}

function detailOf(world: AssertWorld): string {
  return String(structuredOf(world)['detail'])
}

function assertExplained(world: AssertWorld, expected: readonly string[]): void {
  const detail = detailOf(world)
  assert.deepEqual(expected.filter(text => !detail.includes(text)), [], detail)
}

// ---- 事前条件 ----

Given(/^Slidev のプロジェクト `\/work\/talk` のテーマは、書体・文字サイズ・図の枠の寸法を宣言している$/, async function (this: AssertWorld) {
  await createProject(this, 'built')
  const declaration = readDeclaration(this)
  const sizes = [objectIn(declaration, 'fonts'), objectIn(declaration, 'fontSizes'), objectIn(objectIn(declaration, 'drawio'), 'panels')]
  assert.ok(sizes.every(value => Object.keys(value).length > 0))
})

Given('テーマに、選択できるレイアウトが {int} 個と、`status` が `hidden` のレイアウト `scratch` がある', function (this: AssertWorld, count: number) {
  const names = readdirSync(inTheme(this, 'references')).filter(name => !name.startsWith('_')).map(name => path.basename(name, '.yaml'))
  assert.equal(SELECTABLE_LAYOUTS.length, count)
  assert.deepEqual(new Set(names), new Set([...SELECTABLE_LAYOUTS, 'scratch']))
  assert.match(readFileSync(inTheme(this, 'references', 'scratch.yaml'), 'utf8'), /^status: '?hidden'?$/m)
})

Given(/^Slidev のプロジェクト `\/work\/talk` のテーマに、レイアウト `plain` がある$/, async function (this: AssertWorld) {
  await createProject(this)
  assert.ok(!readFileSync(inTheme(this, 'references', 'plain.yaml'), 'utf8').includes(PROJECT_DESCRIPTION))
})

Given(/^`\/work\/talk\/references\/plain\.yaml` に、利用者がテーマと異なる説明を記述している$/, function (this: AssertWorld) {
  writeReference(inWork(this, '/work/talk/references'), 'plain', `description: ${PROJECT_DESCRIPTION}`)
})

Given(/^Slidev のプロジェクト `\/work\/talk` のテーマに、`pecot-theme\.json` が無い$/, async function (this: AssertWorld) {
  await createProject(this)
  rmSync(inTheme(this, 'pecot-theme.json'))
})

Given(/^Slidev のプロジェクト `\/work\/talk` のテーマの `pecot-theme\.json` で、`fontSizes\.body` に `-1` を指定している$/, async function (this: AssertWorld) {
  await createProject(this)
  const declaration = readDeclaration(this)
  writeFileSync(inTheme(this, 'pecot-theme.json'), JSON.stringify({ ...declaration, fontSizes: { ...objectIn(declaration, 'fontSizes'), body: -1 } }))
})

Given(/^Slidev のプロジェクト `\/work\/talk` のテーマの `references\/sales\.yaml` に、`(description: [^`]+)` と記述している$/, async function (this: AssertWorld, description: string) {
  await createProject(this)
  writeReference(inTheme(this, 'references'), 'sales', description)
})

Given(/^Slidev のプロジェクト `\/work\/talk` の `references\/sales\.yaml` に、`(description: [^`]+)` と記述している$/, async function (this: AssertWorld, description: string) {
  await createProject(this)
  writeReference(inWork(this, '/work/talk/references'), 'sales', description)
})

// ---- テーマの宣言 ----

Then('結果の `declaration` の `fonts`・`fontSizes`・`drawio.panels` が、テーマの宣言と同じ値になる', function (this: AssertWorld) {
  const valuesOf = (declaration: JsonObject): JsonObject => ({
    fonts: declaration['fonts'],
    fontSizes: declaration['fontSizes'],
    panels: objectIn(declaration, 'drawio')['panels'],
  })
  const returned = objectIn(structuredOf(this), 'declaration')
  assert.deepEqual(valuesOf(returned), valuesOf(readDeclaration(this)))
})

Then('結果の `theme` にテーマの名前が、`categories` にテーマの提示カテゴリが記載され、結果に `lint` は無い', function (this: AssertWorld) {
  const structured = structuredOf(this)
  assert.deepEqual(
    { name: objectIn(structured, 'theme')['name'], categories: entriesIn(this, 'categories').map(category => category['label']), hasLint: 'lint' in structured },
    { name: THEME_PACKAGE, categories: ['文章', '図'], hasLint: false },
  )
})

Then('結果はエラーにならず、`declaration` の `fonts.body` が `["sans-serif"]`、`fontSizes.body` が `{int}` になる', function (this: AssertWorld, size: number) {
  assert.notEqual(resultOf(this)['isError'], true, JSON.stringify(resultOf(this)))
  const declaration = objectIn(structuredOf(this), 'declaration')
  assert.deepEqual(
    { font: objectIn(declaration, 'fonts')['body'], size: objectIn(declaration, 'fontSizes')['body'] },
    { font: ['sans-serif'], size },
  )
})

Then('結果の `warnings` に、`pecot-theme.json` の無いテーマであることが記載される', function (this: AssertWorld) {
  const { warnings } = structuredOf(this)
  assert.match(JSON.stringify(warnings), /has no pecot-theme\.json declaration/)
})

// ---- レイアウトの一覧 ----

Then('結果の `layouts` に、選択できる {int} 個のレイアウトの名前・説明・提示カテゴリが記載され、`scratch` は記載されない', function (this: AssertWorld, count: number) {
  const layouts = entriesIn(this, 'layouts')
  const categories = new Set(entriesIn(this, 'categories').map(category => category['id']))
  const complete = layouts.filter(({ description, category }) => description !== '' && categories.has(category))
  assert.equal(complete.length, count, JSON.stringify(layouts))
  assert.deepEqual(new Set(layouts.map(({ layout }) => layout)), new Set(SELECTABLE_LAYOUTS))
})

Then('結果の `layouts` に `plain` が 1 個だけあり、その説明は利用者が記述した説明になる', function (this: AssertWorld) {
  const found = entriesIn(this, 'layouts').filter(({ layout }) => layout === 'plain')
  assert.deepEqual(found.map(({ description }) => description), [PROJECT_DESCRIPTION])
})

// ---- 対処の方法 ----

Then('結果の `detail` に、`fontSizes.body` の誤りと、`pecot-theme.json` の記述の方法を説明する文書のパスが記載される', function (this: AssertWorld) {
  assert.match(detailOf(this), /fontSizes\.body[\s\S]*\/skills\/v-slidev\/references\/theme-declaration\.md/)
})

Then(/^結果の `detail` に、同じ文書の URI `(skill:\/\/[^`]+)` が記載される$/, function (this: AssertWorld, uri: string) {
  assertExplained(this, [uri])
})

Then('結果の `detail` に、誤りのある行番号と、テーマの名前と、テーマの `references\\/sales.yaml` を修正する案内が記載される', function (this: AssertWorld) {
  assertExplained(this, [`at line ${String(BROKEN_LINE)},`, `(fix: correct references/sales.yaml in the source of theme ${THEME_PACKAGE}`, 'in quotes'])
})

Then(/^結果の `detail` に、誤りのある行番号と、`(\/work\/talk\/references\/sales\.yaml)` を修正する案内が記載される$/, function (this: AssertWorld, file: string) {
  assertExplained(this, [`at line ${String(BROKEN_LINE)},`, `(fix: correct ${inWork(this, file)}`, 'in quotes'])
})

Then('結果の `detail` に、テーマを参照していないことと、テーマを指定する方法が記載される', function (this: AssertWorld) {
  assert.match(detailOf(this), /does not reference a theme[\s\S]*dependencies of package\.json, set theme in slides\.md/)
})
