/**
@module-tag component-integration
*/
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- node:http の型は readonly にできない */
// GitHubClientBase の再送のテスト。再送の前の待機は、待たずに時間だけを記録するテストダブルにする。
import { createServer } from 'node:http'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { setEnvironment } from '../../../../tests/_helpers/environment.js'
import { clock, completeNextDelayEarly, delay, useFakeDelay, waits } from '../../../../tests/_helpers/fake-delay.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import type { FakeGithub, ResponseSpec } from '../../../../tests/_helpers/fake-github/server.js'
import { ignoredDiagnostics } from '../../../../tests/_helpers/recording-diagnostics.js'
import { givenStep, givenStepSync, replayAsync, settledOf, thenStep, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import { CancelledError } from '../../../domain/errors.js'
import { JSON_NULL } from '../../../domain/json-null.js'
import type { JsonObject } from '../../../domain/json.js'
import { GitHubClientBase } from '../client.js'
import type { GitHubClientOptions } from '../client.js'
import { QUERY_GET_PROJECT_ID_USER } from '../queries.js'
import { startServer, useFakeGithub } from './fake-client.js'

testFeature('PW-MCP-COMMON')

vi.mock('node:timers/promises', async () => await import('../../../../tests/_helpers/fake-delay.js'))

useFakeGithub()
useFakeDelay()

const FOUND: ResponseSpec = { status: 200, body: { data: { user: { id: 'U' } } } }
const SOMETHING_WENT_WRONG: ResponseSpec = { status: 200, body: { data: JSON_NULL, errors: [{ message: 'Something went wrong while executing your query. Please include `0000:0000` when reporting this issue.' }] } }

function graphqlError(type: string, message: string): ResponseSpec {
  return { status: 200, body: { data: JSON_NULL, errors: [{ type, message }] } }
}

function createClient(options: Readonly<Pick<GitHubClientOptions, 'retriesTimeouts' | 'timeoutMilliseconds'>> = {}): GitHubClientBase {
  return new GitHubClientBase({ diagnostics: ignoredDiagnostics, token: 't', ...options })
}

async function runQuery(client: GitHubClientBase): Promise<JsonObject> {
  return await client.executeGraphql(QUERY_GET_PROJECT_ID_USER, { owner: 'x', projectNumber: 1 })
}

// 応答を順に返す GraphQL のサーバ
async function startGraphql(...responses: readonly ResponseSpec[]): Promise<FakeGithub> {
  return await startServer(responses.map(respond => ({ match: { operation: 'GetProjectIdUser' }, respond, times: 1 })))
}

describe('一時的なエラーの再送', () => {
  it.for<{ name: string, failure: ResponseSpec }>([
    { name: '状態コード 500', failure: { status: 500, body: { message: 'boom' } } },
    { name: '状態コード 502 の HTML', failure: { status: 502, text: '<html></html>' } },
    { name: 'GraphQL の「Something went wrong」のエラー', failure: SOMETHING_WENT_WRONG },
    { name: '接続の切断', failure: { status: 0, disconnect: true } },
  ])('$name が 1 回発生すると、1 秒待って再送し、成功した結果を返す', async ({ name, failure }) => {
    await explains(`クライアントのテストです。${name} が 1 回だけ発生する場合に、1 秒待って同じ要求を再送し、成功した結果を返すことを確認します。`)
    const server = await givenStep(`1 回目の要求だけ、${name} で失敗するサーバがある`, async () => await startGraphql(failure, FOUND))
    const result = await whenStep('GraphQL のクエリを実行する', async () => await runQuery(createClient()))
    thenStepSync('1 秒待って同じ要求を再送し、成功した結果を返す', () => {
      expect(result).toEqual({ user: { id: 'U' } })
      const [first, second, ...rest] = server.requests()
      expect(second).toEqual(first)
      expect(rest).toEqual([])
      expect(waits()).toEqual([1000])
    })
  })

  it('再送の前の待機のタイマーが 1 ミリ秒早く完了すると、1 秒が経過するまでもう一度待ち、再送する', async () => {
    await explains('クライアントのテストです。Node.js の `setTimeout` は、指定した時間より早く完了することがあります。待機のタイマーが 1 ミリ秒早く完了しても、失敗した要求の完了から 1 秒が経過した後に再送することを確認します。')
    await givenStep('1 回目の要求だけ失敗するサーバがあり、次のタイマーが 1 ミリ秒早く完了する', async () => {
      await startGraphql(SOMETHING_WENT_WRONG, FOUND)
      completeNextDelayEarly(1)
    })
    const result = await whenStep('GraphQL のクエリを実行する', async () => await runQuery(createClient()))
    thenStepSync('不足した 1 ミリ秒をもう一度待ち、1 秒が経過した後の再送の結果を返す', () => {
      expect(result).toEqual({ user: { id: 'U' } })
      expect(waits()).toEqual([1000, 1])
      expect(clock.now).toBe(1000)
    })
  })

  it('一時的なエラーが続くと、1 秒・4 秒・9 秒待って 3 回再送し、最後のエラーを発生させる', async () => {
    await explains('クライアントのテストです。すべての要求が失敗する場合に、間隔を空けて 3 回再送し、4 回目のエラーの内容で例外が発生することを確認します。')
    const server = await givenStep('4 回とも失敗し、4 回目だけ異なるエラーを返すサーバがある', async () => await startGraphql(SOMETHING_WENT_WRONG, SOMETHING_WENT_WRONG, SOMETHING_WENT_WRONG, { status: 200, body: { errors: [{ message: 'Something went wrong while executing your query (last)' }] } }))
    const outcome = await whenStep('GraphQL のクエリを実行する', async () => await settledOf(async () => await runQuery(createClient())))
    await thenStep('3 回再送し、4 回目のエラーの内容の例外を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow('Something went wrong while executing your query (last)')
      expect(server.requests()).toHaveLength(4)
      expect(waits()).toEqual([1000, 4000, 9000])
    })
  })

  it.for<{ name: string, failure: ResponseSpec }>([
    ...[400, 401, 403, 404, 410, 422, 451].map(status => ({ name: `状態コード ${String(status)}`, failure: { status, body: { message: 'no' } } })),
    { name: '状態コード 429', failure: { status: 429, body: { message: 'slow down' } } },
    { name: '本文に rate limit のある状態コード 503', failure: { status: 503, body: { message: 'You have exceeded a secondary rate limit' } } },
    { name: 'GraphQL の RATE_LIMITED のエラー', failure: graphqlError('RATE_LIMITED', 'API rate limit exceeded') },
    { name: 'GraphQL の FORBIDDEN のエラー', failure: graphqlError('FORBIDDEN', 'Resource not accessible by integration') },
  ])('$name は、再送せずにエラーを発生させる', async ({ name, failure }) => {
    await explains(`クライアントのテストです。${name} は再送しても成功しないかレート制限のため、1 回の要求で例外が発生することを確認します。`)
    const server = await givenStep(`${name} を返すサーバがある`, async () => await startGraphql(failure))
    const outcome = await whenStep('GraphQL のクエリを実行する', async () => await settledOf(async () => await runQuery(createClient())))
    await thenStep('再送せずに例外を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow()
      expect(server.requests()).toHaveLength(1)
      expect(waits()).toEqual([])
    })
  })

  it('REST の要求が状態コード 502 で失敗すると、再送し、成功した結果を返す', async () => {
    await explains('クライアントの REST の要求のテストです。状態コード 502 が 1 回だけ返る場合に、同じ要求を再送し、成功した結果を返すことを確認します。')
    const server = await givenStep('1 回目の要求にだけ、502 を返すサーバがある', async () => await startServer([502, 200].map(status => ({ match: { method: 'GET', path: '/user' }, respond: { status, body: { login: 'me' } }, times: 1 }))))
    const result = await whenStep('REST の要求を送信する', async () => await createClient().restJson('GET', '/user'))
    thenStepSync('再送し、成功した結果を返す', () => {
      expect(result).toEqual({ login: 'me' })
      expect(server.requests()).toHaveLength(2)
    })
  })
})

