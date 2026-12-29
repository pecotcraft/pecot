/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { Writable } from 'node:stream'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { errorData, executeEvidenceCreate } from '../../../cli/src/commands/evidence-xlsx/create.js'
import type { EvidenceItem, EvidenceSpec, HeaderField } from '../../../cli/src/domain/evidence-xlsx/spec-schema.js'
import { buildPng } from '../../../cli/tests/_helpers/image-fixture.js'
import { inlineStringTexts, mediaPartsByRelationship, OOXML_NS, parsePart } from '../../../cli/tests/_helpers/ooxml-parts.js'
import { readZipEntries } from '../../../cli/tests/_helpers/zip-entries.js'
import { SPEC_FILE, useCreator } from './evidence-create.js'
import { connectInProcess, inWork, localizeInput } from './in-process-server.js'
import { isRecord, recordResult, resultOf, structuredOf } from './tool-call.js'
import { CALL_TIMEOUT_MS, withServer } from './visual.js'

const WORKBOOK_FILE = '/work/evidence.xlsx'
// 行数の上限を超えるログの xlsx は、テストレポートに添付しない
const MAX_ATTACHMENT_BYTES = 1024 * 1024
const XLSX_MEDIA_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export type Rgb = readonly [number, number, number]

export interface Shot {
  readonly name: string
  readonly width: number
  readonly height: number
  readonly rgb: Rgb
}

export const EXTRA_HEADERS: readonly HeaderField[] = [{ label: '作成者', value: 'K. Hayakawa' }, { label: '環境', value: 'staging' }]
export const TITLE = 'ログイン機能 動作確認エビデンス'
export const CREATED_DATE = '2026-08-17'

// ファイル名の順 (01、02、03) と異なる順に並べる
export const SHOTS: readonly Shot[] = [
  { name: '03-logout.png', width: 1920, height: 1080, rgb: [200, 40, 40] },
  { name: '01-login.png', width: 800, height: 600, rgb: [40, 80, 200] },
  { name: '02-submit.png', width: 400, height: 300, rgb: [40, 160, 80] },
]

// 1×1 px の WebP
const WEBP_1PX = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64')

const specs = new WeakMap<AssertWorld, EvidenceSpec>()

/**
画像を作業ディレクトリに保存し、そのパスを返す
*/
export function placeShot(world: AssertWorld, { name, width, height, rgb }: Shot): string {
  mkdirSync(world.childCwd, { recursive: true })
  const imagePath = path.join(world.childCwd, name)
  writeFileSync(imagePath, buildPng(width, height, rgb))
  return imagePath
}

export function placeSpec(world: AssertWorld, spec: EvidenceSpec): void {
  mkdirSync(world.childCwd, { recursive: true })
  specs.set(world, spec)
  writeFileSync(inWork(world, SPEC_FILE), JSON.stringify(spec))
}

export function specOf(world: AssertWorld): EvidenceSpec {
  const spec = specs.get(world)
  if (spec === undefined) throw new Error('先に Given で仕様 JSON を用意してください')
  return spec
}

export function workbookPath(world: AssertWorld): string {
  return inWork(world, WORKBOOK_FILE)
}

function recordCall(world: AssertWorld, result: Readonly<Record<string, unknown>>): void {
  recordResult(world, 'evidence_create', result)
  const file = workbookPath(world)
  if (existsSync(file) && statSync(file).size <= MAX_ATTACHMENT_BYTES) world.attach(readFileSync(file), { mediaType: XLSX_MEDIA_TYPE, fileName: path.basename(file) })
}

/**
build した MCP サーバを起動して、evidence_create を呼び出す
*/
export function useBuiltServer(world: AssertWorld): void {
  useCreator(world, async (input) => {
    recordCall(world, await withServer(world, async client => await client.callTool({ name: 'evidence_create', arguments: localizeInput(world, input) }, { timeout: CALL_TIMEOUT_MS })))
  })
}

/**
テストのプロセスの中で MCP サーバを起動して、evidence_create を呼び出す
*/
export function useInProcessServer(world: AssertWorld): void {
  mkdirSync(world.childCwd, { recursive: true })
  useCreator(world, async (input) => {
    const client = await connectInProcess(world)
    recordCall(world, await client.callTool({ name: 'evidence_create', arguments: localizeInput(world, input) }))
  })
}

