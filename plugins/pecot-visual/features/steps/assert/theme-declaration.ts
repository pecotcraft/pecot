/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { createProject } from './deck-lint.js'
import { detailOf } from './failure-guidance.js'
import { inWork } from './in-process-server.js'
import { isRecord, resultOf, structuredOf } from './tool-call.js'

const THEME_PACKAGE = 'slidev-theme-pecotv-test-declared'
const SELECTABLE_LAYOUTS = ['cover', 'end', 'legacy-panel', 'link', 'marked', 'panel', 'plain', 'section']
const PROJECT_DESCRIPTION = '利用者が記述した、文章だけのページの説明'
const HIDDEN_LAYOUT = 'scratch'
const PROJECT_REFERENCES = '/work/talk/references'
const DECLARATION_DOCUMENT = 'v-slidev/references/theme-declaration.md'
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
  writeFileSync(path.join(directory, `${layout}.yaml`), `layout: ${layout}\ndescription: ${description}\ncategory: text\n`)
}

function assertExplained(world: AssertWorld, expected: readonly string[]): void {
  const detail = detailOf(world)
  assert.deepEqual(expected.filter(text => !detail.includes(text)), [], detail)
}

// ---- 事前条件 ----

async function placeUndeclaredTheme(world: AssertWorld): Promise<void> {
  await createProject(world)
  rmSync(inTheme(world, 'pecot-theme.json'))
}

Given(/^Slidev のプロジェクト `\/work\/talk` のテーマに、`pecot-theme\.json` が無い$/, async function (this: AssertWorld) {
  await placeUndeclaredTheme(this)
})

Given('テーマの宣言が無い', async function (this: AssertWorld) {
  await placeUndeclaredTheme(this)
})

Given('テーマが、書体・文字サイズ・図の枠の寸法を宣言している', async function (this: AssertWorld) {
  await createProject(this)
  const declaration = readDeclaration(this)
  const sizes = [objectIn(declaration, 'fonts'), objectIn(declaration, 'fontSizes'), objectIn(objectIn(declaration, 'drawio'), 'panels')]
  assert.ok(sizes.every(value => Object.keys(value).length > 0))
})

Given('テーマに、選択できるレイアウトが {int} 個ある', function (this: AssertWorld, count: number) {
  const names = readdirSync(inTheme(this, 'references')).filter(name => !name.startsWith('_')).map(name => path.basename(name, '.yaml'))
  assert.equal(SELECTABLE_LAYOUTS.length, count)
  assert.deepEqual(new Set(names), new Set([...SELECTABLE_LAYOUTS, HIDDEN_LAYOUT]))
})

Given('テーマに、選択の対象外にしたレイアウトがある', function (this: AssertWorld) {
  assert.match(readFileSync(inTheme(this, 'references', `${HIDDEN_LAYOUT}.yaml`), 'utf8'), /^status: '?hidden'?$/m)
})

Given('テーマに、レイアウトの仕様がある', async function (this: AssertWorld) {
  await createProject(this)
  assert.ok(!readFileSync(inTheme(this, 'references', 'plain.yaml'), 'utf8').includes(PROJECT_DESCRIPTION))
})

Given('Slidev のプロジェクトに、テーマと説明の異なる、同じレイアウトの仕様がある', function (this: AssertWorld) {
  writeReference(inWork(this, PROJECT_REFERENCES), 'plain', PROJECT_DESCRIPTION)
})

Given('テーマの宣言で、本文の文字サイズに {int} が指定されている', async function (this: AssertWorld, size: number) {
  await createProject(this)
  const declaration = readDeclaration(this)
  writeFileSync(inTheme(this, 'pecot-theme.json'), JSON.stringify({ ...declaration, fontSizes: { ...objectIn(declaration, 'fontSizes'), body: size } }))
})

Given(/^(テーマ|Slidev のプロジェクト)のレイアウトの仕様の説明に、引用符の無い「([^」]+)」が記述されている$/, async function (this: AssertWorld, owner: string, description: string) {
  await createProject(this)
  writeReference(owner === 'テーマ' ? inTheme(this, 'references') : inWork(this, PROJECT_REFERENCES), 'sales', description)
})

// ---- テーマの宣言 ----