describe('再送の中止', () => {
  it('permanentStatuses に指定した状態コードが返ると、再送せずに応答を返す', async () => {
    await explains('クライアントの REST の要求のテストです。`permanentStatuses` に指定した 409 が返る場合に、一時的なエラーとして再送せず、応答を返すことを確認します。')
    const server = await givenStep('要求に 409 を返すサーバがある', async () => await startServer([{ match: { method: 'POST', path: '/variables' }, respond: { status: 409, body: {} }, times: 1 }]))
    const response = await whenStep('409 を指定して REST の要求を送信する', async () => await createClient().restRequest('POST', '/variables', { permanentStatuses: [409] }))
    thenStepSync('再送せずに 409 の応答を返す', () => {
      expect(response.statusCode).toBe(409)
      expect(server.requests()).toHaveLength(1)
    })
  })

  it('再送の期限を過ぎる再送はせずに、最後のエラーを発生させる', async () => {
    await explains('クライアントの `limitRetriesUntil` のテストです。次の再送の時刻が期限を過ぎる場合は、待たずに最後のエラーを発生させることを確認します。')
    const server = await givenStep('要求に 502 を返し続けるサーバがある', async () => await startGraphql({ status: 502, text: '' }, { status: 502, text: 'last' }))
    const outcome = await whenStep('再送の期限を 4.5 秒後にして、GraphQL のクエリを実行する', async () => {
      const client = createClient()
      client.limitRetriesUntil(4500)
      return await settledOf(async () => await runQuery(client))
    })
    await thenStep('1 秒後の再送だけを行い、5 秒後になる再送はせずにエラーを発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow('502')
      expect(server.requests()).toHaveLength(2)
      expect(waits()).toEqual([1000])
    })
  })

  it('再送の前の待機の間に取り消されると、再送せずに CancelledError を発生させる', async () => {
    await explains('クライアントのテストです。再送の前の待機中に `signal` が取り消された場合、待機を終了し、再送せずに `CancelledError` を発生させることを確認します。')
    const controller = givenStepSync('取り消しの合図がある', () => new AbortController())
    const server = await givenStep('1 回目の要求に 502 を返すサーバがあり、待機の間に取り消される', async () => {
      delay.mockImplementationOnce(async (_milliseconds, _value, options) => {
        await Promise.resolve()
        controller.abort('stopped by test')
        options?.signal?.throwIfAborted()
      })
      return await startGraphql({ status: 502, text: '' })
    })
    const outcome = await whenStep('GraphQL のクエリを実行する', async () => await settledOf(async () => await runQuery(new GitHubClientBase({ diagnostics: ignoredDiagnostics, token: 't', signal: controller.signal }))))
    await thenStep('再送せずに CancelledError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow(new CancelledError('stopped by test'))
      expect(server.requests()).toHaveLength(1)
    })
  })
})

