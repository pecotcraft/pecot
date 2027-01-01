/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../tools/scenario-runs/src/cucumber/assert/world.js'
import type { XmlDocument } from '../../../cli/src/domain/_shared/ports.js'
import { SofficePdfConverter } from '../../../cli/src/infra/pptx-ooxml/soffice.js'
import { parsePart } from '../../../cli/tests/_helpers/ooxml-parts.js'
import { diffPptxSnapshots, snapshotPptx } from '../../../cli/tests/_helpers/pptx-snapshot.js'
import { colorBounds, CONVERT_TIMEOUT_MS, ppmToPng, type PpmImage, rasterize, readPpm } from '../../../cli/tests/_helpers/raster.js'
import { readZipEntries } from '../../../cli/tests/_helpers/zip-entries.js'
import { BODY_BACKGROUND, CHANGED_BODY, COVER_BACKGROUND, DIAGRAM_FILE, diagramSvg, HEADING_DECORATION, ICON_COLOR, PHOTO, photoArea, REPLACED_IMAGE, TEXT_COLOR } from './converted-project.js'
import { compareImages, drawSvg, screenshotHtml } from './image-comparison.js'
import { inWork } from './in-process-server.js'
import { callTool, structuredOf } from './tool-call.js'

const NS = {
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  p14: 'http://schemas.microsoft.com/office/powerpoint/2010/main',
  p159: 'http://schemas.microsoft.com/office/powerpoint/2015/09/main',
  rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
} satisfies Readonly<Record<string, string>>

// PowerPoint の開始のアニメーションの番号（presetID）
const ANIMATION_NAMES: ReadonlyMap<string, string> = new Map([['10', 'fade-in'], ['23', 'zoom-in'], ['2', 'fly-in']])

type Entries = ReadonlyMap<string, Buffer>

function outputOf(world: AssertWorld): string {
  return String(structuredOf(world)['output'])
}

async function convertedEntries(world: AssertWorld): Promise<Entries> {
  return await readZipEntries(outputOf(world))
}

function slidesOf(entries: Entries): readonly XmlDocument[] {
  const count = entries.keys().filter(part => /^ppt\/slides\/slide\d+\.xml$/u.test(part)).toArray().length
  return Array.from({ length: count }, (_value, index) => parsePart(entries, `ppt/slides/slide${String(index + 1)}.xml`))
}

function textOf(slide: XmlDocument): string {
  return slide.selectNodes('//a:t', NS).map(node => node.text()).join('').replaceAll(/\s/gu, '')
}

// スライドの文字の中から、Slidev のプロジェクトの見出しと、クリックで表示する項目だけを取り出す
function markersOf(text: string): readonly string[] {
  return ['売上の概要', '売上の内訳', '今後の予定', 'クリックで表示する項目'].filter(marker => text.includes(marker))
}

function targetOf(entries: Entries, part: string, type: string): string | undefined {
  return parsePart(entries, path.posix.join(path.posix.dirname(part), '_rels', `${path.posix.basename(part)}.rels`))
    .selectNodes('//rel:Relationship', NS)
    .filter(node => node.getAttr('Type')?.endsWith(`/${type}`) === true)
    .map(node => path.posix.join(path.posix.dirname(part), node.getAttr('Target') ?? ''))[0]
}

// スライドごとのノートの行。ノートの part が別のスライドを参照していれば undefined にする
function notesOf(entries: Entries): readonly (readonly string[] | undefined)[] {
  return slidesOf(entries).map((_slide, index) => {
    const slidePart = `ppt/slides/slide${String(index + 1)}.xml`
    const notesPart = targetOf(entries, slidePart, 'notesSlide')
    return notesPart !== undefined && targetOf(entries, notesPart, 'slide') === slidePart
      ? parsePart(entries, notesPart)
          .selectNodes('//p:sp[p:nvSpPr/p:nvPr/p:ph/@type="body"]//a:p', NS)
          .map(paragraph => paragraph.selectNodes('.//a:t', NS).map(node => node.text()).join(''))
      : undefined
  })
}

// ---- スライドの枚数・順序・見出し ----

async function headingsOf(world: AssertWorld): Promise<readonly (readonly string[])[]> {
  return slidesOf(await convertedEntries(world)).map(slide => markersOf(textOf(slide)))
}

