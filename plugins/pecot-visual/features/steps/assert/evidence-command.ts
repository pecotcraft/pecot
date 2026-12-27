/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import type { EvidenceLayout } from '../../../cli/src/domain/evidence-xlsx/layout.js'
import { PART_COMMAND_SHEET, PART_SHEET, PART_WORKBOOK } from '../../../cli/src/domain/evidence-xlsx/ooxml.js'
import type { DraftImage } from './evidence-create.js'
import { draftPartOf, draftWorkbookOf, useDraftSpecs } from './evidence-create.js'

const SQL = ['SELECT status, count(*)', 'FROM access_logs', 'GROUP BY status']
const SQL_TEXT = SQL.join('\n')

function image(caption: string, command?: string): DraftImage {
  return {
    item: {
      imagePath: `/img/${caption}.png`,
      caption,
      annotations: [{ type: 'highlight', box: { x: 0.1, y: 0.1, w: 0.3, h: 0.2 } }, { type: 'callout', text: '件数を確認する', anchor: { x: 0.4, y: 0.5 } }],
      ...(command !== undefined && { command }),
    },
    width: 960,
    height: 600,
  }
}

export interface Cell {
  readonly reference: string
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

export function sheetLocation(sheet: string, cell: string): string {
  return `'${sheet}'!${cell}`
}

export function cellsOf(xml: string): readonly Cell[] {
  // 属性の並びは buildCellXml が固定する。選択肢が重ならないので backtracking しない
  // eslint-disable-next-line security/detect-unsafe-regex
  return xml.matchAll(/<c r="([A-Z]+\d+)" s="\d+"(?: t="\w+")?(?:\/>|>([\s\S]*?)<\/c>)/g).map((match) => {
    const text = /<[tv](?: xml:space="preserve")?>([\s\S]*?)<\/[tv]>/.exec(match[2] ?? '')?.[1]
    return { reference: match[1] ?? '', text: text === undefined ? undefined : unescapeXml(text) }
  }).toArray()
}

export function cellAt(cells: readonly Cell[], reference: string): Cell | undefined {
  return cells.find(cell => cell.reference === reference)
}

interface Hyperlink {
  readonly reference: string
  readonly location: string
}

export function hyperlinksOf(xml: string): readonly Hyperlink[] {
  return xml.matchAll(/<hyperlink ref="([A-Z]+\d+)" location="([^"]*)"/g)
    .map(match => ({ reference: match[1] ?? '', location: unescapeXml(match[2] ?? '') }))
    .toArray()
}

export function sheetNames(workbookXml: string): readonly string[] {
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
  useDraftSpecs(this, { spec: [image('ログインの確認'), image('集計の件数の確認', SQL_TEXT), image('ログアウトの確認')] })
})

Given('仕様 JSON の 1 件目と 3 件目の項目の `command` に SQL が記述されている', function (this: AssertWorld) {
  useDraftSpecs(this, { spec: [image('一覧の確認', 'SELECT 1'), image('画面の確認'), image('件数の確認', 'SELECT 3\nFROM t')] })
})

Given('仕様 JSON の 2 件目の項目の `command` に SQL が記述されている', function (this: AssertWorld) {
  useDraftSpecs(this, { spec: [image('ログインの確認'), image('集計の件数の確認', SQL_TEXT)] })
})

Given('同じ画像と注釈の仕様 JSON が 2 つあり、一方だけ項目の `command` に SQL が記述されている', function (this: AssertWorld) {
  useDraftSpecs(this, {
    'without-command': [image('ログインの確認'), image('集計の件数の確認')],
    'with-command': [image('ログインの確認'), image('集計の件数の確認', SQL_TEXT)],
  })
})

Given('仕様 JSON のどの項目にも `command` が無い', function (this: AssertWorld) {
  useDraftSpecs(this, { spec: [image('ログインの確認'), image('集計の件数の確認')] })
})

Then('「実行コマンド」シートの先頭の行に `No.2` と 2 件目の見出しが記載される', function (this: AssertWorld) {
  const cells = cellsOf(draftPartOf(this, PART_COMMAND_SHEET))
  assert.equal(cellAt(cells, 'B1')?.text, 'No.2 集計の件数の確認')
})

Then('その下の 3 行に、SQL が 1 行ずつ 1 つのセルに記載される', function (this: AssertWorld) {
  const cells = cellsOf(draftPartOf(this, PART_COMMAND_SHEET))
  assert.deepEqual(
    ['B2', 'B3', 'B4', 'B5'].map(reference => cellAt(cells, reference)?.text),
    [...SQL, undefined],
  )
})

Then('「実行コマンド」シートに、No.1 の SQL、1 行の空白行、No.3 の SQL の順に並ぶ', function (this: AssertWorld) {
  const cells = cellsOf(draftPartOf(this, PART_COMMAND_SHEET))
  assert.deepEqual(
    ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'].map(reference => cellAt(cells, reference)?.text),
    ['No.1 一覧の確認', 'SELECT 1', undefined, 'No.3 件数の確認', 'SELECT 3', 'FROM t'],
  )
})

Then('本文のシートの 2 件目の見出しの帯のすぐ下の行で、左のセルに「実行コマンド」のリンクが配置され、「実行コマンド」シートの No.2 の行へ移動する', function (this: AssertWorld) {
  const { layout } = draftWorkbookOf(this)
  const xml = draftPartOf(this, PART_SHEET)
  const reference = `B${(secondCaptionRow(layout) + 1).toString()}`
  assert.deepEqual(
    { text: cellAt(cellsOf(xml), reference)?.text, links: hyperlinksOf(xml) },
    { text: '実行コマンド', links: [{ reference, location: sheetLocation('実行コマンド', 'B1') }] },
  )
})

Then('「実行コマンド」シートの No.2 の行の左のセルに「項目へ戻る」のリンクが配置され、本文のシートの 2 件目の見出しへ移動する', function (this: AssertWorld) {
  const { layout } = draftWorkbookOf(this)
  const xml = draftPartOf(this, PART_COMMAND_SHEET)
  assert.deepEqual(
    { text: cellAt(cellsOf(xml), 'A1')?.text, links: hyperlinksOf(xml) },
    { text: '項目へ戻る', links: [{ reference: 'A1', location: `'Evidence'!B${secondCaptionRow(layout).toString()}` }] },
  )
})

Then('2 つの配置で、見出しの行・画像の位置・注釈の図形が一致する', function (this: AssertWorld) {
  const without = draftWorkbookOf(this, '/work/without-command.json').layout
  const withCommand = draftWorkbookOf(this, '/work/with-command.json').layout
  assert.deepEqual(
    { rows: bandCells(withCommand), placements: withCommand.placements },
    { rows: bandCells(without), placements: without.placements },
  )
})

Then('xlsx のシートは本文のシートの 1 枚だけになり、本文のシートにリンクは配置されない', function (this: AssertWorld) {
  const { parts } = draftWorkbookOf(this)
  assert.deepEqual(
    { sheets: sheetNames(draftPartOf(this, PART_WORKBOOK)), commandSheet: parts.has(PART_COMMAND_SHEET), hyperlinks: draftPartOf(this, PART_SHEET).includes('<hyperlink') },
    { sheets: ['Evidence'], commandSheet: false, hyperlinks: false },
  )
})
