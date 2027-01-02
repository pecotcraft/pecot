/**
@module-tag component-integration
*/
// 生成した vite.config.ts が、開発サーバに届く要求のうち、どれを Slidev の処理に渡すかを固定する。

/* eslint-disable security/detect-non-literal-fs-filename */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { createRequire } from 'node:module'
import { networkInterfaces, tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import { createServer, type Plugin } from 'vite'
import { describe, expect, it } from 'vitest'

import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import { viteConfigSource } from '../generated-files.js'

testFeature('PV-ALL-INFORMATION_SECURITY')

const REACHED = 'reached'
const VITE_CLIENT = '/@vite/client'
const LOOPBACK = '127.0.0.1'
const EVENT_WAIT_MS = 300

interface Preview {
  readonly port: number
  /**
  WebSocket で受信し、処理したイベント
  */
  readonly events: readonly string[]
}

// Slidev の代わりに、要求とイベントを受信する。events は可変の配列
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
function slidevDouble(events: string[]): Plugin {
  return {
    name: 'slidev-double',
    configureServer(server) {
      for (const event of ['slidev:monaco-write', 'vite:probe']) {
        server.ws.on(event, (data: unknown) => {
          events.push(`${event} ${JSON.stringify(data)}`)
        })
      }
      server.middlewares.use((incoming, response, next) => {
        if (incoming.url === VITE_CLIENT) next()
        else response.end(REACHED)
      })
    },
  }
}

function externalAddress(): string {
  const address = Object.values(networkInterfaces()).flat().find(entry => entry !== undefined && !entry.internal && entry.family === 'IPv4')?.address
  if (address === undefined) throw new Error('ループバックではない IPv4 アドレスがありません')
  return address
}

function placeProject(): string {
  const created = mkdtempSync(path.join(tmpdir(), 'pecotv-preview-guard-'))
  const directory = realpathSync(created)
  const vite = createRequire(import.meta.url).resolve('vite/package.json')
  mkdirSync(path.join(directory, 'node_modules'))
  symlinkSync(path.dirname(vite), path.join(directory, 'node_modules', 'vite'), 'dir')
  writeFileSync(path.join(directory, 'vite.config.ts'), viteConfigSource({}), 'utf8')
  return directory
}

async function withPreview<T>(directory: string, use: (preview: Preview) => Promise<T>): Promise<T> {
  const events: string[] = []
  const server = await createServer({
    root: directory,
    configFile: path.join(directory, 'vite.config.ts'),
    logLevel: 'silent',
    plugins: [slidevDouble(events)],
    server: { host: '0.0.0.0', port: 0 },
  })
  try {
    await server.listen()
    const address = server.httpServer?.address()
    if (address === null || address === undefined || typeof address === 'string') throw new Error('待ち受けポートを特定できませんでした')
    return await use({ port: address.port, events })
  }
  finally {
    await server.close()
    rmSync(directory, { recursive: true, force: true })
  }
}

interface Access {
  readonly name: string
  readonly from: 'localhost' | 'external'
  readonly method: string
  readonly target: string
  /**
  same は開いたプレビューと同じ Origin、other はほかのサイトの Origin。省略すると Origin を送信しない
  */
  readonly origin?: 'same' | 'other'
}

function hostOf({ port }: Preview, from: Access['from']): string {
  return `${from === 'localhost' ? LOOPBACK : externalAddress()}:${String(port)}`
}

function originHeader(host: string, origin: Access['origin']): Record<string, string> {
  if (origin === undefined) return {}
  return { Origin: origin === 'same' ? `http://${host}` : 'http://localhost:5000' }
}

// fetch は要求の行のパスを書き換えるので、http の request で送信する
async function send(preview: Preview, access: Access): Promise<{ readonly status: number | undefined, readonly body: string }> {
  return await new Promise((resolve, reject) => {
    const host = hostOf(preview, access.from)
    const outgoing = request({
      host: host.split(':', 1)[0],
      port: preview.port,
      method: access.method,
      path: access.target.replace('<host>', () => host),
      headers: { Accept: '*/*', ...originHeader(host, access.origin) },
    }, (response) => {
      let body = ''
      response.setEncoding('utf8')
      response.on('data', (chunk: string) => {
        body += chunk
      })
      response.on('end', () => {
        resolve({ status: response.statusCode, body })
      })
    })
    outgoing.on('error', reject)
    outgoing.end()
  })
}

async function emitEvent(preview: Preview, from: Access['from'], origin: Access['origin'], event: string): Promise<readonly string[]> {
  const host = hostOf(preview, from)
  const client = await fetch(`http://${host}${VITE_CLIENT}`)
  const source = await client.text()
  const matched = /wsToken = "([^"]+)"/u.exec(source)
  if (matched === null) throw new Error('WebSocket の token を取得できませんでした')
  // @ts-expect-error -- Node.js の WebSocket は、DOM の型に無い headers を受け取る
  const socket = new WebSocket(`ws://${host}/?token=${String(matched[1])}`, { protocols: 'vite-hmr', headers: originHeader(host, origin) })
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve)
    socket.addEventListener('error', reject)
  })
  socket.send(JSON.stringify({ type: 'custom', event, data: 1 }))
  await delay(EVENT_WAIT_MS)
  socket.close()
  return [...preview.events]
}

