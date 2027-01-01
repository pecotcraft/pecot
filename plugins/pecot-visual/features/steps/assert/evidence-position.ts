/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { CALLOUT_GAP_PX, CALLOUT_INSET_Y_PX, CALLOUT_LINE_HEIGHT_PX, CALLOUT_WIDTH_PX } from '../../../cli/src/domain/evidence-xlsx/layout.js'
import type { Annotation } from '../../../cli/src/domain/evidence-xlsx/spec-schema.js'
import type { PixelRegion, PpmImage } from '../../../cli/tests/_helpers/raster.js'
import { colorBounds, countColorOutside } from '../../../cli/tests/_helpers/raster.js'
import { IMAGE_COLOR_TOLERANCE, pdfTextIn, renderedOf } from './evidence-render.js'
import type { Rgb, Shot } from './evidence-workbook.js'
import { CREATED_DATE, placeShot, placeSpec, specOf, useBuiltServer } from './evidence-workbook.js'
import { structuredOf } from './tool-call.js'

const ANNOTATION_RED: Rgb = [0xFF, 0x00, 0x00]
const IMAGE_ASPECT = 16 / 9
// 1920×1080 の画像を縮小した表示の大きさ (px)
const SHOT_DISPLAY_WIDTH_PX = 960
const SHOT_DISPLAY_HEIGHT_PX = 540
// 画像の表示幅 (pt)。fitToWidth=1 で、吹き出しの枠の右端までの幅が 720pt に縮む
const IMAGE_DISPLAY_WIDTH_PT = 720 * SHOT_DISPLAY_WIDTH_PX / (SHOT_DISPLAY_WIDTH_PX + CALLOUT_GAP_PX + CALLOUT_WIDTH_PX)
// ページ分割で画像が割れていれば、16:9 から大きくずれる
const ASPECT_TOLERANCE = 0.02
// ooxml.ts の線幅から求める許容 (pt)。枠線 2.25pt の半分、矢印の線幅 3pt の半分、矢尻 (w="lg") の半幅
const BORDER_HALF_PT = 1.125
const ARROW_LINE_HALF_PT = 1.5
const ARROWHEAD_HALF_PT = 7.5
// レンダラの丸めと、画像枠の内側で外接矩形を測ることによる誤差 (px)
const RENDER_MARGIN_PX = 3

const CALLOUT_TEXT = '右下を指す'