export async function readWorkbook(world: AssertWorld): Promise<ReadonlyMap<string, Buffer>> {
  const file = workbookPath(world)
  assert.ok(existsSync(file), `xlsx がありません: ${JSON.stringify(resultOf(world))}`)
  return await readZipEntries(file)
}

// 貼り付けた画像の内容を、drawing に並ぶ順で返す
async function pastedImages(world: AssertWorld): Promise<readonly (Buffer | undefined)[]> {
  const entries = await readWorkbook(world)
  const drawing = parsePart(entries, 'xl/drawings/drawing1.xml')
  const media = mediaPartsByRelationship(entries)
  return drawing.selectNodes('//xdr:oneCellAnchor//xdr:pic//a:blip', OOXML_NS).map(node => entries.get(media.get(node.getAttr('r:embed') ?? '') ?? ''))
}

function sourceImages(world: AssertWorld, items: readonly EvidenceItem[]): readonly Buffer[] {
  return items.map(item => readFileSync(path.resolve(world.childCwd, item.imagePath)))
}

Given('仕様 JSON に、`03-logout.png`・`01-login.png`・`02-submit.png` の 3 枚の画像がこの順に記述されている', function (this: AssertWorld) {
  placeSpec(this, { title: TITLE, createdDate: CREATED_DATE, items: SHOTS.map(shot => ({ imagePath: placeShot(this, shot) })) })
  useBuiltServer(this)
})

Given('2 件目の画像だけに見出し「ログイン画面を表示」が記述され、1 件目と 3 件目の見出しは省略されている', function (this: AssertWorld) {
  const spec = specOf(this)
  placeSpec(this, { ...spec, items: spec.items.map((item, index) => (index === 1 ? { ...item, caption: 'ログイン画面を表示' } : item)) })
})

Given('仕様 JSON に、タイトルと作成日、追加のヘッダーの作成者と環境が記述されている', function (this: AssertWorld) {
  placeSpec(this, { ...specOf(this), extraHeaders: EXTRA_HEADERS })
})

Given('仕様 JSON に、存在する画像と存在しない画像が 1 枚ずつ記述されている', function (this: AssertWorld) {
  const items = [
    { imagePath: placeShot(this, { name: 'exists.png', width: 80, height: 60, rgb: [40, 80, 200] }), caption: 'ログイン画面' },
    { imagePath: path.join(this.childCwd, 'missing.png'), caption: 'ログアウト画面' },
  ]
  placeSpec(this, { title: TITLE, createdDate: CREATED_DATE, items })
  useInProcessServer(this)
})

Given('仕様 JSON に、存在する画像が 1 枚記述されている', function (this: AssertWorld) {
  const imagePath = placeShot(this, { name: 'exists.png', width: 80, height: 60, rgb: [40, 80, 200] })
  placeSpec(this, { title: TITLE, createdDate: CREATED_DATE, items: [{ imagePath, caption: 'ログイン画面' }] })
  useInProcessServer(this)
})

Given('`\\/work` に、`evidence` のディレクトリが存在しない', function (this: AssertWorld) {
  assert.equal(existsSync(inWork(this, '/work/evidence')), false)
})

Given('仕様 JSON に、存在しない画像と WebP の画像が 1 枚ずつ記述されている', function (this: AssertWorld) {
  mkdirSync(this.childCwd, { recursive: true })
  const webpPath = path.join(this.childCwd, 'login.webp')
  writeFileSync(webpPath, WEBP_1PX)
  const items = [{ imagePath: path.join(this.childCwd, 'missing.png') }, { imagePath: webpPath }]
  placeSpec(this, { title: TITLE, createdDate: CREATED_DATE, items })
  useInProcessServer(this)
})

Given('`\\/work` に、`evidence.xlsx` が存在しない', function (this: AssertWorld) {
  assert.equal(existsSync(workbookPath(this)), false)
})

const previousWorkbooks = new WeakMap<AssertWorld, Buffer>()

