/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- GitHubClientBase は内部の状態を持つ */
// GitHubClientBase のレート制限の応答のテスト。時計は決まった時刻に固定する。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { explains } from '../../../../tests/_helpers/explains.js'
import type { FakeGithub, ResponseSpec } from '../../../../tests/_helpers/fake-github/server.js'
import { ignoredDiagnostics } from '../../../../tests/_helpers/recording-diagnostics.js'
import { givenStep, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import { JSON_NULL } from '../../../domain/json-null.js'
import { GitHubClientBase } from '../client.js'
import { GitHubAPIError, GitHubNotFoundError, GitHubRateLimitError, RateLimitStop } from '../errors.js'
import { QUERY_GET_PROJECT_ID_USER } from '../queries.js'
import { failure, rejection, startServer, useFakeGithub } from './fake-client.js'

const NOW = '2026-12-31T00:00:00.400Z'
const RESET = String(Date.parse('2026-12-31T00:30:00Z') / 1000)

useFakeGithub()
beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse(NOW))
})
afterEach(() => {
  vi.restoreAllMocks()
})

type Send = (client: GitHubClientBase) => Promise<unknown>
type Headers = Readonly<Record<string, string>>

const query: Send = async client => await client.executeGraphql(QUERY_GET_PROJECT_ID_USER, { owner: 'x', projectNumber: 1 })
const get: Send = async client => await client.restJson('GET', '/user')

const LIMITED = 'You have exceeded a secondary rate limit'

function graphqlErrors(message: string, headers: Headers = {}): ResponseSpec {
  return { status: 200, body: { data: JSON_NULL, errors: [{ message }] }, headers }
}

function restError(status: number, message: string, headers: Headers = {}): ResponseSpec {
  return { status, body: { message }, headers }
}

async function startReply(send: Send, respond: ResponseSpec): Promise<FakeGithub> {
  const match = send === query ? { operation: 'GetProjectIdUser' } : { method: 'GET', path: '/user' }
  return await startServer([{ match, respond, times: 1 }])
}

async function failureOf(send: Send, isStopping?: boolean): Promise<unknown> {
  const client = new GitHubClientBase({ diagnostics: ignoredDiagnostics, token: 't', retriesTransientFailures: true, stopsAtRateLimit: isStopping })
  return await rejection(send(client))
}

function stopAt(time: string): Readonly<Record<string, unknown>> {
  return { name: 'RateLimitStop', message: `GitHub API rate limit reached; the remaining requests were not sent; re-run this job after ${time}` }
}

