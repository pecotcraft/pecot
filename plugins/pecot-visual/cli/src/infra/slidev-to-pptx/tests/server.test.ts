/* eslint-disable unicorn/name-replacements -- test fixture */
import { request, type Server } from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { resolveBoundPort, startServer } from '../server.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { step, stepSync } from '../../../../tests/_helpers/step.js'

const silentLogger = { error: vi.fn() }

async function fetchText(port: number, urlPath: string): Promise<{ status: number, text: string, contentType: string }> {
  const response = await fetch(`http://127.0.0.1:${port.toString()}${urlPath}`)
  return {
    status: response.status,
    text: await response.text(),
    contentType: response.headers.get('content-type') ?? '',
  }
}

// fetch は `..` を正規化して送るので、生のパスは node:http の request で送る
async function requestRawPath(port: number, rawPath: string): Promise<{ status: number, text: string }> {
  return new Promise((resolve, reject) => {
    const client = request({ host: '127.0.0.1', port, path: rawPath }, (response) => {
      let text = ''
      response.setEncoding('utf8')
      response.on('data', (chunk: string) => { text += chunk })
      response.on('end', () => { resolve({ status: response.statusCode ?? 0, text }) })
    })
    client.on('error', reject)
    client.end()
  })
}

describe('startServer', () => {
  let workDir: string
  let distDir: string
  let server: Server | undefined
  let port: number

  beforeAll(async () => {
    workDir = await mkdtemp(path.join(tmpdir(), 'pecotv-server-'))
    distDir = path.join(workDir, 'dist')
    await mkdir(distDir, { recursive: true })
    await writeFile(path.join(distDir, 'index.html'), '<html><body>index</body></html>', 'utf8')
    await writeFile(path.join(distDir, 'main.js'), 'console.log("hi")', 'utf8')
    await writeFile(path.join(distDir, 'style.css'), 'body { color: red }', 'utf8')
  })

  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true })
  })

  afterEach(async () => {
    if (!server) {
      return
    }

    await new Promise<void>((resolve) => { server!.close(() => { resolve() }) })
    server = undefined
  })

  it('ルート（/）にアクセスすると、index.html を text/html で返す', async () => {
    await explains('スライドの配信用サーバー `startServer` のテストです。ルート（`/`）へアクセスすると、`index.html` の内容を `text/html` で返すことを確認します。')
    port = 39_001
    server = await step('サーバーを起動する', async () => await startServer(distDir, port, silentLogger))
    const r = await step('ルートを要求する', async () => await fetchText(port, '/'))
    stepSync('ステータス・本文・Content-Type を比べる', () => {
      expect(r.status).toBe(200)
      expect(r.text).toContain('index')
      expect(r.contentType).toContain('text/html')
    })
  })

  it('存在するファイルには、拡張子に応じた Content-Type を付けて返す', async () => {
    await explains('`.js` と `.css` のファイルを要求した場合のテストです。拡張子に応じた `Content-Type`（`javascript` と `css`）が付いて返ることを確認します。')
    port = 39_002
    server = await step('サーバーを起動する', async () => await startServer(distDir, port, silentLogger))
    const { js, css } = await step('js と css のファイルを要求する', async () => ({
      js: await fetchText(port, '/main.js'),
      css: await fetchText(port, '/style.css'),
    }))
    stepSync('ステータスと Content-Type を比べる', () => {
      expect(js.status).toBe(200)
      expect(js.contentType).toContain('javascript')
      expect(css.contentType).toContain('css')
    })
  })

  it('クエリ文字列が付いた URL でも、クエリを除いてファイルを返す', async () => {
    await explains('`/main.js?v=2` のようにクエリ文字列が付いた URL を要求した場合に、クエリを取り除いたファイルが返り、ステータスが 200 になることを確認します。')
    port = 39_003
    server = await step('サーバーを起動する', async () => await startServer(distDir, port, silentLogger))
    const r = await step('クエリ付きのファイルを要求する', async () => await fetchText(port, '/main.js?v=2'))
    stepSync('クエリ付きでも 200 が返ったかを見る', () => {
      expect(r.status).toBe(200)
    })
  })

  it('拡張子がなく存在しないパスには、index.html を返す', async () => {
    await explains('拡張子がなく、存在しないパス（`/5/3`）を要求した場合のテストです。SPA のルーティングのために、`index.html` が `text/html` で返ることを確認します。')
    port = 39_004
    server = await step('サーバーを起動する', async () => await startServer(distDir, port, silentLogger))
    const r = await step('拡張子のない存在しないパスを要求する', async () => await fetchText(port, '/5/3'))
    stepSync('ステータス・本文・Content-Type を比べる', () => {
      expect(r.status).toBe(200)
      expect(r.text).toContain('index')
      expect(r.contentType).toContain('text/html')
    })
  })

  it('拡張子があり存在しないパスには、404 を返す', async () => {
    await explains('拡張子があり、存在しないファイル（`/missing.png`）を要求した場合に、ステータス 404 と `Not found` を返すことを確認します。')
    port = 39_005
    server = await step('サーバーを起動する', async () => await startServer(distDir, port, silentLogger))
    const r = await step('存在しないファイルを要求する', async () => await fetchText(port, '/missing.png'))
    stepSync('404 と Not found の本文を見る', () => {
      expect(r.status).toBe(404)
      expect(r.text).toBe('Not found')
    })
  })

  it('index.html も存在しない場合は、404 を返す', async () => {
    await explains('配信するディレクトリに `index.html` が存在しない場合のテストです。拡張子のない存在しないパスを要求しても、ステータス 404 を返すことを確認します。')
    const emptyDir = path.join(workDir, 'empty-dist')
    await step('index.html の無いディレクトリを作る', async () => {
      await mkdir(emptyDir, { recursive: true })
    })
    port = 39_006
    server = await step('サーバーを起動する', async () => await startServer(emptyDir, port, silentLogger))
    const r = await step('存在しないパスを要求する', async () => await fetchText(port, '/whatever'))
    stepSync('index.html が無いときの 404 を見る', () => {
      expect(r.status).toBe(404)
    })
  })

  it('拡張子から種類を判定できないファイルには、application/octet-stream を付けて返す', async () => {
    await explains('未知の拡張子（`.zzz`）のファイルを要求した場合のテストです。ステータス 200 で、`Content-Type` が `application/octet-stream` になることを確認します。')
    const unknownExtPath = path.join(distDir, 'data.zzz')
    await step('未知の拡張子のファイルを書く', async () => {
      await writeFile(unknownExtPath, 'binary', 'utf8')
    })
    port = 39_007
    server = await step('サーバーを起動する', async () => await startServer(distDir, port, silentLogger))
    const r = await step('未知の拡張子のファイルを要求する', async () => await fetchText(port, '/data.zzz'))
    stepSync('ステータスと Content-Type を比べる', () => {
      expect(r.status).toBe(200)
      expect(r.contentType).toContain('application/octet-stream')
    })
  })

  it('ルートを要求すると、ステータス 200 で応答する', async () => {
    await explains('ルート（`/`）を要求した場合のテストです。ステータス 200 で応答することを確認します。')
    port = 39_008
    server = await step('サーバーを起動する', async () => await startServer(distDir, port, silentLogger))
    // raw socket request で、HTTP/1.0 の URL 無し相当を再現するのは難しい。
    // そのため、root request が動くことだけを確認する。
    // null 合体の既定値 '/' の分岐は、単体で coverage を達成する。
    const r = await step('ルートを要求する', async () => await fetchText(port, '/'))
    stepSync('ルートが 200 で応答したかを見る', () => {
      expect(r.status).toBe(200)
    })
  })

  it('ポートに 0 を指定した場合は、OS が割り当てた実際のポートで配信し、address() から取得できる', async () => {
    await explains('ポートに 0 を指定して起動した場合のテストです。OS が割り当てた実際のポートが `address()` から取得でき、そのポートでルートにアクセスできることを確認します。')
    server = await step('ポート 0 でサーバーを起動する', async () => await startServer(distDir, 0, silentLogger))
    const started = server
    const address = stepSync('割り当てられたアドレスを取得する', () => started.address())
    if (address === null || typeof address !== 'object') throw new Error('AddressInfo が取れません')
    const r = await step('割り当てられたポートでルートを要求する', async () => await fetchText(address.port, '/'))
    stepSync('ポートとステータスを比べる', () => {
      expect(address.port).toBeGreaterThan(0)
      expect(r.status).toBe(200)
    })
  })

  it('ポートがすでに使用されている場合は、EADDRINUSE で失敗する', async () => {
    await explains('同じポートで 2 つ目のサーバーを起動する場合のテストです。待ち続けずに、`EADDRINUSE` のエラーで失敗することを確認します。')
    // 占有ポートは固定値でなく ephemeral bind の実ポートを使う (固定値だと他プロセスの
    // 先行占有でテスト自体が落ちる)。
    server = await step('ポート 0 でサーバーを起動する', async () => await startServer(distDir, 0, silentLogger))
    const started = server
    const address = stepSync('割り当てられたアドレスを取得する', () => started.address())
    if (address === null || typeof address !== 'object') throw new Error('AddressInfo が取れません')
    // listen 失敗を reject で完結させる設計の回帰テスト。
    // プロセスに uncaughtException リスナーが居るかで、挙動が変わらない。
    // リスナーは dom-to-pptx の Emscripten ランタイムが登録する。
    await step('使用中のポートで 2 つ目のサーバーを起動して失敗を確かめる', async () => {
      await expect(startServer(distDir, address.port, silentLogger)).rejects.toMatchObject({ code: 'EADDRINUSE' })
    })
  })

  it('`..` を含む要求には、dist の外のファイルを返さず 404 を返す', async () => {
    await explains('親ディレクトリを指す `..` を含むパスを要求した場合のテストです。配信するディレクトリの外のファイルは返さず、ステータス 404 を返すことを確認します。')
    await step('配信ディレクトリの外にファイルを書く', async () => {
      await writeFile(path.join(workDir, 'outside.txt'), 'outside-secret', 'utf8')
    })
    server = await step('ポート 0 でサーバーを起動する', async () => await startServer(distDir, 0, silentLogger))
    const started = server
    const address = stepSync('割り当てられたアドレスを取得する', () => started.address())
    if (address === null || typeof address !== 'object') throw new Error('AddressInfo が取れません')
    const responses = await step('`..` を含むパスを要求する', async () => await Promise.all(['/../outside.txt', '/a/../../outside.txt', '/../dist/../outside.txt'].map(async rawPath => await requestRawPath(address.port, rawPath))))
    stepSync('外のファイルが 404 で隠れたかを見る', () => {
      for (const r of responses) {
        expect(r.status).toBe(404)
        expect(r.text).not.toContain('outside-secret')
      }
    })
  })

  it('拡張子の無い `..` の要求にも、index.html を返さず 404 を返す', async () => {
    await explains('拡張子がなく `..` を含むパス（`/../../etc`）を要求した場合のテストです。`index.html` を返さず、ステータス 404 を返すことを確認します。')
    server = await step('ポート 0 でサーバーを起動する', async () => await startServer(distDir, 0, silentLogger))
    const started = server
    const address = stepSync('割り当てられたアドレスを取得する', () => started.address())
    if (address === null || typeof address !== 'object') throw new Error('AddressInfo が取れません')
    const r = await step('拡張子の無い `..` のパスを要求する', async () => await requestRawPath(address.port, '/../../etc'))
    stepSync('拡張子の無い .. が 404 になったかを見る', () => {
      expect(r.status).toBe(404)
    })
  })

  it('dist 自身に正規化される要求 (`/.`・`//`) は 404 を返す', async () => {
    await explains('配信するディレクトリ自身を指すパス（`/.`・`/./`・`//`）を要求した場合のテストです。ステータス 404 と `Not found` を返すことを確認します。')
    server = await step('ポート 0 でサーバーを起動する', async () => await startServer(distDir, 0, silentLogger))
    const started = server
    const address = stepSync('割り当てられたアドレスを取得する', () => started.address())
    if (address === null || typeof address !== 'object') throw new Error('AddressInfo が取れません')
    const responses = await step('配信ディレクトリ自身を指すパスを要求する', async () => await Promise.all(['/.', '/./', '//'].map(async rawPath => await requestRawPath(address.port, rawPath))))
    stepSync('配信ディレクトリ自身への要求が 404 になったかを見る', () => {
      for (const r of responses) {
        expect(r.status).toBe(404)
        expect(r.text).toBe('Not found')
      }
    })
  })

  it('ループバック (127.0.0.1) だけで待ち受ける', async () => {
    await explains('サーバーの待ち受けアドレスのテストです。ループバックアドレス（`127.0.0.1`）だけで待ち受けることを確認します。')
    server = await step('ポート 0 でサーバーを起動する', async () => await startServer(distDir, 0, silentLogger))
    const started = server
    const address = stepSync('割り当てられたアドレスを取得する', () => started.address())
    if (address === null || typeof address !== 'object') throw new Error('AddressInfo が取れません')
    stepSync('待ち受けアドレスを比べる', () => {
      expect(address.address).toBe('127.0.0.1')
    })
  })

  it('起動時に console.log へ出力しない', async () => {
    await explains('サーバーを起動した場合のテストです。標準出力を汚さないように、`console.log` が呼ばれないことを確認します。')
    const spy = stepSync('console.log を監視する', () => vi.spyOn(console, 'log').mockImplementation(() => { /* noop */ }))
    try {
      server = await step('ポート 0 でサーバーを起動する', async () => await startServer(distDir, 0, silentLogger))
      stepSync('console.log が呼ばれていないかを比べる', () => {
        expect(spy).not.toHaveBeenCalled()
      })
    }
    finally {
      spy.mockRestore()
    }
  })

  it('サーバーの起動後にエラーが発生した場合は、握りつぶさずに logger.error へ出力する', async () => {
    await explains('起動後のサーバーでエラーが発生する場合のテストです。エラーのメッセージ（`socket boom`）を含む内容が `logger.error` に出力されることを確認します。')
    const logger = { error: vi.fn() }
    server = await step('ポート 0 でサーバーを起動する', async () => await startServer(distDir, 0, logger))
    const started = server
    stepSync('サーバーにエラーを発生させる', () => {
      started.emit('error', new Error('socket boom'))
    })
    stepSync('logger.error の呼び出しを比べる', () => {
      expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('socket boom'))
    })
  })
})

