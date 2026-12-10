/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリと、記録を取るスレッドが渡すツールの結果のファイル */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { byCodePoint } from '../domain/record.js'
import type { ToolCaller } from './sandbox-snapshot.js'

/**
記録を取るスレッドへの頼みの種類。github は公式の MCP のツール、thread は試験のスレッド
*/
export type BridgeKind = 'github' | 'thread'

export interface BridgeRequest {
  readonly id: string
  readonly kind: BridgeKind
  readonly payload: Readonly<Record<string, unknown>>
  readonly created_at: string
}

export interface PendingRequest extends BridgeRequest {
  readonly file: string
}

/**
記録を取るスレッドの答え。pages はツールの結果を保存したファイルのパスで、list_events のページを持つ
*/
export interface BridgeResponse {
  readonly result?: unknown
  readonly error?: string | undefined
  readonly pages?: readonly string[] | undefined
}

// シナリオの実行のディレクトリを置く所。子の claude が pecot のリポの CLAUDE.md を読まないよう、リポの外にする
export const RUNS_ROOT = path.join(homedir(), '.cache', 'pecot', 'scenario-runs')

const REQUEST_SUFFIX = '.request.json'
const RESPONSE_SUFFIX = '.response.json'
const ABANDONED_SUFFIX = '.abandoned.json'
const POLL_MS = 2000
// step の既定の timeout（120 分）より先に切り、答えの無い頼みを pending に残さない
const TIMEOUT_MS = 110 * 60 * 1000

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const KINDS: ReadonlySet<unknown> = new Set(['github', 'thread'])

function isKind(value: unknown): value is BridgeKind {
  return KINDS.has(value)
}

function responsePath(requestFile: string): string {
  return `${requestFile.slice(0, -REQUEST_SUFFIX.length)}${RESPONSE_SUFFIX}`
}

function writeAtomically(file: string, value: unknown): void {
  const temporary = `${file}.tmp`
  writeFileSync(temporary, `${JSON.stringify(value, undefined, 2)}\n`)
  renameSync(temporary, file)
}

function parseResponse(text: string, file: string): BridgeResponse {
  const parsed: unknown = JSON.parse(text)
  if (!isRecord(parsed)) throw new Error(`答えの形が違います: ${file}`)
  const pages = parsed['pages']
  return {
    result: parsed['result'],
    error: typeof parsed['error'] === 'string' ? parsed['error'] : undefined,
    pages: Array.isArray(pages) ? pages.filter(page => typeof page === 'string') : undefined,
  }
}

/**
保存したツールの結果の文字から、外側の注記の囲みを外す。JSON の内容の配列なら text を結ぶ
*/
export function savedResultText(content: string): string {
  const start = content.search(/[[{]/)
  const end = Math.max(content.lastIndexOf('}'), content.lastIndexOf(']'))
  if (start === -1 || end < start) return content.trim()
  const body = content.slice(start, end + 1)
  try {
    const parsed: unknown = JSON.parse(body)
    return Array.isArray(parsed) && parsed.every(block => isRecord(block) && typeof block['text'] === 'string')
      ? parsed.map(block => (isRecord(block) ? String(block['text']) : '')).join('\n')
      : body
  }
  catch {
    return content.trim()
  }
}

function parseToolText(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text)
    return parsed
  }
  catch {
    return text
  }
}

/**
シナリオの step が、記録を取るスレッドに頼みを渡して答えを待つ口。頼みと答えは実行のディレクトリの bridge/ のファイル
*/
export class ThreadBridge implements ToolCaller {
  readonly #pollMs: number
  readonly #timeoutMs: number
  #count = 0
  readonly directory: string

  constructor(runDirectory: string, pollMs: number = POLL_MS, timeoutMs: number = TIMEOUT_MS) {
    this.directory = path.join(runDirectory, 'bridge')
    this.#pollMs = pollMs
    this.#timeoutMs = timeoutMs
  }

  async request(kind: BridgeKind, payload: Readonly<Record<string, unknown>>): Promise<BridgeResponse> {
    mkdirSync(this.directory, { recursive: true })
    this.#count += 1
    const id = String(this.#count).padStart(4, '0')
    const request: BridgeRequest = { id, kind, payload, created_at: new Date().toISOString() }
    const requestFile = path.join(this.directory, `${id}${REQUEST_SUFFIX}`)
    writeAtomically(requestFile, request)
    const responseFile = path.join(this.directory, `${id}${RESPONSE_SUFFIX}`)
    const deadline = Date.now() + this.#timeoutMs
    while (!existsSync(responseFile)) {
      if (Date.now() >= deadline) {
        renameSync(requestFile, path.join(this.directory, `${id}${ABANDONED_SUFFIX}`))
        throw new Error(`記録を取るスレッドが期限までに ${kind} の頼みに答えませんでした: ${requestFile}`)
      }
      await sleep(this.#pollMs)
    }
    const response = parseResponse(readFileSync(responseFile, 'utf8'), responseFile)
    if (response.error !== undefined) throw new Error(`記録を取るスレッドが ${kind} の頼みを失敗にしました: ${response.error}`)
    return response
  }

  async call(name: string, arguments_: Readonly<Record<string, unknown>>): Promise<unknown> {
    const response = await this.request('github', { tool: name, arguments: arguments_ })
    return typeof response.result === 'string' ? parseToolText(response.result) : response.result
  }
}

/**
list_events のページのファイルを読む。ファイルは記録を取るスレッドのツールの結果で、外側の注記を外して JSON にする
*/
export function readPages(files: readonly string[]): unknown[] {
  return files.map((file): unknown => JSON.parse(savedResultText(readFileSync(file, 'utf8'))))
}

/**
実行のディレクトリの下の、答えの無い頼み。古いものから並べる
*/
export function pendingRequests(runsRoot: string): PendingRequest[] {
  if (!existsSync(runsRoot)) return []
  const pending: PendingRequest[] = []
  for (const run of readdirSync(runsRoot)) {
    const directory = path.join(runsRoot, run, 'bridge')
    if (!existsSync(directory)) continue
    for (const name of readdirSync(directory)) {
      if (!name.endsWith(REQUEST_SUFFIX)) continue
      const file = path.join(directory, name)
      if (existsSync(responsePath(file))) continue
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (!isRecord(parsed) || !isKind(parsed['kind']) || typeof parsed['id'] !== 'string' || !isRecord(parsed['payload'])) continue
      pending.push({ file, id: parsed['id'], kind: parsed['kind'], payload: parsed['payload'], created_at: String(parsed['created_at']) })
    }
  }
  return pending.toSorted((left, right) => byCodePoint(left.created_at, right.created_at))
}

/**
頼みのファイルに答えを書く。result にはツールの結果を保存したファイルを読んだ文字か、渡された文字を入れる
*/
export function writeResponse(requestFile: string, response: BridgeResponse): string {
  if (!requestFile.endsWith(REQUEST_SUFFIX) || !existsSync(requestFile)) throw new Error(`頼みのファイルではありません: ${requestFile}`)
  const file = responsePath(requestFile)
  writeAtomically(file, response)
  return file
}
