/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import type { CalloutShape, EvidenceImageSource, EvidenceLayout, ImagePlacement } from '../../../../src/domain/evidence-xlsx/layout.js'
import { buildEvidenceLayout, EMU_PER_PIXEL, ROW_HEIGHT_PX } from '../../../../src/domain/evidence-xlsx/layout.js'
import { buildDrawingXml } from '../../../../src/domain/evidence-xlsx/ooxml.js'
import { Writable } from 'node:stream'

import { errorData, executeEvidenceCreate } from '../../../../src/commands/evidence-xlsx/create.js'
import type { Annotation } from '../../../../src/domain/evidence-xlsx/spec-schema.js'

import { generateCommandWorkbook, hasCommandState } from './evidence-command.js'

const ANCHOR = { x: 0.44, y: 0.33 }
const POINTS_TO_PX = 96 / 72
// 11pt の文字の 1 行の高さ (px) の下限
const MIN_LINE_HEIGHT_PX = 14
const MIN_SHAPE_SIZE_PX = 1

interface CalloutState {
  images: readonly EvidenceImageSource[]
  layout?: EvidenceLayout
  drawingXml?: string
  spec?: unknown
  pending?: Annotation[]
  failure?: Readonly<Record<string, unknown>>
}

const states = new WeakMap<AssertWorld, CalloutState>()

function stateOf(world: AssertWorld): CalloutState {
  const state = states.get(world)
  if (state === undefined) throw new Error('先に Given で画像と注記を用意してください')
  return state
}

function imageWith(annotations: readonly Annotation[], height = 600): EvidenceImageSource {
  return { item: { imagePath: '/img/shot.png', caption: 'キャプション', annotations }, width: 960, height }
}

function layoutOf(world: AssertWorld): EvidenceLayout {
  const { layout } = stateOf(world)
  if (layout === undefined) throw new Error('先に When で配置を決めてください')
  return layout
}

function calloutsOf(placement: Readonly<ImagePlacement>): readonly CalloutShape[] {
  return placement.annotationShapes.filter((shape): shape is CalloutShape => shape.kind === 'callout')
}