// placeSpec を使うと、確認の対象の仕様 JSON を上書きする
Given('`\\/work\\/evidence.xlsx` に、前回作成した xlsx がある', async function (this: AssertWorld) {
  const imagePath = placeShot(this, { name: 'previous.png', width: 80, height: 60, rgb: [40, 80, 200] })
  const specPath = inWork(this, '/work/previous-spec.json')
  writeFileSync(specPath, JSON.stringify({ title: TITLE, createdDate: CREATED_DATE, items: [{ imagePath }] }))
  const client = await connectInProcess(this)
  const result = await client.callTool({ name: 'evidence_create', arguments: { input_path: specPath, out_path: workbookPath(this) } })
  assert.ok(existsSync(workbookPath(this)), `前回の xlsx を作成できません: ${JSON.stringify(result)}`)
  previousWorkbooks.set(this, readFileSync(workbookPath(this)))
})

// 違反する文を完成形でソースに残さないように、語を分けて組み立てる
const HYPE = ['ゲーム', 'チェンジャー', 'となる'].join('')

Given('仕様 JSON のタイトル・見出し・吹き出しの文言に、文章規則に違反する語が 1 つずつある', function (this: AssertWorld) {
  placeSpec(this, {
    title: `${HYPE}基盤です。`,
    createdDate: CREATED_DATE,
    items: [{
      imagePath: placeShot(this, { name: 'login.png', width: 80, height: 60, rgb: [40, 80, 200] }),
      caption: `${HYPE}仕組みです。`,
      annotations: [{ type: 'callout', text: `${HYPE}設計です。`, anchor: { x: 0.5, y: 0.5 } }],
    }],
  })
  useInProcessServer(this)
})

Given('1 件目の画像に、赤枠と吹き出しの注記がこの順に記述されている', function (this: AssertWorld) {
  const spec = specOf(this)
  placeSpec(this, {
    ...spec,
    items: spec.items.map(item => ({ ...item, annotations: [{ type: 'highlight', box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } }, ...item.annotations ?? []] })),
  })
})

Given('`input_path` に指定したファイルが存在しない', function (this: AssertWorld) {
  useInProcessServer(this)
})

Given('`input_path` に指定したファイルの内容が、JSON の途中までしかない', function (this: AssertWorld) {
  useInProcessServer(this)
  writeFileSync(inWork(this, SPEC_FILE), JSON.stringify({ title: 'ログインの確認', createdDate: CREATED_DATE, items: [] }).slice(0, -2))
})

const specFailures = new WeakMap<AssertWorld, Readonly<Record<string, unknown>>>()

Given('吹き出しの注記に box を記述した仕様 JSON がある', function (this: AssertWorld) {
  const spec = {
    title: '注記の確認',
    createdDate: '2026-12-15',
    items: [{
      imagePath: '/img/shot.png',
      annotations: [{ type: 'callout', text: 'ここ', box: { x: 0.5, y: 0.1, w: 0.3, h: 0.1 }, anchor: { x: 0.44, y: 0.33 } }],
    }],
  }
  const discard = new Writable({
    write: (_chunk, _encoding, done) => {
      done()
    },
  })
  useCreator(this, async (input) => {
    try {
      await executeEvidenceCreate({ input: String(input['input_path']), out: String(input['out_path']) }, {
        stdout: discard,
        stderr: discard,
        readFile: () => Promise.resolve(JSON.stringify(spec)),
        lintText: () => Promise.resolve([]),
        writeWorkbook: () => Promise.reject(new Error('writeWorkbook must not be called')),
      })
    }
    catch (error: unknown) {
      specFailures.set(this, errorData(error))
    }
  })
})

Then('`evidence.xlsx` が作成され、応答の `outPath` がそのパスに、`items` が 3 になる', function (this: AssertWorld) {
  const { event, outPath, items, skipped } = structuredOf(this)
  const file = workbookPath(this)
  assert.deepEqual(
    { created: existsSync(file), isError: resultOf(this)['isError'], event, outPath, items, skipped },
    { created: true, isError: undefined, event: 'result', outPath: file, items: 3, skipped: [] },
  )
})

