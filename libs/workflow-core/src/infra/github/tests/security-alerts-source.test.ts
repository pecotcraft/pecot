/**
@module-tag component-integration
*/
// createScanAlertSource のテスト。GitHub はサーバのテストダブル（tests/fake-github）にする。
// 対応する Python のテストは cli/tests/core/test_security_alerts.py の list_open_alerts と preflight の判定。
import { describe, expect, it, vi } from 'vitest'

import { fetchCodeScanningStatus, fetchSecretScanningStatus } from '../../../domain/security-alerts.js'
import { createScanAlertSource } from '../security-alerts-source.js'
import { rejection, restRequests, restResponse, startClient, useFakeGithub } from './fake-client.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { useFakeDelay } from '../../../../tests/_helpers/fake-delay.js'
import { givenStep, givenStepSync, replayAsync, settledOf, thenStep, whenStep } from '../../../../tests/_helpers/step.js'

testFeature('PA-ACTION-TRACKER_SYNC')

vi.mock('node:timers/promises', async () => await import('../../../../tests/_helpers/fake-delay.js'))

useFakeGithub()
useFakeDelay()

const CODE = '/repos/owner/repo/code-scanning/alerts'
const SECRET = '/repos/owner/repo/secret-scanning/alerts'
const REPOSITORY = '/repos/owner/repo'

describe('code scanning', () => {
  it('code scanning の alert を取得できた場合は、応答の alert をそのまま返す', async () => {
    await explains('code scanning の alert 一覧を取得する `listOpenAlerts` のテストです。GitHub が 200 を返した場合に、応答の内容を変更せず `ok` として返すことを確認します。')
    const { client } = await givenStep('alert を返す GitHub のテストダブルとクライアントがある', async () => await startClient([restResponse('GET', CODE, { status: 200, body: [{ number: 3 }, { number: 'x' }, {}, 5] })]))
    const outcome = await whenStep('code scanning の alert を取得する', async () => await createScanAlertSource(client).listOpenAlerts('code-scanning', 'owner', 'repo'))
    await thenStep('ok として、応答の alert をそのまま返す', () => {
      expect(outcome).toEqual({ kind: 'ok', alerts: [{ number: 3 }, { number: 'x' }, {}, 5] })
    })
  })

  it.each([
    ['Code Security must be enabled for this repository to use code scanning.'],
    ['Advanced Security must be enabled for this repository to use code scanning.'],
    ['Code scanning is not enabled for this repository'],
  ])('403 で本文が %j の場合は、code scanning が無効であると判定する', async (message) => {
    await explains(`code scanning が無効なリポジトリのテストです。ステータスが 403 で、本文のメッセージが \`${message}\` の場合に、\`disabled\` を返すことを確認します。`)
    const { client } = await givenStep('403 を返す GitHub のテストダブルとクライアントがある', async () => await startClient([restResponse('GET', CODE, { status: 403, text: JSON.stringify({ message }) })]))
    const outcome = await whenStep('code scanning の alert を取得する', async () => await createScanAlertSource(client).listOpenAlerts('code-scanning', 'owner', 'repo'))
    await thenStep('disabled を返す', () => {
      expect(outcome).toEqual({ kind: 'disabled' })
    })
  })

  it('403 で本文が無効を示さない場合（権限不足など）は、失敗として返す', async () => {
    await explains('code scanning の `listOpenAlerts` のテストです。ステータスが 403 で、本文が `Resource not accessible by integration` のように無効を示さない場合に、`failure` とエラーメッセージを返すことを確認します。')
    const { client } = await givenStep('権限不足の 403 を返す GitHub のテストダブルとクライアントがある', async () => await startClient([restResponse('GET', CODE, { status: 403, text: '{"message":"Resource not accessible by integration"}' })]))
    const outcome = await whenStep('code scanning の alert を取得する', async () => await createScanAlertSource(client).listOpenAlerts('code-scanning', 'owner', 'repo'))
    await thenStep('failure とエラーメッセージを返す', () => {
      expect(outcome).toEqual({
        kind: 'failure',
        message: 'access denied Resource not accessible by integration',
      })
    })
  })

  it('レート制限による 403 は、本文に not enabled を含んでいても、結果へ変換せず、RateLimitStop が発生する', async () => {
    await explains('code scanning の `listOpenAlerts` のテストです。レート制限による 403 の本文に `not enabled` が含まれる場合でも、`disabled` などの結果に変換せず、`RateLimitStop` が発生することを確認します。')
    const { client } = await givenStep('レート制限の 403 を返す GitHub のテストダブルとクライアントがある', async () => await startClient([restResponse('GET', CODE, { status: 403, text: 'API rate limit exceeded: not enabled' })]))
    const outcome = await whenStep('code scanning の alert を取得する', async () => await rejection(createScanAlertSource(client).listOpenAlerts('code-scanning', 'owner', 'repo')))
    await thenStep('RateLimitStop を発生させる', () => {
      expect(outcome).toMatchObject({ name: 'RateLimitStop' })
    })
  })

  it('404 で本文が No analysis found の場合は、解析の結果が無いと判定する', async () => {
    await explains('code scanning の `listOpenAlerts` のテストです。解析がまだ存在しないリポジトリで 404 が返った場合に、0 件と区別して `no-analysis` を返すことを確認します。')
    const { client } = await givenStep('解析が無い 404 を返す GitHub のテストダブルとクライアントがある', async () => await startClient([restResponse('GET', CODE, { status: 404, text: '{"message":"No analysis found"}' })]))
    const outcome = await whenStep('code scanning の alert を取得する', async () => await createScanAlertSource(client).listOpenAlerts('code-scanning', 'owner', 'repo'))
    await thenStep('no-analysis を返す', () => {
      expect(outcome).toEqual({ kind: 'no-analysis' })
    })
  })

  it('404 で本文が別の文の場合は、失敗として返す', async () => {
    await explains('code scanning の `listOpenAlerts` のテストです。404 の本文が `Not Found` のように解析の不在を示さない場合に、`failure` を返すことを確認します。')
    const { client } = await givenStep('Not Found の 404 を返す GitHub のテストダブルとクライアントがある', async () => await startClient([restResponse('GET', CODE, { status: 404, text: '{"message":"Not Found"}' })]))
    const outcome = await whenStep('code scanning の alert を取得する', async () => await createScanAlertSource(client).listOpenAlerts('code-scanning', 'owner', 'repo'))
    await thenStep('failure を返す', () => {
      expect(outcome).toMatchObject({ kind: 'failure' })
    })
  })

  it('サーバに接続できない場合は、ネットワークの失敗として返す', async () => {
    await explains('code scanning の `listOpenAlerts` のテストです。サーバを停止して接続できない場合に、`network` を返すことを確認します。')
    const { client, server } = await givenStep('GitHub のテストダブルとクライアントがある', async () => await startClient([]))
    await givenStep('GitHub のテストダブルが停止している', async () => {
      await server.close()
    })
    const outcome = await whenStep('code scanning の alert を取得する', async () => await createScanAlertSource(client).listOpenAlerts('code-scanning', 'owner', 'repo'))
    await thenStep('network を返す', () => {
      expect(outcome).toMatchObject({ kind: 'network' })
    })
  })
})

