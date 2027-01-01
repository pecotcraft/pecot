/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { Writable } from 'node:stream'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { errorData, executeEvidenceCreate } from '../../../cli/src/commands/evidence-xlsx/create.js'
import type { EvidenceItem, EvidenceSpec, HeaderField } from '../../../cli/src/domain/evidence-xlsx/spec-schema.js'
import { buildPng } from '../../../cli/tests/_helpers/image-fixture.js'
import { inlineStringTexts, mediaPartsByRelationship, OOXML_NS, parsePart } from '../../../cli/tests/_helpers/ooxml-parts.js'
import { readZipEntries } from '../../../cli/tests/_helpers/zip-entries.js'
import { draftEntriesOf, outputFileOf, SPEC_FILE, useCreator } from './evidence-create.js'
import { connectInProcess, inWork, localizeInput } from './in-process-server.js'
import { isRecord, recordResult, resultOf, structuredOf } from './tool-call.js'
import { CALL_TIMEOUT_MS, withServer } from './visual.js'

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
export const LOGIN_CAPTION = 'ログイン画面を表示'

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
  return inWork(world, outputFileOf(world))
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
  const draft = draftEntriesOf(world)
  if (draft !== undefined) return draft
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

Given('エビデンスの画像に、`{}`・`{}`・`{}` の 3 枚が、この順に指定されている', function (this: AssertWorld, first: string, second: string, third: string) {
  assert.deepEqual([first, second, third], SHOTS.map(shot => shot.name))
  placeSpec(this, { title: TITLE, createdDate: CREATED_DATE, items: SHOTS.map(shot => ({ imagePath: placeShot(this, shot) })) })
  useBuiltServer(this)
})

Given('2 件目の画像だけに、見出しが指定されている', function (this: AssertWorld) {
  const spec = specOf(this)
  placeSpec(this, { ...spec, items: spec.items.map((item, index) => (index === 1 ? { ...item, caption: LOGIN_CAPTION } : item)) })
})

Given('エビデンスのヘッダーに、作成者と環境が追加されている', function (this: AssertWorld) {
  placeSpec(this, { ...specOf(this), extraHeaders: EXTRA_HEADERS })
})

Given('エビデンスの画像に、ログイン画面の画像と、存在しない画像が指定されている', function (this: AssertWorld) {
  const items = [
    { imagePath: placeShot(this, { name: 'exists.png', width: 80, height: 60, rgb: [40, 80, 200] }), caption: 'ログイン画面' },
    { imagePath: path.join(this.childCwd, 'missing.png'), caption: 'ログアウト画面' },
  ]
  placeSpec(this, { title: TITLE, createdDate: CREATED_DATE, items })
  useInProcessServer(this)
})

Given('エビデンスの画像に、画像が 1 枚指定されている', function (this: AssertWorld) {
  const imagePath = placeShot(this, { name: 'exists.png', width: 80, height: 60, rgb: [40, 80, 200] })
  placeSpec(this, { title: TITLE, createdDate: CREATED_DATE, items: [{ imagePath, caption: 'ログイン画面' }] })
  useInProcessServer(this)
})

Given('出力先のディレクトリが存在しない', function (this: AssertWorld) {
  assert.equal(existsSync(inWork(this, '/work/evidence')), false)
})

Given('エビデンスの画像に、存在しない画像と WebP の画像が 1 枚ずつ指定されている', function (this: AssertWorld) {
  mkdirSync(this.childCwd, { recursive: true })
  const webpPath = path.join(this.childCwd, 'login.webp')
  writeFileSync(webpPath, WEBP_1PX)
  const items = [{ imagePath: path.join(this.childCwd, 'missing.png') }, { imagePath: webpPath }]
  placeSpec(this, { title: TITLE, createdDate: CREATED_DATE, items })
  useInProcessServer(this)
})

Given('出力先に、xlsx が存在しない', function (this: AssertWorld) {
  assert.equal(existsSync(workbookPath(this)), false)
})

const previousWorkbooks = new WeakMap<AssertWorld, Buffer>()

