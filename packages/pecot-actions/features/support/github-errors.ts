/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- Scenario の応答の状態を書き換える */
/* eslint-disable unicorn/no-null -- サーバのテストダブルの応答に JSON の null を使う */
// Scenario で GitHub が返すエラーの応答。ヘッダーは、エラーを返す前に step が変更する。
import type { World } from '@cucumber/cucumber'

import type { ResponseFactory, ResponseSpec } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'

/**
GitHub が返すエラー。disconnect は、応答せずに接続を切断する。名前が rate-limit-forbidden で終わるエラーと rest-forbidden は、状態コード 403 で返す
*/
export type Failure = 'bad-gateway' | 'disconnect' | 'forbidden' | 'primary-rate-limit' | 'primary-rate-limit-forbidden' | 'rest-forbidden' | 'secondary-rate-limit' | 'secondary-rate-limit-forbidden' | 'something-went-wrong'

export interface ErrorReply {
  readonly failure: Failure
  /**
  応答のヘッダー。値は、応答した時刻（epoch のミリ秒）から決める
  */
  readonly headers: Map<string, (sentAt: number) => string>
  /**
  応答した時刻（epoch のミリ秒）。まだ応答していなければ undefined
  */
  sentAt: number | undefined
}

const PRIMARY_LIMIT = 'API rate limit exceeded for installation ID 1.'
const SECONDARY_LIMIT = 'You have exceeded a secondary rate limit. Please wait a few minutes before you try again.'

const RESPONSES: ReadonlyMap<Failure, ResponseSpec> = new Map<Failure, ResponseSpec>([
  ['bad-gateway', { status: 502, text: '<html><body>502 Bad Gateway</body></html>', headers: { 'content-type': 'text/html' } }],
  ['disconnect', { status: 0, disconnect: true }],
  ['forbidden', { status: 200, body: { data: null, errors: [{ type: 'FORBIDDEN', message: 'Resource not accessible by integration' }] } }],
  ['primary-rate-limit', { status: 200, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' }, body: { errors: [{ type: 'RATE_LIMITED', message: PRIMARY_LIMIT }] } }],
  ['primary-rate-limit-forbidden', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' }, body: { message: PRIMARY_LIMIT, documentation_url: 'https://docs.github.com/rest/overview/rate-limits-for-the-rest-api' } }],
  ['rest-forbidden', { status: 403, body: { message: 'Resource not accessible by integration', documentation_url: 'https://docs.github.com/rest/issues/issues#update-an-issue', status: '403' } }],
  ['secondary-rate-limit', { status: 200, body: { data: null, errors: [{ message: SECONDARY_LIMIT }] } }],
  ['secondary-rate-limit-forbidden', { status: 403, body: { message: SECONDARY_LIMIT, documentation_url: 'https://docs.github.com/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api' } }],
  ['something-went-wrong', { status: 200, body: { data: null, errors: [{ message: 'Something went wrong while executing your query. Please include `0000:0000:0000` when reporting this issue.' }] } }],
])

const REPLIES = new WeakMap<World, ErrorReply>()

/**
Scenario で GitHub が返すエラーの応答を作成する。errorReplyOf は、最後に作成した応答を返す
*/
export function createErrorReply(world: World, failure: Failure): ErrorReply {
  const created: ErrorReply = { failure, headers: new Map(), sentAt: undefined }
  REPLIES.set(world, created)
  return created
}

export function errorReplyOf(world: World): ErrorReply {
  const found = REPLIES.get(world)
  if (found === undefined) throw new Error('GitHub が返すエラーを用意していません')
  return found
}

/**
Scenario の GitHub が、エラーを返すかを判定する
*/
export function hasErrorReply(world: World): boolean {
  return REPLIES.has(world)
}

/**
エラーの応答を、サーバのテストダブルの応答にする
*/
export function respondWithError(reply: ErrorReply): ResponseFactory {
  return () => {
    const sentAt = Date.now()
    reply.sentAt = sentAt
    const spec = RESPONSES.get(reply.failure) ?? { status: 500 }
    const added = Object.fromEntries(Array.from(reply.headers, ([name, valueAt]) => [name, valueAt(sentAt)]))
    return { ...spec, headers: { ...spec.headers, ...added } }
  }
}

const FAILURES = new Map<string, Failure>([
  ['Resource not accessible by integration', 'forbidden'],
  ['Something went wrong while executing your query', 'something-went-wrong'],
  ['API rate limit exceeded', 'primary-rate-limit'],
  ['You have exceeded a secondary rate limit', 'secondary-rate-limit'],
  ['403 Resource not accessible by integration', 'rest-forbidden'],
  ['403 API rate limit exceeded', 'primary-rate-limit-forbidden'],
  ['403 You have exceeded a secondary rate limit', 'secondary-rate-limit-forbidden'],
])

/**
step の文のエラーの文に当たるエラー。状態コードを指定する文は `403 <エラーの文>` を渡す
*/
export function failureOf(message: string): Failure {
  const found = FAILURES.get(message)
  if (found === undefined) throw new Error(`応答が決まっていない GitHub のエラーです: ${message}`)
  return found
}
