/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- node:http の型は readonly にできない */
// GitHub サーバのテストダブル。127.0.0.1 の空きポートで待ち受け、シナリオの応答の列どおりに返す。
// REST は <URL><パス> で受ける。GraphQL は <URL>/graphql で受ける。
// この組み立ては、Python の PECOT_GITHUB_API_URL の処理と同じにする。
import { createHash } from 'node:crypto'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'

import { compareStrings } from '../../../src/domain/python-format.js'
import { step } from '../step.js'
import { operationNameOf } from './operations.js'

export const API_PLACEHOLDER = '{{GITHUB_API}}'

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export interface ResponseMatch {
  readonly method?: string | undefined
  readonly path?: string | undefined
  readonly operation?: string | undefined
  /**
  クエリ文字列の部分一致
  */
  readonly query?: Readonly<Record<string, string>> | undefined
  /**
  GraphQL の変数の部分一致
  */
  readonly variables?: unknown
  /**
  REST の本文の部分一致
  */
  readonly body?: unknown
  /**
  X-GitHub-Api-Version ヘッダの値
  */
  readonly apiVersion?: string | undefined
}

export interface ResponseSpec {
  readonly status: number
  /**
  JSON にして返す値
  */
  readonly body?: unknown
  /**
  そのまま返す文字列。body より優先する
  */
  readonly text?: string | undefined
  readonly headers?: Readonly<Record<string, string>> | undefined
  /**
  true なら応答を返さずに接続を切る（TransportFailure を起こす）
  */
  readonly disconnect?: boolean | undefined
}

/**
受けた要求から応答を作る関数。requests は、今の要求までの全部を受けた順に持つ
*/
export type ResponseFactory = (requests: readonly RecordedRequest[]) => ResponseSpec | Promise<ResponseSpec>

export interface ResponseRule {
  readonly match: ResponseMatch
  readonly respond: ResponseSpec | ResponseFactory
  /**
  この応答を返せる回数。既定は 1
  */
  readonly times: number
  /**
  true なら、使われなくても unused に含めない
  */
  readonly isOptional?: boolean | undefined
}

export type RecordedRequest
  = | {
    readonly type: 'rest'
    readonly method: string
    readonly path: string
    readonly query: Readonly<Record<string, string>>
    readonly body?: unknown
    readonly auth: string
  }
  | {
    readonly type: 'graphql'
    readonly operation: string
    readonly variables: unknown
    readonly auth: string
  }

/**
要求を受けた時刻と、応答した時刻（performance.now のミリ秒）。まだ応答していなければ respondedAt は undefined
*/
export interface RequestTiming {
  readonly receivedAt: number
  readonly respondedAt: number | undefined
}

const TRANSIENT_ATTEMPTS = 4

/**
クライアントが、応答を受信するまでに同じ要求を送信する回数。一時的なエラー（5xx と接続の切断）は、最初の 1 回の後に 3 回再送する
*/
export function timesOf(respond: ResponseSpec): number {
  return respond.disconnect === true || respond.status >= 500 ? TRANSIENT_ATTEMPTS : 1
}

export interface FakeGithub {
  readonly url: string
  /**
  受けた要求の全部。受けた順
  */
  readonly requests: () => readonly RecordedRequest[]
  /**
  受けた要求の Authorization ヘッダのトークン。requests() と同じ順で、ヘッダの無い要求は空文字列
  */
  readonly tokens: () => readonly string[]
  /**
  受けた要求の時刻。requests() と同じ順
  */
  readonly timings: () => readonly RequestTiming[]
  /**
  応答の状態コード。requests() と同じ順で、応答を返さない要求は 0
  */
  readonly statuses: () => readonly number[]
  /**
  誤りの一覧: 表に無い operation、どの応答にも当たらない要求
  */
  readonly problems: () => readonly string[]
  /**
  使われなかった応答の説明
  */
  readonly unused: () => readonly string[]
  readonly close: () => Promise<void>
}

/**
expected の持つ値がすべて actual に含まれるか。配列は長さも含めて比べる
*/
export function isSubset(expected: unknown, actual: unknown): boolean {
  if (Array.isArray(expected)) {
    return Array.isArray(actual)
      && expected.length === actual.length
      && expected.every((item: unknown, index) => isSubset(item, actual.at(index)))
  }
  if (isRecord(expected)) {
    return isRecord(actual)
      && Object.entries(expected).every(([key, value]) => Object.hasOwn(actual, key) && isSubset(value, Reflect.get(actual, key)))
  }
  return expected === actual
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => {
      chunks.push(chunk)
    })
    request.on('end', () => {
      resolve(Buffer.concat(chunks).toString('utf8'))
    })
    request.on('error', reject)
  })
}