describe('secret scanning', () => {
  it('secret scanning の alert を取得できた場合は、応答の alert を返す', async () => {
    await explains('secret scanning の alert 一覧を取得する `listOpenAlerts` のテストです。GitHub が 200 を返した場合に、応答の alert を `ok` として返すことを確認します。')
    const { client } = await givenStep('alert を返す GitHub のテストダブルとクライアントがある', async () => await startClient([restResponse('GET', SECRET, { status: 200, body: [{ number: 9 }] })]))
    const outcome = await whenStep('secret scanning の alert を取得する', async () => await createScanAlertSource(client).listOpenAlerts('secret-scanning', 'owner', 'repo'))
    await thenStep('ok として、応答の alert を返す', () => {
      expect(outcome).toEqual({ kind: 'ok', alerts: [{ number: 9 }] })
    })
  })

  it('404 で本文が無効を示す場合は、リポジトリの設定を取得せずに、無効として返す', async () => {
    await explains('secret scanning の `listOpenAlerts` のテストです。404 の本文が `Secret scanning is disabled on this repository.` の場合に、`disabled` を返すことを確認します。リポジトリの設定は取得しません。')
    const { client, server } = await givenStep('無効を示す 404 を返す GitHub のテストダブルとクライアントがある', async () => await startClient([restResponse('GET', SECRET, { status: 404, text: '{"message":"Secret scanning is disabled on this repository."}' })]))
    const outcome = await whenStep('secret scanning の alert を取得する', async () => await createScanAlertSource(client).listOpenAlerts('secret-scanning', 'owner', 'repo'))
    await thenStep('disabled を返し、要求は alert 一覧の 1 回だけになる', () => {
      expect(outcome).toEqual({ kind: 'disabled' })
      expect(restRequests(server)).toHaveLength(1)
    })
  })

  it('404 でリポジトリの secret scanning が無効な場合は、無効として返す', async () => {
    await explains('secret scanning の `listOpenAlerts` のテストです。404 が返り、リポジトリの設定が `disabled` の場合に、`disabled` を返し、2 件の要求を順に送信することを確認します。')
    const { client, server } = await givenStep('404 と無効なリポジトリ設定を返す GitHub のテストダブルとクライアントがある', async () => await startClient([
      restResponse('GET', SECRET, { status: 404, text: 'x' }),
      restResponse('GET', REPOSITORY, { status: 200, body: { security_and_analysis: { secret_scanning: { status: 'disabled' } } } }),
    ]))
    const outcome = await whenStep('secret scanning の alert を取得する', async () => await createScanAlertSource(client).listOpenAlerts('secret-scanning', 'owner', 'repo'))
    await thenStep('disabled を返し、alert 一覧とリポジトリ設定の順に 2 件の要求を送る', () => {
      expect(outcome).toEqual({ kind: 'disabled' })
      expect(restRequests(server).map(({ path }) => path)).toEqual([SECRET, REPOSITORY])
    })
  })

  it.each([
    ['enabled', { security_and_analysis: { secret_scanning: { status: 'enabled' } } }],
    ['状態が載っていない', {}],
  ])('404 で、リポジトリの状態に関する応答が「%s」の場合は、unconfirmed を返す', async (_name, body) => {
    await explains(`secret scanning の \`listOpenAlerts\` のテストです。404 が返り、リポジトリの応答が「${_name}」の場合に、無効と確認できないため \`unconfirmed\` を返すことを確認します。`)
    const { client } = await givenStep('404 とリポジトリ設定を返す GitHub のテストダブルとクライアントがある', async () => await startClient([restResponse('GET', SECRET, { status: 404, text: 'x' }), restResponse('GET', REPOSITORY, { status: 200, body })]))
    const outcome = await whenStep('secret scanning の alert を取得する', async () => await createScanAlertSource(client).listOpenAlerts('secret-scanning', 'owner', 'repo'))
    await thenStep('unconfirmed を返す', () => {
      expect(outcome).toEqual({ kind: 'unconfirmed' })
    })
  })

  it('404 の後にリポジトリの情報を取得できない場合は、その失敗を返す', async () => {
    await explains('secret scanning の `listOpenAlerts` のテストです。404 の後のリポジトリ情報の取得が 500 で失敗した場合に、`GitHub API error: 500` を持つ `failure` を返すことを確認します。')
    const { client } = await givenStep('404 と 500 を返す GitHub のテストダブルとクライアントがある', async () => await startClient([restResponse('GET', SECRET, { status: 404, text: 'x' }), restResponse('GET', REPOSITORY, { status: 500, text: 'boom' })]))
    const outcome = await whenStep('secret scanning の alert を取得する', async () => await createScanAlertSource(client).listOpenAlerts('secret-scanning', 'owner', 'repo'))
    await thenStep('GitHub API error: 500 を持つ failure を返す', () => {
      expect(outcome).toEqual({ kind: 'failure', message: 'GitHub API error: 500' })
    })
  })

  it('404 以外の失敗の場合は、リポジトリの情報を取得せずに失敗として返す', async () => {
    await explains('secret scanning の `listOpenAlerts` のテストです。ステータスが 403 の場合に、`failure` を返し、要求が alert 一覧の 1 回だけであることを確認します。')
    const { client, server } = await givenStep('403 を返す GitHub のテストダブルとクライアントがある', async () => await startClient([restResponse('GET', SECRET, { status: 403, text: 'x' })]))
    const outcome = await whenStep('secret scanning の alert を取得する', async () => await createScanAlertSource(client).listOpenAlerts('secret-scanning', 'owner', 'repo'))
    await thenStep('failure を返し、要求は alert 一覧の 1 回だけになる', () => {
      expect(outcome).toMatchObject({ kind: 'failure' })
      expect(restRequests(server)).toHaveLength(1)
    })
  })
})

