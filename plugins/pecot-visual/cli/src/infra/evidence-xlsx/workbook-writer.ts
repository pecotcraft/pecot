// EvidenceSpec から xlsx を書き出す。有効な画像が 0 件なら、既存の出力を変更せずに失敗する。
/* eslint-disable security/detect-non-literal-fs-filename -- path は CLI 引数由来で信頼境界外を受理する */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- yazl ZipFile は mutable */
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import { ZipFile } from 'yazl'

import type { ImageFormat } from '../../domain/evidence-xlsx/image-dimensions.js'
import { readImageDimensions } from '../../domain/evidence-xlsx/image-dimensions.js'
import type { EvidenceImageSource, EvidenceLayout } from '../../domain/evidence-xlsx/layout.js'
import { buildEvidenceLayout } from '../../domain/evidence-xlsx/layout.js'
import type { LogSheet } from '../../domain/evidence-xlsx/log-sheet.js'
import { LOG_SHEET_HEAD_ROWS, logFilterRange, logRowXml, logSheetHead, logSheetName, logSheetTail } from '../../domain/evidence-xlsx/log-sheet.js'
import { SHEET_MAX_ROWS, splitRows } from '../../domain/evidence-xlsx/log-table.js'
import {
  buildWorkbookParts,
  mediaPartName,
  sheetPartName,
} from '../../domain/evidence-xlsx/ooxml.js'
import type { EvidenceLog, NormalizedEvidenceSpec } from '../../domain/evidence-xlsx/spec-schema.js'
import { ignoreDrafts } from '../_shared/draft-ignore.js'
import { errnoCode } from './errno.js'
import type { AnalyzedLog, LogReading } from './log-reader.js'
import { analyzeLog, readLog } from './log-reader.js'

/**
除外理由（skip 語彙）。
*/
export type EvidenceSkipReason = 'not-found' | 'unsupported-format' | 'unreadable' | 'image-skipped'

/**
生成を中断する理由。失敗の `reason` にそのまま載せる。
*/
export type EvidenceWorkbookErrorReason = 'no-valid-images' | 'output-write-failed'

export interface EvidenceSkippedFile {
  readonly path: string
  readonly reason: EvidenceSkipReason
}

export interface EvidenceWriteResult {
  /**
  書き出した xlsx のパス (絶対パス化は command 層の責務)。
  */
  readonly outPath: string
  /**
  配置した項目数 = 有効画像数。
  */
  readonly items: number
  /**
  配置した注記数。除外画像に付いていた注記は数えない。
  */
  readonly annotations: number
  /**
  記載したログの数。続きのシートに分けても 1 件と数える。
  */
  readonly logs: number
  readonly skipped: readonly EvidenceSkippedFile[]
}

export class EvidenceWorkbookError extends Error {
  constructor(message: string, readonly reason: EvidenceWorkbookErrorReason) {
    super(message)
    this.name = 'EvidenceWorkbookError'
  }
}

interface LoadedImage extends EvidenceImageSource {
  readonly bytes: Buffer
  readonly format: ImageFormat
  readonly logs: readonly LoadedLog[]
}

interface LoadedLog {
  readonly fileName: string
  readonly sheetName: string
  readonly spec: EvidenceLog
  readonly analyzed: AnalyzedLog
  // シートごとの行数
  readonly pages: readonly number[]
}

const XML_CHUNK_CHARACTERS = 64 * 1024

