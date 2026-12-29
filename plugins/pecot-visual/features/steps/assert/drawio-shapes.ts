/* eslint-disable security/detect-non-literal-fs-filename -- パスはプラグインの assets/ の固定のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { CLI_ROOT } from '../../../cli/tests/_helpers/mcp-stdio.js'
import { useInProcess } from './in-process-server.js'
import { isRecord, structuredOf } from './tool-call.js'

type Entry = Readonly<Record<string, unknown>>

const ASSETS = path.resolve(CLI_ROOT, '..', 'assets')

function records(value: unknown): readonly Entry[] {
  return Array.isArray(value) ? value.filter(item => isRecord(item)) : []
}

// ---- 配布する図形の一覧 ----

// 検索の処理を使用せず、一覧のファイルの文字列だけで数える
function bundledShapes(word: string): readonly Entry[] {
  const index: unknown = JSON.parse(readFileSync(path.join(ASSETS, 'drawio-shapes', 'shapes.json'), 'utf8'))
  return records(isRecord(index) ? index['shapes'] : undefined)
    .filter(shape => `${String(shape['title'])} ${String(shape['tags'])}`.toLowerCase().includes(word))
}

Given(/^draw\.io の AWS の図形に、名前か検索用の語が `([^`]+)` に一致する図形が (\d+) 件ある$/, function (this: AssertWorld, word: string, count: string) {
  assert.equal(bundledShapes(word).filter(shape => shape['library'] === 'aws').length, Number(count))
  useInProcess(this)
})

Given(/^draw\.io の AWS と Azure の図形と、線画のアイコンに、`([^`]+)` に一致するものが無い$/, function (this: AssertWorld, word: string) {
  const icons = readdirSync(path.join(ASSETS, 'drawio-icons'), { recursive: true, encoding: 'utf8' }).filter(file => file.includes(word))
  assert.deepEqual({ shapes: bundledShapes(word), icons }, { shapes: [], icons: [] })
  useInProcess(this)
})

// ---- drawio_search の結果 ----

function shapesOf(world: AssertWorld): readonly Entry[] {
  const { shapes } = structuredOf(world)
  assert.ok(Array.isArray(shapes), 'shapes がありません')
  return records(shapes)
}

function firstShapeOf(world: AssertWorld): Entry {
  const [first] = shapesOf(world)
  if (first === undefined) throw new Error('shapes が空です')
  return first
}

Then(/^結果の `shapes` の先頭の `title` が `([^`]+)` になる$/, function (this: AssertWorld, title: string) {
  assert.equal(firstShapeOf(this)['title'], title)
})

Then(/^先頭の `(width|height)` が (\d+) になる$/, function (this: AssertWorld, side: string, length: string) {
  assert.equal(Reflect.get(firstShapeOf(this), side), Number(length))
})

Then(/^先頭の `style` に、`([^`]+)` がある$/, function (this: AssertWorld, declaration: string) {
  const style = String(firstShapeOf(this)['style'])
  assert.ok(style.split(';').includes(declaration), style)
})

Then(/^結果の `shapes` に、`icon` が `([^`]+)` の線画のアイコンがある$/, function (this: AssertWorld, icon: string) {
  const icons = shapesOf(this).filter(shape => shape['library'] === 'icon').map(shape => shape['icon'])
  assert.ok(icons.includes(icon), JSON.stringify(icons))
})

Then(/^結果の `shapes` に、`library` が `([^`]+)` で `title` が `([^`]+)` の図形がある$/, function (this: AssertWorld, library: string, title: string) {
  const titles = shapesOf(this).filter(shape => shape['library'] === library).map(shape => shape['title'])
  assert.ok(titles.includes(title), JSON.stringify(titles))
})

Then(/^結果の `shapes` が (\d+) 件になる$/, function (this: AssertWorld, count: string) {
  assert.equal(shapesOf(this).length, Number(count))
})
