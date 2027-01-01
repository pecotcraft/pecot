/* eslint-disable security/detect-non-literal-fs-filename -- パスはプラグインの assets/ の固定のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { CLI_ROOT } from '../../../cli/tests/_helpers/mcp-stdio.js'
import { useInProcess } from './in-process-server.js'
import { invokeTool, isRecord, structuredOf } from './tool-call.js'

type Entry = Readonly<Record<string, unknown>>

const ASSETS = path.resolve(CLI_ROOT, '..', 'assets')

type Library = 'AWS' | 'Azure'

function libraryOf(name: Library): string {
  return name.toLowerCase()
}

// draw.io が図形の描画に使用する style と大きさ。図形の一覧のファイルとは別に、draw.io の定義から写した
const DRAWIO_SHAPES: ReadonlyMap<string, { readonly styles: readonly string[], readonly size?: Entry }> = new Map([
  ['Bedrock', { styles: ['fillColor=#01A88D', 'resIcon=mxgraph.aws4.bedrock'], size: { width: 78, height: 78 } }],
  ['Cosmos DB', { styles: ['image=img/lib/azure2/databases/Azure_Cosmos_DB.svg'] }],
])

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

Given(/^draw\.io の (AWS|Azure) の図形に、`([^`]+)` がある$/, function (this: AssertWorld, library: Library, title: string) {
  assert.equal(bundledShapes(title.toLowerCase()).filter(shape => shape['library'] === libraryOf(library) && shape['title'] === title).length, 1)
  useInProcess(this)
})

Given(/^draw\.io の AWS の図形に、名前か検索用の語が `([^`]+)` に一致する図形が (\d+) 件ある$/, function (this: AssertWorld, word: string, count: string) {
  assert.equal(bundledShapes(word).filter(shape => shape['library'] === 'aws').length, Number(count))
  useInProcess(this)
})

Given(/^draw\.io の AWS と Azure の図形と、線画のアイコンに、`([^`]+)` に一致するものが無い$/, function (this: AssertWorld, word: string) {
  const icons = readdirSync(path.join(ASSETS, 'drawio-icons'), { recursive: true, encoding: 'utf8' }).filter(file => file.includes(word))
  assert.deepEqual({ shapes: bundledShapes(word), icons }, { shapes: [], icons: [] })
  useInProcess(this)
})

// ---- 検索 ----

When(/^エージェントが、(AWS|Azure) の図形から `([^`]+)` を検索する$/, async function (this: AssertWorld, library: Library, query: string) {
  await invokeTool(this, 'drawio_search', { query, library: libraryOf(library) })
})

When('エージェントが、図形の種類を指定せずに `{}` を検索する', async function (this: AssertWorld, query: string) {
  await invokeTool(this, 'drawio_search', { query })
})

When('エージェントが、件数の上限を {int} 件にして、AWS の図形から `{}` を検索する', async function (this: AssertWorld, limit: number, query: string) {
  await invokeTool(this, 'drawio_search', { query, library: libraryOf('AWS'), limit })
})

// ---- 検索の結果 ----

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

function drawioShapeOf(world: AssertWorld): { readonly styles: readonly string[], readonly size?: Entry } {
  const title = String(firstShapeOf(world)['title'])
  const shape = DRAWIO_SHAPES.get(title)
  if (shape === undefined) throw new Error(`draw.io の ${title} の図形の定義を、step 定義に記載してください`)
  return shape
}

Then('検索の結果の先頭が、`{}` の図形になる', function (this: AssertWorld, title: string) {
  assert.equal(firstShapeOf(this)['title'], title)
})

Then('先頭の図形の大きさが、draw.io の図形と同じになる', function (this: AssertWorld) {
  const { width, height } = firstShapeOf(this)
  assert.deepEqual({ width, height }, drawioShapeOf(this).size)
})

Then('先頭の図形の見た目が、draw.io の図形と同じになる', function (this: AssertWorld) {
  const style = String(firstShapeOf(this)['style'])
  const declarations = new Set(style.split(';'))
  assert.deepEqual(drawioShapeOf(this).styles.filter(declaration => !declarations.has(declaration)), [], style)
})

Then('検索の結果に、サーバーの線画のアイコンがある', function (this: AssertWorld) {
  const icons = shapesOf(this).filter(shape => shape['library'] === 'icon').map(shape => shape['icon'])
  assert.ok(icons.includes('icon://development/server'), JSON.stringify(icons))
})

Then('検索の結果に、Azure の `{}` の図形がある', function (this: AssertWorld, title: string) {
  const titles = shapesOf(this).filter(shape => shape['library'] === libraryOf('Azure')).map(shape => shape['title'])
  assert.ok(titles.includes(title), JSON.stringify(titles))
})

Then('{int} 件の図形が返る', function (this: AssertWorld, count: number) {
  assert.equal(shapesOf(this).length, count)
})

Then('図形が 1 件も返らない', function (this: AssertWorld) {
  assert.deepEqual(shapesOf(this), [])
})
