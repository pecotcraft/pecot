// ログのファイルを、測定と書き出しで 1 回ずつ読み取る。測定は、文字コードか形式が合わないと、次の候補で先頭から読み直す。
/* eslint-disable security/detect-non-literal-fs-filename -- path は仕様 JSON の値で、信頼境界の外を受理する */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- AbortSignal と Hash は可変 */
import { createHash, type Hash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { TextDecoder } from 'node:util'

import { CsvError, parse } from 'csv-parse'

import type { LogForm, LogRecord, LogTable } from '../../domain/evidence-xlsx/log-table.js'
import { LogTableMeasure } from '../../domain/evidence-xlsx/log-table.js'
import { errnoCode } from './errno.js'

type LogEncoding = 'utf8' | 'utf-16le' | 'utf-16be' | 'shift_jis'

export type LogReadFailure = 'not-found' | 'unsupported-format' | 'unreadable'

interface LogFormat {
  readonly encoding: LogEncoding
  readonly form: LogForm
  readonly delimiter: string
}

export interface AnalyzedLog {
  readonly path: string
  readonly modifiedAt: Readonly<Date>
  readonly format: LogFormat
  readonly table: LogTable
  readonly lines: number
  readonly sha256: string
}

export type LogAnalysis
  = | { readonly ok: true, readonly log: AnalyzedLog }
    | { readonly ok: false, readonly reason: LogReadFailure }

const BYTE_ORDER_MARKS: readonly (readonly [LogEncoding, readonly number[]])[] = [
  ['utf8', [0xEF, 0xBB, 0xBF]],
  ['utf-16le', [0xFF, 0xFE]],
  ['utf-16be', [0xFE, 0xFF]],
]
const TABLE_DELIMITERS: ReadonlyMap<string, string> = new Map([['.csv', ','], ['.tsv', '\t']])
const LINE_BREAK = /\r?\n/
// Node の shift_jis は、ICU の対応表のとおりに、この 3 つの制御文字を入れ替えて復号する。
const SHIFT_JIS_CONTROLS: ReadonlyMap<string, string> = new Map([0x1A, 0x1C, 0x7F].map(byte => [
  new TextDecoder('shift_jis').decode(Uint8Array.of(byte)),
  String.fromCodePoint(byte),
]))
// eslint-disable-next-line no-control-regex -- 入れ替わった制御文字を探す
const SWAPPED_CONTROLS = /[\u{1A}\u{1C}\u{7F}]/gu

class UndecodableError extends Error {}
class NotTableError extends Error {}

export async function analyzeLog(logPath: string, signal?: AbortSignal): Promise<LogAnalysis> {
  try {
    const stats = await stat(logPath)
    // FIFO などは読み終わらないので、開く前に除外する。
    if (!stats.isFile()) return { ok: false, reason: 'unreadable' }
    const measured = await measure(logPath, signal)
    return measured === undefined
      ? { ok: false, reason: 'unsupported-format' }
      : { ok: true, log: { path: logPath, modifiedAt: stats.mtime, ...measured } }
  }
  catch (error: unknown) {
    signal?.throwIfAborted()
    return { ok: false, reason: errnoCode(error) === 'ENOENT' ? 'not-found' : 'unreadable' }
  }
}

type Measured = Pick<AnalyzedLog, 'format' | 'table' | 'lines' | 'sha256'>

async function measure(logPath: string, signal: AbortSignal | undefined): Promise<Measured | undefined> {
  const delimiter = TABLE_DELIMITERS.get(path.extname(logPath).toLowerCase())
  const forms: readonly LogForm[] = delimiter === undefined ? ['text'] : ['table', 'text']
  const encodings = await candidateEncodings(logPath)
  for (const encoding of encodings) {
    try {
      for (const form of forms) {
        const measured = await measureAs(logPath, { encoding, form, delimiter: delimiter ?? '' }, signal)
        if (measured !== undefined) return measured
      }
    }
    catch (error: unknown) {
      if (!(error instanceof UndecodableError)) throw error
    }
  }
  return undefined
}

async function candidateEncodings(logPath: string): Promise<readonly LogEncoding[]> {
  const file = await open(logPath)
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(3), 0, 3, 0)
    const marked = BYTE_ORDER_MARKS.find(([, mark]) => bytesRead >= mark.length && mark.every((byte, index) => buffer.at(index) === byte))
    return marked === undefined ? ['utf8', 'shift_jis'] : [marked[0]]
  }
  finally {
    await file.close()
  }
}

