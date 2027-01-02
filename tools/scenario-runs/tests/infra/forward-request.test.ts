/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリの中 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { forwardRequest } from '../../src/infra/forward-request.js'
import type { ForwardedRequest } from '../../src/infra/forward-request.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-ALL-RELIABILITY')

const VARIABLES = 'https://api.github.com/repos/a/b/actions/variables'
const READ: ForwardedRequest = { method: 'GET', url: 'https://api.github.com/repos/a/b', headers: { authorization: 'Bearer x' }, body: '' }
const CREATE: ForwardedRequest = { method: 'POST', url: VARIABLES, headers: {}, body: JSON.stringify({ name: 'KEY', value: 'v1' }) }

type Outcome = Error | { readonly status: number, readonly body?: unknown }

function noWait(): Promise<void> {
  return Promise.resolve()
}

// outcomes の順に応答する fetch のテストダブル。送信された要求を sent に残す。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- 送信された要求を sent に追加する
function fetchOf(sent: string[], outcomes: readonly Outcome[]): typeof fetch {
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- fetch の型に合わせる
  return async (...[input, init]: Parameters<typeof fetch>) => {
    const outcome = outcomes.at(sent.length)
    sent.push(`${init?.method ?? 'GET'} ${input instanceof Request ? input.url : String(input)}`)
    await noWait()
    if (outcome === undefined) throw new Error('応答が足りません')
    if (outcome instanceof Error) throw outcome
    return new Response(outcome.body === undefined ? undefined : JSON.stringify(outcome.body), { status: outcome.status, headers: { 'x-test': 'kept', 'connection': 'close' } })
  }
}

describe('forwardRequest とレート制限の記録のファイル', () => {
  let directory = ''
  let rateLimitFile = ''

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'forward-request-'))
    rateLimitFile = path.join(directory, 'rate-limited')
  })

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  it.each([
    { case: '403 の 1 次のレート制限', outcome: { status: 403, body: { message: 'API rate limit exceeded for installation ID 1.' } } },
    { case: '403 の 2 次のレート制限', outcome: { status: 403, body: { message: 'You have exceeded a secondary rate limit.' } } },
    { case: '429', outcome: { status: 429 } },
    { case: 'GraphQL の RATE_LIMITED', outcome: { status: 200, body: { errors: [{ type: 'RATE_LIMITED' }] } } },
  ])('$case のエラーが返ると、レート制限を記録し、次の要求を送信しない', async ({ outcome }) => {
    await explains('要求を GitHub に転送する関数のテストです。レート制限エラーの後に、ファイルに記録し、残りの要求を送信しないことを確認します。')
    const sent: string[] = []
    const send = givenStepSync('レート制限エラーを返す GitHub がある', () => fetchOf(sent, [outcome, { status: 200 }]))
    const settled = await whenStep('forwardRequest を 2 回呼び出す', async () => {
      const first = await forwardRequest(READ, { fetch: send, sleep: noWait, rateLimitFile })
      const [second] = await Promise.allSettled([forwardRequest(READ, { fetch: send, sleep: noWait, rateLimitFile })])
      return { first, second }
    })
    thenStepSync('1 回だけ送信し、2 回目は例外を送出する', () => {
      expect(settled.first.status).toBe(outcome.status)
      expect(settled.second.status).toBe('rejected')
      expect(sent).toHaveLength(1)
      expect(existsSync(rateLimitFile)).toBe(true)
    })
  })

  it('権限の不足の 403 が返ると、レート制限を記録しない', async () => {
    await explains('要求を GitHub に転送する関数のテストです。レート制限でない 403 のエラーの後に、次の要求を送信できることを確認します。')
    const sent: string[] = []
    const send = givenStepSync('権限の不足のエラーを返す GitHub がある', () => fetchOf(sent, [{ status: 403, body: { message: 'Resource not accessible by integration' } }]))
    await whenStep('forwardRequest を呼び出す', () => forwardRequest(READ, { fetch: send, sleep: noWait, rateLimitFile }))
    thenStepSync('ファイルを作成しない', () => {
      expect(existsSync(rateLimitFile)).toBe(false)
    })
  })

  it('別のコマンドがレート制限を記録していると、要求を送信しない', async () => {
    await explains('要求を GitHub に転送する関数のテストです。同じ job の別のコマンドが記録したレート制限に従うことを確認します。')
    const sent: string[] = []
    givenStepSync('レート制限の記録のファイルがある', () => {
      writeFileSync(rateLimitFile, '')
    })
    const settled = await whenStep('forwardRequest を呼び出す', async () => Promise.allSettled([forwardRequest(READ, { fetch: fetchOf(sent, [{ status: 200 }]), sleep: noWait, rateLimitFile })]))
    thenStepSync('送信せずに例外を送出する', () => {
      expect(sent).toEqual([])
      expect(settled.map(({ status }) => status)).toEqual(['rejected'])
    })
  })
})