function firstPlacement(world: AssertWorld): ImagePlacement {
  const placement = layoutOf(world).placements[0]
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

function callout(text: string, anchor: { readonly x: number, readonly y: number } = ANCHOR): Annotation {
  return { type: 'callout', text, anchor }
}

Given('表示幅 960px の画像に、指し先 \\(0.44, 0.33) の吹き出しの注記が 1 つある', function (this: AssertWorld) {
  states.set(this, { images: [imageWith([callout('検証用アカウントを入力する')])] })
})

Given('枠の幅に 1 行で収まらない文言の注記がある', function (this: AssertWorld) {
  states.set(this, {
    images: [imageWith([
      callout('短い文言', { x: 0.5, y: 0.2 }),
      callout('この欄に検証用のアカウントの名前を入力し、送信のボタンを押して画面の切り替わりを確認する', { x: 0.5, y: 0.7 }),
    ])],
  })
})

Given('指し先 \\(0.44, 0.33) の吹き出しの注記がある', function (this: AssertWorld) {
  states.set(this, { images: [imageWith([callout('検証用アカウントを入力する')])] })
})

Given('1 枚の画像に、指し先の高さが近い吹き出しの注記が 3 つある', function (this: AssertWorld) {
  states.set(this, {
    images: [imageWith([
      callout('上', { x: 0.2, y: 0.3 }),
      callout('下', { x: 0.6, y: 0.32 }),
      callout('中', { x: 0.4, y: 0.31 }),
    ])],
  })
})

Given('画像の下端の近くを指す吹き出しの注記が並び、最後の枠の下端が画像の下端より下にある', function (this: AssertWorld) {
  const annotations = ['注記 A', '注記 B', '注記 C', '注記 D'].map((text, offset) => callout(text, { x: 0.5, y: 0.9 + offset * 0.02 }))
  states.set(this, { images: [imageWith(annotations, 160), imageWith([], 300)] })
})

Given('吹き出しの注記に box を記述した仕様 JSON がある', function (this: AssertWorld) {
  states.set(this, {
    images: [],
    spec: {
      title: '注記の確認',
      createdDate: '2026-12-15',
      items: [{
        imagePath: '/img/shot.png',
        annotations: [{ type: 'callout', text: 'ここ', box: { x: 0.5, y: 0.1, w: 0.3, h: 0.1 }, anchor: ANCHOR }],
      }],
    },
  })
})

function highlight(box: { readonly x: number, readonly y: number, readonly w: number, readonly h: number }): Annotation {
  return { type: 'highlight', box }
}

const INNER_BOX = { x: 0.3, y: 0.28, w: 0.22, h: 0.09 }

Given('表示の大きさが 960×540px の画像に、highlight の box \\{x: 0.30, y: 0.28, w: 0.22, h: 0.09} がある', function (this: AssertWorld) {
  states.set(this, { images: [], pending: [highlight(INNER_BOX)] })
})

Given('表示の大きさが 960×540px の画像に、外側の highlight の box \\{x: 0.10, y: 0.10, w: 0.60, h: 0.50} がある', function (this: AssertWorld) {
  states.set(this, { images: [], pending: [highlight({ x: 0.1, y: 0.1, w: 0.6, h: 0.5 })] })
})

Given('その内側に、highlight の box \\{x: 0.30, y: 0.28, w: 0.22, h: 0.09} がある', function (this: AssertWorld) {
  stateOf(this).pending?.push(highlight(INNER_BOX))
})

Given('その後に、同じ面積の highlight の box \\{x: 0.40, y: 0.30, w: 0.22, h: 0.09} がある', function (this: AssertWorld) {
  stateOf(this).pending?.push(highlight({ x: 0.4, y: 0.3, w: 0.22, h: 0.09 }))
})

Given('同じ画像に、anchor \\({float}, {float}) の注釈がある', function (this: AssertWorld, x: number, y: number) {
  const state = stateOf(this)
  state.images = [imageWith([...state.pending ?? [], callout('検証用アカウントを入力する', { x, y })], 540)]
})

When('xlsx の配置を決める', function (this: AssertWorld, _block: string) {
  const state = stateOf(this)
  state.layout = buildEvidenceLayout({ title: '注記の確認', createdDate: '2026-12-15', extraHeaders: [], images: state.images })
})

When('xlsx を生成する', function (this: AssertWorld, _block: string) {
  // 「実行コマンド」シートのシナリオも同じ文の When を使う
  if (hasCommandState(this)) {
    generateCommandWorkbook(this)
    return
  }
  const state = stateOf(this)
  state.layout = buildEvidenceLayout({ title: '注記の確認', createdDate: '2026-12-15', extraHeaders: [], images: state.images })
  state.drawingXml = buildDrawingXml(state.layout.placements)
})

When('evidence_create を実行する', async function (this: AssertWorld, _block: string) {
  const state = stateOf(this)
  const discard = new Writable({
    write: (_chunk, _encoding, done) => {
      done()
    },
  })
  try {
    await executeEvidenceCreate({ input: 'spec.json', out: 'out.xlsx' }, {
      stdout: discard,
      stderr: discard,
      readFile: () => Promise.resolve(JSON.stringify(state.spec)),
      lintText: () => Promise.resolve([]),
      writeWorkbook: () => Promise.reject(new Error('writeWorkbook must not be called')),
    })
  }
  catch (error: unknown) {
    state.failure = errorData(error)
  }
})

Then('注記の枠の左端は画像の右端より右にあり、枠の縦の中心は指し先の高さにそろう', function (this: AssertWorld) {
  const placement = firstPlacement(this)
  const box = calloutsOf(placement)[0]
  if (box === undefined) throw new Error('吹き出しの図形がありません')
  const imageRight = placement.anchor.displayWidthPx
  const anchorY = Math.round(ANCHOR.y * placement.anchor.displayHeightPx)
  assert.deepEqual(
    { rightOfImage: px(box.offsetXEmu) > imageRight, centerY: Math.round(px(box.offsetYEmu + box.heightEmu / 2)) },
    { rightOfImage: true, centerY: anchorY },
  )
})

Then('枠の幅は変わらず、枠の高さが 2 行以上の文言を収める高さになる', function (this: AssertWorld) {
  const [short, long] = calloutsOf(firstPlacement(this))
  if (short === undefined || long === undefined) throw new Error('吹き出しの図形が 2 つありません')
  assert.deepEqual(
    { width: long.widthEmu, fitsTwoLines: px(long.heightEmu) >= px(short.heightEmu) + MIN_LINE_HEIGHT_PX },
    { width: short.widthEmu, fitsTwoLines: true },
  )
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

Then('枠の左辺の中点から指し先へ向かう矢尻付きの線が描画される', function (this: AssertWorld) {
  const { drawingXml } = stateOf(this)
  if (drawingXml === undefined) throw new Error('先に When で drawing を作ってください')
  const placement = firstPlacement(this)
  const shapes = drawnShapes(drawingXml)
  const box = shapes.find(shape => shape.name === 'Callout')
  const arrow = shapes.find(shape => shape.name === 'Arrow')
  if (box === undefined || arrow === undefined) throw new Error(`吹き出しと矢印の図形がそろいません: ${shapes.map(shape => shape.name).join(', ')}`)
  const start = { x: arrow.flipH ? arrow.x + arrow.cx : arrow.x, y: arrow.flipV ? arrow.y + arrow.cy : arrow.y }
  const end = { x: arrow.flipH ? arrow.x : arrow.x + arrow.cx, y: arrow.flipV ? arrow.y : arrow.y + arrow.cy }
  const anchor = { x: Math.round(ANCHOR.x * placement.anchor.displayWidthPx), y: Math.round(ANCHOR.y * placement.anchor.displayHeightPx) }
  // 水平な線は、描画されるように高さを最小の 1px にするので、終点の高さは指し先から 1px までずれる
  assert.deepEqual(
    { startX: px(start.x), startY: Math.round(px(start.y)), endX: px(end.x), endNearAnchorY: Math.abs(px(end.y) - anchor.y) <= MIN_SHAPE_SIZE_PX, tail: arrow.tail },
    { startX: px(box.x), startY: Math.round(px(box.y + box.cy / 2)), endX: anchor.x, endNearAnchorY: true, tail: true },
  )
})

function arrowTipPx(world: AssertWorld): { readonly x: number, readonly y: number } {
  const { drawingXml } = stateOf(world)
  if (drawingXml === undefined) throw new Error('先に When で drawing を作ってください')
  const arrow = drawnShapes(drawingXml).find(shape => shape.name === 'Arrow')
  if (arrow === undefined) throw new Error('矢印の図形がありません')
  return { x: px(arrow.flipH ? arrow.x : arrow.x + arrow.cx), y: px(arrow.flipV ? arrow.y : arrow.y + arrow.cy) }
}

Then('矢尻は highlight の右端の縦の中央（画像の左上から 499px, 176px）にある', function (this: AssertWorld) {
  assert.deepEqual(arrowTipPx(this), { x: 499, y: 176 })
})

Then('矢尻は anchor（画像の左上から 576px, 178px）にある', function (this: AssertWorld) {
  const tip = arrowTipPx(this)
  // 水平な線は、描画されるように高さを最小の 1px にするので、矢尻の高さは anchor から 1px までずれる
  assert.deepEqual({ x: tip.x, nearY: Math.abs(tip.y - 178) <= MIN_SHAPE_SIZE_PX }, { x: 576, nearY: true })
})

Then('矢尻は、面積の小さい内側の highlight の右端の縦の中央（画像の左上から 499px, 176px）にある', function (this: AssertWorld) {
  assert.deepEqual(arrowTipPx(this), { x: 499, y: 176 })
})

Then('3 つの枠は互いに重ならず、指し先の高さの順に上から並ぶ', function (this: AssertWorld) {
  const boxes = [...calloutsOf(firstPlacement(this))].toSorted((left, right) => left.offsetYEmu - right.offsetYEmu)
  const overlaps = boxes.slice(1).filter((box, offset) => {
    const above = boxes.at(offset)
    return above !== undefined && box.offsetYEmu < above.offsetYEmu + above.heightEmu
  }).length
  assert.deepEqual({ order: boxes.map(box => box.text), overlaps }, { order: ['上', '中', '下'], overlaps: 0 })
})

Then('次の項目のキャプションの行は、最後の枠の下端より下にある', function (this: AssertWorld) {
  const layout = layoutOf(this)
  const [first, second] = layout.placements
  if (first === undefined || second === undefined) throw new Error('画像の配置が 2 つありません')
  const imageTop = rowTopPx(layout, first.anchor.row + 1)
  const lastBottom = Math.max(...calloutsOf(first).map(box => px(box.offsetYEmu + box.heightEmu)))
  const nextCaptionTop = rowTopPx(layout, second.anchor.row)
  assert.deepEqual(
    { belowImage: lastBottom > first.anchor.displayHeightPx, captionBelowCallouts: nextCaptionTop > imageTop + lastBottom },
    { belowImage: true, captionBelowCallouts: true },
  )
})

Then('invalid-spec になり、items[0].annotations[0].box が未知のキーとして列挙される', function (this: AssertWorld) {
  const { failure } = stateOf(this)
  const detail = typeof failure?.['detail'] === 'string' ? failure['detail'] : ''
  assert.deepEqual(
    { reason: failure?.['reason'], errors: detail.split('\n').map(line => line.trim()).filter(line => line.startsWith('- ')) },
    { reason: 'invalid-spec', errors: ['- items[0].annotations[0].box: unknown key'] },
  )
})
