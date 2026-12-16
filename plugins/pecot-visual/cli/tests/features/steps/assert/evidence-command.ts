/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import type { EvidenceLayout } from '../../../../src/domain/evidence-xlsx/layout.js'
import { buildEvidenceLayout } from '../../../../src/domain/evidence-xlsx/layout.js'
import { buildWorkbookParts, PART_COMMAND_SHEET, PART_SHEET, PART_STYLES, PART_WORKBOOK } from '../../../../src/domain/evidence-xlsx/ooxml.js'
import type { EvidenceItem, NormalizedEvidenceSpec } from '../../../../src/domain/evidence-xlsx/spec-schema.js'
import { parseEvidenceSpec } from '../../../../src/domain/evidence-xlsx/spec-schema.js'

const SQL = ['SELECT status, count(*)', 'FROM access_logs', 'GROUP BY status']
const SQL_TEXT = SQL.join('\n')

interface CommandState {
  readonly specs: readonly NormalizedEvidenceSpec[]
  layouts?: readonly EvidenceLayout[]
  parts?: ReadonlyMap<string, string>
  lines?: readonly string[]
}

const states = new WeakMap<AssertWorld, CommandState>()

function stateOf(world: AssertWorld): CommandState {
  const state = states.get(world)
  if (state === undefined) throw new Error('先に Given で仕様 JSON を用意してください')
  return state
}

export function hasCommandState(world: AssertWorld): boolean {
  return states.has(world)
}

function specOf(items: readonly EvidenceItem[]): NormalizedEvidenceSpec {
  const parsed = parseEvidenceSpec({ title: 'SQL の確認', createdDate: '2026-12-16', items })
  if (!parsed.ok) throw new Error(`仕様 JSON が検証を通りません: ${JSON.stringify(parsed.errors)}`)
  return parsed.spec
}

function item(caption: string, command?: string): EvidenceItem {
  return {
    imagePath: `/img/${caption}.png`,
    caption,
    annotations: [{ type: 'highlight', box: { x: 0.1, y: 0.1, w: 0.3, h: 0.2 } }, { type: 'callout', text: '件数を確認する', anchor: { x: 0.4, y: 0.5 } }],
    ...(command !== undefined && { command }),
  }
}

function layoutOf(spec: Readonly<NormalizedEvidenceSpec>): EvidenceLayout {
  return buildEvidenceLayout({
    title: spec.title,
    createdDate: spec.createdDate,
    extraHeaders: spec.extraHeaders,
    images: spec.items.map(entry => ({ item: entry, width: 960, height: 600 })),
  })
}

export function generateCommandWorkbook(world: AssertWorld): void {
  const state = stateOf(world)
  const spec = state.specs[0]
  if (spec === undefined) throw new Error('仕様 JSON がありません')
  const layout = layoutOf(spec)
  state.layouts = [layout]
  state.parts = buildWorkbookParts(layout, spec.items.map(() => 'png'))
}

function partOf(world: AssertWorld, part: string): string {
  const { parts } = stateOf(world)
  if (parts === undefined) throw new Error('先に When で xlsx を生成してください')
  const xml = parts.get(part)
  if (xml === undefined) throw new Error(`${part} がありません`)
  return xml
}

interface Cell {
  readonly reference: string
  readonly style: number
  readonly inlineString: boolean
  readonly preserve: boolean
  readonly text: string | undefined
}

function unescapeXml(text: string): string {
  return text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', '\'')
    .replaceAll('&amp;', '&')
}

function sheetLocation(sheet: string, cell: string): string {
  return `'${sheet}'!${cell}`
}

function cellsOf(xml: string): readonly Cell[] {
  // 属性の並びは buildCellXml が固定する。選択肢が重ならないので backtracking しない
  // eslint-disable-next-line security/detect-unsafe-regex
  return xml.matchAll(/<c r="([A-Z]+\d+)" s="(\d+)"(?: t="(\w+)")?(?:\/>|>([\s\S]*?)<\/c>)/g).map((match) => {
    const body = match[4] ?? ''
    const text = /<t( xml:space="preserve")?>([\s\S]*?)<\/t>/.exec(body)
    return {
      reference: match[1] ?? '',
      style: Number(match[2]),
      inlineString: match[3] === 'inlineStr',
      preserve: text?.[1] !== undefined,
      text: text === null ? undefined : unescapeXml(text[2] ?? ''),
    }
  }).toArray()
}

function cellAt(cells: readonly Cell[], reference: string): Cell | undefined {
  return cells.find(cell => cell.reference === reference)
}

interface Hyperlink {
  readonly reference: string
  readonly location: string
}