describe('resolveBoundPort', () => {
  it('address() がポートを含む場合は、そのポートを返す', async () => {
    await explains('実際のポートを求める `resolveBoundPort` のテストです。`address()` がポート（45678）を含む場合に、要求したポートではなくそのポートを返すことを確認します。')
    const fake = { address: () => ({ port: 45_678, address: '127.0.0.1', family: 'IPv4' }) } as unknown as Server
    const resolved = stepSync('ポートを含む address() の偽のサーバーでポートを求める', () => resolveBoundPort(fake, 4001))
    stepSync('ポートを比べる', () => {
      expect(resolved).toBe(45_678)
    })
  })

  it('address() がポートを含まない場合は、要求したポートを返す', async () => {
    await explains('`address()` が `null` を返す場合のテストです。要求したポート（4001）をそのまま返すことを確認します。')
    const fake = { address: () => null } as unknown as Server
    const resolved = stepSync('address() が null の偽のサーバーでポートを求める', () => resolveBoundPort(fake, 4001))
    stepSync('ポートを比べる', () => {
      expect(resolved).toBe(4001)
    })
  })

  it('要求したポートが 0 で、実際のポートも取得できない場合は、例外が発生する', async () => {
    await explains('要求したポートが 0 で、`address()` も `null` を返す場合のテストです。`cannot resolve the bind port of the dist server` を含むメッセージの例外が発生することを確認します。')
    const fake = { address: () => null } as unknown as Server
    stepSync('要求したポートが 0 のときの例外を確かめる', () => {
      expect(() => resolveBoundPort(fake, 0)).toThrow('cannot resolve the bind port of the dist server')
    })
  })
})