Then(/^PPTX のスライドが (\d+) 枚になる$/, async function (this: AssertWorld, count: number) {
  assert.equal(slidesOf(await convertedEntries(this)).length, count)
})

Then('1 枚目、2 枚目のクリック前、2 枚目のクリック後、3 枚目のスライドが、この順に並ぶ', async function (this: AssertWorld) {
  const visibility = slidesOf(await convertedEntries(this)).map(slide => textOf(slide).includes('クリックで表示する項目'))
  assert.deepEqual(visibility, [false, false, true, false])
})

Then('各スライドの見出しが、画像ではなく文字として PPTX に含まれる', async function (this: AssertWorld) {
  const headings = await headingsOf(this)
  assert.deepEqual(headings.map(([heading]) => heading), ['売上の概要', '売上の内訳', '売上の内訳', '今後の予定'])
})

Then('PPTX の見出しが、slides.md と同じ順に並ぶ', async function (this: AssertWorld) {
  assert.deepEqual(await headingsOf(this), [['売上の概要'], ['売上の内訳'], ['今後の予定']])
})

Then(/^PPTX の見出しが、「([^」]+)」、「([^」]+)」の順に並ぶ$/, async function (this: AssertWorld, first: string, second: string) {
  assert.deepEqual(await headingsOf(this), [[first], [second]])
})

Then('PPTX の 3 枚目が、変更後の本文になる', async function (this: AssertWorld) {
  const third = slidesOf(await convertedEntries(this))[2]
  assert.ok(third !== undefined && textOf(third).includes(CHANGED_BODY))
})

Then(/^PPTX の 1 枚目に表示される総数が (\d+) になる$/, async function (this: AssertWorld, total: number) {
  const [first] = slidesOf(await convertedEntries(this))
  assert.equal(first === undefined ? undefined : /総数は(\d+)枚/u.exec(textOf(first))?.[1], String(total))
})

Then(/^PPTX の文字「([^」]+)」に、(https:\S+) へのリンクが設定される$/, async function (this: AssertWorld, text: string, url: string) {
  const entries = await convertedEntries(this)
  const targets = new Map(parsePart(entries, 'ppt/slides/_rels/slide1.xml.rels')
    .selectNodes('//rel:Relationship', NS)
    .map(node => [node.getAttr('Id'), node.getAttr('Target')]))
  const links = parsePart(entries, 'ppt/slides/slide1.xml')
    .selectNodes(`//a:r[normalize-space(a:t)='${text}']/a:rPr/a:hlinkClick`, NS)
    .map(node => new URL(targets.get(node.getAttr('r:id')) ?? '').href)
  assert.deepEqual(links, [new URL(url).href])
})

// ---- 発表者ノート ----

async function assertNote(world: AssertWorld, slideNumber: number, lines: readonly string[]): Promise<void> {
  assert.deepEqual(notesOf(await convertedEntries(world))[slideNumber - 1], lines)
}

Then(/^PPTX の (\d+) 枚目のノートが空になる$/, async function (this: AssertWorld, slideNumber: number) {
  await assertNote(this, slideNumber, [''])
})

Then(/^PPTX の (\d+) 枚目のノートが、「([^」]+)」になる$/, async function (this: AssertWorld, slideNumber: number, note: string) {
  await assertNote(this, slideNumber, [note])
})

Then(/^PPTX の (\d+) 枚目のノートが、「([^」]+)」と「([^」]+)」の 2 行になる$/, async function (this: AssertWorld, slideNumber: number, first: string, second: string) {
  await assertNote(this, slideNumber, [first, second])
})

Then(/^PPTX のクリック(前|後)のスライドのノートが、「([^」]+)」になる$/, async function (this: AssertWorld, timing: string, note: string) {
  await assertNote(this, timing === '前' ? 1 : 2, [note])
})

// ---- フォント・アニメーション・切り替え効果 ----

Then('PPTX に、本文と見出しの両方のフォントが埋め込まれる', async function (this: AssertWorld) {
  const fonts = parsePart(await convertedEntries(this), 'ppt/presentation.xml')
    .selectNodes('/p:presentation/p:embeddedFontLst/p:embeddedFont/p:font', NS)
    .map(node => node.getAttr('typeface'))
  assert.deepEqual(new Set(fonts), new Set(['Inter', 'Noto Sans JP']))
})

