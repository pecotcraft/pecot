// CUJ: MCP クライアントが `node dist/main.js` へ stdio で接続する。実 spawn でしか見られない stdout 汚染（console.log の混入）と終了処理の退行を見る。
// 起動条件は tests/_helpers/mcp-stdio.ts に集約し、mcp-tools.test.ts と共有する。

/* eslint-disable security/detect-non-literal-fs-filename */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { performance } from 'node:perf_hooks'

import { AttachingClient } from '../_helpers/attaching-client.js'
import { LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import {
  CLI_DIST,
  CLI_ROOT,
  PLUGIN_MANIFEST,
  drainStderr,
  isReaped,
  makeTransport,
  serverEnvironment,
} from '../_helpers/mcp-stdio.js'
import { attachOutput } from '../_helpers/attach.js'
import { MCP_SERVER_NAME } from '../../src/mcp/server.js'
import { allTools } from '../../src/mcp/tools/index.js'
import { loadVersionFromPluginJson } from '../../src/version.js'
import { isRecord } from '../_helpers/records.js'
import { explains } from '../_helpers/explains.js'
import { givenStep, givenStepSync, step, thenStep, thenStepSync, whenStep } from '../_helpers/step.js'

/**
SDK の request timeout。既定の 60s だと hang したときに it の timeout まで待たされる。
*/
const REQUEST_TIMEOUT_MS = 15_000

/**
client.close() が、SIGTERM の掃除を使わずに終わる上限 (SDK の close は 2000ms 待ってから kill する)。
*/
const SELF_EXIT_BUDGET_MS = 2000

beforeAll(() => {
  if (!existsSync(CLI_DIST)) {
    throw new Error(`cli dist が存在しません: ${CLI_DIST}\n先に \`pnpm build\` を実行してください`)
  }
})

/**
子プロセスの stdout を 1 行 1 JSON として読み、id ごとの応答を溜める。
*/
function createResponseCollector(): { readonly responses: Map<number, Record<string, unknown>>, readonly push: (chunk: string) => void } {
  const responses = new Map<number, Record<string, unknown>>()
  let buffer = ''
  return {
    responses,
    push: (chunk) => {
      buffer += chunk
      for (let newline = buffer.indexOf('\n'); newline >= 0; newline = buffer.indexOf('\n')) {
        const line = buffer.slice(0, newline)
        buffer = buffer.slice(newline + 1)
        const parsed: unknown = JSON.parse(line)
        if (isRecord(parsed) && typeof parsed['id'] === 'number') responses.set(parsed['id'], parsed)
      }
    },
  }
}

/**
server/discover に続けて initialize が届く順序。応答を待つ場合と待たない場合の両方を通す。
*/
const DISCOVER_THEN_INITIALIZE: readonly (readonly [label: string, waitForDiscover: boolean])[] = [
  ['discover の応答を待たずに', false],
  ['discover の応答を待ってから', true],
]

/**
生のプロセスで MCP のサーバを起動し、送受信の道具を返す。
*/
function startRawServer() {
  const child = spawn(process.execPath, [CLI_DIST], {
    env: serverEnvironment(),
    cwd: CLI_ROOT,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const collector = createResponseCollector()
  const { responses } = collector
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', collector.push)
  const readStderr = drainStderr(child.stderr)
  const exited = new Promise<number | undefined>((resolve) => {
    child.once('close', (code: number | null) => {
      resolve(code ?? undefined)
    })
  })
  const send = (message: Readonly<Record<string, unknown>>): void => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
  }
  const responseOf = async (id: number): Promise<Record<string, unknown>> => {
    await vi.waitFor(() => {
      expect(responses.has(id), `id ${String(id)} の応答がありません。子プロセス stderr: ${readStderr()}`).toBe(true)
    }, { timeout: REQUEST_TIMEOUT_MS })
    return responses.get(id) ?? {}
  }
  return { child, responses, readStderr, exited, send, responseOf }
}
type RawServer = ReturnType<typeof startRawServer>

/**
標準入力を閉じてサーバーの終了を待ち、終了コードを返す。
*/
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- ChildProcess は mutable
async function closeServer(server: RawServer): Promise<number | undefined> {
  server.child.stdin.end()
  const exitCode = await server.exited
  attachOutput('MCP サーバ（server/discover と initialize）', exitCode, JSON.stringify(server.responses.values().toArray(), undefined, 2), server.readStderr())
  return exitCode
}

describe('MCP サーバ (stdio)', () => {
  // 2025 系の握手 (initialize) を直接見るテスト。2026-07-28 での接続は下の別ケースが担う。
  it('`initialize` が成功し、サーバー情報に `pecotv` の名前と `plugin.json` の版を返す', async () => {
    await explains('`pecotv mcp` の標準入出力での接続のテストです。クライアントが接続して `initialize` を送った場合に、サーバー情報の名前が `pecotv`、版が `plugin.json` の `version` と一致することを確認します。')
    const { transport, readStderr, transportErrors, client } = givenStepSync('サーバへつなぐ前のクライアントがある', () => {
      const transport = makeTransport()
      const readStderr = drainStderr(transport.stderr)
      const transportErrors: Readonly<Error>[] = []
      // eslint-disable-next-line unicorn/prefer-add-event-listener -- SDK の Transport は onerror で通知する
      transport.onerror = (error: Readonly<Error>) => {
        transportErrors.push(error)
      }
      const client = new AttachingClient({ name: 'pecotv-e2e', version: '0.0.0' })
      return { transport, readStderr, transportErrors, client }
    })

    try {
      await whenStep('initialize でサーバにつなぐ', () => client.connect(transport, { timeout: REQUEST_TIMEOUT_MS }))

      thenStepSync('サーバー情報の名前と版が plugin.json の値と一致し、子プロセスの通信エラーは無い', () => {
        // 版数はリテラル固定にせず plugin.json から読む (リリース bump で壊さない)。
        expect(client.getServerVersion()).toMatchObject({
          name: MCP_SERVER_NAME,
          version: loadVersionFromPluginJson(PLUGIN_MANIFEST),
        })
        expect(transportErrors, `子プロセス stderr: ${readStderr()}`).toEqual([])
      })
    }
    finally {
      await client.close()
    }
  }, 30_000)

  it('プロトコルの版 `2026-07-28` で接続でき、`tools/list` が登録したツールの件数を返す', async () => {
    await explains('`pecotv mcp` のプロトコルの版の指定のテストです。`2026-07-28` を指定して接続した場合に、その版で接続でき、`tools/list` が登録したツールの件数を返すことを確認します。')
    // serveStdio は 2025 系と 2026-07-28 系の両方に応答する。initialize のテストは 2025 系の握手専用なので、pin したクライアントで別に確かめる。
    const { transport, readStderr, client } = givenStepSync('2026-07-28 に固定したクライアントがある', () => {
      const transport = makeTransport()
      const readStderr = drainStderr(transport.stderr)
      const client = new AttachingClient(
        { name: 'pecotv-e2e-2026', version: '0.0.0' },
        { versionNegotiation: { mode: { pin: '2026-07-28' } } },
      )
      return { transport, readStderr, client }
    })

    try {
      await whenStep('2026-07-28 に固定してサーバにつなぐ', () => client.connect(transport, { timeout: REQUEST_TIMEOUT_MS }))

      thenStepSync('合意したプロトコルの版が 2026-07-28 で、サーバー情報が名前と版を返す', () => {
        expect(client.getNegotiatedProtocolVersion(), `子プロセス stderr: ${readStderr()}`).toBe('2026-07-28')
        expect(client.getServerVersion()).toMatchObject({
          name: MCP_SERVER_NAME,
          version: loadVersionFromPluginJson(PLUGIN_MANIFEST),
        })
      })
      await thenStep('tools/list が登録したツールの件数を返す', async () => {
        const listed = await step('ツールの一覧を取る', () => client.listTools(undefined, { timeout: REQUEST_TIMEOUT_MS }))
        expect(listed.tools).toHaveLength(allTools().length)
      })
    }
    finally {
      await client.close()
    }
  }, 30_000)

  it('`client.close()` を呼ぶと、`SIGTERM` を待たずにサーバーが自分で終了する', async () => {
    await explains('`pecotv mcp` の終了のテストです。クライアントが `client.close()` を呼んだ場合に、`SIGTERM` を待たず、制限時間内にサーバーのプロセスが終了することを確認します。')
    const { client, pid, readStderr } = await givenStep('サーバへつないだクライアントがある', async () => {
      const transport = makeTransport()
      const readStderr = drainStderr(transport.stderr)
      const client = new AttachingClient({ name: 'pecotv-e2e', version: '0.0.0' })
      await client.connect(transport, { timeout: REQUEST_TIMEOUT_MS })
      return { client, pid: transport.pid, readStderr }
    })
    const elapsed = await whenStep('クライアントを閉じる', async () => {
      const start = performance.now()
      await client.close()
      return performance.now() - start
    })
    thenStepSync('サーバーのプロセス番号が数値で、SIGTERM を待たずにサーバーが終了する', () => {
      expect(typeof pid).toBe('number')
      // SDK の close は stdin を閉じてから 2000ms 待ち、生きていれば SIGTERM を撃つ。2000ms 未満で返る = stdin の EOF だけで自力終了したということ。
      expect(elapsed, `子プロセス stderr: ${readStderr()}`).toBeLessThan(SELF_EXIT_BUDGET_MS)
      expect(typeof pid === 'number' && isReaped(pid)).toBe(true)
    })
  }, 30_000)

  // initialize を生で送る 2025 系専用のテスト (2026-07-28 は initialize を使わない)。
  it('標準出力に JSON-RPC 以外の文字列を出さない', async () => {
    // SDK Client 経由では非 JSON 行が捨てられて検出できないため、生 spawn で stdout を丸ごと回収する。
    await explains('`pecotv mcp` の標準出力のテストです。`initialize` を送った場合に、標準出力の各行がすべて `jsonrpc: 2.0` を持つ JSON として読め、終了コードが 0 であることを確認します。')
    const { child, output, readStderr, exited } = givenStepSync('生のプロセスで起動した MCP のサーバがある', () => {
      const child = spawn(process.execPath, [CLI_DIST], {
        env: serverEnvironment(),
        cwd: CLI_ROOT,
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      const output = { stdout: '' }
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => {
        output.stdout += chunk
      })
      const readStderr = drainStderr(child.stderr)
      const exited = new Promise<number | undefined>((resolve) => {
        child.once('close', (code: number | null) => {
          resolve(code ?? undefined)
        })
      })
      return { child, output, readStderr, exited }
    })

    const exitCode = await whenStep('initialize を送り、標準入力を閉じてサーバーの終了を待つ', async () => {
      let exitCode: number | undefined
      try {
        child.stdin.write(`${JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: LATEST_PROTOCOL_VERSION,
            capabilities: {},
            clientInfo: { name: 'pecotv-e2e-raw', version: '0.0.0' },
          },
        })}\n`)
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`)

        await vi.waitFor(() => {
          expect(output.stdout).toContain('\n')
        }, { timeout: REQUEST_TIMEOUT_MS })
      }
      finally {
        child.stdin.end()
        exitCode = await exited
        attachOutput('MCP サーバ（生の stdin 入力）', exitCode, output.stdout, readStderr())
      }
      return exitCode
    })

    thenStepSync('stdin の EOF だけで終了コード 0 になる', () => {
      // serve.ts の exit code 規約は、0 が正常終了。
      expect(exitCode, `子プロセス stderr: ${readStderr()}`).toBe(0)
    })

    thenStepSync('標準出力の各行が JSON-RPC として読める', () => {
      // 空白のみの行も汚染として扱うため trim() では判定しない (JSON.parse('  ') は throw する)。落とすのは改行のみで生じる空文字列だけ。
      const lines = output.stdout.split('\n').filter(line => line !== '')
      expect(lines.length).toBeGreaterThan(0)
      for (const line of lines) {
        // 非 JSON 行があればここで throw する = stdout 汚染の検知。
        const parsed: unknown = JSON.parse(line)
        expect(parsed).toMatchObject({ jsonrpc: '2.0' })
      }
    })
  }, 30_000)

  // Claude Code は server/discover の応答が待ち時間を超えると、同じ接続で initialize (2025-11-25) を送る。
  // 2026-07-28 の探索で始まった接続でも、2025 系の握手と tools/call に応答できなければならない。
  describe.each(DISCOVER_THEN_INITIALIZE)('server/discover に続けて同じ接続で initialize が来る (%s)', (_label, waitForDiscover) => {
    const clientInfo = { name: 'pecotv-e2e-discover', version: '0.0.0' }

    /**
    server/discover に続けて initialize を送り、initialize の応答を返す。
    */
    // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- ChildProcess は mutable
    const handshake = async (server: RawServer): Promise<Record<string, unknown>> => {
      server.send({
        id: 1,
        method: 'server/discover',
        params: {
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientInfo': clientInfo,
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      })
      if (waitForDiscover) await server.responseOf(1)
      server.send({
        id: 2,
        method: 'initialize',
        params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo },
      })
      return await server.responseOf(2)
    }

    it('`server/discover` の直後に同じ接続から `initialize` が来ても、`initialize` に応答する', async () => {
      await explains('`pecotv mcp` の接続の手順のテストです。`server/discover` の応答を待つ場合と待たない場合の両方で、続く `initialize` に 2025-11-25 の版とサーバー名で応答することを確認します。')
      const server = givenStepSync('生のプロセスで起動した MCP のサーバがある', () => startRawServer())
      try {
        const initialized = await whenStep('server/discover に続けて initialize を送る', async () => await handshake(server))

        thenStepSync('initialize が 2025-11-25 の版とサーバー名を返す', () => {
          expect(initialized['result']).toMatchObject({
            protocolVersion: '2025-11-25',
            serverInfo: { name: MCP_SERVER_NAME },
          })
        })
      }
      finally {
        await closeServer(server)
      }
    }, 30_000)

    it('`server/discover` と `initialize` の後の `tools/call` に、エラーの結果で応答する', async () => {
      await explains('`pecotv mcp` の接続の手順のテストです。`server/discover` の後に同じ接続で `initialize` を済ませた場合に、続く `tools/call` へ `dir-not-found` のエラーで応答することを確認します。')
      const server = givenStepSync('生のプロセスで起動した MCP のサーバがある', () => startRawServer())
      try {
        await givenStep('server/discover と initialize を済ませた接続がある', async () => {
          await handshake(server)
        })
        const called = await whenStep('tools/call を送る', async () => {
          server.send({ method: 'notifications/initialized' })
          server.send({ id: 3, method: 'tools/call', params: { name: 'slide_lint', arguments: { dir: path.join(CLI_ROOT, 'no-such-dir-1228') } } })
          return await server.responseOf(3)
        })

        thenStepSync('tools/call が dir-not-found のエラーを返す', () => {
          expect(called['result']).toMatchObject({
            isError: true,
            structuredContent: { kind: 'dir-not-found' },
          })
        })
      }
      finally {
        await closeServer(server)
      }
    }, 30_000)

    it('`server/discover` と `initialize` の後に標準入力を閉じると、サーバーが終了コード 0 で終了する', async () => {
      await explains('`pecotv mcp` の接続の手順のテストです。`server/discover` の後に同じ接続で `initialize` を済ませ、標準入力を閉じた場合に、サーバーが終了コード 0 で終わることを確認します。')
      const server = givenStepSync('生のプロセスで起動した MCP のサーバがある', () => startRawServer())
      try {
        await givenStep('server/discover と initialize を済ませた接続がある', async () => {
          await handshake(server)
        })
        const exitCode = await whenStep('標準入力を閉じてサーバーの終了を待つ', async () => await closeServer(server))

        thenStepSync('サーバーが終了コード 0 で終了する', () => {
          expect(exitCode, `子プロセス stderr: ${server.readStderr()}`).toBe(0)
        })
      }
      finally {
        server.child.kill()
      }
    }, 30_000)
  })
})