/**
有効画像を配置した xlsx を outPath へ書き出す。有効画像が 1 件も無ければ
`EvidenceWorkbookError('no-valid-images')` で失敗し、出力ファイルには触れない。
*/
export async function writeEvidenceWorkbook(
  spec: Readonly<NormalizedEvidenceSpec>,
  outPath: string,
  signal?: AbortSignal,
): Promise<EvidenceWriteResult> {
  const loaded: LoadedImage[] = []
  const skipped: EvidenceSkippedFile[] = []
  let nextLogIndex = 1
  // 連番と skipped を items の順に決めるので、並行に読まない。
  for (const item of spec.items) {
    const image = await loadImage(item.imagePath)
    if (!image.ok) {
      skipped.push(
        { path: item.imagePath, reason: image.reason },
        ...(item.logs ?? []).map((log): EvidenceSkippedFile => ({ path: log.path, reason: 'image-skipped' })),
      )
      continue
    }
    const logs: LoadedLog[] = []
    const { logs: specLogs = [] } = item
    for (const log of specLogs) {
      const analysis = await analyzeLog(log.path, signal)
      if (!analysis.ok) {
        skipped.push({ path: log.path, reason: analysis.reason })
        continue
      }
      logs.push({
        fileName: path.basename(log.path),
        sheetName: logSheetName(nextLogIndex, 0),
        spec: log,
        analyzed: analysis.log,
        pages: splitRows(analysis.log.table.rows, SHEET_MAX_ROWS - LOG_SHEET_HEAD_ROWS),
      })
      nextLogIndex += 1
    }
    const { bytes, format, width, height } = image
    loaded.push({ item, bytes, format, width, height, logs })
  }

  if (loaded.length === 0) {
    throw new EvidenceWorkbookError(
      `no images can be placed (all ${spec.items.length.toString()} items excluded)`,
      'no-valid-images',
    )
  }

  const logs = loaded.flatMap(image => image.logs)
  for (const { spec: { path: logPath } } of logs) {
    if (!await isSameFile(logPath, outPath)) continue
    throw new EvidenceWorkbookError(`cannot write xlsx: ${outPath} (it is the log file ${logPath}; choose another out_path)`, 'output-write-failed')
  }

  // media 名と No.<n> は、「有効画像だけの連番」で振り直す (欠番なし)。
  const media = loaded.map((image, offset) => ({
    part: mediaPartName(offset + 1, image.format),
    bytes: image.bytes,
  }))
  const layout = buildEvidenceLayout({
    title: spec.title,
    createdDate: spec.createdDate,
    extraHeaders: spec.extraHeaders,
    images: loaded,
  })

  const logSheets = logs.map((log, offset) => logSheetsOf(log, offset + 1, layout))
  const zip = new ZipFile()
  const parts = buildWorkbookParts(layout, loaded.map(image => image.format), logSheets.flat().map(sheet => ({ name: sheet.name, filterRange: logFilterRange(sheet, true) })))
  for (const [part, xml] of parts) {
    addText(zip, part, xml)
  }
  for (const entry of media) {
    // PNG と JPEG は圧縮済みなので、無圧縮で格納する。
    zip.addBuffer(entry.bytes, entry.part, { compress: false })
  }
  const stopper = new AbortController()
  const stopSignal = signal === undefined ? stopper.signal : AbortSignal.any([signal, stopper.signal])
  zip.on('error', (error: Error) => {
    stopper.abort(error)
  })
  let position = layout.commandSheet === undefined ? 2 : 3
  for (const [index, log] of logs.entries()) {
    const sheets = logSheets.at(index) ?? []
    addLogSheets(zip, position, sheets, log.analyzed, stopSignal)
    position += sheets.length
  }

  try {
    await mkdir(path.dirname(outPath), { recursive: true })
    await finishZip(zip, outPath, stopSignal)
  }
  catch (error: unknown) {
    stopper.abort()
    signal?.throwIfAborted()
    throw new EvidenceWorkbookError(
      `cannot write xlsx: ${outPath} (${formatError(error)})`,
      'output-write-failed',
    )
  }
  await ignoreDrafts(outPath)

  return {
    outPath,
    items: loaded.length,
    // spec の注記を数える。吹き出しは 2 つの図形になるので、図形の数とは違う。
    annotations: loaded.reduce((sum, image) => sum + image.item.annotations.length, 0),
    logs: logs.length,
    skipped,
  }
}

/**
リンクや表記の違うパスでも、同じファイルなら true を返す。出力先に上書きすると、元のログが失われる。
*/
async function isSameFile(logPath: string, outPath: string): Promise<boolean> {
  try {
    const [log, out] = await Promise.all([stat(logPath), stat(outPath)])
    return log.dev === out.dev && log.ino === out.ino
  }
  catch {
    return false
  }
}