function parseJson(text: string): unknown {
  if (text === '') return undefined
  try {
    return JSON.parse(text)
  }
  catch {
    return text
  }
}

// Python の cli/core/github/client.py は、GraphQL の例外の文言に "401" が含まれるかで認証エラーを決める。
// httpx の文言には URL が入るため、ポートの数字に 401 が入ると 502 でも認証エラーに分類される。
// 本物の GitHub の URL にはポートが入らないので、このポートは使わない。
// この回避は Python の判定に依存している。Node に移して判定が変われば要らなくなる。
export const AVOIDED_PORT_DIGITS = '401'
export const MAX_LISTEN_ATTEMPTS = 20

/**
避けるべきポートか
*/
export function isAvoidedPort(port: number): boolean {
  return String(port).includes(AVOIDED_PORT_DIGITS)
}

function listenOnce(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject)
      const address = server.address()
      if (address === null || typeof address === 'string') {
        server.close()
        reject(new TypeError('サーバのテストダブルのポートを取得できません'))
        return
      }
      resolve(address.port)
    })
  })
}

async function listenAvoiding(server: Server, listen: (server: Server) => Promise<number>): Promise<number> {
  for (let attempt = 0; attempt < MAX_LISTEN_ATTEMPTS; attempt += 1) {
    const port = await listen(server)
    if (!isAvoidedPort(port)) return port
    // 差し込まれた listen が bind しない場合は、閉じる対象が無い
    if (!server.listening) continue
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve()
      })
    })
  }
  throw new Error(`${AVOIDED_PORT_DIGITS} を含まないポートを ${String(MAX_LISTEN_ATTEMPTS)} 回で選べませんでした`)
}

interface RuleState {
  readonly rule: ResponseRule
  readonly number: number
  used: number
}

function describeRule(state: RuleState): string {
  return `#${String(state.number)} ${JSON.stringify(state.rule.match)} (使った回数が times=${String(state.rule.times)} に届いていません)`
}

function substitute(text: string, baseUrl: string): string {
  return text.split(API_PLACEHOLDER).join(baseUrl)
}

export interface StartOptions {
  /**
  server を listen し、得たポートを返す。既定は OS が空きポートを選ぶ。テストが関数のテストダブルを差し込む
  */
  readonly listen?: (server: Server) => Promise<number>
  /**
  要求を受けてから応答するまで待つ時間（ミリ秒）。既定は待たない。要求が並列に送信されたことを確認するテストが使う
  */
  readonly responseDelayMilliseconds?: number
}

// テストの共通の操作なので、関数の中に step を持つ（.claude/rules/test-steps.md の「step」）。
export async function startFakeGithub(rules: readonly ResponseRule[], options: StartOptions = {}): Promise<FakeGithub> {
  return await step('GitHub のテストダブルを立てる', async () => await launchFakeGithub(rules, options))
}

