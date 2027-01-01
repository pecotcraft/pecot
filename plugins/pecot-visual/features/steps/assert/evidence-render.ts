/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import type { Annotation, EvidenceItem } from '../../../cli/src/domain/evidence-xlsx/spec-schema.js'
import { SofficePdfConverter } from '../../../cli/src/infra/pptx-ooxml/soffice.js'
import type { PixelRegion, PpmImage } from '../../../cli/tests/_helpers/raster.js'
import { colorBounds, CONVERT_TIMEOUT_MS, ppmToPng, rasterize, readPpm, RENDER_DPI } from '../../../cli/tests/_helpers/raster.js'
import type { Rgb, Shot } from './evidence-workbook.js'
import { CREATED_DATE, EXTRA_HEADERS, LOGIN_CAPTION, placeShot, placeSpec, SHOTS, specOf, TITLE, useBuiltServer, workbookPath } from './evidence-workbook.js'
import { resultOf } from './tool-call.js'

export interface RenderedPdf {
  readonly pdfPath: string
  readonly pages: readonly PpmImage[]
}

const rendered = new WeakMap<AssertWorld, RenderedPdf>()

/**
xlsx を LibreOffice で PDF に変換し、全ページを画素にする。Scenario の中では 1 回だけ変換する
*/
export async function renderedOf(world: AssertWorld): Promise<RenderedPdf> {
  const existing = rendered.get(world)
  if (existing !== undefined) return existing
  const inputPath = workbookPath(world)
  assert.ok(existsSync(inputPath), `xlsx がありません: ${JSON.stringify(resultOf(world))}`)
  const { pdfPath } = await new SofficePdfConverter().convertToPdf({ inputPath, outputDirectory: path.join(world.runDirectory, 'pdf'), timeoutMs: CONVERT_TIMEOUT_MS })
  // soffice は読み込みに失敗しても終了コード 0 を返す
  assert.ok(existsSync(pdfPath) && statSync(pdfPath).size > 0, 'xlsx を PDF に変換できませんでした')
  const pages = rasterize(pdfPath, path.join(world.runDirectory, 'ppm')).map(file => readPpm(file))
  for (const [index, page] of pages.entries()) {
    world.attach(ppmToPng(page), { mediaType: 'image/png', fileName: `PDF の ${String(index + 1)} ページ目` })
  }
  const result = { pdfPath, pages }
  rendered.set(world, result)
  return result
}

/**
PDF の文字列を pdftotext で取り出す
*/
export function pdfText(pdfPath: string, options: readonly string[] = []): string {
  const result = spawnSync('pdftotext', [...options, pdfPath, '-'], { encoding: 'utf8', timeout: CONVERT_TIMEOUT_MS })
  if (result.status !== 0) throw new Error(`pdftotext に失敗しました: ${result.error?.message ?? result.stderr}`)
  return result.stdout
}

/**
1 ページのうち、画素の矩形の中にある文字列を取り出す。pageNumber は 1 から始まる
*/
export function pdfTextIn(pdfPath: string, pageNumber: number, { minX, minY, maxX, maxY }: PixelRegion): string {
  const options: readonly (readonly [string, number])[] = [
    ['-r', RENDER_DPI], ['-f', pageNumber], ['-l', pageNumber], ['-x', minX], ['-y', minY], ['-W', maxX - minX], ['-H', maxY - minY],
  ]
  return pdfText(pdfPath, options.flatMap(([name, value]) => [name, String(Math.round(value))]))
}

// 文言のうち、PDF の文字列に現れるものを、最初に現れる位置の順に返す
function inOrderOfAppearance(text: string, words: readonly string[]): readonly string[] {
  return words
    .map(word => ({ word, index: text.indexOf(word) }))
    .filter(({ index }) => index !== -1)
    .toSorted((left, right) => left.index - right.index)
    .map(({ word }) => word)
}

const CAPTIONS = ['03-logout', LOGIN_CAPTION, '02-submit']

Given('エビデンスに、追加のヘッダー 2 件と、見出しのある 3 枚の画像が指定されている', function (this: AssertWorld) {
  const items = SHOTS.map((shot, index) => ({ imagePath: placeShot(this, shot), caption: CAPTIONS.at(index) ?? '' }))
  placeSpec(this, { title: TITLE, createdDate: CREATED_DATE, extraHeaders: EXTRA_HEADERS, items })
  useBuiltServer(this)
})

