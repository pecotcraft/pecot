/**
@module-tag component
*/
import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import { appJwt, ghAppApi, organizationToken, sandboxTokenSource } from '../../src/infra/sandbox-token.js'
import type { GhRunner } from '../../src/infra/github-requests.js'
import type { AppApi } from '../../src/infra/sandbox-token.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

testFeature('SCENARIO_RUNS-COMMAND-SCENARIO_RUN')

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
const KEY = { clientId: 'Iv23client', privateKey }
const NOW = Date.parse('2026-12-21T00:00:00Z')
const MINUTE = 60 * 1000
const INSTALLATION = { id: 77 }

function decoded(part: string): unknown {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
}

interface ApiCall {
  readonly path: string
  readonly jwt: string
  readonly body: unknown
}

// GitHub の API のテストダブル。呼び出しを記録し、作るたびに番号の違うトークンを返す
function fakeApi(expiresInMs: number, installation: unknown): { readonly api: AppApi, readonly calls: ApiCall[] } {
  const calls: ApiCall[] = []
  const api: AppApi = (path, jwt, body) => {
    calls.push({ path, jwt, body })
    return body === undefined ? installation : { token: `ghs_${String(calls.length)}`, expires_at: new Date(NOW + expiresInMs).toISOString() }
  }
  return { api, calls }
}

describe('appJwt', () => {
  it('Client ID を iss にし、60 秒前の iat と 10 分以内の exp を RS256 で署名する', async () => {
    await explains('GitHub App の JWT を作る関数のテストです。header が RS256、payload の iss が Client ID、iat が 60 秒前、exp が 10 分以内で、署名が秘密鍵の対の公開鍵で検証できることを確認します。')
    const key = givenStepSync('GitHub App の Client ID と秘密鍵がある', () => KEY)
    const jwt = whenStepSync('appJwt を呼び出す', () => appJwt(key, NOW))
    const [header = '', payload = '', signature = ''] = jwt.split('.', 3)
    thenStepSync('header が RS256 の JWT になる', () => {
      expect(decoded(header)).toEqual({ alg: 'RS256', typ: 'JWT' })
    })
    thenStepSync('iss が Client ID、iat が 60 秒前、exp が 9 分後になる', () => {
      const now = NOW / 1000
      expect(decoded(payload)).toEqual({ iat: now - 60, exp: now + 9 * 60, iss: 'Iv23client' })
    })
    thenStepSync('署名を公開鍵で検証できる', () => {
      expect(verify('sha256', Buffer.from(`${header}.${payload}`), createPublicKey(privateKey), Buffer.from(signature, 'base64url'))).toBe(true)
    })
  })
})

