/**
@module-tag component-integration
*/
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- GitHubClientBase は内部の状態を持つ */
// GitHubClientBase の変更の要求の間隔のテスト。待機は、待たずに時計を進めるテストダブルにする。
import { describe, expect, it, vi } from 'vitest'

import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { clock, completeNextDelayEarly, useFakeDelay, waits } from '../../../../tests/_helpers/fake-delay.js'
import type { ResponseSpec } from '../../../../tests/_helpers/fake-github/server.js'
import { ignoredDiagnostics } from '../../../../tests/_helpers/recording-diagnostics.js'
import { givenStep, settledOf, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import { GitHubClientBase } from '../client.js'
import { MutationInterval } from '../mutation-interval.js'
import { MUTATION_DELETE_PROJECT_ITEM, QUERY_GET_PROJECT_ID_USER } from '../queries.js'
import { startServer, useFakeGithub } from './fake-client.js'

testFeature('PW-MCP-COMMON')

vi.mock('node:timers/promises', async () => await import('../../../../tests/_helpers/fake-delay.js'))

useFakeGithub()
useFakeDelay()

type Send = (client: GitHubClientBase) => Promise<unknown>

const DELETED: ResponseSpec = { status: 200, body: { data: { deleteProjectV2Item: { deletedItemId: 'PVTI_1' } } } }
const mutate: Send = async client => await client.executeGraphql(MUTATION_DELETE_PROJECT_ITEM, { projectId: 'PVT_1', itemId: 'PVTI_1' })
const query: Send = async client => await client.executeGraphql(QUERY_GET_PROJECT_ID_USER, { owner: 'x', projectNumber: 1 })
const patch: Send = async client => await client.restJson('PATCH', '/repos/acme/demo/issues/1', { json: { state: 'closed' } })
const get: Send = async client => await client.restJson('GET', '/user')

function createClient(options: Readonly<{ mutationInterval?: MutationInterval }>): GitHubClientBase {
  return new GitHubClientBase({ diagnostics: ignoredDiagnostics, token: 't', ...options })
}

// 送信する要求に、deletions の順の応答か、決まった応答を返すサーバ
async function startMutations(deletions: readonly ResponseSpec[], others: readonly Send[] = []): Promise<void> {
  const rules = new Map([
    [query, { match: { operation: 'GetProjectIdUser' }, respond: { status: 200, body: { data: { user: { id: 'U' } } } } }],
    [patch, { match: { method: 'PATCH' }, respond: { status: 200, body: {} } }],
    [get, { match: { method: 'GET' }, respond: { status: 200, body: {} } }],
  ])
  await startServer([
    ...deletions.map(respond => ({ match: { operation: 'DeleteProjectItem' }, respond, times: 1 })),
    ...[...rules].filter(([send]) => others.includes(send)).map(([, rule]) => ({ ...rule, times: 1 })),
  ])
}

describe('変更の要求の間隔', () => {
  it.for<{ name: string, elapsed: number, expected: readonly number[] }>([
    { name: '応答の直後', elapsed: 0, expected: [1000] },
    { name: '応答の 300.4 ミリ秒後', elapsed: 300.4, expected: [700] },
    { name: '応答の 1 秒後', elapsed: 1000, expected: [] },
  ])('前の変更の要求への$name に次の変更の要求を送信すると、1 秒の残りの時間だけ待つ', async ({ name, elapsed, expected }) => {
    await explains(`続けて要求を送信するクライアントのテストです。前の変更の要求への${name}に次の変更の要求を送信する場合に、応答から 1 秒が経過するまでの残りの時間だけ待つことを確認します。`)
    await givenStep('変更の要求を 2 件受けるサーバがある', async () => {
      await startMutations([DELETED, DELETED])
    })
    await whenStep('時間を空けて、変更の要求を 2 件送信する', async () => {
      const client = createClient({})
      await mutate(client)
      clock.now += elapsed
      await mutate(client)
    })
    thenStepSync('1 秒の残りの時間だけ待つ', () => {
      expect(waits()).toEqual(expected)
    })
  })

  it('待機のタイマーが 1 ミリ秒早く完了すると、1 秒が経過するまでもう一度待ち、次の変更の要求を送信する', async () => {
    await explains('続けて要求を送信するクライアントのテストです。Node.js の `setTimeout` は、指定した時間より早く完了することがあります。待機のタイマーが 1 ミリ秒早く完了しても、前の変更の要求の完了から 1 秒が経過した後に、次の変更の要求を送信することを確認します。')
    await givenStep('変更の要求を 2 件受けるサーバがあり、次のタイマーが 1 ミリ秒早く完了する', async () => {
      await startMutations([DELETED, DELETED])
      completeNextDelayEarly(1)
    })
    await whenStep('変更の要求を 2 件続けて送信する', async () => {
      const client = createClient({})
      await mutate(client)
      await mutate(client)
    })
    thenStepSync('不足した 1 ミリ秒をもう一度待ち、1 秒が経過する', () => {
      expect(waits()).toEqual([1000, 1])
      expect(clock.now).toBe(1000)
    })
  })

  it('GraphQL の変更の要求の後に、REST の GET 以外の要求を送信すると、1 秒待つ', async () => {
    await explains('続けて要求を送信するクライアントのテストです。REST の `PATCH` の要求も変更の要求として扱い、GraphQL の `mutation` の要求との間隔を空けることを確認します。')
    await givenStep('GraphQL と REST の変更の要求を受けるサーバがある', async () => {
      await startMutations([DELETED], [patch])
    })
    await whenStep('GraphQL の変更の要求の後に、REST の変更の要求を送信する', async () => {
      const client = createClient({})
      await mutate(client)
      await patch(client)
    })
    thenStepSync('1 秒待つ', () => {
      expect(waits()).toEqual([1000])
    })
  })

  it('同じ間隔を指定した別のクライアントから、続けて変更の要求を送信すると、1 秒待つ', async () => {
    await explains('1 つの間隔を 2 つのクライアントに指定したテストです。トークンの異なるクライアントが送信した変更の要求も数え、次の変更の要求まで 1 秒待つことを確認します。')
    await givenStep('変更の要求を 2 件受けるサーバがある', async () => {
      await startMutations([DELETED, DELETED])
    })
    await whenStep('2 つのクライアントから、変更の要求を 1 件ずつ続けて送信する', async () => {
      const mutationInterval = new MutationInterval()
      await mutate(createClient({ mutationInterval }))
      await mutate(createClient({ mutationInterval }))
    })
    thenStepSync('1 秒待つ', () => {
      expect(waits()).toEqual([1000])
    })
  })

  it('変更の要求の後に読み取りの要求を送信しても、待たない', async () => {
    await explains('続けて要求を送信するクライアントのテストです。GraphQL の `query` と REST の `GET` は変更の要求ではないため、変更の要求の直後でも待たないことを確認します。')
    await givenStep('変更の要求を 1 件と、読み取りの要求を 2 件受けるサーバがある', async () => {
      await startMutations([DELETED], [query, get])
    })
    await whenStep('変更の要求の後に、読み取りの要求を 2 件送信する', async () => {
      const client = createClient({})
      await mutate(client)
      await query(client)
      await get(client)
    })
    thenStepSync('待たない', () => {
      expect(waits()).toEqual([])
    })
  })

  it('変更の要求が失敗しても、次の変更の要求まで 1 秒待つ', async () => {
    await explains('続けて要求を送信するクライアントのテストです。GitHub がエラーを返した変更の要求も数え、次の変更の要求まで 1 秒待つことを確認します。')
    await givenStep('1 件目の変更の要求にだけエラーを返すサーバがある', async () => {
      await startMutations([{ status: 200, body: { errors: [{ type: 'FORBIDDEN', message: 'no' }] } }, DELETED])
    })
    const first = await whenStep('変更の要求を 2 件送信する', async () => {
      const client = createClient({})
      const outcome = await settledOf(async () => await mutate(client))
      await mutate(client)
      return outcome
    })
    thenStepSync('1 件目は失敗し、2 件目の前に 1 秒待つ', () => {
      expect(first).toMatchObject({ threw: true })
      expect(waits()).toEqual([1000])
    })
  })

  it('一時的なエラーの再送の間隔は変わらず、再送の完了から次の変更の要求まで 1 秒待つ', async () => {
    await explains('再送するクライアントのテストです。再送の前の待機は 1 秒のままで、間隔の待機を加えないことと、次の変更の要求は再送の完了から 1 秒待つことを確認します。')
    await givenStep('1 回目の変更の要求にだけ 502 を返すサーバがある', async () => {
      await startMutations([{ status: 502, text: '' }, DELETED, DELETED])
    })
    await whenStep('変更の要求を 2 件送信する', async () => {
      const client = createClient({})
      await mutate(client)
      await mutate(client)
    })
    thenStepSync('再送の前と、次の変更の要求の前に、1 秒ずつ待つ', () => {
      expect(waits()).toEqual([1000, 1000])
    })
  })

  it('間隔を指定しないクライアントも、次の変更の要求まで 1 秒待つ', async () => {
    await explains('間隔を指定しないクライアントのテストです。クライアントごとの間隔を使用し、続けて送信する変更の要求の間に 1 秒待つことを確認します。')
    await givenStep('変更の要求を 2 件受けるサーバがある', async () => {
      await startMutations([DELETED, DELETED])
    })
    await whenStep('変更の要求を 2 件続けて送信する', async () => {
      const client = createClient({})
      await mutate(client)
      await mutate(client)
    })
    thenStepSync('1 秒待つ', () => {
      expect(waits()).toEqual([1000])
    })
  })

  it('変更の要求を同時に 3 件送信すると、1 件ずつ 1 秒の間隔を空けて送信する', async () => {
    await explains('変更の要求を同時に送信するクライアントのテストです。前の要求の完了を待ってから次の要求を送信し、要求の間に 1 秒ずつ待つことを確認します。')
    await givenStep('変更の要求を 3 件受けるサーバがある', async () => {
      await startMutations([DELETED, DELETED, DELETED])
    })
    await whenStep('変更の要求を同時に 3 件送信する', async () => {
      const client = createClient({})
      await Promise.all([mutate(client), mutate(client), mutate(client)])
    })
    thenStepSync('1 秒ずつ 2 回待つ', () => {
      expect(waits()).toEqual([1000, 1000])
    })
  })
})
