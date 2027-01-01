/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import type { CalloutShape, EvidenceLayout, ImagePlacement } from '../../../cli/src/domain/evidence-xlsx/layout.js'
import { EMU_PER_PIXEL, ROW_HEIGHT_PX } from '../../../cli/src/domain/evidence-xlsx/layout.js'
import { PART_DRAWING } from '../../../cli/src/domain/evidence-xlsx/ooxml.js'
import type { Annotation } from '../../../cli/src/domain/evidence-xlsx/spec-schema.js'
import { entryText } from '../../../cli/tests/_helpers/zip-entries.js'
import type { DraftImage } from './evidence-create.js'
import { draftWorkbookOf, useDraftSpecs } from './evidence-create.js'
import { readWorkbook } from './evidence-workbook.js'

const ANCHOR = { x: 0.44, y: 0.33 }
const OUTSIDE_ANCHOR = { x: 0.6, y: 0.33 }
// INNER_BOX の右端の縦の中央の、表示の大きさが 960×540px の画像の左上からの位置
const INNER_BOX_RIGHT_CENTER = { x: 499, y: 176 }
const POINTS_TO_PX = 96 / 72
// 11pt の文字の 1 行の高さ (px) の下限
const MIN_LINE_HEIGHT_PX = 14
const MIN_SHAPE_SIZE_PX = 1

interface Position {
  readonly x: number
  readonly y: number
}

// 同じ画像の赤枠。指し先の Given が、吹き出しの注記と合わせて 1 枚の画像にする
const highlights = new WeakMap<AssertWorld, Annotation[]>()
const anchors = new WeakMap<AssertWorld, Position>()

function imageWith(annotations: readonly Annotation[], height = 600): DraftImage {
  return { item: { imagePath: '/img/shot.png', caption: 'キャプション', annotations }, width: 960, height }
}

function useImages(world: AssertWorld, ...images: readonly DraftImage[]): void {
  useDraftSpecs(world, { spec: images })
}

function calloutsOf(placement: Readonly<ImagePlacement>): readonly CalloutShape[] {
  return placement.annotationShapes.filter((shape): shape is CalloutShape => shape.kind === 'callout')
}

function firstPlacement(world: AssertWorld): ImagePlacement {
  const placement = draftWorkbookOf(world).layout.placements[0]
  if (placement === undefined) throw new Error('画像の配置がありません')
  return placement
}

function px(emu: number): number {
  return emu / EMU_PER_PIXEL
}

// 1-based の行の上端の位置 (px)。layout.rows に無い行は既定の行高
function rowTopPx(layout: Readonly<EvidenceLayout>, row: number): number {
  let top = 0
  for (let current = 1; current < row; current += 1) {
    const found = layout.rows.find(entry => entry.row === current)
    top += found === undefined ? ROW_HEIGHT_PX : found.heightPoints * POINTS_TO_PX
  }
  return top
}

function callout(text: string, anchor: Position = ANCHOR): Annotation {
  return { type: 'callout', text, anchor }
}

Given('画像に、吹き出しの注記が 1 つある', function (this: AssertWorld) {
  anchors.set(this, ANCHOR)
  useImages(this, imageWith([callout('検証用アカウントを入力する')]))
})

Given('画像に、短い文言の注記と、枠の幅に 1 行で収まらない文言の注記がある', function (this: AssertWorld) {
  useImages(this, imageWith([
    callout('短い文言', { x: 0.5, y: 0.2 }),
    callout('この欄に検証用のアカウントの名前を入力し、送信のボタンを押して画面の切り替わりを確認する', { x: 0.5, y: 0.7 }),
  ]))
})

Given('画像に、指し先の高さが近い吹き出しの注記が 3 つある', function (this: AssertWorld) {
  useImages(this, imageWith([
    callout('上', { x: 0.2, y: 0.3 }),
    callout('下', { x: 0.6, y: 0.32 }),
    callout('中', { x: 0.4, y: 0.31 }),
  ]))
})

// 最後の枠の下端が、高さ 160px の画像の下端より下になる
function crowdedImage(): DraftImage {
  return imageWith(['注記 A', '注記 B', '注記 C', '注記 D'].map((text, offset) => callout(text, { x: 0.5, y: 0.9 + offset * 0.02 })), 160)
}

Given('1 件目の項目の画像に、画像の下端の近くを指す吹き出しの注記が並んでいる', function (this: AssertWorld) {
  useImages(this, crowdedImage())
})

