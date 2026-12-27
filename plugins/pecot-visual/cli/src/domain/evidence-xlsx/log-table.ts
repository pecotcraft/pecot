// ログのレコードを、Excel の 1 シートの行と列に割り付ける純関数。

export const SHEET_MAX_ROWS = 1_048_576
export const SHEET_MAX_COLUMNS = 16_384
export const CELL_MAX_CHARACTERS = 32_767

const LINE_NUMBER_HEADING = '行番号'
const LINE_HEADING = '内容'
// 列の幅は、先頭の行だけから見積もる。
const WIDTH_SAMPLE_ROWS = 100
const HALF_WIDTH_CHARACTER_PX = 8
const COLUMN_PADDING_PX = 16
const COLUMN_MIN_WIDTH_PX = 64
const TABLE_COLUMN_MAX_WIDTH_PX = 400
const TEXT_COLUMN_MAX_WIDTH_PX = 860

export type LogForm = 'table' | 'text'
export type LogRecord = readonly string[]

export interface LogTable {
  /**
  続きの列を含む、表の見出し。
  */
  readonly headings: readonly string[]
  /**
  元の列ごとの、続きの列の数。
  */
  readonly continuations: readonly number[]
  readonly columnWidthsPx: readonly number[]
  /**
  見出しを除く行の数。
  */
  readonly rows: number
}

/**
上限を超える文字列を、サロゲートペアの途中を避けて分割する。
*/
export function splitCellText(text: string, limit = CELL_MAX_CHARACTERS): readonly string[] {
  if (text.length <= limit) return [text]
  const pieces: string[] = []
  let start = 0
  while (start < text.length) {
    let end = Math.min(start + limit, text.length)
    if (end < text.length && (text.codePointAt(end - 1) ?? 0) > 0xFF_FF) end -= 1
    pieces.push(text.slice(start, end))
    start = end
  }
  return pieces
}

/**
全レコードを 1 件ずつ受け取り、表の大きさを測る。
*/
export class LogTableMeasure {
  readonly #form: LogForm
  #headings: LogRecord | undefined
  #rows = 0
  readonly #continuations: number[] = []
  readonly #widths: number[] = []

  constructor(form: LogForm) {
    this.#form = form
    if (form === 'text') this.#headings = [LINE_HEADING]
  }

  add(record: LogRecord): void {
    const isHeading = this.#headings === undefined
    if (isHeading) this.#headings = record
    else this.#rows += 1
    const isSampled = this.#rows <= WIDTH_SAMPLE_ROWS
    for (const [column, value] of record.entries()) {
      const extra = value.length <= CELL_MAX_CHARACTERS ? 0 : splitCellText(value).length - 1
      /* eslint-disable security/detect-object-injection -- column は配列の添字 */
      this.#continuations[column] = Math.max(this.#continuations[column] ?? 0, extra)
      if (isSampled) this.#widths[column] = Math.max(this.#widths[column] ?? 0, textWidthPx(value))
      /* eslint-enable security/detect-object-injection */
    }
  }

  /**
  見出しがセルに収まらない表と、列の上限を超える表では undefined を返す。
  */
  finish(): LogTable | undefined {
    const base = this.#headings ?? []
    const continuations = Array.from({ length: Math.max(base.length, this.#continuations.length) }, (_value, column) => this.#continuations.at(column) ?? 0)
    const headings = continuations.map((_count, column) => base.at(column) ?? '')
    const continued = continuations.flatMap((count, column) =>
      Array.from({ length: count }, (_value, offset) => `${base.at(column) ?? ''}${continuationSuffix(offset)}`))
    const isText = this.#form === 'text'
    const all = [...(isText ? [LINE_NUMBER_HEADING] : []), ...headings, ...continued]
    if (all.length > SHEET_MAX_COLUMNS || all.some(heading => heading.length > CELL_MAX_CHARACTERS)) return undefined
    const maxWidth = isText ? TEXT_COLUMN_MAX_WIDTH_PX : TABLE_COLUMN_MAX_WIDTH_PX
    const widths = all.map((heading, column) => {
      const measured = this.#widths.at(isText ? column - 1 : column)
      const width = (isText && column === 0) || column >= continuations.length + (isText ? 1 : 0) ? 0 : measured ?? 0
      return Math.min(Math.max(width, textWidthPx(heading), COLUMN_MIN_WIDTH_PX), maxWidth)
    })
    return { headings: all, continuations, columnWidthsPx: widths, rows: this.#rows }
  }
}

function continuationSuffix(offset: number): string {
  return offset === 0 ? '（続き）' : `（続き）${String(offset + 1)}`
}

function textWidthPx(text: string): number {
  let units = 0
  for (const character of text.slice(0, TEXT_COLUMN_MAX_WIDTH_PX)) units += (character.codePointAt(0) ?? 0) <= 0xFF ? 1 : 2
  return units * HALF_WIDTH_CHARACTER_PX + COLUMN_PADDING_PX
}

export interface PlacedValue {
  /**
  0 から始まる、元の列と続きの列を通した位置。
  */
  readonly offset: number
  readonly text: string
}

/**
1 レコードの値を、元の列と、右端の続きの列に割り付ける。
*/
export function placeValues(record: LogRecord, continuations: readonly number[]): readonly PlacedValue[] {
  const placed: PlacedValue[] = []
  const continued: PlacedValue[] = []
  let nextContinuation = continuations.length
  for (const [column, count] of continuations.entries()) {
    const value = record.at(column)
    if (value !== undefined) {
      const [first = '', ...rest] = splitCellText(value)
      placed.push({ offset: column, text: first })
      for (const [index, text] of rest.entries()) continued.push({ offset: nextContinuation + index, text })
    }
    nextContinuation += count
  }
  return [...placed, ...continued]
}

/**
シートごとの行数に分ける。0 行でもシートは 1 枚にする。
*/
export function splitRows(rows: number, capacity: number): readonly number[] {
  const sheets: number[] = []
  for (let rest = rows; rest > capacity; rest -= capacity) sheets.push(capacity)
  sheets.push(rows - sheets.length * capacity)
  return sheets
}