describe('sandboxTokenSource', () => {
  it('検証用のリポの installation を引き、そのリポだけに絞ったトークンを作る', async () => {
    await explains('検証用のリポのトークンを作る関数のテストです。JWT で検証用のリポの installation の id を引き、その id で検証用のリポだけに絞った installation access token を作ることを確認します。')
    const fake = givenStepSync('GitHub の API のテストダブルがある', () => fakeApi(60 * MINUTE, INSTALLATION))
    const token = whenStepSync('作った関数を呼び出す', () => sandboxTokenSource(KEY, { api: fake.api, now: () => NOW })())
    thenStepSync('作ったトークンを返す', () => {
      expect(token).toBe('ghs_2')
    })
    thenStepSync('installation を引いてから、検証用のリポだけを指定してトークンを作る', () => {
      expect(fake.calls.map(call => [call.path, call.body])).toEqual([
        ['repos/pecotcraft/pecot-sandbox/installation', undefined],
        ['app/installations/77/access_tokens', { repositories: ['pecot-sandbox'] }],
      ])
      expect(fake.calls.every(call => call.jwt === appJwt(KEY, NOW))).toBe(true)
    })
  })

  it('repositoryName を渡すと、そのリポの installation を引き、そのリポだけに絞る', async () => {
    await explains('検証用のリポのトークンを作る関数のテストです。CI が CI 専用のリポを指定した場合に、そのリポの installation を引き、そのリポだけに絞ったトークンを作ることを確認します。')
    const fake = givenStepSync('GitHub の API のテストダブルがある', () => fakeApi(60 * MINUTE, INSTALLATION))
    whenStepSync('repositoryName に pecot-ci-sandbox を渡して作った関数を呼び出す', () => sandboxTokenSource(KEY, { api: fake.api, now: () => NOW, repositoryName: 'pecot-ci-sandbox' })())
    thenStepSync('pecot-ci-sandbox の installation を引き、pecot-ci-sandbox だけを指定してトークンを作る', () => {
      expect(fake.calls.map(call => [call.path, call.body])).toEqual([
        ['repos/pecotcraft/pecot-ci-sandbox/installation', undefined],
        ['app/installations/77/access_tokens', { repositories: ['pecot-ci-sandbox'] }],
      ])
    })
  })

  it('permissions を渡すと、その権限だけに限定したトークンを作る', async () => {
    await explains('検証用のリポのトークンを作る関数のテストです。読み取りの権限を指定した場合に、トークンを作る要求に、その権限だけを記載することを確認します。')
    const fake = givenStepSync('GitHub の API のテストダブルがある', () => fakeApi(60 * MINUTE, INSTALLATION))
    whenStepSync('permissions に contents の read を渡して作った関数を呼び出す', () => sandboxTokenSource(KEY, { api: fake.api, now: () => NOW, permissions: { contents: 'read' } })())
    thenStepSync('検証用のリポと contents の read だけを指定してトークンを作る', () => {
      expect(fake.calls.at(-1)?.body).toEqual({ repositories: ['pecot-sandbox'], permissions: { contents: 'read' } })
    })
  })

  it.each([
    { remaining: '31 分', result: '前のトークンを使い回す', elapsedMs: 29 * MINUTE, expected: 'ghs_2', calls: 2 },
    { remaining: '29 分', result: 'トークンを作り直す', elapsedMs: 31 * MINUTE, expected: 'ghs_4', calls: 4 },
  ])('期限までの残りが $remaining のときに呼び出すと、$result', async ({ elapsedMs, expected, calls }) => {
    await explains('検証用のリポのトークンを作る関数のテストです。1 時間で切れるトークンを、残りが 30 分以上なら使い回し、30 分を切ると作り直すことを確認します。')
    const clock = givenStepSync('1 時間で切れるトークンを返す API のテストダブルと時計がある', () => ({ fake: fakeApi(60 * MINUTE, INSTALLATION), time: NOW }))
    const source = sandboxTokenSource(KEY, { api: clock.fake.api, now: () => clock.time })
    source()
    const token = whenStepSync('時間がたってから、もう一度呼び出す', () => {
      clock.time = NOW + elapsedMs
      return source()
    })
    thenStepSync('使い回したか作り直したトークンを返す', () => {
      expect(token).toBe(expected)
      expect(clock.fake.calls).toHaveLength(calls)
    })
  })

  it.each([
    { case: 'Client ID が無い', key: { privateKey } },
    { case: '秘密鍵が無い', key: { clientId: 'Iv23client' } },
    { case: 'Client ID が空', key: { clientId: '', privateKey } },
    { case: '秘密鍵が空', key: { clientId: 'Iv23client', privateKey: '' } },
  ])('$case と、API を呼ばずに undefined を返す', async ({ key }) => {
    await explains('検証用のリポのトークンを作る関数のテストです。Client ID と秘密鍵のどちらかが無い場合に、API を呼ばず、GH_TOKEN を差し替えない印の undefined を返すことを確認します。')
    const fake = givenStepSync('GitHub App の鍵が揃っていない', () => fakeApi(60 * MINUTE, INSTALLATION))
    const token = whenStepSync('作った関数を呼び出す', () => sandboxTokenSource(key, { api: fake.api, now: () => NOW })())
    thenStepSync('undefined を返し、API を呼ばない', () => {
      expect(token).toBeUndefined()
      expect(fake.calls).toEqual([])
    })
  })

  it.each([
    { case: 'App が検証用のリポに入っていない', api: fakeApi(60 * MINUTE, { message: 'Not Found' }).api, expected: 'GitHub App が pecotcraft/pecot-sandbox に入っていません: {"message":"Not Found"}' },
    { case: 'トークンの応答に expires_at が無い', api: ((_path, _jwt, body) => body === undefined ? { id: 1 } : { token: 'ghs_x' }) satisfies AppApi, expected: 'installation access token の応答に token と expires_at がありません' },
  ])('$case と、例外を投げる', async ({ api, expected }) => {
    await explains('検証用のリポのトークンを作る関数のテストです。installation の id か、トークンと期限を応答から読めない場合に、理由の例外を送出することを確認します。')
    const source = givenStepSync('期待と違う応答を返す API のテストダブルがある', () => sandboxTokenSource(KEY, { api, now: () => NOW }))
    const message = whenStepSync('作った関数を呼び出す', () => thrownMessage(() => source()))
    thenStepSync('理由の例外を送出する', () => {
      expect(message).toBe(expected)
    })
  })
})