Given('2 件目の項目に、注記の無い画像が指定されている', function (this: AssertWorld) {
  useImages(this, crowdedImage(), imageWith([], 300))
})

function highlight(box: { readonly x: number, readonly y: number, readonly w: number, readonly h: number }): Annotation {
  return { type: 'highlight', box }
}

const INNER_BOX = { x: 0.3, y: 0.28, w: 0.22, h: 0.09 }

Given('画像に、赤枠がある', function (this: AssertWorld) {
  highlights.set(this, [highlight(INNER_BOX)])
})

Given('画像に、大きい赤枠がある', function (this: AssertWorld) {
  highlights.set(this, [highlight({ x: 0.1, y: 0.1, w: 0.6, h: 0.5 })])
})

Given('大きい赤枠の内側に、小さい赤枠がある', function (this: AssertWorld) {
  highlights.get(this)?.push(highlight(INNER_BOX))
})

// 表示の大きさを 960×540px にする
function pointTo(world: AssertWorld, anchor: Position): void {
  anchors.set(world, anchor)
  useImages(world, imageWith([...highlights.get(world) ?? [], callout('検証用アカウントを入力する', anchor)], 540))
}

Given(/^同じ画像に、(?:小さい)?赤枠の内側を指す吹き出しの注記がある$/, function (this: AssertWorld) {
  pointTo(this, ANCHOR)
})

Given('同じ画像に、赤枠の外側を指す吹き出しの注記がある', function (this: AssertWorld) {
  pointTo(this, OUTSIDE_ANCHOR)
})

function firstCallout(world: AssertWorld): CalloutShape {
  const box = calloutsOf(firstPlacement(world))[0]
  if (box === undefined) throw new Error('吹き出しの図形がありません')
  return box
}

// 画像の左上からの、指し先の位置 (px)
function anchorPx(world: AssertWorld): Position {
  const anchor = anchors.get(world)
  if (anchor === undefined) throw new Error('先に Given で注記の指し先を決めてください')
  const { displayWidthPx, displayHeightPx } = firstPlacement(world).anchor
  return { x: Math.round(anchor.x * displayWidthPx), y: Math.round(anchor.y * displayHeightPx) }
}

Then('注記の枠の左端が、画像の右端より右にある', function (this: AssertWorld) {
  const left = px(firstCallout(this).offsetXEmu)
  const imageRight = firstPlacement(this).anchor.displayWidthPx
  assert.ok(left > imageRight, `枠の左端 ${String(left)} px、画像の右端 ${String(imageRight)} px`)
})

Then('注記の枠の縦の中央が、指し先の高さにそろう', function (this: AssertWorld) {
  const box = firstCallout(this)
  assert.equal(Math.round(px(box.offsetYEmu + box.heightEmu / 2)), anchorPx(this).y)
})

function shortAndLongCallouts(world: AssertWorld): { readonly short: CalloutShape, readonly long: CalloutShape } {
  const [short, long] = calloutsOf(firstPlacement(world))
  if (short === undefined || long === undefined) throw new Error('吹き出しの図形が 2 つありません')
  return { short, long }
}

Then('2 つの注記の枠の幅が同じになる', function (this: AssertWorld) {
  const { short, long } = shortAndLongCallouts(this)
  assert.equal(long.widthEmu, short.widthEmu)
})

Then('1 行で収まらない文言の注記の枠が、2 行以上の文言を収める高さになる', function (this: AssertWorld) {
  const { short, long } = shortAndLongCallouts(this)
  assert.ok(px(long.heightEmu) >= px(short.heightEmu) + MIN_LINE_HEIGHT_PX, `${String(px(short.heightEmu))} px、${String(px(long.heightEmu))} px`)
})

interface DrawnShape {
  readonly name: string
  readonly x: number
  readonly y: number
  readonly cx: number
  readonly cy: number
  readonly flipH: boolean
  readonly flipV: boolean
  readonly tail: boolean
}

