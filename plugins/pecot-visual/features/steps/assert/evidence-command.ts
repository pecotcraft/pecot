/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import type { EvidenceLayout } from '../../../cli/src/domain/evidence-xlsx/layout.js'
import { OOXML_NS, parsePart } from '../../../cli/tests/_helpers/ooxml-parts.js'
import { entryText } from '../../../cli/tests/_helpers/zip-entries.js'
import type { DraftImage } from './evidence-create.js'
import { draftWorkbookOf, useDraftSpecs } from './evidence-create.js'
import { readWorkbook } from './evidence-workbook.js'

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

function sheetNames(workbookXml: string): readonly string[] {
  return workbookXml.matchAll(/<sheet name="([^"]*)"/g).map(match => match[1] ?? '').toArray()
}

/**
シートの名前から、シートの XML を読む
*/
export async function sheetXml(world: AssertWorld, name: string): Promise<string> {
  const entries = await readWorkbook(world)
  const id = parsePart(entries, 'xl/workbook.xml').selectNodes('//s:sheet', OOXML_NS).find(node => node.getAttr('name') === name)?.getAttr('r:id')
  const target = parsePart(entries, 'xl/_rels/workbook.xml.rels').selectNodes('//rel:Relationship', OOXML_NS).find(node => node.getAttr('Id') === id)?.getAttr('Target')
  assert.ok(typeof target === 'string', `「${name}」シートがありません`)
  return entryText(entries, `xl/${target}`)
}

/**
本文のシートで、番号で始まる見出しがある行の番号
*/
export async function captionRow(world: AssertWorld, prefix: string): Promise<number> {
  const cell = cellsOf(await sheetXml(world, 'Evidence')).find(({ text }) => text?.startsWith(prefix) === true)
  assert.ok(cell !== undefined, `${prefix} の見出しがありません`)
  return Number(cell.reference.replace(/^[A-Z]+/, ''))
}

/**
本文のシートの、見出しのすぐ下の行にあるセルの文字と、リンクの移動先
*/
export async function linkBelowCaption(world: AssertWorld, prefix: string, column: string): Promise<{ readonly text: string | undefined, readonly location: string | undefined }> {
  const reference = `${column}${String((await captionRow(world, prefix)) + 1)}`
  const xml = await sheetXml(world, 'Evidence')
  return { text: cellAt(cellsOf(xml), reference)?.text, location: hyperlinksOf(xml).find(link => link.reference === reference)?.location }
}

function bandCells(layout: Readonly<EvidenceLayout>): unknown {
  return layout.rows
    .map(row => ({ ...row, cells: row.cells.filter(cell => cell.style !== 'link') }))
    .filter(row => row.cells.length > 0)
}

Given('3 件の項目のうち、2 件目の項目に、3 行の SQL が指定されている', function (this: AssertWorld) {
  useDraftSpecs(this, { spec: [image('ログインの確認'), image('集計の件数の確認', SQL_TEXT), image('ログアウトの確認')] })
})

Given('3 件の項目のうち、1 件目と 3 件目の項目に、SQL が指定されている', function (this: AssertWorld) {
  useDraftSpecs(this, { spec: [image('一覧の確認', 'SELECT 1'), image('画面の確認'), image('件数の確認', 'SELECT 3\nFROM t')] })
})

Given('2 件の項目のうち、2 件目の項目に、SQL が指定されている', function (this: AssertWorld) {
  useDraftSpecs(this, { spec: [image('ログインの確認'), image('集計の件数の確認', SQL_TEXT)] })
})

Given('画像と注記が同じ 2 つのエビデンスがあり、一方の項目だけに SQL が指定されている', function (this: AssertWorld) {
  useDraftSpecs(this, {
    'without-command': [image('ログインの確認'), image('集計の件数の確認')],
    'with-command': [image('ログインの確認'), image('集計の件数の確認', SQL_TEXT)],
  })
})

Given('どの項目にも、SQL が指定されていない', function (this: AssertWorld) {
  useDraftSpecs(this, { spec: [image('ログインの確認'), image('集計の件数の確認')] })
})

async function commandCells(world: AssertWorld, ...references: readonly string[]): Promise<readonly (string | undefined)[]> {
  const cells = cellsOf(await sheetXml(world, '実行コマンド'))
  return references.map(reference => cellAt(cells, reference)?.text)
}

