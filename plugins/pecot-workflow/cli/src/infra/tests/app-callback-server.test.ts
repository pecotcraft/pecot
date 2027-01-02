/**
@module-tag component-integration
*/
// app_create が GitHub の App の作成画面との間に立てる 127.0.0.1 の HTTP サーバを、実際に待ち受けさせて確かめる。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- node:http の型は mutable */
import { request } from 'node:http'

import { afterEach, describe, expect, it } from 'vitest'

import type { AppManifest } from '@pecot/workflow-core/domain/app-manifest.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStep, thenStep, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import { startAppCallbackServer } from '../app-callback-server.js'
import type { AppCallbackServer } from '../app-callback-server.js'

testFeature('PW-MCP-APP_CREATE')

const CREATE_URL = 'https://github.com/organizations/acme/settings/apps/new'

function manifestFor(port: number): AppManifest {
  return { name: 'pecot-workflow-acme', url: 'https://pecotcraft.github.io/pecot/', redirect_url: `http://127.0.0.1:${String(port)}/callback`, public: false, default_permissions: { contents: 'write' } }
}

interface Reply {
  readonly status: number
  readonly body: string
}

// fetch は Host ヘッダを変えられないので、node:http で送る
async function send(url: string, host?: string): Promise<Reply> {
  const target = new URL(url)
  return await new Promise((resolve, reject) => {
    const sent = request({ host: target.hostname, port: target.port, path: `${target.pathname}${target.search}`, headers: host === undefined ? {} : { host } }, (response) => {
      const chunks: Buffer[] = []
      response.on('data', (chunk: Buffer) => {
        chunks.push(chunk)
      })
      response.on('end', () => {
        resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') })
      })
    })
    sent.on('error', reject)
    sent.end()
  })
}

function decodeAttribute(value: string): string {
  return value.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&#39;', '\'').replaceAll('&amp;', '&')
}

interface Form {
  readonly action: string
  readonly method: string
  readonly manifest: unknown
}

function formOf(html: string): Form {
  const action = /<form[^>]*\saction="([^"]*)"/u.exec(html)?.[1]
  const method = /<form[^>]*\smethod="([^"]*)"/u.exec(html)?.[1]
  const manifest = /<input[^>]*\sname="manifest"[^>]*\svalue="([^"]*)"/u.exec(html)?.[1]
  if (action === undefined || method === undefined || manifest === undefined) throw new Error(`フォームを読めません: ${html}`)
  return { action: decodeAttribute(action), method, manifest: JSON.parse(decodeAttribute(manifest)) }
}

const started: AppCallbackServer[] = []

async function start(timeoutMilliseconds?: number): Promise<AppCallbackServer> {
  const server = await startAppCallbackServer({ createUrl: CREATE_URL, manifest: manifestFor, ...timeoutMilliseconds !== undefined && { timeoutMilliseconds } })
  started.push(server)
  return server
}

afterEach(async () => {
  await Promise.all(started.splice(0).map(async (server) => {
    await server.stop()
  }))
})

function callbackUrl(server: Readonly<AppCallbackServer>, query: string): string {
  return `${new URL(server.pageUrl).origin}/callback?${query}`
}