function declarationIn(world: AssertWorld): JsonObject {
  assert.notEqual(resultOf(world)['isError'], true, JSON.stringify(resultOf(world)))
  return objectIn(structuredOf(world), 'declaration')
}

function valuesOf(declaration: JsonObject): JsonObject {
  return { fonts: declaration['fonts'], fontSizes: declaration['fontSizes'], panels: objectIn(declaration, 'drawio')['panels'] }
}

Then('テーマが宣言した書体・文字サイズ・図の枠の寸法が返る', function (this: AssertWorld) {
  assert.deepEqual(valuesOf(declarationIn(this)), valuesOf(readDeclaration(this)))
})

Then('テーマの名前が返る', function (this: AssertWorld) {
  assert.equal(objectIn(structuredOf(this), 'theme')['name'], THEME_PACKAGE)
})

Then('スライドの検査の結果は返らない', function (this: AssertWorld) {
  assert.equal('lint' in structuredOf(this), false)
})

Then(/^本文の書体に、既定の (\S+) が返る$/, function (this: AssertWorld, font: string) {
  assert.deepEqual(objectIn(declarationIn(this), 'fonts')['body'], [font])
})

Then('本文の文字サイズに、既定の {int} が返る', function (this: AssertWorld, size: number) {
  assert.equal(objectIn(declarationIn(this), 'fontSizes')['body'], size)
})

Then('テーマに宣言の無いことが、警告で返る', function (this: AssertWorld) {
  const { warnings } = structuredOf(this)
  assert.match(JSON.stringify(warnings), /has no pecot-theme\.json declaration/)
})

// ---- レイアウトの一覧 ----

Then('選択できる {int} 個のレイアウトの名前・説明・提示カテゴリが返る', function (this: AssertWorld, count: number) {
  const layouts = entriesIn(this, 'layouts')
  const categories = new Set(entriesIn(this, 'categories').map(category => category['id']))
  const complete = layouts.filter(({ description, category }) => description !== '' && categories.has(category))
  assert.equal(complete.length, count, JSON.stringify(layouts))
  assert.deepEqual(new Set(layouts.map(({ layout }) => layout)), new Set(SELECTABLE_LAYOUTS))
})

Then('選択の対象外にしたレイアウトは返らない', function (this: AssertWorld) {
  assert.deepEqual(entriesIn(this, 'layouts').filter(({ layout }) => layout === HIDDEN_LAYOUT), [])
})

function plainDescriptions(world: AssertWorld): readonly unknown[] {
  return entriesIn(world, 'layouts').filter(({ layout }) => layout === 'plain').map(({ description }) => description)
}

Then('同じレイアウトが 1 個だけ返る', function (this: AssertWorld) {
  assert.equal(plainDescriptions(this).length, 1)
})

Then('そのレイアウトの説明が、Slidev のプロジェクトの仕様の説明になる', function (this: AssertWorld) {
  assert.deepEqual(plainDescriptions(this), [PROJECT_DESCRIPTION])
})

// ---- 誤りの位置と修正の案内 ----

Then('誤りのある項目の名前が返る', function (this: AssertWorld) {
  assertExplained(this, ['fontSizes.body'])
})

Then('テーマの宣言の記述の方法を説明する文書のパスが返る', function (this: AssertWorld) {
  assertExplained(this, [`/skills/${DECLARATION_DOCUMENT}`])
})

Then('同じ文書の URI が返る', function (this: AssertWorld) {
  assertExplained(this, [`skill://${DECLARATION_DOCUMENT}`])
})

Then('誤りのある行番号が返る', function (this: AssertWorld) {
  assertExplained(this, [`at line ${String(BROKEN_LINE)},`])
})

Then('テーマの名前とファイルのパスを示して、テーマのレイアウトの仕様の修正が案内される', function (this: AssertWorld) {
  assertExplained(this, [`(fix: correct references/sales.yaml in the source of theme ${THEME_PACKAGE}`, 'in quotes'])
})

Then('ファイルのパスを示して、Slidev のプロジェクトのレイアウトの仕様の修正が案内される', function (this: AssertWorld) {
  assertExplained(this, [`(fix: correct ${path.join(inWork(this, PROJECT_REFERENCES), 'sales.yaml')}`, 'in quotes'])
})