interface Edges {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

interface PositionShot extends Shot {
  readonly caption: string
  readonly annotations: readonly Annotation[]
}

// 画像の色は、注記の赤・画像の枠・帯・白・黒のどれからも離す
const INNER_SHOT: PositionShot = {
  name: '21-position.png',
  width: 1920,
  height: 1080,
  rgb: [40, 160, 80],
  caption: '右下の注記',
  annotations: [
    { type: 'highlight', box: { x: 0.55, y: 0.55, w: 0.15, h: 0.15 } },
    { type: 'callout', text: CALLOUT_TEXT, anchor: { x: 0.97, y: 0.74 } },
    { type: 'arrow', from: { x: 0.6, y: 0.85 }, to: { x: 0.9, y: 0.8 } },
  ],
}
const EDGE_SHOT: PositionShot = {
  name: '22-edge.png',
  width: 1920,
  height: 1080,
  rgb: [160, 80, 200],
  caption: '端の注記',
  annotations: [
    { type: 'highlight', box: { x: 0.82, y: 0.1, w: 0.18, h: 0.2 } },
    { type: 'highlight', box: { x: 0.1, y: 0.8, w: 0.2, h: 0.2 } },
    { type: 'arrow', from: { x: 0.45, y: 0.95 }, to: { x: 1, y: 0.9 } },
  ],
}
const POSITION_SHOTS = [INNER_SHOT, EDGE_SHOT]

function itemOf(world: AssertWorld, shot: PositionShot): { readonly imagePath: string, readonly caption: string, readonly annotations: readonly Annotation[] } {
  return { imagePath: placeShot(world, shot), caption: shot.caption, annotations: shot.annotations }
}

// 注記の相対座標の外接矩形と、端ごとの許容 (pt)。矢尻は to の点を含む縦の端にだけ足す
function annotationBounds(annotation: Annotation): { readonly rectangle: PixelRegion, readonly tolerance: Edges } {
  const border: Edges = { left: BORDER_HALF_PT, top: BORDER_HALF_PT, right: BORDER_HALF_PT, bottom: BORDER_HALF_PT }
  if (annotation.type === 'highlight') {
    const { x, y, w, h } = annotation.box
    return { rectangle: { minX: x, minY: y, maxX: x + w, maxY: y + h }, tolerance: border }
  }
  if (annotation.type === 'callout') {
    // 枠は画像の右の余白にあり、縦の中心が指し先の高さにそろう。矢印が指し先まで伸びる。文言は 1 行に収まる
    const left = 1 + CALLOUT_GAP_PX / SHOT_DISPLAY_WIDTH_PX
    const height = (CALLOUT_LINE_HEIGHT_PX + CALLOUT_INSET_Y_PX * 2) / SHOT_DISPLAY_HEIGHT_PX
    const top = annotation.anchor.y - height / 2
    return {
      rectangle: { minX: annotation.anchor.x, minY: top, maxX: left + CALLOUT_WIDTH_PX / SHOT_DISPLAY_WIDTH_PX, maxY: top + height },
      tolerance: { ...border, left: ARROW_LINE_HALF_PT },
    }
  }
  const { from, to } = annotation
  const isHeadOnTop = to.y <= from.y
  return {
    rectangle: { minX: Math.min(from.x, to.x), minY: Math.min(from.y, to.y), maxX: Math.max(from.x, to.x), maxY: Math.max(from.y, to.y) },
    tolerance: {
      left: ARROW_LINE_HALF_PT,
      right: ARROW_LINE_HALF_PT,
      top: ARROW_LINE_HALF_PT + (isHeadOnTop ? ARROWHEAD_HALF_PT : 0),
      bottom: ARROW_LINE_HALF_PT + (isHeadOnTop ? 0 : ARROWHEAD_HALF_PT),
    },
  }
}

interface MeasuredImage {
  readonly page: PpmImage
  // 1 から始まる
  readonly pageNumber: number
  readonly bounds: PixelRegion
}

function measureImage(pages: readonly PpmImage[], shot: PositionShot): MeasuredImage {
  const best = pages
    .map((page, index) => ({ page, pageNumber: index + 1, bounds: colorBounds(page, shot.rgb, IMAGE_COLOR_TOLERANCE) }))
    .toSorted((left, right) => right.bounds.pixels - left.bounds.pixels)
    .at(0)
  if (best === undefined || best.bounds.pixels === 0) throw new Error(`${shot.name} がどのページにも表示されていません`)
  const { minX, minY, maxX, maxY } = best.bounds
  const aspect = (maxX - minX + 1) / (maxY - minY + 1)
  assert.ok(Math.abs(aspect - IMAGE_ASPECT) < ASPECT_TOLERANCE, `${shot.name} が 16:9 で表示されていません (${String(aspect)})`)
  return best
}

interface MeasuredAnnotation {
  readonly label: string
  readonly type: Annotation['type']
  readonly page: PpmImage
  readonly region: PixelRegion
  readonly problems: readonly string[]
}

// 赤の外接矩形の 4 辺を、相対座標から求めた位置と比べる
function measureAnnotation({ page, bounds }: MeasuredImage, shot: PositionShot, annotation: Annotation): MeasuredAnnotation {
  const label = `${shot.name} の ${JSON.stringify(annotation)}`
  const width = bounds.maxX - bounds.minX + 1
  const height = bounds.maxY - bounds.minY + 1
  const pxPerPtX = width / IMAGE_DISPLAY_WIDTH_PT
  const pxPerPtY = height / (IMAGE_DISPLAY_WIDTH_PT / IMAGE_ASPECT)
  const { rectangle, tolerance } = annotationBounds(annotation)
  const wanted: PixelRegion = {
    minX: bounds.minX + rectangle.minX * width,
    minY: bounds.minY + rectangle.minY * height,
    maxX: bounds.minX + rectangle.maxX * width,
    maxY: bounds.minY + rectangle.maxY * height,
  }
  const allowed: Edges = {
    left: tolerance.left * pxPerPtX + RENDER_MARGIN_PX,
    top: tolerance.top * pxPerPtY + RENDER_MARGIN_PX,
    right: tolerance.right * pxPerPtX + RENDER_MARGIN_PX,
    bottom: tolerance.bottom * pxPerPtY + RENDER_MARGIN_PX,
  }
  const region: PixelRegion = {
    minX: Math.floor(wanted.minX - allowed.left),
    minY: Math.floor(wanted.minY - allowed.top),
    maxX: Math.ceil(wanted.maxX + allowed.right),
    maxY: Math.ceil(wanted.maxY + allowed.bottom),
  }
  const red = colorBounds(page, ANNOTATION_RED, 0, region)
  const edges = [
    { name: '左', measured: red.minX, target: wanted.minX, limit: allowed.left },
    { name: '上', measured: red.minY, target: wanted.minY, limit: allowed.top },
    { name: '右', measured: red.maxX, target: wanted.maxX, limit: allowed.right },
    { name: '下', measured: red.maxY, target: wanted.maxY, limit: allowed.bottom },
  ]
  const problems = red.pixels === 0
    ? [`${label} の赤が、期待する位置にありません`]
    : edges
        .filter(({ measured, target, limit }) => Math.abs(measured - target) > limit)
        .map(({ name, measured, target }) => `${label} の${name}端が ${target.toFixed(1)} px になく、${String(measured)} px にあります`)
  return { label, type: annotation.type, page, region, problems }
}

async function measureAnnotations(world: AssertWorld): Promise<readonly MeasuredAnnotation[]> {
  const { pages } = await renderedOf(world)
  return POSITION_SHOTS.flatMap((shot) => {
    const image = measureImage(pages, shot)
    return shot.annotations.map(annotation => measureAnnotation(image, shot, annotation))
  })
}

function isOverlapping(left: PixelRegion, right: PixelRegion): boolean {
  return left.minX <= right.maxX && right.minX <= left.maxX && left.minY <= right.maxY && right.minY <= left.maxY
}

// 領域が重なると、ある注記の赤を別の注記の赤として測るので、重なりと、どの領域にも入らない赤を調べる
function strayProblems(measured: readonly MeasuredAnnotation[]): readonly string[] {
  const overlaps = measured.flatMap((left, index) => measured.slice(index + 1)
    .filter(right => left.page === right.page && isOverlapping(left.region, right.region))
    .map(right => `${left.label} と ${right.label} の領域が重なっています`))
  const strays = [...new Set(measured.map(({ page }) => page))]
    .map(page => countColorOutside(page, ANNOTATION_RED, 0, measured.filter(annotation => annotation.page === page).map(({ region }) => region)))
    .filter(count => count > 0)
    .map(count => `どの注記の位置にもない赤が ${String(count)} 画素あります`)
  return [...overlaps, ...strays]
}

Given('1 枚目の画像に、赤枠・吹き出し・矢印の注記が 1 つずつ指定されている', function (this: AssertWorld) {
  placeSpec(this, { title: '注記の位置', createdDate: CREATED_DATE, items: [itemOf(this, INNER_SHOT)] })
  useBuiltServer(this)
})

Given('2 枚目の画像に、右端に接する赤枠、下端に接する赤枠、右端を指す矢印が指定されている', function (this: AssertWorld) {
  const spec = specOf(this)
  placeSpec(this, { ...spec, items: [...spec.items, itemOf(this, EDGE_SHOT)] })
})

Then('xlsx を開くと、3 つの赤枠と 2 つの矢印が、指定した位置に表示される', async function (this: AssertWorld) {
  const measured = await measureAnnotations(this)
  const drawn = measured.filter(({ type }) => type !== 'callout')
  assert.deepEqual(
    {
      annotations: structuredOf(this)['annotations'],
      highlights: drawn.filter(({ type }) => type === 'highlight').length,
      arrows: drawn.filter(({ type }) => type === 'arrow').length,
      problems: [...drawn.flatMap(({ problems }) => problems), ...strayProblems(measured)],
    },
    { annotations: 6, highlights: 3, arrows: 2, problems: [] },
  )
})

Then('吹き出しの文言が、画像の右の余白に表示される', async function (this: AssertWorld) {
  const { pdfPath, pages } = await renderedOf(this)
  const { page, pageNumber, bounds } = measureImage(pages, INNER_SHOT)
  assert.equal(pdfTextIn(pdfPath, pageNumber, { ...bounds, minX: bounds.maxX, maxX: page.width }).trim(), CALLOUT_TEXT)
})

// 吹き出しの赤の外接矩形は、右の余白の枠から、矢印の先までになる
Then('吹き出しの枠から出る矢印の先が、注記の指し先にある', async function (this: AssertWorld) {
  const measured = await measureAnnotations(this)
  const callouts = measured.filter(({ type }) => type === 'callout')
  assert.deepEqual({ callouts: callouts.length, problems: callouts.flatMap(({ problems }) => problems) }, { callouts: 1, problems: [] })
})