Then('xlsx を開くと、タイトル・ヘッダーの項目名・3 件の見出しが、指定した順に表示される', async function (this: AssertWorld) {
  const { pdfPath } = await renderedOf(this)
  const words = [TITLE, '作成日', ...EXTRA_HEADERS.map(header => header.label), ...CAPTIONS.map((caption, index) => `No.${String(index + 1)} ${caption}`)]
  const text = pdfText(pdfPath)
  assert.deepEqual(inOrderOfAppearance(text, words), words, text)
})

Then('ヘッダーの値が、指定した順に表示される', async function (this: AssertWorld) {
  const { pdfPath } = await renderedOf(this)
  const values = [CREATED_DATE, ...EXTRA_HEADERS.map(header => header.value)]
  const text = pdfText(pdfPath)
  assert.deepEqual(inOrderOfAppearance(text, values), values, text)
})

// 装飾ごとの画素数の下限。実測の最小（ヘッダーのラベルの塗り 3652 画素）と、にじみの数画素とを分ける
const MINIMUM_PIXELS = 500
// LibreOffice が 300 DPI を超える画像を再サンプルするので、画像の色だけに許容差がある
export const IMAGE_COLOR_TOLERANCE = 2
// ooxml.ts の PAGE_MARGIN_SIDE と同じ、用紙の左右の余白 (インチ)
const PAGE_MARGIN_INCH = 0.7

interface DrawnColor {
  readonly label: string
  readonly rgb: Rgb
  readonly tolerance: number
}

const BANDS: readonly DrawnColor[] = [
  { label: 'タイトルの帯', rgb: [0x1F, 0x4E, 0x79], tolerance: 0 },
  { label: '見出しの帯', rgb: [0xFF, 0xF2, 0xCC], tolerance: 0 },
]
const FRAMED: readonly DrawnColor[] = [
  { label: 'ヘッダーの表のラベルの塗り', rgb: [0xBD, 0xD7, 0xEE], tolerance: 0 },
  { label: '帯とヘッダーの表の罫線', rgb: [0x80, 0x80, 0x80], tolerance: 0 },
  { label: '画像の枠', rgb: [0xBF, 0xBF, 0xBF], tolerance: 0 },
]
const ANNOTATION_LINE: DrawnColor = { label: '吹き出しと赤枠の線', rgb: [0xFF, 0x00, 0x00], tolerance: 0 }

// 全角で 60 字以上あり、帯の 1 行に収まらない見出し
const LONG_CAPTION
  = 'ログイン画面から管理者権限で認証を実施しダッシュボードの初期表示と通知バッジの件数が想定どおりであることを目視で確認した結果を記録する'

const FULL_WIDTH_SHOT: Shot = { name: '01-login.png', width: 1920, height: 1080, rgb: [200, 40, 40] }
const SIZED_SHOTS: readonly (Shot & { readonly caption: string })[] = [
  { ...FULL_WIDTH_SHOT, caption: 'ログイン画面' },
  { name: '02-wide.png', width: 3840, height: 200, rgb: [40, 80, 200], caption: '横長のヘッダー領域' },
  { name: '03-small.png', width: 200, height: 150, rgb: [40, 160, 80], caption: '極小のダイアログ' },
  { name: '04-tall.png', width: 400, height: 3000, rgb: [230, 230, 230], caption: '縦長の一覧' },
]

const FIRST_ANNOTATIONS: readonly Annotation[] = [
  { type: 'callout', text: 'ログインボタンを押下', anchor: { x: 0.3, y: 0.45 } },
  { type: 'highlight', box: { x: 0.2, y: 0.35, w: 0.2, h: 0.15 } },
]

function shotColor({ name, rgb }: Shot): DrawnColor {
  return { label: name, rgb, tolerance: IMAGE_COLOR_TOLERANCE }
}

interface Extent {
  readonly width: number
  // その幅の行のうち、途切れずに続く最長の画素数
  readonly longestRun: number
}