// スライドの番号は 1 から数える。要素の文字と、アニメーションの種類を返す
async function animationsOf(world: AssertWorld, slideNumber: number): Promise<readonly string[]> {
  const slide = parsePart(await convertedEntries(world), `ppt/slides/slide${String(slideNumber)}.xml`)
  return slide.selectNodes('//p:timing//p:cTn[@presetID]', NS).map((effect) => {
    const target = effect.selectNodes('.//p:spTgt', NS)[0]?.getAttr('spid') ?? ''
    const text = slide.selectNodes(`//p:sp[p:nvSpPr/p:cNvPr/@id='${target}']//a:t`, NS).map(node => node.text()).join('')
    return `${text}: ${ANIMATION_NAMES.get(effect.getAttr('presetID') ?? '') ?? ''}`
  })
}

Then('PPTX の 2 枚目に、アニメーションが設定されない', async function (this: AssertWorld) {
  assert.deepEqual(await animationsOf(this, 2), [])
})

Then('PPTX の 3 つの要素に、指定した種類のアニメーションが設定される', async function (this: AssertWorld) {
  assert.deepEqual(await animationsOf(this, 1), ['fade-in', 'zoom-in', 'fly-in'].map(type => `${type} の要素: ${type}`))
})

Then(/^PPTX の 1 枚目に、(\S+) のアニメーションが設定される$/, async function (this: AssertWorld, animation: string) {
  assert.deepEqual(await animationsOf(this, 1), [`段階的に表示する項目: ${animation}`])
})

function transitionsOf(slide: XmlDocument): readonly unknown[] {
  return slide.selectNodes('//p:transition[@p14:dur]', NS).map(transition => ({
    duration: Number(transition.getAttr('p14:dur')),
    fade: transition.selectNodes('./p:fade', NS).length,
    morph: transition.selectNodes('./p159:morph', NS).map(morph => morph.getAttr('option')),
  }))
}

async function assertTransitions(world: AssertWorld, expected: Readonly<Record<string, unknown>>): Promise<void> {
  const slides = slidesOf(await convertedEntries(world))
  assert.equal(slides.length, 3)
  assert.deepEqual(slides.map(slide => transitionsOf(slide)), slides.map(() => [expected]))
}

Then(/^PPTX のすべてのスライドに、(\d+) ミリ秒のフェードが設定される$/, async function (this: AssertWorld, duration: number) {
  await assertTransitions(this, { duration, fade: 1, morph: [] })
})

Then(/^PPTX のすべてのスライドに、文字の単位で (\d+) ミリ秒の変形が設定される$/, async function (this: AssertWorld, duration: number) {
  await assertTransitions(this, { duration, fade: 0, morph: ['byChar'] })
})

// ---- 前回の変換の後に変更した内容 ----

Then('PPTX の内容が、前回の変換の結果を再利用せずに変換した PPTX と一致する', async function (this: AssertWorld) {
  const full = await callTool(this, 'slide_convert', { project_dir: '/work/talk', out_path: '/work/full.pptx', cache: false })
  this.attach(JSON.stringify(full, undefined, 2), { mediaType: 'application/json', fileName: '前回の結果を再利用しない slide_convert の結果' })
  const reused = await snapshotPptx(outputOf(this))
  const converted = await snapshotPptx(inWork(this, '/work/full.pptx'))
  assert.deepEqual(diffPptxSnapshots(reused, converted), [])
})

Then('PPTX の 2 枚目の画像が、置き換え後の画像になる', async function (this: AssertWorld) {
  const entries = await convertedEntries(this)
  const image = targetOf(entries, 'ppt/slides/slide2.xml', 'image')
  assert.ok(image !== undefined && entries.get(image)?.equals(REPLACED_IMAGE) === true, image)
})

