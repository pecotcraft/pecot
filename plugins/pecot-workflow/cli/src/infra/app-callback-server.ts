// app_create が GitHub の App の作成画面との間に立てる 127.0.0.1 の HTTP サーバ。
// manifest を作成画面へ POST するページを返し、作成画面からのリダイレクトで一時コードを受け取る。
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'

import type { AppManifest } from '@pecot/workflow-core/domain/app-manifest.js'

const DEFAULT_TIMEOUT_MILLISECONDS = 10 * 60 * 1000
const LOOPBACK_ADDRESS = '127.0.0.1'

export interface AppCallbackServerOptions {
  /**
  App の作成画面の URL。クエリに state を付けて、ページのフォームの送信先にする
  */
  readonly createUrl: string
  /**
  待ち受けたポートから、作成画面へ送る manifest を作る
  */
  readonly manifest: (port: number) => AppManifest
  /**
  起動から一時コードを待つ上限。省略すると 10 分
  */
  readonly timeoutMilliseconds?: number
}

/**
一時コードの待機の結果
*/
export type AppCallbackOutcome = { readonly kind: 'code', readonly code: string } | { readonly kind: 'state-mismatch' } | { readonly kind: 'timeout' }

export interface AppCallbackServer {
  /**
  利用者がブラウザで開くページ。パスは推測できない乱数
  */
  readonly pageUrl: string
  /**
  作成画面へ渡し、リダイレクトで戻ってくる値と比べる乱数
  */
  readonly state: string
  /**
  作成画面からのリダイレクトか、上限の時間の経過を待つ
  */
  readonly waitForCode: () => Promise<AppCallbackOutcome>
  /**
  待ち受けと接続を閉じる。何度呼んでもよい
  */
  readonly stop: () => Promise<void>
}

function randomToken(): string {
  return randomBytes(32).toString('base64url')
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('\'', '&#39;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function formPage(action: string, manifest: AppManifest): string {
  return [
    '<!DOCTYPE html>',
    '<html lang="en"><head><meta charset="utf-8"><title>Create GitHub App</title></head><body>',
    `<form id="create" action="${escapeHtml(action)}" method="post">`,
    `<input type="hidden" name="manifest" value="${escapeHtml(JSON.stringify(manifest))}">`,
    '<noscript><button type="submit">Continue to GitHub</button></noscript>',
    '</form>',
    '<script>document.getElementById("create").submit()</script>',
    '</body></html>',
  ].join('\n')
}

const DONE_PAGE = '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>Create GitHub App</title></head><body><p>Done. You can close this tab and return to the terminal.</p></body></html>'
const MISMATCH_PAGE = '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>Create GitHub App</title></head><body><p>The request did not match. Return to the terminal.</p></body></html>'

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- node:http の型は mutable
function reply(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
  response.end(body)
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- node:http の型は mutable
async function listenOnLoopback(server: Server): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, LOOPBACK_ADDRESS, () => {
      server.off('error', reject)
      resolve()
    })
  })
  const address = server.address()
  if (typeof address !== 'object' || address === null) throw new Error('待ち受けたポートを読めません')
  return address.port
}

/**
127.0.0.1 の空いているポートで、App の作成画面との間の HTTP サーバを起動する
*/
export async function startAppCallbackServer(options: Readonly<AppCallbackServerOptions>): Promise<AppCallbackServer> {
  const pagePath = `/${randomToken()}`
  const state = randomToken()
  // 最初に決まった結果だけを返す。後から届く callback と上限の経過は、resolve が無視する
  const { promise: outcome, resolve: settle } = Promise.withResolvers<AppCallbackOutcome>()

  let port = 0
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- node:http の型は mutable
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    // DNS rebinding で別の名前から届く要求を断るため、Host を待ち受けたアドレスに限る
    if (request.headers.host !== `${LOOPBACK_ADDRESS}:${String(port)}`) {
      reply(response, 404, '')
      return
    }
    const url = new URL(request.url ?? '/', `http://${LOOPBACK_ADDRESS}:${String(port)}`)
    if (url.pathname === pagePath) {
      const action = new URL(options.createUrl)
      action.searchParams.set('state', state)
      reply(response, 200, formPage(action.href, options.manifest(port)))
      return
    }
    if (url.pathname === '/callback') {
      const code = url.searchParams.get('code')
      if (url.searchParams.get('state') !== state) {
        settle({ kind: 'state-mismatch' })
        reply(response, 400, MISMATCH_PAGE)
        return
      }
      if (code === null || code === '') {
        reply(response, 400, MISMATCH_PAGE)
        return
      }
      settle({ kind: 'code', code })
      reply(response, 200, DONE_PAGE)
      return
    }
    reply(response, 404, '')
  })

  port = await listenOnLoopback(server)
  // fake timers で上限の経過を確かめられるよう、グローバルの setTimeout で数える
  const timer = setTimeout(() => {
    settle({ kind: 'timeout' })
  }, options.timeoutMilliseconds ?? DEFAULT_TIMEOUT_MILLISECONDS)

  let stopping: Promise<void> | undefined
  return {
    pageUrl: `http://${LOOPBACK_ADDRESS}:${String(port)}${pagePath}`,
    state,
    waitForCode: async () => await outcome,
    stop: async () => {
      stopping ??= new Promise<void>((resolve) => {
        clearTimeout(timer)
        server.close(() => {
          resolve()
        })
        server.closeAllConnections()
      })
      await stopping
    },
  }
}