function logSheetsOf(log: LoadedLog, index: number, layout: EvidenceLayout): readonly LogSheet[] {
  const heading = layout.logHeadings.get(log.sheetName)
  if (heading === undefined) throw new Error(`no heading for ${log.sheetName}`)
  const { modifiedAt, lines, sha256, format, table } = log.analyzed
  let precedingRows = 0
  return log.pages.map((rows, page) => {
    const sheet: LogSheet = {
      name: logSheetName(index, page),
      heading,
      information: { fileName: log.fileName, retrievedAt: log.spec.retrievedAt, modifiedAt, lines, sha256 },
      form: format.form,
      table,
      rows,
      precedingRows,
    }
    precedingRows += rows
    return sheet
  })
}

/**
1 つのログのシートは、同じ読み取りの続きを順に受け取る。yazl はエントリを追加の順に 1 つずつ読む。
*/
function addLogSheets(zip: ZipFile, firstPosition: number, sheets: readonly LogSheet[], log: AnalyzedLog, signal: AbortSignal): void {
  let reading: LogReading | undefined
  for (const [offset, sheet] of sheets.entries()) {
    zip.addReadStreamLazy(sheetPartName(firstPosition + offset), (callback) => {
      reading ??= readLog(log.path, log.format, signal)
      const stream = Readable.from(logSheetXml(sheet, log, reading, offset === sheets.length - 1), { objectMode: false })
      // yazl は、渡されたストリームの error を受け取らない。
      stream.on('error', (error) => {
        zip.emit('error', error)
      })
      // eslint-disable-next-line unicorn/no-null -- yazl の callback の形
      callback(null, stream)
    })
  }
}

async function* logSheetXml(sheet: LogSheet, log: AnalyzedLog, reading: LogReading, isLast: boolean): AsyncGenerator<string, void, undefined> {
  const { records } = reading
  const changed = (): Error => new Error(`log file changed while it was being read: ${log.path}`)
  if (log.format.form === 'table' && sheet.precedingRows === 0) await records.next()
  let xml = logSheetHead(sheet)
  for (let index = 0; index < sheet.rows; index += 1) {
    const next = await records.next()
    if (next.done === true) throw changed()
    xml += logRowXml(sheet, index, next.value)
    if (xml.length < XML_CHUNK_CHARACTERS) continue
    yield xml
    xml = ''
  }
  if (isLast) {
    const rest = await records.next()
    if (rest.done !== true || reading.sha256() !== log.sha256) throw changed()
  }
  yield xml + logSheetTail(sheet)
}

type LoadImageResult
  = | { readonly ok: true } & Pick<LoadedImage, 'bytes' | 'format' | 'width' | 'height'>
    | { readonly ok: false, readonly reason: EvidenceSkipReason }

/**
画像を読む。ENOENT だけを not-found とし、存在するが読めないファイルは unreadable にする。
*/
async function loadImage(imagePath: string): Promise<LoadImageResult> {
  let bytes: Buffer
  try {
    bytes = await readFile(imagePath)
  }
  catch (error: unknown) {
    return { ok: false, reason: errnoCode(error) === 'ENOENT' ? 'not-found' : 'unreadable' }
  }
  const dimensions = readImageDimensions(bytes)
  return dimensions.ok ? { ...dimensions, bytes } : dimensions
}

function addText(zip: ZipFile, part: string, xml: string): void {
  zip.addBuffer(Buffer.from(xml, 'utf8'), part)
}

/**
yazl の outputStream をファイルへ書き終えるまで待つ。失敗したら、書きかけの xlsx を削除する。
*/
async function finishZip(zip: ZipFile, outPath: string, signal: AbortSignal): Promise<void> {
  const writeStream = createWriteStream(outPath)
  let isOpened = false
  writeStream.on('open', () => {
    isOpened = true
  })
  zip.end()
  try {
    await pipeline(zip.outputStream, writeStream, { signal })
  }
  catch (error: unknown) {
    // 開けなかった既存のファイルは削除しない。
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- open のイベントで変わる
    if (isOpened) await rm(outPath, { force: true })
    throw signal.aborted ? signal.reason : error
  }
}

/* c8 ignore start -- 非 Error 例外 (string throw 等) は fs / stream 経由では発生しない、防御網のみ */
function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
/* c8 ignore stop */