Then('シートに、タイトル、作成日、作成者、環境、`No.1 03-logout`、`No.2 ログイン画面を表示`、`No.3 02-submit` が、この順に記載される', async function (this: AssertWorld) {
  const sheet = parsePart(await readWorkbook(this), 'xl/worksheets/sheet1.xml')
  assert.deepEqual(inlineStringTexts(sheet), [
    TITLE,
    '作成日',
    CREATED_DATE,
    '作成者',
    'K. Hayakawa',
    '環境',
    'staging',
    'No.1 03-logout',
    'No.2 ログイン画面を表示',
    'No.3 02-submit',
  ])
})

Then('3 枚の画像が、元のファイルと同じ内容で、記述した順に貼り付けられる', async function (this: AssertWorld) {
  assert.deepEqual(await pastedImages(this), sourceImages(this, specOf(this).items))
})

Then('存在する画像だけを貼り付けた xlsx が作成され、応答の `items` が 1 になる', async function (this: AssertWorld) {
  assert.deepEqual(
    { items: structuredOf(this)['items'], images: await pastedImages(this) },
    { items: 1, images: sourceImages(this, specOf(this).items.slice(0, 1)) },
  )
})

Then('応答の `skipped` に、存在しない画像のパスと理由 `not-found` がある', function (this: AssertWorld) {
  assert.deepEqual(structuredOf(this)['skipped'], [{ path: specOf(this).items[1]?.imagePath, reason: 'not-found' }])
})

function violationsOf(world: AssertWorld): readonly unknown[] {
  const violations = structuredOf(world)['violations']
  if (!Array.isArray(violations)) throw new TypeError(`violations がありません: ${JSON.stringify(resultOf(world))}`)
  return violations
}

Then('`text-violation` のエラーになり、`violations` に 3 件の違反がある', function (this: AssertWorld) {
  assert.deepEqual(
    { isError: resultOf(this)['isError'], kind: structuredOf(this)['kind'], violations: violationsOf(this).length },
    { isError: true, kind: 'text-violation', violations: 3 },
  )
})

Then('3 件の違反の `item` は、`title`・`items[0].caption`・`items[0].annotations[1].text` になる', function (this: AssertWorld) {
  assert.deepEqual(
    violationsOf(this).map(violation => (isRecord(violation) ? violation['item'] : undefined)),
    ['title', 'items[0].caption', 'items[0].annotations[1].text'],
  )
})

Then(/^`(\/work\/[^`]+\.xlsx)` が作成される$/, function (this: AssertWorld, file: string) {
  assert.ok(existsSync(inWork(this, file)), JSON.stringify(resultOf(this)))
})

Then(/^応答の `outPath` が `(\/work\/[^`]+\.xlsx)` になる$/, function (this: AssertWorld, file: string) {
  assert.equal(structuredOf(this)['outPath'], inWork(this, file))
})

Then('xlsx は作成されない', function (this: AssertWorld) {
  assert.equal(existsSync(workbookPath(this)), false)
})

Then('`\\/work\\/evidence.xlsx` の内容が、前回作成した xlsx と同じになる', function (this: AssertWorld) {
  const previous = previousWorkbooks.get(this)
  if (previous === undefined) throw new Error('先に Given で前回の xlsx を作成してください')
  assert.ok(readFileSync(workbookPath(this)).equals(previous), '前回作成した xlsx の内容が変わりました')
})

Then(/^`(input-not-found|invalid-json)` のエラーになる$/, function (this: AssertWorld, kind: string) {
  assert.deepEqual({ isError: resultOf(this)['isError'], kind: structuredOf(this)['kind'] }, { isError: true, kind })
})

Then('`invalid-spec` になり、`items[0].annotations[0].box` が未知のキーとして列挙される', function (this: AssertWorld) {
  const failure = specFailures.get(this)
  const detail = typeof failure?.['detail'] === 'string' ? failure['detail'] : ''
  assert.deepEqual(
    { reason: failure?.['reason'], errors: detail.split('\n').map(line => line.trim()).filter(line => line.startsWith('- ')) },
    { reason: 'invalid-spec', errors: ['- items[0].annotations[0].box: unknown key'] },
  )
})