function hyperlinksOf(xml: string): readonly Hyperlink[] {
  return xml.matchAll(/<hyperlink ref="([A-Z]+\d+)" location="([^"]*)"/g)
    .map(match => ({ reference: match[1] ?? '', location: unescapeXml(match[2] ?? '') }))
    .toArray()
}

function sheetNames(workbookXml: string): readonly string[] {
  return workbookXml.matchAll(/<sheet name="([^"]*)"/g).map(match => match[1] ?? '').toArray()
}

function secondCaptionRow(layout: Readonly<EvidenceLayout>): number {
  const row = layout.rows.find(entry => entry.cells.some(cell => cell.text?.startsWith('No.2 ') === true))
  if (row === undefined) throw new Error('No.2 の見出しの行がありません')
  return row.row
}

function bandCells(layout: Readonly<EvidenceLayout>): unknown {
  return layout.rows
    .map(row => ({ ...row, cells: row.cells.filter(cell => cell.style !== 'link') }))
    .filter(row => row.cells.length > 0)
}

Given('仕様 JSON の 2 件目の項目の `command` に、3 行の SQL が記述されている', function (this: AssertWorld) {
  const items = [item('ログインの確認'), item('集計の件数の確認', SQL_TEXT), item('ログアウトの確認')]
  states.set(this, { specs: [specOf(items)] })
})

Given('仕様 JSON の 1 件目と 3 件目の項目の `command` に SQL が記述されている', function (this: AssertWorld) {
  const items = [item('一覧の確認', 'SELECT 1'), item('画面の確認'), item('件数の確認', 'SELECT 3\nFROM t')]
  states.set(this, { specs: [specOf(items)] })
})

Given('仕様 JSON の項目の `command` に SQL が記述されている', function (this: AssertWorld) {
  const items = [item('件数の確認', SQL_TEXT)]
  states.set(this, { specs: [specOf(items)] })
})

Given('項目の `command` に、`=1` で始まる行、`-- 集計` で始まる行、行頭に空白 4 つがある行が記述されている', function (this: AssertWorld) {
  const lines = ['=1', '-- 集計', '    WHERE status = 200']
  const items = [item('件数の確認', lines.join('\n'))]
  states.set(this, { specs: [specOf(items)], lines })
})

Given('仕様 JSON の 2 件目の項目の `command` に SQL が記述されている', function (this: AssertWorld) {
  const items = [item('ログインの確認'), item('集計の件数の確認', SQL_TEXT)]
  states.set(this, { specs: [specOf(items)] })
})

Given('同じ画像と注釈の仕様 JSON が 2 つあり、一方だけ項目の `command` に SQL が記述されている', function (this: AssertWorld) {
  states.set(this, {
    specs: [
      specOf([item('ログインの確認'), item('集計の件数の確認')]),
      specOf([item('ログインの確認'), item('集計の件数の確認', SQL_TEXT)]),
    ],
  })
})

Given('仕様 JSON のどの項目にも `command` が無い', function (this: AssertWorld) {
  states.set(this, { specs: [specOf([item('ログインの確認'), item('集計の件数の確認')])] })
})

When('それぞれの xlsx の配置を決める', function (this: AssertWorld, _block: string) {
  const state = stateOf(this)
  state.layouts = state.specs.map(spec => layoutOf(spec))
})

Then('「実行コマンド」シートの先頭の行に `No.2` と 2 件目の見出しが記載される', function (this: AssertWorld) {
  const cells = cellsOf(partOf(this, PART_COMMAND_SHEET))
  assert.equal(cellAt(cells, 'B1')?.text, 'No.2 集計の件数の確認')
})

Then('その下の 3 行に、SQL が 1 行ずつ 1 つのセルに記載される', function (this: AssertWorld) {
  const cells = cellsOf(partOf(this, PART_COMMAND_SHEET))
  assert.deepEqual(
    ['B2', 'B3', 'B4', 'B5'].map(reference => cellAt(cells, reference)?.text),
    [...SQL, undefined],
  )
})

Then('「実行コマンド」シートに、No.1 の SQL、1 行の空白行、No.3 の SQL の順に並ぶ', function (this: AssertWorld) {
  const cells = cellsOf(partOf(this, PART_COMMAND_SHEET))
  assert.deepEqual(
    ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'].map(reference => cellAt(cells, reference)?.text),
    ['No.1 一覧の確認', 'SELECT 1', undefined, 'No.3 件数の確認', 'SELECT 3', 'FROM t'],
  )
})