async function measureAs(logPath: string, format: LogFormat, signal: AbortSignal | undefined): Promise<Measured | undefined> {
  const table = new LogTableMeasure(format.form)
  const reading = readLog(logPath, format, signal)
  try {
    for await (const record of reading.records) table.add(record)
  }
  catch (error: unknown) {
    if (error instanceof NotTableError) return undefined
    throw error
  }
  const measured = table.finish()
  return measured === undefined ? undefined : { format, table: measured, lines: reading.lines(), sha256: reading.sha256() }
}

export interface LogReading {
  readonly records: AsyncGenerator<LogRecord, void, undefined>
  /**
  records を最後まで読んだ後に呼び出す。
  */
  readonly lines: () => number
  readonly sha256: () => string
}

export function readLog(logPath: string, format: LogFormat, signal?: AbortSignal): LogReading {
  const hash = createHash('sha256')
  let lineBreaks = 0
  let hasUnfinishedLine = false
  async function* counted(): AsyncGenerator<string, void, undefined> {
    for await (const text of decodedChunks(logPath, format.encoding, hash, signal)) {
      for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) lineBreaks += 1
      hasUnfinishedLine = !text.endsWith('\n')
      yield text
    }
  }
  return {
    records: format.form === 'table' ? tableRecords(counted(), format.delimiter) : lineRecords(counted()),
    lines: () => lineBreaks + (hasUnfinishedLine ? 1 : 0),
    sha256: () => hash.digest('hex'),
  }
}

async function* decodedChunks(logPath: string, encoding: LogEncoding, hash: Hash, signal: AbortSignal | undefined): AsyncGenerator<string, void, undefined> {
  const decoder = new TextDecoder(encoding, { fatal: true })
  const decode = (bytes?: Uint8Array): string => {
    let text: string
    try {
      text = bytes === undefined ? decoder.decode() : decoder.decode(bytes, { stream: true })
    }
    catch {
      throw new UndecodableError()
    }
    // 対にならないサロゲートは xlsx に書けない。
    if (!text.isWellFormed()) throw new UndecodableError()
    return encoding === 'shift_jis' ? text.replaceAll(SWAPPED_CONTROLS, character => SHIFT_JIS_CONTROLS.get(character) ?? character) : text
  }
  const source: AsyncIterable<Buffer> = createReadStream(logPath, signal === undefined ? {} : { signal })
  for await (const bytes of source) {
    hash.update(bytes)
    const text = decode(bytes)
    if (text !== '') yield text
  }
  const rest = decode()
  if (rest !== '') yield rest
}

async function* lineRecords(chunks: AsyncIterable<string>): AsyncGenerator<LogRecord, void, undefined> {
  let pending: string[] = []
  for await (const chunk of chunks) {
    const last = chunk.lastIndexOf('\n')
    if (last === -1) {
      pending.push(chunk)
      continue
    }
    const lines = `${pending.join('')}${chunk.slice(0, last + 1)}`.split(LINE_BREAK)
    lines.pop()
    for (const line of lines) yield [line]
    pending = last + 1 === chunk.length ? [] : [chunk.slice(last + 1)]
  }
  if (pending.length > 0) yield [pending.join('')]
}

async function* tableRecords(chunks: AsyncIterable<string>, delimiter: string): AsyncGenerator<LogRecord, void, undefined> {
  const parser = parse({ delimiter, relax_column_count: true, record_delimiter: ['\r\n', '\n'], max_record_size: 0 })
  const records: AsyncIterable<LogRecord> = parser
  // 失敗は parser の error として records に届くので、こちらの reject は捨てる。
  const pumping = Promise.allSettled([pipeline(chunks, parser)])
  try {
    yield* records
  }
  catch (error: unknown) {
    throw error instanceof CsvError ? new NotTableError(error.message) : error
  }
  await pumping
}
