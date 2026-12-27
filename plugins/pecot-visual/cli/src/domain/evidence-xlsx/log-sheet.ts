// ログのシートの XML。行が多いので、先頭・行・末尾に分けて文字列を返し、書き出しの側が順に流す。

import { NS_SPREADSHEETML } from '../_shared/ooxml-uris.js'
import type { LogSheetHeading } from './layout.js'
import { BACK_LINK_TEXT, COMMAND_LINK_COLUMN, COMMAND_TEXT_COLUMN, DEFAULT_ROW_HEIGHT_POINTS } from './layout.js'
import type { LogForm, LogRecord, LogTable } from './log-table.js'
import { placeValues } from './log-table.js'
import { buildCellXml, colXml, columnName, columnWidth, escapeXml, hyperlinksXml, pageSetupXml, styleIndexOf, XML_DECLARATION } from './ooxml.js'

const INFORMATION_LABEL_WIDTH_PX = 160
// 見出し・ファイルの情報の 4 行・空白行の次が、表の見出しの行になる。
const TABLE_HEADING_ROW = 7
export const LOG_SHEET_HEAD_ROWS = TABLE_HEADING_ROW

// eslint-disable-next-line no-control-regex, security/detect-unsafe-regex -- XML で表現できない制御文字を 1 文字ずつ探す
const XML_INVALID_OR_CARRIAGE_RETURN = /[\0-\u{8}\u{B}-\u{1F}\u{FFFE}\u{FFFF}]/gu
// ST_Xstring の _xHHHH_ と同じ形の文字列は、先頭の _ を _x005F_ にして保護する。
const LITERAL_ESCAPE = /_(?=x[\dA-Fa-f]{4}_)/g

export interface LogFileInformation {
  readonly fileName: string
  /**
  省略されたときは、ファイルの更新日時を記載する。
  */
  readonly retrievedAt: string | undefined
  readonly modifiedAt: Readonly<Date>
  readonly lines: number
  readonly sha256: string
}

export interface LogSheet {
  readonly name: string
  readonly heading: LogSheetHeading
  readonly information: LogFileInformation
  readonly form: LogForm
  readonly table: LogTable
  /**
  このシートに記載する行数と、それより前のシートに記載した行数。
  */
  readonly rows: number
  readonly precedingRows: number
}

export function logSheetName(index: number, page: number): string {
  return page === 0 ? `ログ${String(index)}` : `ログ${String(index)} (${String(page + 1)})`
}

/**
フィルターの範囲。列が 1 つも無い表には設定しない。
*/
export function logFilterRange(sheet: LogSheet, isAbsolute = false): string | undefined {
  if (sheet.table.headings.length === 0) return undefined
  const mark = isAbsolute ? '$' : ''
  const last = columnName(sheet.table.headings.length)
  return `${mark}A${mark}${String(TABLE_HEADING_ROW)}:${mark}${last}${mark}${String(TABLE_HEADING_ROW + sheet.rows)}`
}

export function logSheetHead(sheet: LogSheet): string {
  const { information, table } = sheet
  const lastColumn = columnName(Math.max(table.headings.length, COMMAND_TEXT_COLUMN))
  const labels = [
    ['ファイル名', information.fileName],
    information.retrievedAt === undefined
      ? ['ファイルの更新日時', formatWithOffset(information.modifiedAt)]
      : ['取得日時', information.retrievedAt],
    ['行数', String(information.lines)],
    ['SHA-256', information.sha256],
  ]
  const back = buildCellXml({ row: 1, column: COMMAND_LINK_COLUMN, text: BACK_LINK_TEXT, style: 'commandLink' })
  const heading = buildCellXml({ row: 1, column: COMMAND_TEXT_COLUMN, text: sheet.heading.text, style: 'commandHeading' })
  const informationRows = labels.map(([label = '', value = ''], index) => {
    const row = index + 2
    return rowXml(row, buildCellXml({ row, column: 1, text: label, style: 'label' }) + logCellXml(row, 2, value, styleIndexOf('command')))
  }).join('')
  const headingStyle = styleIndexOf('logHeading')
  const headings = table.headings.map((text, offset) => logCellXml(TABLE_HEADING_ROW, offset + 1, text, headingStyle)).join('')
  const widths = Array.from({ length: Math.max(table.columnWidthsPx.length, 1) }, (_value, offset) => {
    const width = table.columnWidthsPx.at(offset) ?? 0
    return colXml(offset + 1, columnWidth(offset === 0 ? Math.max(width, INFORMATION_LABEL_WIDTH_PX) : width))
  }).join('')
  return `${XML_DECLARATION}\n<worksheet xmlns="${NS_SPREADSHEETML}">`
    + `<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`
    + `<dimension ref="A1:${lastColumn}${String(TABLE_HEADING_ROW + sheet.rows)}"/>`
    + `<sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews>`
    + `<sheetFormatPr defaultRowHeight="${String(DEFAULT_ROW_HEIGHT_POINTS)}" customHeight="1"/>`
    + `<cols>${widths}</cols>`
    + `<sheetData>${rowXml(1, back + heading)}${informationRows}${headings === '' ? '' : rowXml(TABLE_HEADING_ROW, headings)}`
}

/**
index は、このシートの中の 0 から始まる行の位置。
*/
export function logRowXml(sheet: LogSheet, index: number, record: LogRecord): string {
  const row = TABLE_HEADING_ROW + 1 + index
  const style = styleIndexOf('logValue')
  const firstColumn = sheet.form === 'text' ? 2 : 1
  const lineNumber = sheet.form === 'text'
    ? `<c r="A${String(row)}" s="${String(styleIndexOf('logLineNumber'))}"><v>${String(sheet.precedingRows + index + 1)}</v></c>`
    : ''
  const cells = placeValues(record, sheet.table.continuations).map(({ offset, text }) => logCellXml(row, firstColumn + offset, text, style)).join('')
  return rowXml(row, lineNumber + cells)
}

export function logSheetTail(sheet: LogSheet): string {
  const range = logFilterRange(sheet)
  const lastColumn = columnName(Math.max(sheet.table.headings.length, COMMAND_TEXT_COLUMN))
  return `</sheetData>`
    + (range === undefined ? '' : `<autoFilter ref="${range}"/>`)
    + hyperlinksXml([sheet.heading.backLink])
    + pageSetupXml()
    + `<ignoredErrors><ignoredError sqref="A1:${lastColumn}${String(TABLE_HEADING_ROW + sheet.rows)}" numberStoredAsText="1"/></ignoredErrors>`
    + `</worksheet>`
}

function rowXml(row: number, cells: string): string {
  return `<row r="${String(row)}" ht="${String(DEFAULT_ROW_HEIGHT_POINTS)}" customHeight="1">${cells}</row>`
}

function logCellXml(row: number, column: number, text: string, style: number): string {
  return `<c r="${columnName(column)}${String(row)}" s="${String(style)}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(encodeXstring(text))}</t></is></c>`
}

/**
XML で表現できない文字と CR を、ECMA-376 の ST_Xstring の _xHHHH_ にする。
*/
export function encodeXstring(text: string): string {
  return text
    .replaceAll(LITERAL_ESCAPE, '_x005F_')
    .replaceAll(XML_INVALID_OR_CARRIAGE_RETURN, character => `_x${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}_`)
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function formatWithOffset(date: Readonly<Date>): string {
  const offset = -date.getTimezoneOffset()
  const sign = offset < 0 ? '-' : '+'
  const minutes = Math.abs(offset)
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    + ` ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    + `${sign}${pad(Math.trunc(minutes / 60))}:${pad(minutes % 60)}`
}