describe('startAppCallbackServer', () => {
  it('ページを開くと、manifest を作成画面へ POST するフォームを返し、送信先のクエリに state を付ける', async () => {
    await explains('App の作成画面へ manifest を送るページのテストです。ページが `POST` のフォームを返し、送信先が作成画面の URL で、クエリに `state` があり、manifest のリダイレクト先が待ち受けたポートの `/callback` であることを確認します。')
    const server = await givenStep('127.0.0.1 で HTTP サーバを起動する', async () => await start())
    const reply = await whenStep('ページの URL を開く', async () => await send(server.pageUrl))
    await thenStep('作成画面へ manifest を POST するフォームを返す', () => {
      expect(reply.status).toBe(200)
      const form = formOf(reply.body)
      const action = new URL(form.action)
      expect(form.method.toLowerCase()).toBe('post')
      expect(`${action.origin}${action.pathname}`).toBe(CREATE_URL)
      expect(action.searchParams.get('state')).toBe(server.state)
      expect(form.manifest).toMatchObject({ name: 'pecot-workflow-acme', redirect_url: `${new URL(server.pageUrl).origin}/callback` })
      expect(new URL(server.pageUrl).hostname).toBe('127.0.0.1')
    })
  })

  it('state の一致する /callback を受けると、一時コードを返す', async () => {
    await explains('作成画面からのリダイレクトを受けるテストです。`state` の一致する `/callback` に一時コードが届いた場合に、待っている側へその一時コードを返すことを確認します。')
    const server = await givenStep('127.0.0.1 で HTTP サーバを起動する', async () => await start())
    const reply = await whenStep('state の一致する /callback を開く', async () => await send(callbackUrl(server, `code=temporary-code&state=${server.state}`)))
    await thenStep('一時コードを返す', async () => {
      expect(reply.status).toBe(200)
      await expect(server.waitForCode()).resolves.toEqual({ kind: 'code', code: 'temporary-code' })
    })
  })

  it('state の一致しない /callback を受けると、一時コードを返さずに state-mismatch を返す', async () => {
    await explains('作成画面からのリダイレクトの `state` が一致しない場合のテストです。一時コードを返さず、`state-mismatch` を返すことを確認します。')
    const server = await givenStep('127.0.0.1 で HTTP サーバを起動する', async () => await start())
    await whenStep('state の一致しない /callback を開く', async () => await send(callbackUrl(server, 'code=temporary-code&state=forged')))
    await thenStep('state-mismatch を返す', async () => {
      await expect(server.waitForCode()).resolves.toEqual({ kind: 'state-mismatch' })
    })
  })

  it('state が一致して code の無い /callback を受けると、400 で断り、後の一時コードを待ち続ける', async () => {
    await explains('作成画面からのリダイレクトに一時コードが無い場合のテストです。`state` が一致しても 400 で断り、その後に届く正しい `/callback` の一時コードを返すことを確認します。')
    const server = await givenStep('127.0.0.1 で HTTP サーバを起動する', async () => await start())
    const refused = await whenStep('code の無い /callback を開く', async () => await send(callbackUrl(server, `state=${server.state}`)))
    await thenStep('400 で断り、正しい /callback の一時コードを返す', async () => {
      expect(refused.status).toBe(400)
      await send(callbackUrl(server, `code=right-code&state=${server.state}`))
      await expect(server.waitForCode()).resolves.toEqual({ kind: 'code', code: 'right-code' })
    })
  })

  it.for([
    { name: 'Host ヘッダが待ち受けたアドレスと違う', path: 'callback', host: 'evil.example:80' },
    { name: 'ページのパスの乱数が違う', path: 'page', host: undefined },
  ])('$name と、要求を 404 で断り、一時コードを受け取らない', async ({ name, path, host }) => {
    await explains(`HTTP サーバが受け付けない要求のテストです。条件が「${name}」の場合に、404 で断り、その後に届く正しい \`/callback\` の一時コードを返すことを確認します。`)
    const server = await givenStep('127.0.0.1 で HTTP サーバを起動する', async () => await start())
    const target = path === 'callback' ? callbackUrl(server, `code=forged-code&state=${server.state}`) : `${new URL(server.pageUrl).origin}/not-the-page`
    const refused = await whenStep('受け付けない要求を送る', async () => await send(target, host))
    await thenStep('404 で断り、正しい /callback の一時コードだけを返す', async () => {
      expect(refused.status).toBe(404)
      await send(callbackUrl(server, `code=right-code&state=${server.state}`))
      await expect(server.waitForCode()).resolves.toEqual({ kind: 'code', code: 'right-code' })
    })
  })

  it('起動から上限の時間のうちに /callback が届かないと、timeout を返す', async () => {
    await explains('作成画面からのリダイレクトが届かない場合のテストです。起動から上限の時間が過ぎると、`timeout` を返すことを確認します。')
    const server = await givenStep('上限を 50 ミリ秒にして HTTP サーバを起動する', async () => await start(50))
    const outcome = await whenStep('/callback を待つ', async () => await server.waitForCode())
    thenStepSync('timeout を返す', () => {
      expect(outcome).toEqual({ kind: 'timeout' })
    })
  })

  it('停止すると、ポートを閉じる', async () => {
    await explains('HTTP サーバの停止のテストです。停止した後に、ページの URL へ接続できないことを確認します。')
    const server = await givenStep('127.0.0.1 で HTTP サーバを起動する', async () => await start())
    await whenStep('HTTP サーバを停止する', async () => {
      await server.stop()
    })
    await thenStep('ページの URL へ接続できない', async () => {
      await expect(send(server.pageUrl)).rejects.toThrow(/ECONNREFUSED/u)
    })
  })
})
