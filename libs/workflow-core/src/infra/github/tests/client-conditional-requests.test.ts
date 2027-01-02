/**
@module-tag component-integration
*/
// 繰り返し同じ情報を読み取るクライアントの、条件付きリクエストのテスト。
import { describe, expect, it, vi } from 'vitest'

import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { useFakeDelay } from '../../../../tests/_helpers/fake-delay.js'
import { ignoredDiagnostics } from '../../../../tests/_helpers/recording-diagnostics.js'
import { givenStep, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import type { FakeGithub } from '../../../../tests/_helpers/fake-github/server.js'
import type { JsonValue } from '../../../domain/python-format.js'
import { GitHubClientBase } from '../client.js'
import { restResponse, startServer, useFakeGithub } from './fake-client.js'

testFeature('PW-MCP-COMMON')

vi.mock('node:timers/promises', async () => await import('../../../../tests/_helpers/fake-delay.js'))

useFakeGithub()
useFakeDelay()

const RUN = '/repos/acme/demo/actions/runs/5'

async function startRun(...statuses: readonly string[]): Promise<FakeGithub> {
  return await startServer(statuses.map(status => restResponse('GET', RUN, { status: 200, body: { status } })))
}

async function readTwice(isConditional: boolean, versions: readonly [string?, string?] = []): Promise<JsonValue[]> {
  const client = new GitHubClientBase({ diagnostics: ignoredDiagnostics, token: 't', usesConditionalRequests: isConditional })
  const first = await client.restJson('GET', RUN, { apiVersion: versions[0] })
  return [first, await client.restJson('GET', RUN, { apiVersion: versions[1] })]
}

describe('条件付きリクエスト', () => {
  it('変わっていない情報をもう一度読み取ると、304 を受信し、前の応答の内容を返す', async () => {
    await explains('条件付きリクエストを使用するクライアントのテストです。2 回目の読み取りまでに情報が変わらない場合に、前の応答の `etag` を送信し、304 に対して前の応答の内容を返すことを確認します。')
    const server = await givenStep('同じ実行の状態を返し続けるサーバを起動する', async () => await startRun('in_progress', 'in_progress'))
    const bodies = await whenStep('同じ実行を 2 回読み取る', async () => await readTwice(true))
    thenStepSync('2 回目に 304 を受信し、1 回目と同じ内容を返す', () => {
      expect(server.statuses()).toEqual([200, 304])
      expect(bodies).toEqual([{ status: 'in_progress' }, { status: 'in_progress' }])
    })
  })

  it('変わった情報をもう一度読み取ると、新しい内容を返す', async () => {
    await explains('条件付きリクエストを使用するクライアントのテストです。2 回目の読み取りまでに情報が変わった場合に、新しい応答の内容を返すことを確認します。')
    const server = await givenStep('2 回目の読み取りから、完了した実行を返すサーバを起動する', async () => await startRun('in_progress', 'completed'))
    const bodies = await whenStep('同じ実行を 2 回読み取る', async () => await readTwice(true))
    thenStepSync('2 回とも 200 を受信し、新しい内容を返す', () => {
      expect(server.statuses()).toEqual([200, 200])
      expect(bodies).toEqual([{ status: 'in_progress' }, { status: 'completed' }])
    })
  })

  it('満杯だった最後のページの次にページが増えると、次のページの Link を含む応答を返す', async () => {
    await explains('条件付きリクエストを使用するクライアントのテストです。GitHub の 304 は `Link` を含まないので、満杯の最後のページでは `etag` を送信せず、増えたページを読み取れることを確認します。')
    const server = await givenStep('1 回目の読み取りの後に、次のページを追加するサーバを起動する', async () => await startServer([
      restResponse('GET', RUN, { status: 200, body: [1, 2] }),
      restResponse('GET', RUN, { status: 200, body: [1, 2], headers: { link: '<https://api.github.com/next>; rel="next"' } }),
    ]))
    const response = await whenStep('1 ページが 2 件の一覧を 2 回読み取る', async () => {
      const client = new GitHubClientBase({ diagnostics: ignoredDiagnostics, token: 't', usesConditionalRequests: true })
      await client.restRequest('GET', RUN, { params: { per_page: 2 } })
      return await client.restRequest('GET', RUN, { params: { per_page: 2 } })
    })
    thenStepSync('2 回とも 200 を受信し、次のページの URL を返す', () => {
      expect(server.statuses()).toEqual([200, 200])
      expect(response.links.get('next')?.url).toBe('https://api.github.com/next')
    })
  })

  it('API の版が異なる要求には、ほかの版の etag を送信しない', async () => {
    await explains('条件付きリクエストを使用するクライアントのテストです。同じ URL でも API の版が異なる場合は、前の応答を使用しないことを確認します。')
    const server = await givenStep('同じ実行の状態を返し続けるサーバを起動する', async () => await startRun('in_progress', 'in_progress'))
    await whenStep('同じ実行を、異なる API の版で 1 回ずつ読み取る', async () => await readTwice(true, ['2022-11-28', '2026-03-10']))
    thenStepSync('2 回とも 200 を受信する', () => {
      expect(server.statuses()).toEqual([200, 200])
    })
  })

  it('条件付きリクエストを指定しないクライアントは、etag を送信しない', async () => {
    await explains('条件付きリクエストを指定しないクライアントのテストです。同じ情報を 2 回読み取っても、`etag` を送信せず、2 回とも 200 を受信することを確認します。')
    const server = await givenStep('同じ実行の状態を返し続けるサーバを起動する', async () => await startRun('in_progress', 'in_progress'))
    await whenStep('同じ実行を 2 回読み取る', async () => await readTwice(false))
    thenStepSync('2 回とも 200 を受信する', () => {
      expect(server.statuses()).toEqual([200, 200])
    })
  })
})