describe('organizationToken', () => {
  it('組織の installation を引き、リポと権限を限定しないトークンを作る', async () => {
    await explains('リポを作成するトークンを作る関数のテストです。組織の installation の id で、リポと権限を限定しないトークンを作ることを確認します。')
    const fake = givenStepSync('GitHub の API のテストダブルがある', () => fakeApi(60 * MINUTE, INSTALLATION))
    const token = whenStepSync('関数を呼び出す', () => organizationToken(KEY, { api: fake.api, now: () => NOW }))
    thenStepSync('作ったトークンを返す', () => {
      expect(token).toBe('ghs_2')
    })
    thenStepSync('組織の installation を引いてから、リポと権限を指定せずにトークンを作る', () => {
      expect(fake.calls.map(call => [call.path, call.body])).toEqual([
        ['orgs/pecotcraft/installation', undefined],
        ['app/installations/77/access_tokens', {}],
      ])
    })
  })

  it('App が組織に入っていないと、例外を投げる', async () => {
    await explains('リポを作成するトークンを作る関数のテストです。installation の id を応答から読めない場合に、理由の例外を送出することを確認します。')
    const fake = givenStepSync('App が組織に入っていないと返す API のテストダブルがある', () => fakeApi(60 * MINUTE, { message: 'Not Found' }))
    const message = whenStepSync('関数を呼び出す', () => thrownMessage(() => organizationToken(KEY, { api: fake.api, now: () => NOW })))
    thenStepSync('理由の例外を送出する', () => {
      expect(message).toBe('GitHub App が pecotcraft に入っていません: {"message":"Not Found"}')
    })
  })
})

interface RunCall {
  readonly arguments_: readonly string[]
  readonly input: string | undefined
  readonly token: string | undefined
}

// gh のテストダブル。呼び出しを記録し、決めた結果を返す
function fakeGh(status: number | null, stdout: string, stderr: string, spawnError?: string): { readonly run: GhRunner, readonly calls: RunCall[] } {
  const calls: RunCall[] = []
  const run: GhRunner = (arguments_, options) => {
    calls.push({ arguments_, input: options.input, token: options.env['GH_TOKEN'] })
    return { status, stdout: Buffer.from(stdout), stderr, ...(spawnError !== undefined && { error: new Error(spawnError) }) }
  }
  return { run, calls }
}