describe('domain の判定につないだとき', () => {
  it('code scanning の未解決の alert を、件数と番号の昇順で集計する', async () => {
    await explains('domain 層の `fetchCodeScanningStatus` に実装をつないだテストです。alert が 2 件の場合に、有効で件数が 2、番号が昇順（4 と 12）の状態を返すことを確認します。')
    const { client } = await givenStep('2 件の alert を返す GitHub のテストダブルとクライアントがある', async () => await startClient([restResponse('GET', CODE, { status: 200, body: [{ number: 12 }, { number: 4 }] })]))
    const source = givenStepSync('code scanning の取得元がある', () => createScanAlertSource(client))
    const status = await whenStep('code scanning の状態を取得する', async () => await fetchCodeScanningStatus(source, 'github.com', 'owner', 'repo'))
    await thenStep('有効で、件数が 2、番号が昇順の状態を返す', () => {
      expect(status).toMatchObject({ availability: 'available', openCount: 2, openNumbers: [4, 12] })
    })
  })

  it('secret scanning の 404 が無効と確認できない場合は、SecurityAlertError を発生させる', async () => {
    await explains('domain 層の `fetchSecretScanningStatus` に実装をつないだテストです。404 が返りリポジトリの状態からも無効と確認できない場合に、一覧を取得できないことを示す `SecurityAlertError` が発生することを確認します。')
    const { client } = await givenStep('404 と空のリポジトリ設定を返す GitHub のテストダブルとクライアントがある', async () => await startClient([restResponse('GET', SECRET, { status: 404, text: 'x' }), restResponse('GET', REPOSITORY, { status: 200, body: {} })]))
    const source = givenStepSync('secret scanning の取得元がある', () => createScanAlertSource(client))
    const outcome = await whenStep('secret scanning の状態を取得する', async () => await settledOf(async () => await fetchSecretScanningStatus(source, 'github.com', 'owner', 'repo')))
    await thenStep('一覧を取得できないことを示す SecurityAlertError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow('owner/repo: cannot fetch the secret scanning list')
    })
  })
})
