/* eslint-disable security/detect-non-literal-fs-filename -- レート制限を記録するファイルは、CI の環境変数で指定する */
// GitHub への要求の転送。5xx の応答と接続の失敗では、同じ要求を 2 回まで再送する。レート制限エラーの後は、要求を送信しない
import { existsSync, writeFileSync } from 'node:fs'
import process from 'node:process'

import { WAITS_MS } from './server-error.js'

const OK = 200
const SERVER_ERROR = 500
const CONFLICT = 409
const CREATED = 201
const FORBIDDEN = 403
const TOO_MANY_REQUESTS = 429
// fetch が本文を展開するので、元の本文の長さと圧縮の形式は返さない
const DROPPED_HEADERS: ReadonlySet<string> = new Set(['connection', 'content-encoding', 'content-length', 'transfer-encoding'])

export interface ForwardedRequest {
  readonly method: string
  readonly url: string
  readonly headers: Readonly<Record<string, string>>
  readonly body: string
}

export interface ForwardedAnswer {
  readonly status: number
  readonly text: string
  readonly headers: Readonly<Record<string, string>>
}

export interface ForwardOptions {
  readonly fetch?: typeof fetch
  readonly sleep?: (milliseconds: number) => Promise<void>
  /**
  レート制限エラーを記録するファイル。CI では、tools/ci/src/gh/gh と同じファイルにする
  */
  readonly rateLimitFile?: string | undefined
}

function isRateLimit({ status, text }: ForwardedAnswer): boolean {
  return status === TOO_MANY_REQUESTS || (status === FORBIDDEN && /rate limit/iu.test(text)) || (status === OK && text.includes('"RATE_LIMITED"'))
}

function fieldsOf(text: string): ReadonlyMap<string, unknown> {
  const value: unknown = JSON.parse(text)
  return new Map(typeof value === 'object' && value !== null ? Object.entries(value) : [])
}

/**
要求を GitHub に送信し、応答を返す。再送しても 5xx なら最後の応答を返し、接続できなければ失敗をそのまま投げる
*/
export async function forwardRequest(request: ForwardedRequest, options: ForwardOptions = {}): Promise<ForwardedAnswer> {
  type Attempt = { readonly kind: 'answer', readonly answer: ForwardedAnswer } | { readonly kind: 'failure', readonly error: unknown }
  const { fetch: send = fetch, sleep = async (milliseconds: number) => new Promise<void>(resolve => setTimeout(resolve, milliseconds)) } = options

  const rateLimitFile = 'rateLimitFile' in options ? options.rateLimitFile : process.env['PECOT_RATE_LIMIT_FILE']

  const once = async ({ method, url, headers, body }: ForwardedRequest): Promise<Attempt> => {
    if (rateLimitFile !== undefined && existsSync(rateLimitFile)) return { kind: 'failure', error: new Error('GitHub API rate limit reached; the remaining requests were not sent') }
    try {
      const response = await send(url, { method, headers, redirect: 'manual', ...body !== '' && { body } })
      const answer = { status: response.status, text: await response.text(), headers: Object.fromEntries([...response.headers].filter(([name]) => !DROPPED_HEADERS.has(name))) }
      if (rateLimitFile !== undefined && isRateLimit(answer)) writeFileSync(rateLimitFile, '')
      return { kind: 'answer', answer }
    }
    catch (error) {
      return { kind: 'failure', error }
    }
  }
  const repeated = async (target: ForwardedRequest): Promise<{ readonly attempt: Attempt, readonly isResent: boolean }> => {
    let attempt = await once(target)
    let isResent = false
    for (const wait of WAITS_MS) {
      if (attempt.kind === 'answer' && attempt.answer.status < SERVER_ERROR) break
      await sleep(wait)
      attempt = await once(target)
      isResent = true
    }
    return { attempt, isResent }
  }
  // エラーが返った最初の要求で、variable の作成が完了していることがある
  const isVariableCreated = async (): Promise<boolean> => {
    const wanted = fieldsOf(request.body)
    const name = String(wanted.get('name'))
    const { attempt } = await repeated({ ...request, method: 'GET', url: `${request.url}/${encodeURIComponent(name)}`, body: '' })
    return attempt.kind === 'answer' && attempt.answer.status === OK && fieldsOf(attempt.answer.text).get('value') === wanted.get('value')
  }

  const { attempt, isResent } = await repeated(request)
  if (attempt.kind === 'failure') throw attempt.error
  const { answer } = attempt
  const isDuplicate = isResent && answer.status === CONFLICT && request.method === 'POST' && request.url.endsWith('/actions/variables')
  return isDuplicate && await isVariableCreated() ? { ...answer, status: CREATED, text: '{}' } : answer
}