describe('ghAppApi', () => {
  it.each([
    { kind: 'body の無い', method: 'GET', body: undefined, extra: [], input: undefined },
    { kind: 'body のある', method: 'POST', body: { repositories: ['pecot-sandbox'] }, extra: ['--method', 'POST', '--input', '-'], input: '{"repositories":["pecot-sandbox"]}' },
  ])('$kind 呼び出しは、JWT を付けて $method で gh api に送り、応答の JSON を返す', async ({ body, extra, input }) => {
    await explains('GitHub の API を gh で呼ぶ関数のテストです。JWT を Bearer の Authorization ヘッダで送り、body があれば標準入力から POST で送り、応答の JSON を読んだ値を返すことを確認します。')
    const gh = givenStepSync('JSON を返す gh のテストダブルがある', () => fakeGh(0, '{"id":77}', ''))
    const value = whenStepSync('作った関数を呼び出す', () => ghAppApi(gh.run, { HTTPS_PROXY: 'http://proxy.test:3128' })('repos/pecotcraft/pecot-sandbox/installation', 'jwt-1', body))
    thenStepSync('応答の JSON を読んだ値を返す', () => {
      expect(value).toEqual({ id: 77 })
    })
    thenStepSync('Bearer の JWT を付けて gh api を呼ぶ', () => {
      expect(gh.calls).toEqual([{ arguments_: ['api', '-H', 'Authorization: Bearer jwt-1', '-H', 'Accept: application/vnd.github+json', 'repos/pecotcraft/pecot-sandbox/installation', ...extra], input, token: 'jwt-1' }])
    })
  })

  it.each([
    // eslint-disable-next-line unicorn/no-null -- spawnSync は、起動できないと status を null にする
    { case: 'gh を起動できない', status: null, stderr: '', spawnError: 'spawn gh ENOENT', reason: 'spawn gh ENOENT' },
    { case: 'gh が失敗する', status: 1, stderr: 'HTTP 401: Bad credentials\n', spawnError: undefined, reason: 'HTTP 401: Bad credentials' },
  ])('$case と、JWT を含まない理由の例外を投げる', async ({ status, stderr, spawnError, reason }) => {
    await explains('GitHub の API を gh で呼ぶ関数のテストです。gh が失敗した場合に、引数の JWT を含めず、gh の理由だけを含む例外を送出することを確認します。')
    const gh = givenStepSync('失敗する gh のテストダブルがある', () => fakeGh(status, '', stderr, spawnError))
    const message = whenStepSync('作った関数を呼び出す', () => thrownMessage(() => ghAppApi(gh.run, {})('app/installations/77/access_tokens', 'jwt-secret', {})))
    thenStepSync('gh の理由だけを含む例外を送出する', () => {
      expect(message).toBe(`GitHub App のトークンを作れませんでした: gh api app/installations/77/access_tokens: ${reason}`)
    })
  })

  it('トークンの作成に 502 が 1 回返ると、再送して応答を返す', async () => {
    await explains('GitHub の API を gh で呼ぶ関数のテストです。GitHub が一時的なエラーを返した場合に、同じ要求を再送し、その応答を返すことを確認します。')
    const failing = givenStepSync('1 回目に 502 を、2 回目にトークンを返す gh のテストダブルがある', () => {
      const doubles = [fakeGh(1, '', 'gh: Server Error (HTTP 502)\n'), fakeGh(0, '{"token":"ghs_1"}', '')]
      const run: GhRunner = (arguments_, options) => (doubles.shift() ?? fakeGh(1, '', 'gh: Not Found (HTTP 404)')).run(arguments_, options)
      return { run, doubles }
    })
    const value = whenStepSync('作った関数を呼び出す', () => ghAppApi(failing.run, {}, () => {
      // テストでは待たない
    })('app/installations/77/access_tokens', 'jwt-1', {}))
    thenStepSync('2 回目の応答を返す', () => {
      expect(value).toEqual({ token: 'ghs_1' })
      expect(failing.doubles).toEqual([])
    })
  })
})