Then(/^PPTX のスライドの図に、「([^」]+)」の文字が表示される$/, async function (this: AssertWorld, label: string) {
  const entries = await convertedEntries(this)
  const image = entries.get(targetOf(entries, 'ppt/slides/slide1.xml', 'image') ?? '')
  assert.ok(image !== undefined, 'PPTX の 1 枚目に画像がありません')
  this.attach(image, { mediaType: 'image/png', fileName: 'PPTX の図' })
  const [labeled, unlabeled] = [await drawSvg(diagramSvg(label)), await drawSvg(diagramSvg(''))]
  this.attach(labeled, { mediaType: 'image/png', fileName: 'canvas に描画した図' })
  const difference = { labeled: await compareImages(image, labeled), unlabeled: await compareImages(image, unlabeled) }
  assert.ok(difference.labeled * 4 < difference.unlabeled, `異なる画素の割合: ${JSON.stringify(difference)}`)
})

Then('PPTX の 2 枚目だけに、図の画像が含まれる', async function (this: AssertWorld) {
  const entries = await convertedEntries(this)
  const images = slidesOf(entries).map((_slide, index) => targetOf(entries, `ppt/slides/slide${String(index + 1)}.xml`, 'image'))
  assert.deepEqual(
    images.map(image => image === undefined ? undefined : entries.get(image)?.toString('utf8')),
    [undefined, readFileSync(inWork(this, DIAGRAM_FILE), 'utf8'), undefined],
  )
})

// PPTX の写真を、同じ背景を Chromium で表示した画像と比べる。色を重ねない写真とは異なることも確かめる
async function assertOverlaidPhoto(world: AssertWorld, background: typeof COVER_BACKGROUND): Promise<void> {
  const entries = await convertedEntries(world)
  const image = entries.get(targetOf(entries, 'ppt/slides/slide1.xml', 'image') ?? '')
  assert.ok(image !== undefined, 'PPTX の 1 枚目に画像がありません')
  const url = `data:image/png;base64,${PHOTO.toString('base64')}`
  const overlaid = await screenshotHtml(photoArea(background, url, background.overlay), background)
  const original = await screenshotHtml(photoArea(background, url), background)
  world.attach(image, { mediaType: 'image/png', fileName: 'PPTX の写真' })
  world.attach(overlaid, { mediaType: 'image/png', fileName: 'Chromium で表示した写真' })
  const difference = { overlaid: await compareImages(image, overlaid, 10), original: await compareImages(image, original, 10) }
  assert.ok(difference.overlaid < 0.01 && difference.original > 0.3, `異なる画素の割合: ${JSON.stringify(difference)}`)
}

Then('PPTX の装飾に、半透明の黒を重ねた写真が表示される', async function (this: AssertWorld) {
  await assertOverlaidPhoto(this, { ...BODY_BACKGROUND, overlay: COVER_BACKGROUND.overlay })
})

Then('PPTX の表紙に、半透明の黒を重ねた写真が表示される', async function (this: AssertWorld) {
  await assertOverlaidPhoto(this, COVER_BACKGROUND)
})

Then('PPTX の写真に、外側ほど濃い半透明の黒が表示される', async function (this: AssertWorld) {
  await assertOverlaidPhoto(this, BODY_BACKGROUND)
})

Then('PPTX の 2 枚目だけに、半透明の黒を重ねた写真が含まれる', async function (this: AssertWorld) {
  const entries = await convertedEntries(this)
  const images = slidesOf(entries).map((_slide, index) => entries.get(targetOf(entries, `ppt/slides/slide${String(index + 1)}.xml`, 'image') ?? '')?.toString('utf8'))
  assert.deepEqual(
    images.map(image => image === undefined ? undefined : { photo: image.includes(PHOTO.toString('base64')), overlay: image.includes('linear-gradient') }),
    [undefined, { photo: true, overlay: true }, undefined],
  )
})

Then('PPTX の 2 枚目だけに、写真が含まれる', async function (this: AssertWorld) {
  const entries = await convertedEntries(this)
  const images = slidesOf(entries).map((_slide, index) => entries.get(targetOf(entries, `ppt/slides/slide${String(index + 1)}.xml`, 'image') ?? '')?.toString('utf8'))
  assert.deepEqual(images.map(image => image?.includes(PHOTO.toString('base64'))), [undefined, true, undefined])
})

// LibreOffice で、PPTX の 1 枚目を描画する
async function renderFirstSlide(world: AssertWorld): Promise<PpmImage> {
  const directory = path.join(world.runDirectory, 'render')
  const { pdfPath } = await new SofficePdfConverter().convertToPdf({ inputPath: outputOf(world), outputDirectory: directory, timeoutMs: CONVERT_TIMEOUT_MS })
  const [file] = rasterize(pdfPath, directory)
  if (file === undefined) throw new Error(`${pdfPath} を画像にできませんでした`)
  const page = readPpm(file)
  world.attach(ppmToPng(page), { mediaType: 'image/png', fileName: '変換したスライド' })
  return page
}

