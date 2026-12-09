/* eslint-disable security/detect-non-literal-fs-filename -- パスは子のセッションの実行のディレクトリと、このパッケージの fixture */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import process from 'node:process'

import { Server } from '@modelcontextprotocol/server'
import type { CallToolResult, Tool } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'

/**
代役の MCP サーバの設定。fixture は本物のツールの定義の写し
*/
export interface StubEnvironment {
  readonly fixture: string
  readonly log: string
  readonly responses?: string | undefined
}

interface Fixture {
  readonly server: string
  readonly tools: readonly Tool[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isTool(value: unknown): value is Tool {
  return isRecord(value) && typeof value['name'] === 'string' && isRecord(value['inputSchema']) && value['inputSchema']['type'] === 'object'
}

function isCallToolResult(value: unknown): value is CallToolResult {
  return isRecord(value) && Array.isArray(value['content'])
}

export function readFixture(file: string): Fixture {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  const tools: readonly unknown[] = isRecord(parsed) && Array.isArray(parsed['tools']) ? parsed['tools'] : []
  if (!isRecord(parsed) || typeof parsed['server'] !== 'string' || tools.length === 0 || tools.some(tool => !isTool(tool))) {
    throw new Error(`fixture の形が違います: ${file}`)
  }
  return { server: parsed['server'], tools: tools.filter(tool => isTool(tool)) }
}

function textResult(text: string): CallToolResult {
  return { content: [{ type: 'text', text }] }
}

/**
応答のファイルの、ツールの名前の値を返す。配列は呼び出しの回数で順に使い、最後の値を繰り返す。無ければ ok と通し番号の id
*/
export function stubResponse(responsesFile: string | undefined, tool: string, callIndex: number): CallToolResult {
  const fallback = textResult(JSON.stringify({ ok: true, message_id: `cmsg_stub_${String(callIndex + 1)}` }))
  if (responsesFile === undefined || !existsSync(responsesFile)) {
    return fallback
  }
  const responses: unknown = JSON.parse(readFileSync(responsesFile, 'utf8'))
  const entry: unknown = isRecord(responses) ? new Map(Object.entries(responses)).get(tool) : undefined
  if (entry === undefined) {
    return fallback
  }
  const value: unknown = Array.isArray(entry) ? entry[Math.min(callIndex, entry.length - 1)] : entry
  if (typeof value === 'string') {
    return textResult(value)
  }
  return isCallToolResult(value) ? value : textResult(JSON.stringify(value))
}

/**
代役のサーバを作る。呼び出しは 1 行 1 件の JSON で log に追記する
*/
// eslint-disable-next-line @typescript-eslint/no-deprecated -- Server を使う理由は本体の中
export function createStubServer(environment: StubEnvironment): Server {
  const fixture = readFixture(environment.fixture)
  const counts = new Map<string, number>()
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- 本物の定義の JSON Schema を返すため、Server を使う
  const server = new Server({ name: fixture.server, version: '0.0.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler('tools/list', () => ({ tools: [...fixture.tools] }))
  server.setRequestHandler('tools/call', (request) => {
    const name = request.params.name
    const index = counts.get(name) ?? 0
    counts.set(name, index + 1)
    appendFileSync(environment.log, `${JSON.stringify({ server: fixture.server, tool: name, arguments: request.params.arguments ?? {}, at: new Date().toISOString() })}\n`)
    return fixture.tools.every(tool => tool.name !== name) ? { ...textResult(`unknown tool: ${name}`), isError: true } : stubResponse(environment.responses, name, index)
  })
  return server
}

function requiredEnvironment(name: string): string {
  const value = new Map(Object.entries(process.env)).get(name)
  if (value === undefined || value === '') {
    throw new Error(`${name} がありません`)
  }
  return value
}

async function main(): Promise<void> {
  const log = requiredEnvironment('PECOT_STUB_LOG')
  const server = createStubServer({ fixture: requiredEnvironment('PECOT_STUB_FIXTURE'), log, responses: process.env['PECOT_STUB_RESPONSES'] })
  // 起動の印。本物でなく代役が起動したことを、テストの側が確かめる
  writeFileSync(`${log}.started`, `${String(process.pid)}\n`)
  await server.connect(new StdioServerTransport())
}

if (process.argv[1] === import.meta.filename) {
  await main()
}
