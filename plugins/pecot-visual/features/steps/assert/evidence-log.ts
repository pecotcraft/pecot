/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import type { EvidenceItem } from '../../../cli/src/domain/evidence-xlsx/spec-schema.js'
import { OOXML_NS, parsePart } from '../../../cli/tests/_helpers/ooxml-parts.js'
import { captionRow, cellAt, cellsOf, hyperlinksOf, linkBelowCaption, sheetLocation, sheetXml, type Cell } from './evidence-command.js'
import { CREATED_DATE, placeShot, placeSpec, readWorkbook, specOf, TITLE, useInProcessServer, type Rgb } from './evidence-workbook.js'
import { structuredOf } from './tool-call.js'

type Table = readonly (readonly string[])[]

const SHEET_MAX_ROWS = 1_048_576
const CELL_MAX_CHARACTERS = 32_767
const SHOT_RGB: Rgb = [40, 80, 200]
const RETRIEVED_AT = '2026-12-26 15:04'
const MODIFIED_AT = '2026-12-20T03:04:05.000Z'
const ESCAPE = '\u{1B}'

// ファイルの内容と、シートに記載される値の表
const CSV_VALUES = ['007', '1234567890123456789', '=1+1', '一行目,続き\n二行目']
const CSV_TABLE: Table = [['id', 'account', 'formula', 'message'], CSV_VALUES]
const CSV_TEXT = `id,account,formula,message\r\n${CSV_VALUES.slice(0, 3).join(',')},"${CSV_VALUES[3] ?? ''}"\r\n`
const APP_LINES = ['INFO start', '', '    at main (app.js:10)', `${ESCAPE}[31mERROR${ESCAPE}[0m timeout`]
const QUOTE = '"'
const BROKEN_CSV_LINES = ['id,message', `1,${QUOTE}閉じていない`, '2,次の行']
// 「時刻,結果\n10:00,成功\n」の Shift_JIS
const SHIFT_JIS_CSV = Buffer.from('8e9e8d8f2c8c8b89ca0a31303a30302c90ac8cf70a', 'hex')
const UNDECODABLE = Buffer.from([0x80, 0xFD, 0xFF, 0x0A])
const LARGE_VALUES = SHEET_MAX_ROWS + 10
const LONG_MESSAGE = `${'あ'.repeat(CELL_MAX_CHARACTERS)}${'い'.repeat(100)}`

function placeLog(world: AssertWorld, name: string, content: string | Buffer): string {
  mkdirSync(world.childCwd, { recursive: true })
  const file = path.join(world.childCwd, name)
  writeFileSync(file, content)
  return file
}

function shotItem(world: AssertWorld, caption: string): EvidenceItem {
  return { imagePath: placeShot(world, { name: `${caption}.png`, width: 80, height: 60, rgb: SHOT_RGB }), caption }
}

function useItems(world: AssertWorld, items: readonly EvidenceItem[]): void {
  placeSpec(world, { title: TITLE, createdDate: CREATED_DATE, items })
  useInProcessServer(world)
}

function useLog(world: AssertWorld, name: string, content: string | Buffer, retrievedAt?: string): void {
  const log = { path: placeLog(world, name, content), ...(retrievedAt !== undefined && { retrievedAt }) }
  useItems(world, [{ ...shotItem(world, '集計の確認'), logs: [log] }])
}

function logPath(world: AssertWorld, itemIndex = 0, logIndex = 0): string {
  const log = specOf(world).items.at(itemIndex)?.logs?.at(logIndex)
  if (log === undefined) throw new Error('仕様 JSON にログがありません')
  return log.path
}