function rowExtent(page: PpmImage, y: number, { rgb, tolerance }: DrawnColor): Extent {
  let first = -1
  let last = -1
  let run = 0
  let longestRun = 0
  for (let x = 0; x < page.width; x += 1) {
    const offset = (y * page.width + x) * 3
    const isMatched = rgb.every((channel, index) => Math.abs((page.pixels.at(offset + index) ?? NaN) - channel) <= tolerance)
    run = isMatched ? run + 1 : 0
    longestRun = Math.max(longestRun, run)
    if (!isMatched) continue
    if (first === -1) first = x
    last = x
  }
  return { width: first === -1 ? 0 : last - first + 1, longestRun }
}

// 全ページの中で、その色の左端から右端までが最も広い行
function widestExtent(pages: readonly PpmImage[], color: DrawnColor): Extent {
  let widest: Extent = { width: 0, longestRun: 0 }
  for (const page of pages) {
    const bounds = colorBounds(page, color.rgb, color.tolerance)
    if (bounds.pixels === 0) continue
    for (let y = bounds.minY; y <= bounds.maxY; y += 1) {
      const extent = rowExtent(page, y, color)
      if (extent.width > widest.width || (extent.width === widest.width && extent.longestRun > widest.longestRun)) widest = extent
    }
  }
  return widest
}

Given('エビデンスに、追加のヘッダー 2 件と、全画面・横長・小型・縦長の 4 枚の画像が指定されている', function (this: AssertWorld) {
  const items = SIZED_SHOTS.map(shot => ({ imagePath: placeShot(this, shot), caption: shot.caption, annotations: [] }))
  placeSpec(this, { title: TITLE, createdDate: CREATED_DATE, extraHeaders: EXTRA_HEADERS, items })
  useBuiltServer(this)
})

function updateFirstItem(world: AssertWorld, change: Partial<EvidenceItem>): void {
  const spec = specOf(world)
  placeSpec(world, { ...spec, items: spec.items.map((item, index) => (index === 0 ? { ...item, ...change } : item)) })
}

Given('1 件目の画像に、長い見出しが指定されている', function (this: AssertWorld) {
  updateFirstItem(this, { caption: LONG_CAPTION })
})

Given('1 件目の画像に、吹き出しと赤枠の注記が指定されている', function (this: AssertWorld) {
  updateFirstItem(this, { annotations: FIRST_ANNOTATIONS })
})

Then('xlsx を開くと、帯・ヘッダーの表・4 枚の画像とその枠・注記の線が表示される', async function (this: AssertWorld) {
  const { pages } = await renderedOf(this)
  const missing = [...BANDS, ...FRAMED, ANNOTATION_LINE, ...SIZED_SHOTS.map(shot => shotColor(shot))]
    .map(({ label, rgb, tolerance }) => ({ label, pixels: pages.reduce((sum, page) => sum + colorBounds(page, rgb, tolerance).pixels, 0) }))
    .filter(({ pixels }) => pixels < MINIMUM_PIXELS)
  assert.deepEqual(missing, [])
})

Then('帯・ヘッダーの表・画像の枠が、用紙の左右の余白の内側に収まる', async function (this: AssertWorld) {
  const { pages } = await renderedOf(this)
  const margin = PAGE_MARGIN_INCH * RENDER_DPI
  const outside = pages.flatMap((page, index) => [...BANDS, ...FRAMED]
    .map(({ label, rgb, tolerance }) => ({ page: index + 1, label, ...colorBounds(page, rgb, tolerance) }))
    .filter(({ pixels, minX, maxX }) => pixels > 0 && (minX < margin || maxX > page.width - margin)))
  assert.deepEqual(outside, [])
})

async function bandExtents(world: AssertWorld): Promise<readonly (Extent & { readonly label: string })[]> {
  const { pages } = await renderedOf(world)
  return BANDS.map(band => ({ label: band.label, ...widestExtent(pages, band) }))
}

Then('帯が、途中で途切れない', async function (this: AssertWorld) {
  const bands = await bandExtents(this)
  assert.deepEqual(bands.filter(({ width, longestRun }) => width === 0 || longestRun !== width), [])
})

Then('帯の幅が、全画面の画像の表示の幅以上になる', async function (this: AssertWorld) {
  const { pages } = await renderedOf(this)
  const image = widestExtent(pages, shotColor(FULL_WIDTH_SHOT))
  assert.ok(image.longestRun > 0, `${FULL_WIDTH_SHOT.name} が表示されていません`)
  const bands = await bandExtents(this)
  assert.deepEqual(bands.filter(({ width }) => width < image.longestRun), [], JSON.stringify(image))
})