describe('stopsAtRateLimit を指定したクライアント', () => {
  it.for<{ name: string, headers: Headers, expected: string, fromResponse: boolean }>([
    { name: 'retry-after が 120', headers: { 'retry-after': '120' }, expected: '2026-12-31T00:02:01Z', fromResponse: true },
    { name: 'retry-after が 120 で、x-ratelimit-remaining が 0', headers: { 'retry-after': '120', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': RESET }, expected: '2026-12-31T00:02:01Z', fromResponse: true },
    { name: 'x-ratelimit-remaining が 0', headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': RESET }, expected: '2026-12-31T00:30:00Z', fromResponse: true },
    { name: 'x-ratelimit-remaining が 1', headers: { 'x-ratelimit-remaining': '1', 'x-ratelimit-reset': RESET }, expected: '2026-12-31T00:01:01Z', fromResponse: false },
    { name: 'x-ratelimit-remaining が 0 で、x-ratelimit-reset が無い', headers: { 'x-ratelimit-remaining': '0' }, expected: '2026-12-31T00:01:01Z', fromResponse: false },
    { name: 'retry-after が整数でない', headers: { 'retry-after': 'soon' }, expected: '2026-12-31T00:01:01Z', fromResponse: false },
  ])('$name のレート制限の応答を受信すると、再実行できる時刻は $expected になる', async ({ name, headers, expected, fromResponse }) => {
    await explains(`レート制限の応答を受信すると停止するクライアントのテストです。応答のヘッダーが「${name}」の場合に、秒未満を切り上げた ${expected} を、再実行できる時刻として例外の文に含めることを確認します。時刻が応答の値かどうかの区別も確認します。`)
    await givenStep(`${name} のレート制限の応答を返すサーバがある`, async () => await startReply(get, restError(403, LIMITED, headers)))
    const error = await whenStep('REST の要求を送信する', async () => await failureOf(get, true))
    thenStepSync(`再実行できる時刻が ${expected} の RateLimitStop をスローする`, () => {
      expect(error).toMatchObject({ ...stopAt(expected), isRetryAtFromResponse: fromResponse })
    })
  })

  it.for<{ name: string, send: Send, reply: ResponseSpec }>([
    { name: 'REST の 429', send: get, reply: restError(429, 'slow down') },
    { name: 'REST の 403 で、残りが 0', send: get, reply: restError(403, 'Forbidden', { 'x-ratelimit-remaining': '0' }) },
    { name: 'GraphQL の 403 で、本文に rate limit', send: query, reply: restError(403, LIMITED) },
    { name: 'GraphQL の 200 で、errors の文に rate limit', send: query, reply: graphqlErrors(LIMITED) },
    { name: 'GraphQL の 200 で、errors を含み残りが 0', send: query, reply: graphqlErrors('Something went wrong while executing your query', { 'x-ratelimit-remaining': '0' }) },
  ])('$name の応答を受信すると、再送せずに RateLimitStop をスローする', async ({ name, send, reply }) => {
    await explains(`レート制限の応答を受信すると停止するクライアントのテストです。応答が「${name}」の場合に、同じ要求を再送せず、GitHubAPIError ではない RateLimitStop をスローすることを確認します。`)
    const server = await givenStep(`${name} の応答を返すサーバがある`, async () => await startReply(send, reply))
    const error = await whenStep('要求を送信する', async () => await failureOf(send, true))
    thenStepSync('要求は 1 件だけで、RateLimitStop をスローする', () => {
      expect(error).toBeInstanceOf(RateLimitStop)
      expect(error).not.toBeInstanceOf(GitHubAPIError)
      expect(server.requests()).toHaveLength(1)
    })
  })

  it.for<{ name: string, send: Send, reply: ResponseSpec, expected: Readonly<Record<string, unknown>> }>([
    { name: 'REST の 404 で、本文に rate limit', send: get, reply: restError(404, 'Rate limiting is not enabled.', { 'x-ratelimit-remaining': '0' }), expected: { name: GitHubNotFoundError.name } },
    { name: 'REST の 403 で、残りが 1', send: get, reply: restError(403, 'Forbidden', { 'x-ratelimit-remaining': '1' }), expected: failure(GitHubAPIError, 'access denied') },
    { name: 'GraphQL の 200 で、errors を含み残りが 1', send: query, reply: graphqlErrors('Resource not accessible', { 'x-ratelimit-remaining': '1' }), expected: { name: GitHubAPIError.name } },
  ])('$name の応答を受信すると、RateLimitStop ではない例外をスローする', async ({ name, send, reply, expected }) => {
    await explains(`レート制限の応答を受信すると停止するクライアントのテストです。応答が「${name}」の場合に、レート制限と判定せず、エラーの種類ごとの例外をスローすることを確認します。`)
    await givenStep(`${name} の応答を返すサーバがある`, async () => await startReply(send, reply))
    const error = await whenStep('要求を送信する', async () => await failureOf(send, true))
    thenStepSync('エラーの種類ごとの例外をスローする', () => {
      expect(error).toMatchObject(expected)
    })
  })

  it('残りが 0 でも、成功した応答なら結果を返す', async () => {
    await explains('レート制限の応答を受信すると停止するクライアントのテストです。残りが 0 の成功した応答を受信した場合は、停止せず、結果を返すことを確認します。')
    await givenStep('残りが 0 の成功の応答を返すサーバがある', async () => await startReply(query, { status: 200, body: { data: { user: { id: 'U' } } }, headers: { 'x-ratelimit-remaining': '0' } }))
    const error = await whenStep('GraphQL のクエリを実行する', async () => await failureOf(query, true))
    thenStepSync('例外をスローしない', () => {
      expect(error).toBeUndefined()
    })
  })
})

describe('stopsAtRateLimit を指定しないクライアント', () => {
  it.for<{ name: string, send: Send, reply: ResponseSpec, message: string }>([
    { name: 'REST', send: get, reply: restError(403, LIMITED), message: 'API rate limit reached' },
    { name: 'GraphQL', send: query, reply: graphqlErrors(LIMITED), message: `GraphQL rate limit error: {'message': '${LIMITED}'}` },
  ])('$name のレート制限の応答を受信すると、GitHubRateLimitError をスローする', async ({ name, send, reply, message }) => {
    await explains(`停止の指定が無いクライアントのテストです。${name} のレート制限の応答を受信した場合に、RateLimitStop ではなく GitHubRateLimitError をスローすることを確認します。`)
    await givenStep(`${name} のレート制限の応答を返すサーバがある`, async () => await startReply(send, reply))
    const error = await whenStep('要求を送信する', async () => await failureOf(send))
    thenStepSync('GitHubRateLimitError をスローする', () => {
      expect(error).toMatchObject(failure(GitHubRateLimitError, message))
    })
  })
})