function fontNamesOfStyles(stylesXml: string): readonly string[] {
  const fonts = /<fonts count="\d+">([\s\S]*?)<\/fonts>/.exec(stylesXml)?.[1] ?? ''
  const fontNames = fonts.matchAll(/<font>[\s\S]*?<name val="([^"]+)"\/>[\s\S]*?<\/font>/g).map(match => match[1] ?? '').toArray()
  const xfs = /<cellXfs count="\d+">([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1] ?? ''
  return xfs.matchAll(/<xf [^>]*fontId="(\d+)"/g).map(match => fontNames[Number(match[1])] ?? '').toArray()
}

function xfsOf(stylesXml: string): readonly string[] {
  const xfs = /<cellXfs count="\d+">([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1] ?? ''
  return xfs.matchAll(/<xf [^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g).map(match => match[0]).toArray()
}

Then('「実行コマンド」シートのセルのフォントは、等幅の MS Gothic になる', function (this: AssertWorld) {
  const cells = cellsOf(partOf(this, PART_COMMAND_SHEET))
  const fonts = fontNamesOfStyles(partOf(this, PART_STYLES))
  assert.deepEqual([...new Set(cells.map(cell => fonts[cell.style]))], ['MS Gothic'])
})

Then('「実行コマンド」シートのセルには、折り返しの指定が無い', function (this: AssertWorld) {
  const cells = cellsOf(partOf(this, PART_COMMAND_SHEET))
  const xfs = xfsOf(partOf(this, PART_STYLES))
  assert.deepEqual(cells.filter(cell => xfs[cell.style]?.includes('wrapText') !== false).map(cell => cell.reference), [])
})

Then('3 行とも数式でない文字列のセルになり、セルの文字列は記述した行と同じになる', function (this: AssertWorld) {
  const xml = partOf(this, PART_COMMAND_SHEET)
  const cells = cellsOf(xml)
  assert.deepEqual(
    { formulas: xml.includes('<f>') || xml.includes('<f '), lines: ['B2', 'B3', 'B4'].map(reference => ({ inlineString: cellAt(cells, reference)?.inlineString, text: cellAt(cells, reference)?.text })) },
    { formulas: false, lines: (stateOf(this).lines ?? []).map(text => ({ inlineString: true, text })) },
  )
})

Then('行頭に空白がある行のセルの文字列には、`xml:space="preserve"` が指定される', function (this: AssertWorld) {
  const cells = cellsOf(partOf(this, PART_COMMAND_SHEET))
  assert.equal(cellAt(cells, 'B4')?.preserve, true)
})

Then('本文のシートの 2 件目の見出しの帯のすぐ下の行で、左のセルに「実行コマンドへ」のリンクが配置され、「実行コマンド」シートの No.2 の行へ移動する', function (this: AssertWorld) {
  const layout = stateOf(this).layouts?.[0]
  if (layout === undefined) throw new Error('配置がありません')
  const xml = partOf(this, PART_SHEET)
  const reference = `B${(secondCaptionRow(layout) + 1).toString()}`
  assert.deepEqual(
    { text: cellAt(cellsOf(xml), reference)?.text, links: hyperlinksOf(xml) },
    { text: '実行コマンドへ', links: [{ reference, location: sheetLocation('実行コマンド', 'B1') }] },
  )
})

Then('「実行コマンド」シートの No.2 の行の左のセルに「項目へ戻る」のリンクが配置され、本文のシートの 2 件目の見出しへ移動する', function (this: AssertWorld) {
  const layout = stateOf(this).layouts?.[0]
  if (layout === undefined) throw new Error('配置がありません')
  const xml = partOf(this, PART_COMMAND_SHEET)
  assert.deepEqual(
    { text: cellAt(cellsOf(xml), 'A1')?.text, links: hyperlinksOf(xml) },
    { text: '項目へ戻る', links: [{ reference: 'A1', location: `'Evidence'!B${secondCaptionRow(layout).toString()}` }] },
  )
})

Then('2 つの配置で、見出しの行・画像の位置・注釈の図形が一致する', function (this: AssertWorld) {
  const [without, withCommand] = stateOf(this).layouts ?? []
  if (without === undefined || withCommand === undefined) throw new Error('配置が 2 つありません')
  assert.deepEqual(
    { rows: bandCells(withCommand), placements: withCommand.placements },
    { rows: bandCells(without), placements: without.placements },
  )
})

Then('xlsx のシートは本文のシートの 1 枚だけになり、本文のシートにリンクは配置されない', function (this: AssertWorld) {
  const { parts } = stateOf(this)
  assert.deepEqual(
    { sheets: sheetNames(partOf(this, PART_WORKBOOK)), commandSheet: parts?.has(PART_COMMAND_SHEET), hyperlinks: partOf(this, PART_SHEET).includes('<hyperlink') },
    { sheets: ['Evidence'], commandSheet: false, hyperlinks: false },
  )
})
