/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

import { Before, Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { compareStrings } from '../../../cli/src/domain/_shared/compare-strings.js'
import { createProject } from './deck-lint.js'
import { inWork } from './in-process-server.js'
import { isRecord, resultOf, structuredOf } from './tool-call.js'

const TALK = '/work/talk'
const PLAIN = '/work/theme/references/plain.yaml'
const COMMON = '/work/theme/references/_common.yaml'
const PLAIN_SAMPLE = '---\nlayout: plain\nheading: 見出しの例\nbody: 本文の例\n---\n'
const EDITED_PAGE = '---\nlayout: plain\nheading: 利用者が編集した見出し\n---\n'
const SELECTABLE_LAYOUTS = ['cover', 'end', 'legacy-panel', 'link', 'marked', 'panel', 'plain', 'section']

const builtServerWorlds = new WeakSet<AssertWorld>()
const slidesBefore = new WeakMap<AssertWorld, string>()

function read(world: AssertWorld, file: string): string {
  return readFileSync(inWork(world, file), 'utf8')
}

function rewritePlain(world: AssertWorld, from: string, to: string): void {
  const text = read(world, PLAIN)
  assert.ok(text.includes(from), `plain.yaml に ${from} がありません`)
  writeFileSync(inWork(world, PLAIN), text.replace(from, () => to))
}

function assertSucceeded(world: AssertWorld): void {
  assert.notEqual(resultOf(world)['isError'], true, JSON.stringify(resultOf(world)['content']))
}

function assertGuideWithoutFile(world: AssertWorld, guide: RegExp, file: string): void {
  assert.match(String(structuredOf(world)['detail']), guide)
  assert.equal(existsSync(inWork(world, file)), false)
}

function valuesOf(world: AssertWorld, key: string, property: string): readonly unknown[] {
  const list: unknown = new Map(Object.entries(structuredOf(world))).get(key)
  return (Array.isArray(list) ? list : []).filter(entry => isRecord(entry)).map(entry => new Map(Object.entries(entry)).get(property))
}

Before({ tags: '@system', name: 'slide_page を build した MCP サーバで呼び出す Scenario を記録する' }, function (this: AssertWorld) {
  builtServerWorlds.add(this)
})

// ---- 事前条件 ----

Given(/^Slidev のプロジェクト `\/work\/talk` のテーマに、見本のあるレイアウト `plain` がある$/, async function (this: AssertWorld) {
  await createProject(this, builtServerWorlds.has(this) ? 'built' : 'in-process')
  slidesBefore.set(this, read(this, `${TALK}/slides.md`))
})

Given(/^`\/work\/talk` に `pages\/` が無い$/, function (this: AssertWorld) {
  rmSync(inWork(this, `${TALK}/pages`), { recursive: true })
})

Given(/^Slidev のプロジェクト `\/work\/talk` のテーマで、レイアウト `plain` の見本を `frontmatter: \|-` で記述している$/, async function (this: AssertWorld) {
  await createProject(this)
  rewritePlain(this, 'frontmatter: |\n', 'frontmatter: |-\n')
})

Given(/^Slidev のプロジェクト `\/work\/talk` のテーマで、レイアウト `plain` の仕様に `includes: \[_common\]` と記述している$/, async function (this: AssertWorld) {
  await createProject(this)
  rewritePlain(this, 'includes:\n  - _common\n', 'includes: [_common]\n')
})

Given(/^Slidev のプロジェクト `\/work\/talk` のテーマで、レイアウト `plain` の仕様に `includes` で `_common` を指定している$/, async function (this: AssertWorld) {
  await createProject(this)
  assert.match(read(this, PLAIN), /^includes:\n {2}- _common$/m)
})

Given('テーマに `_common.yaml` が無い', function (this: AssertWorld) {
  rmSync(inWork(this, COMMON))
})

Given(/^`\/work\/talk` に、利用者の編集した `pages\/sales\.md` がある$/, function (this: AssertWorld) {
  writeFileSync(inWork(this, `${TALK}/pages/sales.md`), EDITED_PAGE)
})

Given(/^Slidev のプロジェクト `\/work\/talk` のテーマに、レイアウト `none` が無い$/, async function (this: AssertWorld) {
  await createProject(this)
  assert.equal(existsSync(inWork(this, '/work/theme/layouts/none.vue')), false)
})

// ---- 作成したページ ----

Then(/^(結果はエラーにならず、)?`(\/work\/[^`]+)` (?:が、`plain` の見本と同じ内容で作成される|は `plain` の見本と同じ内容になる)$/, function (this: AssertWorld, _succeeded: string | null, file: string) {
  assertSucceeded(this)
  assert.equal(read(this, file), PLAIN_SAMPLE)
})

Then(/^結果の `path` が `(\/work\/[^`]+)` になり、`reference` に `plain` の仕様の全文が記載される$/, function (this: AssertWorld, file: string) {
  const { path: written, reference } = structuredOf(this)
  assert.deepEqual({ written, reference }, { written: inWork(this, file), reference: read(this, PLAIN) })
})

Then(/^`\/work\/talk\/slides\.md` は、呼び出しの前と同じ内容になる$/, function (this: AssertWorld) {
  assert.equal(read(this, `${TALK}/slides.md`), slidesBefore.get(this))
})

Then('結果の `includes` の `_common` に、テーマの `_common.yaml` の全文が記載される', function (this: AssertWorld) {
  assertSucceeded(this)
  assert.deepEqual(structuredOf(this)['includes'], { _common: read(this, COMMON) })
})

// ---- 対処の方法 ----

Then('結果の `categories` にテーマの提示カテゴリが、`layouts` に選択できるすべてのレイアウトが記載される', function (this: AssertWorld) {
  assert.deepEqual({
    categories: valuesOf(this, 'categories', 'label'),
    layouts: valuesOf(this, 'layouts', 'layout').map(String).toSorted(compareStrings),
  }, { categories: ['文章', '図'], layouts: SELECTABLE_LAYOUTS })
})

Then('結果の `detail` に、`force` の指定か、別のファイル名の指定が案内される', function (this: AssertWorld) {
  assert.match(String(structuredOf(this)['detail']), /pass force: true to overwrite, or specify a different file/)
})

Then(/^結果の `detail` に、テーマに `_common\.yaml` を追加することが記載され、`(\/work\/[^`]+)` は作成されない$/, function (this: AssertWorld, file: string) {
  assertGuideWithoutFile(this, /add _common\.yaml to references\/ of theme/, file)
})

Then(/^結果の `detail` に、数字で始まらない英語のファイル名の指定が記載され、`(\/work\/[^`]+)` は作成されない$/, function (this: AssertWorld, file: string) {
  assertGuideWithoutFile(this, /use an English name that does not start with a digit/, file)
})

Then(/^結果の `detail` に、`pages\/` の直下だけにページを作成することが記載され、`(\/work\/[^`]+)` は作成されない$/, function (this: AssertWorld, file: string) {
  assertGuideWithoutFile(this, /generated only directly under pages\//, file)
})

Then(/^結果の `detail` に、`slide_create` で作成したディレクトリを指定することが記載され、`(\/work\/[^`]+)` は作成されない$/, function (this: AssertWorld, file: string) {
  assertGuideWithoutFile(this, /specify a (?:Slidev project|directory) created by slide_create/, file)
})
