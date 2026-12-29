/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'

import { Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { readZipEntries } from '../../../cli/tests/_helpers/zip-entries.js'
import { inWork } from './in-process-server.js'
import { isRecord, resultOf, structuredOf } from './tool-call.js'

function recordsOf(value: unknown): readonly Readonly<Record<string, unknown>>[] {
  return Array.isArray(value) ? value.filter(entry => isRecord(entry)) : []
}

function warningsOf(world: AssertWorld): readonly string[] {
  const warnings = structuredOf(world)['warnings']
  return Array.isArray(warnings) ? warnings.map(String) : []
}

function cacheOf(world: AssertWorld): unknown {
  const cache = structuredOf(world)['cache']
  return isRecord(cache) ? { hits: cache['hits'], misses: cache['misses'] } : undefined
}

async function slideCountOf(pptx: string): Promise<number> {
  const entries = await readZipEntries(pptx)
  return entries.keys().filter(part => /^ppt\/slides\/slide\d+\.xml$/u.test(part)).toArray().length
}

function assertGuidance(world: AssertWorld, guidance: RegExp, file: string): void {
  const detail = String(structuredOf(world)['detail'])
  assert.deepEqual({ isGuided: guidance.test(detail), isCreated: existsSync(inWork(world, file)) }, { isGuided: true, isCreated: false }, detail)
}

Then(/^`(\/work\/[^`]+\.pptx)` が作成され、結果の `output` がそのパスになる$/, function (this: AssertWorld, file: string) {
  const expected = inWork(this, file)
  assert.deepEqual({ output: structuredOf(this)['output'], isCreated: existsSync(expected) }, { output: expected, isCreated: true })
})

Then(/^結果の `cache` で、(?:再利用したスライドの数 )?`hits` が (\d+)、(?:変換したスライドの数 )?`misses` が (\d+) になる$/, function (this: AssertWorld, hits: number, misses: number) {
  assert.deepEqual(cacheOf(this), { hits, misses })
})

Then(/^結果はエラーにならず、`(\/work\/[^`]+)` にすべてのスライドが含まれる$/, async function (this: AssertWorld, file: string) {
  const isError = resultOf(this)['isError'] === true
  assert.deepEqual({ isError, slides: isError ? 0 : await slideCountOf(inWork(this, file)) }, { isError: false, slides: 3 })
})

function assertHiddenElement(world: AssertWorld, slideNumber: number): void {
  const errors = recordsOf(structuredOf(world)['errors']).map(error => ({
    slideNumber: error['slideNumber'],
    selector: error['selector'],
    hasReason: String(error['message']).includes('element is not visible'),
  }))
  assert.deepEqual(errors, [{ slideNumber, selector: '.point-number', hasReason: true }])
}

Then('結果の `errors` は 1 件で、スライドの番号・要素のセレクタ・失敗の理由が記載される', function (this: AssertWorld) {
  assertHiddenElement(this, 2)
})

Then('結果の `errors` が 1 件になる', function (this: AssertWorld) {
  assert.equal(recordsOf(structuredOf(this)['errors']).length, 1, JSON.stringify(structuredOf(this)['errors']))
})

Then(/^その 1 件に、スライドの番号 (\d+)・要素のセレクタ・失敗の理由が記載される$/, function (this: AssertWorld, slideNumber: number) {
  assertHiddenElement(this, slideNumber)
})

Then(/^結果の `warnings` は 1 件で、(\d+) 枚の要素を確認していないことが記載される$/, function (this: AssertWorld, count: number) {
  assert.deepEqual(warningsOf(this), [`element diagnostics were not re-run for ${String(count)} steps because their cache was reused`])
})

Then('結果の `warnings` に、保存に失敗したことが記載される', function (this: AssertWorld) {
  assert.ok(warningsOf(this).some(warning => warning.startsWith('cache save failed')), JSON.stringify(warningsOf(this)))
})

Then(/^結果の `detail` に、`slide_sync` の呼び出しが案内され、`(\/work\/[^`]+)` は作成されない$/, function (this: AssertWorld, file: string) {
  assertGuidance(this, /slide_sync/u, file)
})

Then(/^結果の `detail` に、`slides\.md` がある Slidev のプロジェクトを指定することが記載され、`(\/work\/[^`]+)` は作成されない$/, function (this: AssertWorld, file: string) {
  assertGuidance(this, /\(fix: .*project_dir.*slides\.md/u, file)
})

Then('結果の `detail` に、書き込める出力先を `out_path` に指定することが記載される', function (this: AssertWorld) {
  assert.match(String(structuredOf(this)['detail']), /\(fix: .*out_path/u)
})