function drawnShapes(xml: string): readonly DrawnShape[] {
  return xml.matchAll(/<xdr:sp>([\s\S]*?)<\/xdr:sp>/g).map((match) => {
    const body = match[1] ?? ''
    const name = /<xdr:cNvPr id="\d+" name="(\w+)/.exec(body)?.[1] ?? ''
    const transform = /<a:xfrm([^>]*)><a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(body)
    if (transform === null) throw new Error(`図形の位置が読めません: ${body.slice(0, 200)}`)
    const attributes = transform[1] ?? ''
    return {
      name,
      x: Number(transform[2]),
      y: Number(transform[3]),
      cx: Number(transform[4]),
      cy: Number(transform[5]),
      flipH: attributes.includes('flipH="1"'),
      flipV: attributes.includes('flipV="1"'),
      tail: body.includes('<a:tailEnd type="triangle"'),
    }
  }).toArray()
}

async function shapeOf(world: AssertWorld, name: 'Callout' | 'Arrow'): Promise<DrawnShape> {
  const shapes = drawnShapes(entryText(await readWorkbook(world), PART_DRAWING))
  const shape = shapes.find(candidate => candidate.name === name)
  if (shape === undefined) throw new Error(`${name} の図形がありません: ${shapes.map(candidate => candidate.name).join(', ')}`)
  return shape
}

async function assertArrowTip(world: AssertWorld, expected: Position, toleranceY = 0): Promise<void> {
  const arrow = await shapeOf(world, 'Arrow')
  const tip = { x: px(arrow.flipH ? arrow.x : arrow.x + arrow.cx), y: px(arrow.flipV ? arrow.y : arrow.y + arrow.cy) }
  assert.deepEqual(
    { x: tip.x, nearY: Math.abs(tip.y - expected.y) <= toleranceY, tail: arrow.tail },
    { x: expected.x, nearY: true, tail: true },
    JSON.stringify({ tip, expected }),
  )
}

Then('矢印が、注記の枠の左辺の中央から出る', async function (this: AssertWorld) {
  const box = await shapeOf(this, 'Callout')
  const arrow = await shapeOf(this, 'Arrow')
  const start = { x: arrow.flipH ? arrow.x + arrow.cx : arrow.x, y: arrow.flipV ? arrow.y + arrow.cy : arrow.y }
  assert.deepEqual({ x: px(start.x), y: Math.round(px(start.y)) }, { x: px(box.x), y: Math.round(px(box.y + box.cy / 2)) })
})

// 水平な線は、描画されるように高さを最小の 1px にするので、矢尻の高さは 1px までずれる
Then('矢尻が、注記の指し先にある', async function (this: AssertWorld) {
  await assertArrowTip(this, anchorPx(this), MIN_SHAPE_SIZE_PX)
})

Then(/^矢尻が、(?:小さい)?赤枠の右端の縦の中央にある$/, async function (this: AssertWorld) {
  await assertArrowTip(this, INNER_BOX_RIGHT_CENTER)
})

function calloutsFromTop(world: AssertWorld): readonly CalloutShape[] {
  return calloutsOf(firstPlacement(world)).toSorted((left, right) => left.offsetYEmu - right.offsetYEmu)
}

Then('3 つの注記の枠が、互いに重ならない', function (this: AssertWorld) {
  const boxes = calloutsFromTop(this)
  const overlaps = boxes.slice(1).filter((box, offset) => {
    const above = boxes.at(offset)
    return above !== undefined && box.offsetYEmu < above.offsetYEmu + above.heightEmu
  })
  assert.deepEqual({ boxes: boxes.length, overlaps }, { boxes: 3, overlaps: [] })
})

Then('3 つの注記の枠が、指し先の高さの順に上から並ぶ', function (this: AssertWorld) {
  assert.deepEqual(calloutsFromTop(this).map(box => box.text), ['上', '中', '下'])
})

// 1 件目の画像の上端からの、最後の注記の枠の下端の位置 (px)
function lastCalloutBottom(placement: Readonly<ImagePlacement>): number {
  return Math.max(...calloutsOf(placement).map(box => px(box.offsetYEmu + box.heightEmu)))
}

Then('最後の注記の枠の下端が、画像の下端より下にある', function (this: AssertWorld) {
  const placement = firstPlacement(this)
  assert.ok(lastCalloutBottom(placement) > placement.anchor.displayHeightPx)
})

Then('2 件目の項目の見出しの行が、最後の注記の枠の下端より下にある', function (this: AssertWorld) {
  const { layout } = draftWorkbookOf(this)
  const [first, second] = layout.placements
  if (first === undefined || second === undefined) throw new Error('画像の配置が 2 つありません')
  const imageTop = rowTopPx(layout, first.anchor.row + 1)
  assert.ok(rowTopPx(layout, second.anchor.row) > imageTop + lastCalloutBottom(first))
})