// Slidev のスライドの幅は 980px。写真は、左半分が赤、右半分が青。位置は、見出しの文字と比べる
Then('PPTX の見出しの装飾に、写真が表示される', async function (this: AssertWorld) {
  const page = await renderFirstSlide(this)
  const scale = page.width / 980
  const [red, blue] = [colorBounds(page, [220, 20, 20], 24), colorBounds(page, [20, 20, 220], 24)]
  const text = colorBounds(page, TEXT_COLOR, 24)
  const isNear = (actual: number, expected: number, tolerance = 2): boolean => Math.abs(actual - expected * scale) <= tolerance * scale
  assert.deepEqual({
    redWidth: isNear(red.maxX - red.minX, HEADING_DECORATION.width / 2),
    blueWidth: isNear(blue.maxX - blue.minX, HEADING_DECORATION.width / 2),
    height: isNear(red.maxY - red.minY, HEADING_DECORATION.height),
    adjacent: isNear(blue.minX - red.maxX, 0),
    leftOfText: isNear(text.minX - red.minX, HEADING_DECORATION.width + HEADING_DECORATION.gap, 5),
    middleOfText: isNear((text.minY + text.maxY) / 2 - (red.minY + red.maxY) / 2, 0, 5),
  }, { redWidth: true, blueWidth: true, height: true, adjacent: true, leftOfText: true, middleOfText: true }, JSON.stringify({ red, blue, text, scale }))
})

Then('PPTX の項目の文字の左に、アイコンが表示される', async function (this: AssertWorld) {
  const page = await renderFirstSlide(this)
  const [icon, text] = [colorBounds(page, ICON_COLOR, 24), colorBounds(page, TEXT_COLOR, 24)]
  assert.ok(icon.pixels > 500 && text.pixels > 500 && icon.maxX < text.minX && icon.minY < text.maxY && icon.maxY > text.minY, JSON.stringify({ icon, text }))
})

// 字形の余白の差があるので、左端の差は文字の幅の半分まで許容する
Then('項目の 1 行目と 2 行目の文字の左端が、アイコンの右でそろう', async function (this: AssertWorld) {
  const page = await renderFirstSlide(this)
  const icon = colorBounds(page, ICON_COLOR, 24)
  const text = colorBounds(page, TEXT_COLOR, 24)
  const middle = (text.minY + text.maxY) / 2
  const first = colorBounds(page, TEXT_COLOR, 24, { ...text, maxY: middle })
  const second = colorBounds(page, TEXT_COLOR, 24, { ...text, minY: middle })
  const isAligned = Math.abs(first.minX - second.minX) < page.width / 980 * 10
  assert.ok(isAligned && icon.maxX >= 0 && icon.maxX < Math.min(first.minX, second.minX), JSON.stringify({ icon, first, second }))
})

// 赤と青の画素の有無を調べる
Then('PPTX の画像が、青い画像になる', async function (this: AssertWorld) {
  const page = await renderFirstSlide(this)
  const hasColor = (rgb: readonly [number, number, number]): boolean => colorBounds(page, rgb, 24).pixels > 1000
  assert.deepEqual({ blue: hasColor([20, 20, 220]), red: hasColor([220, 20, 20]) }, { blue: true, red: false })
})

async function headingColors(world: AssertWorld): Promise<readonly (string | undefined)[]> {
  return parsePart(await convertedEntries(world), 'ppt/slides/slide1.xml')
    .selectNodes('//a:r[contains(a:t, \'売上の概要\')]/a:rPr/a:solidFill/a:srgbClr', NS)
    .map(node => node.getAttr('val')?.toUpperCase())
}

Then('PPTX の見出しの文字の色が、変更後の色になる', async function (this: AssertWorld) {
  assert.deepEqual(await headingColors(this), ['FF00FF'])
})

Then('PPTX の見出しの文字の色が、青になる', async function (this: AssertWorld) {
  assert.deepEqual(await headingColors(this), ['1414DC'])
})