async function launchFakeGithub(rules: readonly ResponseRule[], options: StartOptions): Promise<FakeGithub> {
  const states: RuleState[] = rules.map((rule, index) => ({ rule, number: index + 1, used: 0 }))
  const recorded: RecordedRequest[] = []
  const tokens: string[] = []
  const timings: { readonly receivedAt: number, respondedAt: number | undefined, status: number }[] = []
  const problems: string[] = []

  let baseUrl = ''

  // GitHub と同じく、GET の成功の応答に etag を付け、内容が変わらなければ 304 を返す。返した状態コードを答える
  function respond(request: IncomingMessage, response: ServerResponse, spec: ResponseSpec): number {
    if (spec.disconnect === true) {
      response.socket?.destroy()
      return 0
    }
    const headers = { 'content-type': 'application/json', ...spec.headers }
    const restored = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key, substitute(value, baseUrl)]))
    const payload = substitute(spec.text ?? JSON.stringify(spec.body ?? {}), baseUrl)
    if (request.method === 'GET' && spec.status === 200) {
      const etag = `"${createHash('sha256').update(payload).digest('hex')}"`
      if (request.headers['if-none-match'] === etag) {
        response.writeHead(304, { etag }).end()
        return 304
      }
      response.setHeader('etag', etag)
    }
    response.writeHead(spec.status, restored)
    response.end(payload)
    return spec.status
  }

  function select(candidate: {
    readonly method: string
    readonly path: string
    readonly operation: string | undefined
    readonly query: Readonly<Record<string, string>>
    readonly variables: unknown
    readonly body: unknown
    readonly apiVersion: string | undefined
  }): ResponseSpec | Promise<ResponseSpec> | undefined {
    const state = states.find(({ rule, used }) => {
      const { match } = rule
      return used < rule.times
        && (match.method === undefined || match.method.toUpperCase() === candidate.method)
        && (match.path === undefined || match.path === candidate.path)
        && (match.operation === undefined || match.operation === candidate.operation)
        && (match.query === undefined || isSubset(match.query, candidate.query))
        && (match.variables === undefined || isSubset(match.variables, candidate.variables))
        && (match.body === undefined || isSubset(match.body, candidate.body))
        && (match.apiVersion === undefined || match.apiVersion === candidate.apiVersion)
    })
    if (state === undefined) return undefined
    state.used += 1
    const { respond: answer } = state.rule
    return typeof answer === 'function' ? answer(recorded) : answer
  }

  const server: Server = createServer((request, response) => {
    void (async () => {
      const text = await readBody(request)
      const method = (request.method ?? 'GET').toUpperCase()
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')
      const timing: typeof timings[number] = { receivedAt: performance.now(), respondedAt: undefined, status: 0 }
      timings.push(timing)
      const answer = async (spec: ResponseSpec): Promise<void> => {
        if (options.responseDelayMilliseconds !== undefined) await delay(options.responseDelayMilliseconds)
        timing.respondedAt = performance.now()
        timing.status = respond(request, response, spec)
      }
      const [auth = '', token = ''] = (request.headers.authorization ?? '').split(' ', 2)
      tokens.push(token)
      const body = parseJson(text)
      const pairs = [...url.searchParams]
      const query = Object.fromEntries(pairs.toSorted(([a], [b]) => compareStrings(a, b)))

      let operation: string | undefined
      let variables: unknown
      const isGraphql = method === 'POST' && url.pathname === '/graphql'
      if (isGraphql) {
        const graphqlQuery = isRecord(body) ? body['query'] : undefined
        variables = isRecord(body) ? body['variables'] : undefined
        operation = typeof graphqlQuery === 'string' ? operationNameOf(graphqlQuery) : undefined
        if (operation === undefined) {
          problems.push(`対応表に無い GraphQL の operation を受けました: ${String(graphqlQuery)}`)
          recorded.push({ type: 'graphql', operation: '(unknown)', variables, auth })
          await answer({ status: 500, body: { message: '対応表に無い operation' } })
          return
        }
        recorded.push({ type: 'graphql', operation, variables, auth })
      }
      else {
        recorded.push({ type: 'rest', method, path: url.pathname, query, ...(body !== undefined && { body }), auth })
      }

      const apiVersion = request.headers['x-github-api-version']
      const spec = await select({ method, path: url.pathname, operation, query, variables, body, apiVersion: typeof apiVersion === 'string' ? apiVersion : undefined })
      if (spec === undefined) {
        const label = isGraphql ? `GraphQL ${String(operation)}` : `${method} ${url.pathname}`
        problems.push(`どの応答にも当たらない要求を受けました: ${label}`)
        await answer({ status: 500, body: { message: 'どの応答にも当たらない要求' } })
        return
      }
      await answer(spec)
    })().catch((error: unknown) => {
      problems.push(`サーバのテストダブルの内部エラー: ${String(error)}`)
      if (response.headersSent) response.end()
      else response.writeHead(500).end()
    })
  })

  const port = await listenAvoiding(server, options.listen ?? listenOnce)
  baseUrl = `http://127.0.0.1:${String(port)}`

  return {
    url: baseUrl,
    requests: () => recorded,
    tokens: () => tokens,
    timings: () => timings,
    statuses: () => timings.map(({ status }) => status),
    problems: () => problems,
    unused: () => states.filter(({ rule, used }) => rule.isOptional !== true && used < rule.times).map(state => describeRule(state)),
    close: () => new Promise<void>((resolve) => {
      server.close(() => {
        resolve()
      })
      server.closeAllConnections()
    }),
  }
}