// placeSpec を使うと、確認の対象の仕様 JSON を上書きする
Given('出力先に、前回作成した xlsx がある', async function (this: AssertWorld) {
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

Given('エビデンスのタイトル・画像の見出し・吹き出しの文言に、textlint の規則に違反する語が 1 つずつある', function (this: AssertWorld) {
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

Given('同じ画像の 1 番目の注記は赤枠で、吹き出しは 2 番目の注記になっている', function (this: AssertWorld) {
  const spec = specOf(this)
  placeSpec(this, {
    ...spec,
    items: spec.items.map(item => ({ ...item, annotations: [{ type: 'highlight', box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } }, ...item.annotations ?? []] })),
  })
})

Given('エビデンスの仕様 JSON のファイルが存在しない', function (this: AssertWorld) {
  useInProcessServer(this)
})

Given('エビデンスの仕様 JSON の内容が、途中までしかない', function (this: AssertWorld) {
  useInProcessServer(this)
  writeFileSync(inWork(this, SPEC_FILE), JSON.stringify({ title: 'ログインの確認', createdDate: CREATED_DATE, items: [] }).slice(0, -2))
})

const specFailures = new WeakMap<AssertWorld, Readonly<Record<string, unknown>>>()

Given('仕様 JSON の吹き出しの注記に、赤枠だけで使用できる項目が記述されている', function (this: AssertWorld) {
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

Then('{int} 件の項目がある xlsx が作成される', function (this: AssertWorld, count: number) {
  const { event, items, skipped } = structuredOf(this)
  assert.deepEqual(
    { created: existsSync(workbookPath(this)), isError: resultOf(this)['isError'], event, items, skipped },
    { created: true, isError: undefined, event: 'result', items: count, skipped: [] },
  )
})

async function sheetTexts(world: AssertWorld): Promise<{ readonly headers: readonly string[], readonly captions: readonly string[] }> {
  const texts = inlineStringTexts(parsePart(await readWorkbook(world), 'xl/worksheets/sheet1.xml'))
  const first = texts.findIndex(text => text.startsWith('No.'))
  return { headers: texts.slice(0, first), captions: texts.slice(first) }
}

Then('シートに、タイトル・作成日・作成者・環境が、この順に記載される', async function (this: AssertWorld) {
  const { headers } = await sheetTexts(this)
  assert.deepEqual(headers, [TITLE, '作成日', CREATED_DATE, ...EXTRA_HEADERS.flatMap(({ label, value }) => [label, value])])
})

Then('3 件の見出しに、No.1 からの番号が、指定した順に記載される', async function (this: AssertWorld) {
  const { captions } = await sheetTexts(this)
  assert.deepEqual(captions, ['No.1 03-logout', `No.2 ${LOGIN_CAPTION}`, 'No.3 02-submit'])
})

Then('見出しを省略した画像の見出しに、拡張子を除いたファイル名が記載される', async function (this: AssertWorld) {
  const { captions } = await sheetTexts(this)
  const omitted = specOf(this).items.map((item, index) => ({ ...item, index })).filter(({ caption }) => caption === undefined)
  assert.deepEqual(omitted.map(({ index }) => captions.at(index)), omitted.map(({ index, imagePath }) => `No.${String(index + 1)} ${path.parse(imagePath).name}`))
})

Then('3 枚の画像が、元のファイルと同じ内容で、指定した順に貼り付けられる', async function (this: AssertWorld) {
  assert.deepEqual(await pastedImages(this), sourceImages(this, specOf(this).items))
})

async function assertFirstImageOnly(world: AssertWorld): Promise<void> {
  assert.deepEqual(
    { items: structuredOf(world)['items'], images: await pastedImages(world) },
    { items: 1, images: sourceImages(world, specOf(world).items.slice(0, 1)) },
  )
}

for (const text of ['ログイン画面の画像だけを貼り付けた xlsx が作成される', '1 件目の項目の画像を貼り付けた xlsx が作成される']) {
  Then(text, async function (this: AssertWorld) {
    await assertFirstImageOnly(this)
  })
}

function skippedOf(world: AssertWorld): readonly unknown[] {
  const { skipped } = structuredOf(world)
  assert.ok(Array.isArray(skipped), JSON.stringify(resultOf(world)))
  return skipped
}

Then('存在しない画像のパスが、除外した画像として返る', function (this: AssertWorld) {
  assert.deepEqual(skippedOf(this).map(entry => (isRecord(entry) ? entry['path'] : undefined)), [specOf(this).items[1]?.imagePath])
})

Then('除外した理由として、ファイルの不在が返る', function (this: AssertWorld) {
  assert.deepEqual(skippedOf(this).map(entry => (isRecord(entry) ? entry['reason'] : undefined)), ['not-found'])
})

function violationsOf(world: AssertWorld): readonly unknown[] {
  const violations = structuredOf(world)['violations']
  if (!Array.isArray(violations)) throw new TypeError(`violations がありません: ${JSON.stringify(resultOf(world))}`)
  return violations
}

Then('タイトル・画像の見出し・2 番目の注記の文言の、3 件の違反が返る', function (this: AssertWorld) {
  assert.deepEqual(
    violationsOf(this).map(violation => (isRecord(violation) ? violation['item'] : undefined)),
    ['title', 'items[0].caption', 'items[0].annotations[1].text'],
  )
})

Then('作成した xlsx のパスが返る', function (this: AssertWorld) {
  assert.equal(structuredOf(this)['outPath'], workbookPath(this))
})

Then('指定した出力先に、xlsx が作成される', function (this: AssertWorld) {
  assert.ok(existsSync(workbookPath(this)), JSON.stringify(resultOf(this)))
})

Then('xlsx は作成されない', function (this: AssertWorld) {
  assert.equal(existsSync(workbookPath(this)), false)
})

Then('前回作成した xlsx の内容は変わらない', function (this: AssertWorld) {
  const previous = previousWorkbooks.get(this)
  if (previous === undefined) throw new Error('先に Given で前回の xlsx を作成してください')
  assert.ok(readFileSync(workbookPath(this)).equals(previous), '前回作成した xlsx の内容が変わりました')
})

Then('仕様 JSON の記述の誤りとして、吹き出しの注記で使用できない項目の位置と名前が返る', function (this: AssertWorld) {
  const failure = specFailures.get(this)
  const detail = typeof failure?.['detail'] === 'string' ? failure['detail'] : ''
  assert.deepEqual(
    { reason: failure?.['reason'], errors: detail.split('\n').map(line => line.trim()).filter(line => line.startsWith('- ')) },
    { reason: 'invalid-spec', errors: ['- items[0].annotations[0].box: unknown key'] },
  )
})