const ALLOWED: readonly Access[] = [
  { name: 'localhost の curl からのノートの変更', from: 'localhost', method: 'POST', target: '/__slidev/slides/1.json' },
  { name: 'localhost で開いた画面からのノートの変更', from: 'localhost', method: 'POST', target: '/__slidev/slides/1.json', origin: 'same' },
  { name: 'localhost の MCP クライアントの要求', from: 'localhost', method: 'POST', target: '/__mcp' },
  { name: 'localhost で開いた画面からのエディタの起動', from: 'localhost', method: 'GET', target: '/__open-in-editor?file=slides.md' },
  { name: '別の PC からのスライドの取得', from: 'external', method: 'GET', target: '/__slidev/slides/1.json' },
  { name: '別の PC で開いた画面からのページ送り', from: 'external', method: 'POST', target: '/@server-reactive/nav', origin: 'same' },
]

const REJECTED: readonly Access[] = [
  { name: 'ほかのサイトのページから localhost へのノートの変更', from: 'localhost', method: 'POST', target: '/__slidev/slides/1.json', origin: 'other' },
  { name: 'ほかのサイトのページから localhost への MCP の要求', from: 'localhost', method: 'POST', target: '/__mcp', origin: 'other' },
  { name: '別の PC からのノートの変更', from: 'external', method: 'POST', target: '/__slidev/slides/1.json', origin: 'same' },
  { name: '別の PC からの描き込み', from: 'external', method: 'POST', target: '/@server-reactive/drawings', origin: 'same' },
  { name: '別の PC からの server-reactive のスナップショットの保存', from: 'external', method: 'POST', target: '/@server-reactive/snapshots', origin: 'same' },
  { name: '別の PC からの server-ref のスナップショットの保存', from: 'external', method: 'POST', target: '/@server-ref/snapshots', origin: 'same' },
  { name: 'ほかのサイトのページから IP アドレスへのページ送り', from: 'external', method: 'POST', target: '/@server-reactive/nav', origin: 'other' },
  { name: '別の PC からの MCP の GET', from: 'external', method: 'GET', target: '/__mcp' },
  { name: '別の PC からの大文字のパスによるエディタの起動', from: 'external', method: 'GET', target: '/__OPEN-IN-EDITOR?file=slides.md' },
  { name: '別の PC からの URL 全体を指定したエディタの起動', from: 'external', method: 'GET', target: 'http://<host>/__open-in-editor/?file=slides.md' },
]

interface EventAccess extends Pick<Access, 'name' | 'from' | 'origin'> {
  readonly event: string
}

const HANDLED_EVENTS: readonly EventAccess[] = [
  { name: 'localhost で開いた画面からのコードの保存', from: 'localhost', origin: 'same', event: 'slidev:monaco-write' },
  { name: '別の PC で開いた画面からの Vite のイベント', from: 'external', origin: 'same', event: 'vite:probe' },
]

const IGNORED_EVENTS: readonly EventAccess[] = [
  { name: '別の PC で開いた画面からのコードの保存', from: 'external', origin: 'same', event: 'slidev:monaco-write' },
  { name: 'ほかのサイトのページから localhost へのコードの保存', from: 'localhost', origin: 'other', event: 'slidev:monaco-write' },
]

describe('生成した vite.config.ts の要求の制限', () => {
  it.for(ALLOWED)('$name は、Slidev の処理に渡す', async (access) => {
    await explains(`生成した \`vite.config.ts\` を読み込んだ開発サーバのテストです。${access.name}の場合に、要求が後続の処理に届くことを確認します。`)
    const directory = givenStepSync('生成した vite.config.ts がある', () => placeProject())
    const response = await whenStep('開発サーバを起動し、要求を送信する', async () => await withPreview(directory, async preview => await send(preview, access)))
    thenStepSync('後続の処理の応答が返る', () => {
      expect(response).toEqual({ status: 200, body: REACHED })
    })
  })

  it.for(REJECTED)('$name は、403 を返し、Slidev の処理には渡さない', async (access) => {
    await explains(`生成した \`vite.config.ts\` を読み込んだ開発サーバのテストです。${access.name}の場合に、403 が返り、要求が後続の処理へ届かないことを確認します。`)
    const directory = givenStepSync('生成した vite.config.ts がある', () => placeProject())
    const response = await whenStep('開発サーバを起動し、要求を送信する', async () => await withPreview(directory, async preview => await send(preview, access)))
    thenStepSync('403 が返り、後続の処理の応答は返らない', () => {
      expect(response.status).toBe(403)
      expect(response.body).not.toContain(REACHED)
    })
  })

  it.for(HANDLED_EVENTS)('$name は、WebSocket のイベントを処理する', async ({ name, from, origin, event }) => {
    await explains(`生成した \`vite.config.ts\` を読み込んだ開発サーバの、WebSocket のテストです。${name}の場合に、イベントが処理されることを確認します。`)
    const directory = givenStepSync('生成した vite.config.ts がある', () => placeProject())
    const received = await whenStep('開発サーバを起動し、WebSocket でイベントを送信する', async () => await withPreview(directory, async preview => await emitEvent(preview, from, origin, event)))
    thenStepSync('イベントが処理される', () => {
      expect(received).toEqual([`${event} 1`])
    })
  })

  it.for(IGNORED_EVENTS)('$name は、WebSocket のイベントを処理しない', async ({ name, from, origin, event }) => {
    await explains(`生成した \`vite.config.ts\` を読み込んだ開発サーバの、WebSocket のテストです。${name}の場合に、正しい token でもイベントが処理されないことを確認します。`)
    const directory = givenStepSync('生成した vite.config.ts がある', () => placeProject())
    const received = await whenStep('開発サーバを起動し、WebSocket でイベントを送信する', async () => await withPreview(directory, async preview => await emitEvent(preview, from, origin, event)))
    thenStepSync('イベントが処理されない', () => {
      expect(received).toEqual([])
    })
  })
})