Then(/^「(実行コマンド|ログ1)」シートの先頭の行に、2 件目の項目の番号と見出しが記載される$/, async function (this: AssertWorld, sheet: string) {
  const cells = cellsOf(await sheetXml(this, sheet))
  assert.equal(cellAt(cells, 'B1')?.text, 'No.2 集計の件数の確認')
})

Then('その下の 3 行に、SQL が 1 行ずつ 1 つのセルに記載される', async function (this: AssertWorld) {
  assert.deepEqual(await commandCells(this, 'B2', 'B3', 'B4', 'B5'), [...SQL, undefined])
})

Then('「実行コマンド」シートに、1 件目の項目の SQL と 3 件目の項目の SQL が、この順に記載される', async function (this: AssertWorld) {
  assert.deepEqual(
    [await commandCells(this, 'B1', 'B2'), await commandCells(this, 'B4', 'B5', 'B6')],
    [['No.1 一覧の確認', 'SELECT 1'], ['No.3 件数の確認', 'SELECT 3', 'FROM t']],
  )
})

Then('2 つの項目の SQL が、1 行の空白行で区切られる', async function (this: AssertWorld) {
  const filled = await commandCells(this, 'B2', 'B3', 'B4')
  assert.deepEqual(filled.map(text => text !== undefined), [true, false, true])
})

// ---- リンク ----

Then('2 件目の項目の見出しのすぐ下の行に、「実行コマンド」のリンクが配置される', async function (this: AssertWorld) {
  const reference = `B${String((await captionRow(this, 'No.2 ')) + 1)}`
  const xml = await sheetXml(this, 'Evidence')
  assert.deepEqual({ text: cellAt(cellsOf(xml), reference)?.text, links: hyperlinksOf(xml).map(link => link.reference) }, { text: '実行コマンド', links: [reference] })
})

Then('「実行コマンド」のリンクが、「実行コマンド」シートの 2 件目の項目の行へ移動する', async function (this: AssertWorld) {
  const { location } = await linkBelowCaption(this, 'No.2 ', 'B')
  assert.equal(location, sheetLocation('実行コマンド', 'B1'))
})

Then(/^「(実行コマンド|ログ1)」シートの先頭の行に、「項目へ戻る」のリンクが配置される$/, async function (this: AssertWorld, sheet: string) {
  const xml = await sheetXml(this, sheet)
  assert.deepEqual({ text: cellAt(cellsOf(xml), 'A1')?.text, links: hyperlinksOf(xml).map(link => link.reference) }, { text: '項目へ戻る', links: ['A1'] })
})

Then(/^「(実行コマンド|ログ1)」シートの「項目へ戻る」のリンクが、2 件目の項目の見出しへ移動する$/, async function (this: AssertWorld, sheet: string) {
  const row = await captionRow(this, 'No.2 ')
  const links = hyperlinksOf(await sheetXml(this, sheet))
  assert.deepEqual(links.map(link => link.location), [`'Evidence'!B${String(row)}`])
})

Then('xlsx のシートが、本文のシートの 1 枚だけになる', async function (this: AssertWorld) {
  const entries = await readWorkbook(this)
  assert.deepEqual(sheetNames(entryText(entries, 'xl/workbook.xml')), ['Evidence'])
})

Then('本文のシートに、リンクは配置されない', async function (this: AssertWorld) {
  const xml = await sheetXml(this, 'Evidence')
  assert.equal(xml.includes('<hyperlink'), false)
})

// ---- SQL を指定した項目と、指定しない項目の配置 ----

interface Layouts {
  readonly withCommand: EvidenceLayout
  readonly withoutCommand: EvidenceLayout
}

function layoutsOf(world: AssertWorld): Layouts {
  return {
    withCommand: draftWorkbookOf(world, '/work/with-command.json').layout,
    withoutCommand: draftWorkbookOf(world, '/work/without-command.json').layout,
  }
}

Then('2 つの xlsx で、見出しの行が一致する', function (this: AssertWorld) {
  const { withCommand, withoutCommand } = layoutsOf(this)
  assert.deepEqual(bandCells(withCommand), bandCells(withoutCommand))
})

Then('2 つの xlsx で、画像の位置が一致する', function (this: AssertWorld) {
  const { withCommand, withoutCommand } = layoutsOf(this)
  assert.deepEqual(withCommand.placements.map(({ anchor }) => anchor), withoutCommand.placements.map(({ anchor }) => anchor))
})

Then('2 つの xlsx で、注記の図形が一致する', function (this: AssertWorld) {
  const { withCommand, withoutCommand } = layoutsOf(this)
  assert.deepEqual(withCommand.placements, withoutCommand.placements)
})
