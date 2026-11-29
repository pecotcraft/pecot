// CUJ: MCP クライアントが `node dist/main.js` へ stdio で接続する。
//
// 利用者が npx で起動するのと同じ dist/main.js を、実際に spawn して検証する。
// unit テストは InMemoryTransport 越しにしか見られない。
// そのため、stdout 汚染 (console.log の混入) と、終了処理の退行を見つけられるのは、このテストだけになる。
//
// 起動条件 (env・transport・stderr の扱い) は tests/_helpers/mcp-stdio.ts に集約する。
// ツール呼び出しを見る mcp-tools.test.ts と共有する。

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
import { step, stepSync } from '../_helpers/step.js'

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

describe('MCP サーバ (stdio)', () => {
  // 2025 系の握手 (initialize) を直接見るテスト。2026-07-28 での接続は下の別ケースが担う。
  it('`initialize` が成功し、サーバー情報に `pecotv` の名前と `plugin.json` の版を返す', async () => {
    await explains('`pecotv mcp` の標準入出力での接続のテストです。クライアントが接続して `initialize` を送った場合に、サーバー情報の名前が `pecotv`、版が `plugin.json` の `version` と一致することを確認します。')
    const transport = makeTransport()
    const readStderr = drainStderr(transport.stderr)
    const transportErrors: Readonly<Error>[] = []
    // eslint-disable-next-line unicorn/prefer-add-event-listener -- SDK の Transport は onerror で通知する
    transport.onerror = (error: Readonly<Error>) => {
      transportErrors.push(error)
    }
    const client = new AttachingClient({ name: 'pecotv-e2e', version: '0.0.0' })

    try {
      await step('initialize でサーバにつなぐ', () => client.connect(transport, { timeout: REQUEST_TIMEOUT_MS }))

      stepSync('サーバー情報の名前と版を比べる', () => {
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
    // serveStdio は、2025 系と 2026-07-28 系の両方に応答する。
    // 上の initialize のテストは 2025 系の握手専用。
    // そこで、pin した 2026-07-28 のクライアントで、実プロセスへの接続を別に確かめる。
    const transport = makeTransport()
    const readStderr = drainStderr(transport.stderr)
    const client = new AttachingClient(
      { name: 'pecotv-e2e-2026', version: '0.0.0' },
      { versionNegotiation: { mode: { pin: '2026-07-28' } } },
    )

    try {
      await step('2026-07-28 に固定してサーバにつなぐ', () => client.connect(transport, { timeout: REQUEST_TIMEOUT_MS }))

      stepSync('合意したプロトコルの版とサーバー情報を比べる', () => {
        expect(client.getNegotiatedProtocolVersion(), `子プロセス stderr: ${readStderr()}`).toBe('2026-07-28')
        expect(client.getServerVersion()).toMatchObject({
          name: MCP_SERVER_NAME,
          version: loadVersionFromPluginJson(PLUGIN_MANIFEST),
        })
      })
      const listed = await step('ツールの一覧を取る', () => client.listTools(undefined, { timeout: REQUEST_TIMEOUT_MS }))
      stepSync('ツールの件数を比べる', () => {
        expect(listed.tools).toHaveLength(allTools().length)
      })
    }
    finally {
      await client.close()
    }
  }, 30_000)

  it('`client.close()` を呼ぶと、`SIGTERM` を待たずにサーバーが自分で終了する', async () => {
    await explains('`pecotv mcp` の終了のテストです。クライアントが `client.close()` を呼んだ場合に、`SIGTERM` を待たず、制限時間内にサーバーのプロセスが終了することを確認します。')
    const transport = makeTransport()
    const readStderr = drainStderr(transport.stderr)
    const client = new AttachingClient({ name: 'pecotv-e2e', version: '0.0.0' })
    await step('閉じる前のサーバへつなぐ', () => client.connect(transport, { timeout: REQUEST_TIMEOUT_MS }))

    const { pid } = transport
    stepSync('サーバーのプロセス番号を比べる', () => {
      expect(typeof pid).toBe('number')
    })

    const start = performance.now()
    await step('クライアントを閉じる', () => client.close())
    const elapsed = performance.now() - start

    stepSync('SIGTERM を待たずにサーバーが終了したことを比べる', () => {
      // SDK の close は stdin を閉じてから 2000ms 待ち、生きていれば SIGTERM を撃つ。
      // 2000ms 未満で返る = stdin の EOF だけで自力終了したということ。
      expect(elapsed, `子プロセス stderr: ${readStderr()}`).toBeLessThan(SELF_EXIT_BUDGET_MS)
      expect(typeof pid === 'number' && isReaped(pid)).toBe(true)
    })
  }, 30_000)

  // initialize を生で送る 2025 系専用のテスト (2026-07-28 は initialize を使わない)。
  it('標準出力に JSON-RPC 以外の文字列を出さない', async () => {
    // SDK Client 経由では非 JSON 行が捨てられて検出できないため、生 spawn で stdout を丸ごと回収する。
    await explains('`pecotv mcp` の標準出力のテストです。`initialize` を送った場合に、標準出力の各行がすべて `jsonrpc: 2.0` を持つ JSON として読め、終了コードが 0 であることを確認します。')
    const child = stepSync('MCP のサーバを生のプロセスで起動する', () =>
      spawn(process.execPath, [CLI_DIST], {
        env: serverEnvironment(),
        cwd: CLI_ROOT,
        stdio: ['pipe', 'pipe', 'pipe'],
      }))

    let stdout = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk
    })
    const readStderr = drainStderr(child.stderr)
    const exited = new Promise<number | undefined>((resolve) => {
      child.once('close', (code: number | null) => {
        resolve(code ?? undefined)
      })
    })

    let exitCode: number | undefined
    try {
      await step('initialize を送って応答を待つ', async () => {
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
          expect(stdout).toContain('\n')
        }, { timeout: REQUEST_TIMEOUT_MS })
      })
    }
    finally {
      exitCode = await step('標準入力を閉じてサーバーの終了を待つ', async () => {
        child.stdin.end()
        return await exited
      })
      attachOutput('MCP サーバ（生の stdin 入力）', exitCode, stdout, readStderr())
    }

    stepSync('stdin の EOF での終了コード 0 を比べる', () => {
      // serve.ts の exit code 規約は、0 が正常終了。
      // stdin の EOF だけで 0 終了することを pin する。
      expect(exitCode, `子プロセス stderr: ${readStderr()}`).toBe(0)
    })

    stepSync('標準出力の各行が JSON-RPC であることを比べる', () => {
      // 空白のみの行も汚染として扱うため trim() では判定しない (JSON.parse('  ') は throw する)。
      // 落とすのは改行のみで生じる空文字列だけ。
      const lines = stdout.split('\n').filter(line => line !== '')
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
    it('`server/discover` の直後に同じ接続から `initialize` が来ても、`initialize` と `tools/call` に応答する', async () => {
      await explains('`pecotv mcp` の接続の手順のテストです。`server/discover` の応答を待つ場合と待たない場合の両方で、続く `initialize` と `tools/call` に応答し、終了コード 0 で終わることを確認します。')
      const child = stepSync('MCP のサーバを生のプロセスで起動する', () =>
        spawn(process.execPath, [CLI_DIST], {
          env: serverEnvironment(),
          cwd: CLI_ROOT,
          stdio: ['pipe', 'pipe', 'pipe'],
        }))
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
      const clientInfo = { name: 'pecotv-e2e-discover', version: '0.0.0' }
      const responseOf = async (id: number): Promise<Record<string, unknown>> => {
        await vi.waitFor(() => {
          expect(responses.has(id), `id ${String(id)} の応答がありません。子プロセス stderr: ${readStderr()}`).toBe(true)
        }, { timeout: REQUEST_TIMEOUT_MS })
        return responses.get(id) ?? {}
      }

      let exitCode: number | undefined
      try {
        await step('server/discover を送る', async () => {
          send({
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
          if (waitForDiscover) await responseOf(1)
        })
        const initialized = await step('同じ接続で initialize を送る', async () => {
          send({
            id: 2,
            method: 'initialize',
            params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo },
          })
          return await responseOf(2)
        })
        stepSync('initialize の応答を比べる', () => {
          expect(initialized['result']).toMatchObject({
            protocolVersion: '2025-11-25',
            serverInfo: { name: MCP_SERVER_NAME },
          })
        })

        const called = await step('tools/call を送る', async () => {
          send({ method: 'notifications/initialized' })
          send({ id: 3, method: 'tools/call', params: { name: 'slide_lint', arguments: { dir: path.join(CLI_ROOT, 'no-such-dir-1228') } } })
          return await responseOf(3)
        })
        stepSync('tools/call の応答を比べる', () => {
          expect(called['result']).toMatchObject({
            isError: true,
            structuredContent: { kind: 'dir-not-found' },
          })
        })
      }
      finally {
        exitCode = await step('標準入力を閉じてサーバーの終了を待つ', async () => {
          child.stdin.end()
          return await exited
        })
        attachOutput('MCP サーバ（server/discover と initialize）', exitCode, JSON.stringify(responses.values().toArray(), undefined, 2), readStderr())
      }
      stepSync('discover 後の initialize での終了コード 0 を比べる', () => {
        expect(exitCode, `子プロセス stderr: ${readStderr()}`).toBe(0)
      })
    }, 30_000)
  })
})