describe('時間切れの再送', () => {
  const closers: (() => void)[] = []
  afterEach(() => {
    for (const close of closers.splice(0)) close()
  })

  // 1 回目の要求だけ、応答を返さないサーバ。受信した要求の URL を返す
  async function startUnresponsive(): Promise<readonly (string | undefined)[]> {
    const urls: (string | undefined)[] = []
    const server = createServer((request, response) => {
      urls.push(request.url)
      if (urls.length > 1) response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(FOUND.body))
    })
    closers.push(() => {
      server.close()
      server.closeAllConnections()
    })
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve)
    })
    const address = server.address()
    const port = typeof address === 'object' ? address?.port : undefined
    setEnvironment({ PECOT_GITHUB_API_URL: `http://127.0.0.1:${String(port)}` })
    return urls
  }

  it('時間切れの再送を有効にすると、時間切れまでの時間を計り直して再送する', async () => {
    await explains('クライアントのテストです。時間切れの再送を有効にし、1 回目の要求が時間切れになる場合、2 回目の要求は時間を計り直して送信し、成功した結果を返すことを確認します。')
    const received = await givenStep('1 回目の要求だけ、応答を返さないサーバがある', startUnresponsive)
    const result = await whenStep('時間切れの再送を有効にしたクライアントで GraphQL のクエリを実行する', async () => await runQuery(createClient({ timeoutMilliseconds: 500, retriesTimeouts: true })))
    thenStepSync('2 回目の要求の結果を返す', () => {
      expect(result).toEqual({ user: { id: 'U' } })
      expect(received).toHaveLength(2)
    })
  })

  it('既定では、時間切れになった要求を再送せずに失敗する', async () => {
    await explains('クライアントのテストです。1 回目の要求が時間切れになる場合、既定のクライアントは、再送せずに時間切れの例外を発生させることを確認します。')
    const received = await givenStep('1 回目の要求だけ、応答を返さないサーバがある', startUnresponsive)
    const outcome = await whenStep('既定のクライアントで GraphQL のクエリを実行する', async () => await settledOf(async () => await runQuery(createClient({ timeoutMilliseconds: 500 }))))
    await thenStep('1 回だけ送信し、時間切れの例外を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow('timed out')
      expect(received).toHaveLength(1)
      expect(waits()).toEqual([])
    })
  })
})
