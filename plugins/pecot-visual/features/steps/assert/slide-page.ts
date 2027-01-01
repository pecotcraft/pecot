/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { compareStrings } from '../../../cli/src/domain/_shared/compare-strings.js'
import { createProject } from './deck-lint.js'
import { inWork } from './in-process-server.js'
import { pageOf, targetOf } from './slide-operation.js'
import { isRecord, resultOf, structuredOf } from './tool-call.js'

const TALK = '/work/talk'
const PLAIN = '/work/theme/references/plain.yaml'
const COMMON = '/work/theme/references/_common.yaml'
const PLAIN_SAMPLE = '---\nlayout: plain\nheading: 見出しの例\nbody: 本文の例\n---\n'
const EDITED_PAGE = '---\nlayout: plain\nheading: 利用者が編集した見出し\n---\n'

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

function assertSamplePage(world: AssertWorld): void {
  assertSucceeded(world)
  assert.equal(read(world, pageOf(world)), PLAIN_SAMPLE)
}

function valuesOf(world: AssertWorld, key: string, property: string): readonly unknown[] {
  const list: unknown = new Map(Object.entries(structuredOf(world))).get(key)
  return (Array.isArray(list) ? list : []).filter(entry => isRecord(entry)).map(entry => new Map(Object.entries(entry)).get(property))
}

// ---- 事前条件 ----

Given('テーマに、見本のあるレイアウトがある', async function (this: AssertWorld) {
  await createProject(this)
  slidesBefore.set(this, read(this, `${TALK}/slides.md`))
})

Given('Slidev のプロジェクトに、pages\\/ が無い', function (this: AssertWorld) {
  rmSync(inWork(this, `${TALK}/pages`), { recursive: true })
})

Given('レイアウトの見本が、末尾の改行を含めない形式の、YAML の複数行の文字列で記述されている', async function (this: AssertWorld) {
  await createProject(this)
  rewritePlain(this, 'frontmatter: |\n', 'frontmatter: |-\n')
})

Given('レイアウトの仕様に、共通の仕様の名前が 1 行の配列で記述されている', async function (this: AssertWorld) {
  await createProject(this)
  rewritePlain(this, 'includes:\n  - _common\n', 'includes: [_common]\n')
})

Given('レイアウトの仕様が、共通の仕様を参照している', async function (this: AssertWorld) {
  await createProject(this)
  assert.match(read(this, PLAIN), /^includes:\n {2}- _common$/m)
})

Given('テーマに、共通の仕様が無い', function (this: AssertWorld) {
  rmSync(inWork(this, COMMON))
})

Given('Slidev のプロジェクトに、利用者が編集した同じ名前のページがある', function (this: AssertWorld) {
  writeFileSync(inWork(this, `${TALK}/pages/sales.md`), EDITED_PAGE)
})

Given('指定するレイアウトが、テーマに無い', async function (this: AssertWorld) {
  await createProject(this)
  assert.equal(existsSync(inWork(this, '/work/theme/layouts/none.vue')), false)
})

// ---- 作成したページ ----

Then('指定した名前のページが、pages\\/ の直下に、レイアウトの見本と同じ内容で作成される', function (this: AssertWorld) {
  assertSamplePage(this)
})

Then('指定した名前のページが、レイアウトの見本と同じ内容になる', function (this: AssertWorld) {
  assertSamplePage(this)
})

Then('作成されたページのパスが返る', function (this: AssertWorld) {
  assert.equal(structuredOf(this)['path'], inWork(this, pageOf(this)))
})

Then('ページは作成されない', function (this: AssertWorld) {
  const page = inWork(this, pageOf(this))
  assert.equal(existsSync(page), false)
})

Then('指定したディレクトリは作成されない', function (this: AssertWorld) {
  const project = inWork(this, targetOf(this).project)
  assert.equal(existsSync(project), false)
})

Then('slides.md の内容は変更されない', function (this: AssertWorld) {
  assert.equal(read(this, `${TALK}/slides.md`), slidesBefore.get(this))
})

// ---- レイアウトの仕様と一覧 ----

Then('レイアウトの仕様の全文が返る', function (this: AssertWorld) {
  assert.equal(structuredOf(this)['reference'], read(this, PLAIN))
})

Then('共通の仕様の全文が返る', function (this: AssertWorld) {
  assertSucceeded(this)
  assert.deepEqual(structuredOf(this)['includes'], { _common: read(this, COMMON) })
})

Then('テーマのすべての提示カテゴリが返る', function (this: AssertWorld) {
  assert.deepEqual(valuesOf(this, 'categories', 'label'), ['文章', '図'])
})

Then('選択できるすべてのレイアウトが返る', function (this: AssertWorld) {
  const references = inWork(this, '/work/theme/references')
  const selectable = readdirSync(references)
    .filter(file => !file.startsWith('_') && !readFileSync(path.join(references, file), 'utf8').includes('status: \'hidden\''))
    .map(file => path.basename(file, '.yaml'))
  assert.notEqual(selectable.length, 0)
  assert.deepEqual(valuesOf(this, 'layouts', 'layout').map(String).toSorted(compareStrings), selectable.toSorted(compareStrings))
})