function unescapeControl(text: string): string {
  return text.replaceAll(/_x([\dA-F]{4})_/g, (_match, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
}

function rowNumber(reference: string): number {
  return Number(reference.replace(/^[A-Z]+/, ''))
}

function columnLetters(reference: string): string {
  return reference.replace(/\d+$/, '')
}

function rowsFrom(cells: readonly Cell[], firstRow: number): Table {
  const rows = new Map<number, string[]>()
  for (const cell of cells) {
    const row = rowNumber(cell.reference)
    if (row < firstRow) continue
    const values = rows.get(row) ?? []
    values.push(unescapeControl(cell.text ?? ''))
    rows.set(row, values)
  }
  return rows.values().toArray()
}

function headerRow(cells: readonly Cell[], firstHeading: string): number {
  const cell = cells.find(({ reference, text }) => columnLetters(reference) === 'A' && text === firstHeading)
  assert.ok(cell !== undefined, `「${firstHeading}」の見出しの行がありません`)
  return rowNumber(cell.reference)
}

async function tableOf(world: AssertWorld, sheet: string, firstHeading: string): Promise<Table> {
  const cells = cellsOf(await sheetXml(world, sheet))
  return rowsFrom(cells, headerRow(cells, firstHeading))
}

function numbered(lines: readonly string[]): Table {
  return [['行番号', '内容'], ...lines.map((line, index) => [String(index + 1), line])]
}

async function fileInformation(world: AssertWorld, sheet: string): Promise<Readonly<Record<string, string | undefined>>> {
  const cells = cellsOf(await sheetXml(world, sheet))
  return Object.fromEntries([2, 3, 4, 5].map((row): readonly [string, string | undefined] => [
    cellAt(cells, `A${String(row)}`)?.text ?? '',
    cellAt(cells, `B${String(row)}`)?.text,
  ]))
}

Given('そのログに、数値か数式に見える値と、カンマと改行を含む値がある', function (this: AssertWorld) {
  writeFileSync(logPath(this), CSV_TEXT)
})

Given('項目に、文章のログが指定されている', function (this: AssertWorld) {
  useLog(this, 'app.log', 'start\n')
})

Given('そのログに、空行と、行頭に空白のある行と、文字の色の指定を含む行がある', function (this: AssertWorld) {
  writeFileSync(logPath(this), `${APP_LINES.join('\n')}\n`)
})

Given('項目に、引用符が閉じていない CSV のログが指定されている', function (this: AssertWorld) {
  useLog(this, 'broken.csv', BROKEN_CSV_LINES.join('\n'))
})

Given('項目に、日本語を含む Shift_JIS の CSV のログが指定されている', function (this: AssertWorld) {
  useLog(this, 'sjis.csv', SHIFT_JIS_CSV)
})

Given('項目に、Excel の 1 シートの行数の上限を超えるログが指定されている', function (this: AssertWorld) {
  useLog(this, 'large.csv', `seq\n${Array.from({ length: LARGE_VALUES }, (_value, index) => String(index + 1)).join('\n')}\n`)
})

Given('項目に、CSV のログが指定されている', function (this: AssertWorld) {
  useLog(this, 'result.csv', 'message,status\nok,200\n')
})

Given('そのログに、Excel の 1 セルの文字数の上限を超える値がある', function (this: AssertWorld) {
  writeFileSync(logPath(this), `message,status\n${LONG_MESSAGE},500\n`)
})

Given('項目に、CSV のログと、ログの取得日時が指定されている', function (this: AssertWorld) {
  useLog(this, 'result.csv', 'id\n1\n', RETRIEVED_AT)
})

Given('そのログは、値の中の改行も数えると 4 行ある', function (this: AssertWorld) {
  writeFileSync(logPath(this), 'id,message\n1,"一行目\n二行目"\n2,成功\n')
})

Given('項目に、取得日時を省略して、ログが指定されている', function (this: AssertWorld) {
  useLog(this, 'app.log', 'start\n')
  const modifiedAt = new Date(MODIFIED_AT)
  utimesSync(logPath(this), modifiedAt, modifiedAt)
})

Given('2 件の項目のうち、2 件目の項目に、SQL とログが指定されている', function (this: AssertWorld) {
  useItems(this, [
    shotItem(this, 'ログインの確認'),
    { ...shotItem(this, '集計の件数の確認'), command: 'SELECT 1', logs: [{ path: placeLog(this, 'result.csv', CSV_TEXT) }] },
  ])
})

Given('項目に、SQL は無く、2 つのログが指定されている', function (this: AssertWorld) {
  const logs = [{ path: placeLog(this, 'result.csv', CSV_TEXT) }, { path: placeLog(this, 'app.log', 'start\n') }]
  useItems(this, [{ ...shotItem(this, '集計の確認'), logs }])
})

Given('1 件目の項目に、画像が指定されている', function (this: AssertWorld) {
  useItems(this, [shotItem(this, '集計の確認')])
})

Given('同じ項目に、存在しないログと、文字コードを判定できないログが指定されている', function (this: AssertWorld) {
  const logs = [{ path: path.join(this.childCwd, 'missing.log') }, { path: placeLog(this, 'binary.log', UNDECODABLE) }]
  const spec = specOf(this)
  placeSpec(this, { ...spec, items: spec.items.map(item => ({ ...item, logs })) })
})

Given('2 件目の項目に、存在しない画像と、読み込めるログが指定されている', function (this: AssertWorld) {
  const spec = specOf(this)
  const second = { imagePath: path.join(this.childCwd, 'missing.png'), logs: [{ path: placeLog(this, 'app.log', 'start\n') }] }
  placeSpec(this, { ...spec, items: [...spec.items, second] })
})

Then('「ログ1」シートに、CSV の見出しの行と全行の値が、列ごとに 1 つのセルに記載される', async function (this: AssertWorld) {
  assert.deepEqual(await tableOf(this, 'ログ1', 'id'), CSV_TABLE)
})

Then('どの値も、数値や数式に変換されず、元のファイルと同じ文字列になる', async function (this: AssertWorld) {
  const xml = await sheetXml(this, 'ログ1')
  const tags = xml.matchAll(/<c r="[A-Z]+\d+" s="\d+"([^>]*)>/g).map(match => match[1]).toArray()
  assert.deepEqual({ types: [...new Set(tags)], formula: xml.includes('<f') }, { types: [' t="inlineStr"'], formula: false })
})

Then('表の見出しの行に、Excel のフィルターが設定される', async function (this: AssertWorld) {
  const xml = await sheetXml(this, 'ログ1')
  const row = headerRow(cellsOf(xml), 'id')
  assert.equal(/<autoFilter ref="([^"]*)"/.exec(xml)?.[1], `A${String(row)}:D${String(row + 1)}`)
})

Then('記載したログの件数として、{int} 件が返る', function (this: AssertWorld, count: number) {
  assert.equal(structuredOf(this)['logs'], count)
})

Then('「ログ1」シートの左の列に、1 から始まる行番号が記載される', async function (this: AssertWorld) {
  const table = await tableOf(this, 'ログ1', '行番号')
  assert.deepEqual(table.map(row => row[0]), ['行番号', '1', '2', '3', '4'])
})

Then('その右の列に、ログの全行が、1 行ずつ 1 つのセルに、元の行と同じ文字列で記載される', async function (this: AssertWorld) {
  assert.deepEqual(await tableOf(this, 'ログ1', '行番号'), numbered(APP_LINES))
})

Then('「ログ1」シートに、ログの全行が、行番号と一緒に記載される', async function (this: AssertWorld) {
  assert.deepEqual(await tableOf(this, 'ログ1', '行番号'), numbered(BROKEN_CSV_LINES))
})

Then('「ログ1」シートに、日本語の値が元のファイルと同じ文字で記載される', async function (this: AssertWorld) {
  assert.deepEqual(await tableOf(this, 'ログ1', '時刻'), [['時刻', '結果'], ['10:00', '成功']])
})

Then(/^「ログ1」シートに収まらない行が、「ログ1 \(2\)」シートに記載される$/, async function (this: AssertWorld) {
  const last = rowNumber(cellsOf(await sheetXml(this, 'ログ1')).at(-1)?.reference ?? '')
  const continued = await tableOf(this, 'ログ1 (2)', 'seq')
  assert.deepEqual({ last, continues: continued.length > 1 }, { last: SHEET_MAX_ROWS, continues: true })
})

Then(/^「ログ1 \(2\)」シートの先頭にも、ログのファイルの情報が記載される$/, async function (this: AssertWorld) {
  const information = await fileInformation(this, 'ログ1 (2)')
  assert.deepEqual(information, await fileInformation(this, 'ログ1'))
  assert.equal(information['ファイル名'], 'large.csv')
})

Then(/^「ログ1 \(2\)」シートにも、表の見出しの行が記載される$/, async function (this: AssertWorld) {
  const [heading] = await tableOf(this, 'ログ1 (2)', 'seq')
  assert.deepEqual(heading, ['seq'])
})

Then('2 枚のシートのログの行を順に連結すると、元のファイルの全行と一致する', async function (this: AssertWorld) {
  const sheets = [await tableOf(this, 'ログ1', 'seq'), await tableOf(this, 'ログ1 (2)', 'seq')]
  const values = sheets.flatMap(table => table.slice(1).map(row => row.join(',')))
  // 100 万行の差分を表示しないように、文字列で比べる
  assert.ok(`seq\n${values.join('\n')}\n` === readFileSync(logPath(this), 'utf8'), `${String(values.length)} 行が元のファイルと一致しません`)
})

Then('表の右端に、続きを記載する列が追加される', async function (this: AssertWorld) {
  const [header] = await tableOf(this, 'ログ1', 'message')
  assert.deepEqual(header, ['message', 'status', 'message（続き）'])
})

Then('上限を超えた文字が、同じ行の続きの列に記載される', async function (this: AssertWorld) {
  const [, row] = await tableOf(this, 'ログ1', 'message')
  assert.equal(row?.at(-1), 'い'.repeat(100))
})

Then('元のセルと続きのセルの文字列を順に連結すると、元の値と一致する', async function (this: AssertWorld) {
  const [, row] = await tableOf(this, 'ログ1', 'message')
  assert.equal(`${row?.[0] ?? ''}${row?.[2] ?? ''}`, LONG_MESSAGE)
})

Then('「ログ1」シートの先頭に、ログのファイル名と、指定した取得日時が記載される', async function (this: AssertWorld) {
  const { 'ファイル名': fileName, '取得日時': retrievedAt } = await fileInformation(this, 'ログ1')
  assert.deepEqual({ fileName, retrievedAt }, { fileName: 'result.csv', retrievedAt: RETRIEVED_AT })
})

Then('「ログ1」シートの先頭に、ログの行数の {int} が記載される', async function (this: AssertWorld, lines: number) {
  const information = await fileInformation(this, 'ログ1')
  assert.equal(information['行数'], String(lines))
})

Then('「ログ1」シートの先頭に、ログのファイルから計算した値と同じ SHA-256 が記載される', async function (this: AssertWorld) {
  const bytes = readFileSync(logPath(this))
  const information = await fileInformation(this, 'ログ1')
  assert.equal(information['SHA-256'], createHash('sha256').update(bytes).digest('hex'))
})

Then('「ログ1」シートの先頭に、ログのファイルの更新日時が、時差と一緒に記載される', async function (this: AssertWorld) {
  const information = await fileInformation(this, 'ログ1')
  const modifiedAt = information['ファイルの更新日時'] ?? ''
  assert.match(modifiedAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/)
  assert.equal(new Date(modifiedAt.replace(' ', 'T')).toISOString(), MODIFIED_AT)
})

Then('「ログ1」シートの先頭に、取得日時は記載されない', async function (this: AssertWorld) {
  assert.equal('取得日時' in await fileInformation(this, 'ログ1'), false)
})

Then('2 件目の項目の見出しのすぐ下の行に、「実行コマンド」のリンクと、ログのファイル名のリンクが、左からこの順に配置される', async function (this: AssertWorld) {
  const links = [await linkBelowCaption(this, 'No.2 ', 'B'), await linkBelowCaption(this, 'No.2 ', 'C')]
  assert.deepEqual(links.map(({ text, location }) => ({ text, isLink: location !== undefined })), [{ text: '実行コマンド', isLink: true }, { text: 'ログ: result.csv', isLink: true }])
})

Then('ログのファイル名のリンクが、「ログ1」シートへ移動する', async function (this: AssertWorld) {
  const { location } = await linkBelowCaption(this, 'No.2 ', 'C')
  assert.equal(location, sheetLocation('ログ1', 'B1'))
})

Then('見出しの下の 2 行に、「ログ1」シートと「ログ2」シートへ移動するリンクが、1 つずつ配置される', async function (this: AssertWorld) {
  const row = await captionRow(this, 'No.1 ')
  assert.deepEqual(hyperlinksOf(await sheetXml(this, 'Evidence')), [
    { reference: `C${String(row + 1)}`, location: sheetLocation('ログ1', 'B1') },
    { reference: `C${String(row + 2)}`, location: sheetLocation('ログ2', 'B1') },
  ])
})

Then('画像が、2 つのリンクの行より下に配置される', async function (this: AssertWorld) {
  const anchorRow = parsePart(await readWorkbook(this), 'xl/drawings/drawing1.xml').selectNodes('//xdr:from/xdr:row', OOXML_NS).at(0)?.text()
  // xdr:row は 0 から数えるので、1 を足すとシートの行番号になる
  assert.equal(Number(anchorRow) + 1, (await captionRow(this, 'No.1 ')) + 3)
})

function assertSkipped(world: AssertWorld, expected: Readonly<Record<string, string>>): void {
  const skipped = structuredOf(world)['skipped']
  assert.ok(Array.isArray(skipped))
  assert.deepEqual(skipped.find((entry: Readonly<Record<string, unknown>>) => entry['path'] === expected['path']), expected)
}

Then('存在しないログのパスが、ファイルが無いという理由と一緒に返る', function (this: AssertWorld) {
  assertSkipped(this, { path: logPath(this), reason: 'not-found' })
})

Then('文字コードを判定できないログのパスが、対応していない形式という理由と一緒に返る', function (this: AssertWorld) {
  assertSkipped(this, { path: logPath(this, 0, 1), reason: 'unsupported-format' })
})

Then('1 件目の項目だけの xlsx が作成される', async function (this: AssertWorld) {
  const texts = cellsOf(await sheetXml(this, 'Evidence')).map(cell => cell.text)
  const headings = texts.filter(text => text?.startsWith('No.') === true)
  assert.deepEqual(headings, ['No.1 集計の確認'])
})

Then('2 件目の項目の画像のパスが、ファイルが無いという理由と一緒に返る', function (this: AssertWorld) {
  assertSkipped(this, { path: specOf(this).items[1]?.imagePath ?? '', reason: 'not-found' })
})

Then('2 件目の項目のログのパスが、画像を除外したという理由と一緒に返る', function (this: AssertWorld) {
  assertSkipped(this, { path: logPath(this, 1), reason: 'image-skipped' })
})
