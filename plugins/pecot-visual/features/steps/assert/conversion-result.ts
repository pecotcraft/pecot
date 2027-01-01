/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../tools/scenario-runs/src/cucumber/assert/world.js'
import { readZipEntries } from '../../../cli/tests/_helpers/zip-entries.js'
import { inWork } from './in-process-server.js'
import { targetOf } from './slide-operation.js'
import { isRecord, resultOf, structuredOf } from './tool-call.js'

function recordsOf(value: unknown): readonly Readonly<Record<string, unknown>>[] {
  return Array.isArray(value) ? value.filter(entry => isRecord(entry)) : []
}

function warningsOf(world: AssertWorld): readonly string[] {
  const warnings = structuredOf(world)['warnings']
  return Array.isArray(warnings) ? warnings.map(String) : []
}

function cacheOf(world: AssertWorld): Readonly<Record<string, unknown>> {
  const { cache } = structuredOf(world)
  if (!isRecord(cache)) throw new Error(`結果に cache がありません: ${JSON.stringify(structuredOf(world))}`)
  return cache
}

async function slideCountOf(pptx: string): Promise<number> {
  const entries = await readZipEntries(pptx)
  return entries.keys().filter(part => /^ppt\/slides\/slide\d+\.xml$/u.test(part)).toArray().length
}

/**
作成された PPTX のパス。出力先を指定していなければ、Slidev のプロジェクトの pptx/ にある 1 つだけの PPTX にする
*/
function createdPptx(world: AssertWorld): string {
  const { project, output } = targetOf(world)
  const specified = inWork(world, output)
  if (existsSync(specified)) return specified
  const directory = path.join(inWork(world, project), 'pptx')
  const files = readdirSync(directory).filter(name => name.endsWith('.pptx'))
  assert.equal(files.length, 1, files.join(', '))
  return path.join(directory, String(files[0]))
}

function outputOf(world: AssertWorld): string {
  return inWork(world, targetOf(world).output)
}

Then('PPTX が作成される', function (this: AssertWorld) {
  assert.notEqual(resultOf(this)['isError'], true, JSON.stringify(resultOf(this)['content']))
  assert.ok(existsSync(outputOf(this)))
})

Then('PPTX は作成されない', function (this: AssertWorld) {
  assert.equal(existsSync(outputOf(this)), false)
})

Then('作成された PPTX のパスが返る', function (this: AssertWorld) {
  assert.equal(structuredOf(this)['output'], createdPptx(this))
})

Then(/^Slidev のプロジェクトの pptx\/ に、「([^」]+)」が作成される$/, function (this: AssertWorld, name: string) {
  const project = inWork(this, targetOf(this).project)
  assert.ok(existsSync(path.join(project, 'pptx', name)), JSON.stringify(resultOf(this)))
})

Then('PPTX に、すべてのスライドが含まれる', async function (this: AssertWorld) {
  assert.notEqual(resultOf(this)['isError'], true, JSON.stringify(resultOf(this)['content']))
  assert.equal(await slideCountOf(outputOf(this)), 3)
})

// ---- 前回の変換の結果の再利用 ----

Then(/^(\d+) 枚のスライドの変換の結果が再利用される$/, function (this: AssertWorld, count: number) {
  assert.equal(cacheOf(this)['hits'], count)
})

Then('前回の変換の結果は再利用されない', function (this: AssertWorld) {
  assert.equal(cacheOf(this)['hits'], 0)
})

Then(/^(\d+) 枚のスライドが変換し直される$/, function (this: AssertWorld, count: number) {
  assert.equal(cacheOf(this)['misses'], count)
})

Then(/^(\d+) 枚のスライドの要素を確認していないことが、警告で返る$/, function (this: AssertWorld, count: number) {
  assert.deepEqual(warningsOf(this), [`element diagnostics were not re-run for ${String(count)} steps because their cache was reused`])
})

Then('変換の結果の保存に失敗したことが、警告で返る', function (this: AssertWorld) {
  assert.ok(warningsOf(this).some(warning => warning.startsWith('cache save failed')), JSON.stringify(warningsOf(this)))
})

// ---- 変換できない要素 ----

Then(/^変換できない要素が (\d+) つ返る$/, function (this: AssertWorld, count: number) {
  assert.equal(recordsOf(structuredOf(this)['errors']).length, count, JSON.stringify(structuredOf(this)['errors']))
})

Then(/^(\d+) 枚目のスライドの要素の位置と、変換できない理由が返る$/, function (this: AssertWorld, slideNumber: number) {
  const errors = recordsOf(structuredOf(this)['errors']).map(error => ({
    slideNumber: error['slideNumber'],
    selector: error['selector'],
    hasReason: String(error['message']).includes('element is not visible'),
  }))
  assert.deepEqual(errors, [{ slideNumber, selector: '.point-number', hasReason: true }])
})

Then(/^PPTX に表示できない装飾が (\d+) つ返る$/, function (this: AssertWorld, count: number) {
  assert.equal(recordsOf(structuredOf(this)['errors']).length, count, JSON.stringify(structuredOf(this)['errors']))
})

Then('装飾の位置と、PPTX に表示できない理由が返る', function (this: AssertWorld) {
  const errors = recordsOf(structuredOf(this)['errors']).map(error => ({
    slideNumber: error['slideNumber'],
    selector: error['selector'],
    hasReason: String(error['message']).includes('on the same line as text'),
  }))
  assert.deepEqual(errors, [{ slideNumber: 1, selector: 'span.trend::before', hasReason: true }])
})