describe('forwardRequest', () => {
  it.each([
    { case: '502', first: { status: 502 } },
    { case: '接続の失敗', first: new TypeError('fetch failed') },
  ])('GitHub への要求に $case が 1 回返ると、再送した応答を返す', async ({ first }) => {
    await explains('要求を GitHub に転送する関数のテストです。一時的なエラーの後に同じ要求を再送し、成功した応答を返すことを確認します。')
    const sent: string[] = []
    const send = givenStepSync('1 回目だけ失敗する GitHub がある', () => fetchOf(sent, [first, { status: 200, body: { id: 1 } }]))
    const answer = await whenStep('forwardRequest を呼び出す', () => forwardRequest(READ, { fetch: send, sleep: noWait }))
    thenStepSync('2 回送信し、転送できるヘッダだけの応答を返す', () => {
      expect(sent).toHaveLength(2)
      expect(answer).toEqual({ status: 200, text: '{"id":1}', headers: { 'content-type': 'text/plain;charset=UTF-8', 'x-test': 'kept' } })
    })
  })

  it('GitHub が 503 を 3 回返すと、最後の応答をそのまま返す', async () => {
    await explains('要求を GitHub に転送する関数のテストです。再送の上限を超えた場合に、GitHub の応答を変更せずに返すことを確認します。')
    const sent: string[] = []
    const send = givenStepSync('いつも 503 を返す GitHub がある', () => fetchOf(sent, [{ status: 503 }, { status: 503 }, { status: 503 }]))
    const answer = await whenStep('forwardRequest を呼び出す', () => forwardRequest(READ, { fetch: send, sleep: noWait }))
    thenStepSync('3 回送信し、503 を返す', () => {
      expect(sent).toHaveLength(3)
      expect(answer.status).toBe(503)
    })
  })

  it('GitHub との接続が 3 回失敗すると、接続の失敗を送出する', async () => {
    await explains('要求を GitHub に転送する関数のテストです。再送の上限まで応答を取得できない場合に、接続の失敗を送出することを確認します。')
    const sent: string[] = []
    const failure = new TypeError('fetch failed')
    const send = givenStepSync('接続できない GitHub がある', () => fetchOf(sent, [failure, failure, failure]))
    const settled = await whenStep('forwardRequest を呼び出す', async () => Promise.allSettled([forwardRequest(READ, { fetch: send, sleep: noWait })]))
    thenStepSync('3 回送信し、接続の失敗を送出する', () => {
      expect(sent).toHaveLength(3)
      expect(settled).toEqual([{ status: 'rejected', reason: failure }])
    })
  })

  it('404 が返ると、再送せずに 404 を返す', async () => {
    await explains('要求を GitHub に転送する関数のテストです。一時的でないエラーの応答を、再送せずに返すことを確認します。')
    const sent: string[] = []
    const send = givenStepSync('404 を返す GitHub がある', () => fetchOf(sent, [{ status: 404 }]))
    const answer = await whenStep('forwardRequest を呼び出す', () => forwardRequest(READ, { fetch: send, sleep: noWait }))
    thenStepSync('1 回だけ送信し、404 を返す', () => {
      expect(sent).toHaveLength(1)
      expect(answer.status).toBe(404)
    })
  })

  it.each([
    { case: '要求と同じ値', value: 'v1', expected: 201 },
    { case: '要求と異なる値', value: 'v0', expected: 409 },
  ])('variable の作成の再送に 409 が返り、登録済みの値が $case のとき、$expected を返す', async ({ value, expected }) => {
    await explains('要求を GitHub に転送する関数のテストです。作成の完了の後に 502 が返った場合に、登録済みの値を読み、作成できたかを判定することを確認します。')
    const sent: string[] = []
    const send = givenStepSync('作成の完了の後に 502 を返す GitHub がある', () => fetchOf(sent, [{ status: 502 }, { status: 409 }, { status: 200, body: { name: 'KEY', value } }]))
    const answer = await whenStep('forwardRequest を呼び出す', () => forwardRequest(CREATE, { fetch: send, sleep: noWait }))
    thenStepSync('variable の値を読み、判定した状態を返す', () => {
      expect(sent).toEqual([`POST ${VARIABLES}`, `POST ${VARIABLES}`, `GET ${VARIABLES}/KEY`])
      expect(answer.status).toBe(expected)
    })
  })

  it('名前に URL の区切りの文字を含む variable の作成の再送に 409 が返ると、名前をエンコードした URL から登録済みの値を読む', async () => {
    await explains('要求を GitHub に転送する関数のテストです。受信した名前に URL の区切りの文字が含まれていても、variable の URL 以外に要求を送信しないことを確認します。')
    const sent: string[] = []
    const send = givenStepSync('作成の完了の後に 502 を返す GitHub がある', () => fetchOf(sent, [{ status: 502 }, { status: 409 }, { status: 404 }]))
    await whenStep('forwardRequest を呼び出す', () => forwardRequest({ ...CREATE, body: JSON.stringify({ name: '../secrets?a=b', value: 'v1' }) }, { fetch: send, sleep: noWait }))
    thenStepSync('区切りの文字をエンコードした URL に送信する', () => {
      expect(sent.at(-1)).toBe(`GET ${VARIABLES}/..%2Fsecrets%3Fa%3Db`)
    })
  })

  it('variable の作成の最初の要求に 409 が返ると、値を読まずに 409 を返す', async () => {
    await explains('要求を GitHub に転送する関数のテストです。前から登録されている variable を、作成できたと判定しないことを確認します。')
    const sent: string[] = []
    const send = givenStepSync('409 を返す GitHub がある', () => fetchOf(sent, [{ status: 409 }]))
    const answer = await whenStep('forwardRequest を呼び出す', () => forwardRequest(CREATE, { fetch: send, sleep: noWait }))
    thenStepSync('1 回だけ送信し、409 を返す', () => {
      expect(sent).toHaveLength(1)
      expect(answer.status).toBe(409)
    })
  })
})
