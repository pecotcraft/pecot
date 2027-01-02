/**
@module-tag component-integration
*/
// serve.ts と同じく Node stream の write シグネチャを模したテストダブルを扱う。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types */
import { once } from 'node:events'
import { PassThrough, Writable } from 'node:stream'

import type { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport, McpServer } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { z } from 'zod'

import {
  executeMcpServe,
  installStdoutGuard,
  mcpServeDefaultDependencies,
  runMcpServe,
  type McpServeDependencies,
  type ProcessSignals,
} from '../serve.js'
import { createMcpServer, MCP_SERVER_NAME, type ToolDefinition } from '../server.js'
import { AttachingClient, callToolWithoutStep } from '../../../tests/_helpers/attaching-client.js'
import { isRecord } from '../../../tests/_helpers/records.js'
import { rejectionOf } from '../../../tests/_helpers/rejection.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStep, givenStepSync, thenStep, thenStepSync, whenStep, whenStepSync } from '../../../tests/_helpers/step.js'

testFeature('PV-MCP-COMMON')

type WriteCallback = (error?: Error | null) => void

interface FakeTarget {
  readonly chunks: string[]
  write(
    chunk: string | Uint8Array,
    encodingOrCallback?: BufferEncoding | WriteCallback,
    callback?: WriteCallback,
  ): boolean
}

function makeTarget(): FakeTarget {
  const chunks: string[] = []
  return {
    chunks,
    write(chunk: string | Uint8Array, encodingOrCallback?: BufferEncoding | WriteCallback, callback?: WriteCallback): boolean {
      chunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'))
      const done = typeof encodingOrCallback === 'function' ? encodingOrCallback : callback
      done?.()
      return true
    },
  }
}

/**
Writable.write の完了 (内部 _write の callback 呼び出し) まで待つ。
*/
async function writeAndFlush(stream: Writable): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    stream.write('{"jsonrpc":"2.0","id":1}\n', (error) => {
      if (error) reject(error)
      else resolve()
    })
  })
}

describe('installStdoutGuard', () => {
  it('返した Writable への書き込みだけが元の stdout へ届く', async () => {
    await explains('標準出力を保護する `installStdoutGuard` のテストです。返された `Writable` に書き込んだ内容だけが元の標準出力に届き、標準エラー出力には何も出力されないことを確認します。')
    const { stdout, stderr } = givenStepSync('空の標準出力と標準エラー出力の記録先がある', () => ({ stdout: makeTarget(), stderr: makeTarget() }))

    await whenStep('標準出力を保護し、返された Writable に JSON-RPC の行を書き込む', async () => {
      const protocolStdout = installStdoutGuard(stdout, stderr)
      await writeAndFlush(protocolStdout)
    })

    thenStepSync('書き込んだ行が元の標準出力に届き、標準エラー出力は空になる', () => {
      expect(stdout.chunks).toEqual(['{"jsonrpc":"2.0","id":1}\n'])
      expect(stderr.chunks).toEqual([])
    })
  })

  it('保護を設定した後の標準出力への書き込みは、標準エラー出力へ振り替える', async () => {
    await explains('`installStdoutGuard` を実行した後に、元の標準出力へ直接書き込んだ場合のテストです。書き込んだ内容が標準エラー出力に出力され、元の標準出力には何も届かないことを確認します。')
    const { stdout, stderr } = givenStepSync('空の標準出力と標準エラー出力の記録先がある', () => ({ stdout: makeTarget(), stderr: makeTarget() }))

    whenStepSync('標準出力を保護した後で、元の標準出力へ直接書き込む', () => {
      installStdoutGuard(stdout, stderr)
      stdout.write('console.log 相当の混入\n')
    })

    thenStepSync('書き込んだ内容が標準エラー出力へ回り、元の標準出力は空になる', () => {
      expect(stderr.chunks).toEqual(['console.log 相当の混入\n'])
      // 元の stdout には JSON-RPC 以外が一切載らない。
      expect(stdout.chunks).toEqual([])
    })
  })

  it('標準エラー出力へ振り替えた書き込みでも、完了を知らせるコールバックを呼び出す', async () => {
    await explains('標準出力への書き込みを、コールバックを付けた場合と、文字コードとコールバックを付けた場合で実行したテストです。どちらの形でもコールバックが 1 回ずつ呼び出され、内容が標準エラー出力に出力されることを確認します。')
    const { stdout, stderr } = givenStepSync('空の標準出力と標準エラー出力の記録先がある', () => ({ stdout: makeTarget(), stderr: makeTarget() }))
    const withCallback = givenStepSync('完了を知らせるコールバックがある', () => vi.fn())
    const withEncoding = givenStepSync('文字コードつきの書き込みのコールバックがある', () => vi.fn())

    whenStepSync('保護した標準出力へ、コールバック付きと文字コード付きの書き込みをする', () => {
      installStdoutGuard(stdout, stderr)
      stdout.write('a\n', withCallback)
      stdout.write('b\n', 'utf8', withEncoding)
      stdout.write('c\n')
    })

    thenStepSync('どちらのコールバックも 1 回ずつ呼ばれ、3 件の書き込みが標準エラー出力に届く', () => {
      expect(withCallback).toHaveBeenCalledTimes(1)
      expect(withEncoding).toHaveBeenCalledTimes(1)
      expect(stderr.chunks).toEqual(['a\n', 'b\n', 'c\n'])
    })
  })

  it('同じ標準出力に対して 2 回実行した場合は、1 回目と同じ Writable を返す', async () => {
    await explains('同じ標準出力に対して `installStdoutGuard` を 2 回実行した場合のテストです。2 回目も 1 回目と同じ `Writable` が返り、書き込みが元の標準出力に届いて、標準エラー出力に回らないことを確認します。')
    const { stdout, stderr } = givenStepSync('空の標準出力と標準エラー出力の記録先がある', () => ({ stdout: makeTarget(), stderr: makeTarget() }))

    const { first, second } = whenStepSync('同じ標準出力に保護を 2 回かける', () => ({ first: installStdoutGuard(stdout, stderr), second: installStdoutGuard(stdout, stderr) }))
    await whenStep('2 回目に返された Writable へ JSON-RPC の行を書き込む', async () => writeAndFlush(second))

    thenStepSync('2 回目も 1 回目と同じ Writable が返り、書き込みは元の標準出力に届いて標準エラー出力へは回らない', () => {
      expect(second).toBe(first)
      // 二重ガードだと 2 回目が「転送用 write」を元の write として束縛し、JSON-RPC が stderr に回る。
      expect(stdout.chunks).toEqual(['{"jsonrpc":"2.0","id":1}\n'])
      expect(stderr.chunks).toEqual([])
    })
  })

  it('標準出力への書き込みが失敗した場合は、標準エラー出力へ 1 行出力し、終了コードを 1 にする', async () => {
    await explains('標準出力への書き込みが `EPIPE` のように失敗した場合のテストです。標準エラー出力に `error: stdout write failed:` で始まるメッセージが出力され、終了コードが 1 になることを確認します。')
    // 実際の EPIPE は同期 throw ではなく write の callback にエラーが返る形で現れる。
    const failing = givenStepSync('書き込みが EPIPE で失敗する標準出力の記録先がある', (): FakeTarget => ({
      chunks: [],
      write(_chunk: string | Uint8Array, encodingOrCallback?: BufferEncoding | WriteCallback, callback?: WriteCallback): boolean {
        const done = typeof encodingOrCallback === 'function' ? encodingOrCallback : callback
        setImmediate(() => {
          done?.(new Error('EPIPE 相当'))
        })
        return true
      },
    }))
    const stderr = givenStepSync('空の標準エラー出力の記録先がある', () => makeTarget())

    whenStepSync('書き込みが失敗する標準出力を保護し、行を書き込む', () => {
      const protocolStdout = installStdoutGuard(failing, stderr)
      protocolStdout.write('{"jsonrpc":"2.0"}\n')
    })

    await thenStep('標準エラー出力に stdout write failed のメッセージが出て、終了コードが 1 になる', async () => {
      await vi.waitFor(() => {
        expect(stderr.chunks.join('')).toContain('error: stdout write failed: EPIPE 相当')
      })
      expect(process.exitCode).toBe(1)
    })
    process.exitCode = undefined
  })
})

/**
SIGTERM / SIGINT / 'exit' の接続先。実 process へ張ると他テストへ抜けるためテストダブルを使う。
*/
interface FakeSignals extends ProcessSignals {
  readonly listeners: Map<string, () => void>
  readonly exitCodes: number[]
}

function makeSignals(): FakeSignals {
  const listeners = new Map<string, () => void>()
  const exitCodes: number[] = []
  return {
    listeners,
    exitCodes,
    on: (event: string, listener: () => void) => {
      listeners.set(event, listener)
    },
    exit: (code: number) => {
      exitCodes.push(code)
    },
  }
}

interface Harness {
  readonly deps: McpServeDependencies
  /**
  factory (deps.createServer) が作ったインスタンス。serveStdio は接続ごとに作る。
  */
  readonly servers: McpServer[]
  readonly client: Client
  readonly clientTransport: InMemoryTransport
  readonly serverTransport: InMemoryTransport
  readonly stdin: PassThrough
  readonly stderr: FakeTarget
  readonly signals: FakeSignals
  readonly shutdownDevServers: Mock<() => void>
}

function makeHarness(overrides: Partial<McpServeDependencies> = {}): Harness {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const servers: McpServer[] = []
  const stdin = new PassThrough()
  const stderr = makeTarget()
  const signals = makeSignals()
  const shutdownDevServers = vi.fn()
  const dependencies: McpServeDependencies = {
    createServer: () => {
      const server = createMcpServer()
      servers.push(server)
      return server
    },
    createTransport: () => serverTransport,
    installStdoutGuard: () => new Writable({ write(_chunk, _encoding, callback) {
      callback()
    } }),
    stdin,
    stderr,
    shutdownDevServers,
    signals,
    ...overrides,
  }
  return {
    deps: dependencies,
    servers,
    client: new AttachingClient({ name: 'test-client', version: '0.0.0' }),
    clientTransport,
    serverTransport,
    stdin,
    stderr,
    signals,
    shutdownDevServers,
  }
}

/**
サーバーを起動し、クライアントを接続する。
*/
async function serveAndConnect(harness: Harness): Promise<ReturnType<typeof runMcpServe>> {
  const handle = runMcpServe(harness.deps)
  await harness.client.connect(harness.clientTransport)
  return handle
}

/**
止まったままのツールを持つサーバーを起動して接続し、そのツールを呼び出してハンドラが始まるまで進める。
*/
async function serveWithHangingCall() {
  const started: PromiseWithResolvers<AbortSignal> = Promise.withResolvers()
  const gate: PromiseWithResolvers<void> = Promise.withResolvers()
  const gated: ToolDefinition = {
    name: 'gated',
    config: { title: 'Test tool', description: '処理中の接続切断の検証', inputSchema: z.object({}) },
    handler: async (_arguments, call) => {
      started.resolve(call.signal)
      await gate.promise
      return { content: [] }
    },
  }
  const harness = makeHarness({ createServer: () => createMcpServer([gated]) })
  const handle = await serveAndConnect(harness)
  const pending = rejectionOf(callToolWithoutStep(harness.client, { name: 'gated', arguments: {} }))
  const signal = await started.promise
  return { harness, handle, gate, pending, signal }
}

/**
接続を閉じ、止めていた処理を再開して後片付けをする。
*/
async function releaseHangingCall(running: Awaited<ReturnType<typeof serveWithHangingCall>>): Promise<void> {
  running.gate.resolve()
  await running.pending
  await running.harness.client.close()
}

describe('runMcpServe', () => {
  it('トランスポートに接続し、クライアントから serverInfo を取得できる', async () => {
    await explains('MCP サーバーを起動する `runMcpServe` のテストです。トランスポートへ接続した後で、サーバー情報にサーバー名が含まれ、サーバーが接続済みになることを確認します。')
    const harness = givenStepSync('テスト用の依存を持つサーバーとクライアントがある', () => makeHarness())
    const handle = await whenStep('サーバーを起動し、クライアントをトランスポートへ接続する', async () => serveAndConnect(harness))
    try {
      thenStepSync('サーバー情報にサーバー名が含まれ、サーバーが接続済みになる', () => {
        expect(harness.client.getServerVersion()).toMatchObject({ name: MCP_SERVER_NAME })
        expect(harness.servers[0]?.isConnected()).toBe(true)
      })
    }
    finally {
      await harness.client.close()
      await handle.close()
    }
  })

  it('1 回の接続で作るサーバーのインスタンスは 1 つだけで、終了処理の登録も重複しない', async () => {
    await explains('`runMcpServe` で 1 回接続した場合のテストです。サーバーのインスタンスが 1 つだけ作られ、終了の通知（`SIGTERM`、`SIGINT`、`exit`）の受け取り先が 3 つだけ登録されることを確認します。')
    const harness = givenStepSync('テスト用の依存を持つサーバーとクライアントがある', () => makeHarness())
    const handle = await whenStep('サーバーを起動し、クライアントを 1 回接続する', async () => serveAndConnect(harness))
    try {
      thenStepSync('インスタンスが 1 つだけ作られ、終了の通知の受け取り先が 3 つ登録されている', () => {
        expect(harness.servers).toHaveLength(1)
        // 終了接続は factory の外で 1 回だけ (SIGTERM / SIGINT / exit)。
        expect(harness.signals.listeners.size).toBe(3)
      })
    }
    finally {
      await harness.client.close()
      await handle.close()
    }
  })

  it('標準入力が終了する前は、サーバーを接続済みのままにする', async () => {
    await explains('標準入力が終了（EOF）する前のテストです。クライアントを接続した後、標準入力を閉じていない間は、サーバーが接続済みのままになることを確認します。')
    const harness = givenStepSync('テスト用の依存を持つサーバーとクライアントがある', () => makeHarness())
    const handle = await whenStep('サーバーを起動し、クライアントをトランスポートへ接続する', async () => serveAndConnect(harness))
    try {
      thenStepSync('サーバーが接続済みになる', () => {
        expect(harness.servers[0]?.isConnected()).toBe(true)
      })
    }
    finally {
      await harness.client.close()
      await handle.close()
    }
  })

  it('標準入力が終了した場合は、開発用サーバーを停止し、接続を閉じる', async () => {
    await explains('標準入力が終了（EOF）した場合のテストです。サーバーの接続が閉じられ、開発用サーバーを停止する処理が呼び出されることを確認します。')
    const harness = givenStepSync('テスト用の依存を持つサーバーとクライアントがある', () => makeHarness())
    await givenStep('サーバーを起動し、クライアントをトランスポートへ接続してある', async () => serveAndConnect(harness))

    whenStepSync('標準入力を流して終了させる', () => {
      // 実運用では transport.start() が付ける data listener が stdin を flowing にする。
      // ここでは InMemoryTransport を使うため、明示的に resume してから EOF を起こす。
      harness.stdin.resume()
      harness.stdin.end()
    })

    await thenStep('接続が閉じられ、開発用サーバーの停止が呼び出されている', async () => {
      await vi.waitFor(() => {
        expect(harness.servers[0]?.isConnected()).toBe(false)
      })
      // 子の stdio パイプがイベントループを保持するため、dev サーバを落とさないと
      // 接続を閉じるだけでは サーバが自力終了できない。
      expect(harness.shutdownDevServers).toHaveBeenCalled()
    })
    await harness.client.close()
  })

  it('標準入力が終了する前は、処理中のハンドラの signal を中断しない', async () => {
    await explains('ツールの処理中に、標準入力が終了（EOF）する前のテストです。ハンドラに渡された `signal` が中断されていないことを確認します。')
    const running = await givenStep('止まったままのツールを呼び出し、ハンドラが signal を受け取ってある', async () => serveWithHangingCall())
    try {
      const signal = whenStepSync('ハンドラが受け取った signal を取り出す', () => running.signal)

      thenStepSync('signal が中断されていない', () => {
        expect(signal.aborted).toBe(false)
      })
    }
    finally {
      await releaseHangingCall(running)
    }
  })

  it('標準入力が終了した場合は、処理中のハンドラの signal を中断する', async () => {
    await explains('ツールの処理中に、標準入力が終了（EOF）した場合のテストです。ハンドラに渡された `signal` が、終了の後に中断されることを確認します。')
    const running = await givenStep('止まったままのツールを呼び出し、ハンドラが signal を受け取ってある', async () => serveWithHangingCall())
    try {
      whenStepSync('標準入力を流して終了させる', () => {
        running.harness.stdin.resume()
        running.harness.stdin.end()
      })

      await thenStep('ハンドラの signal が中断されている', async () => {
        await vi.waitFor(() => {
          expect(running.signal.aborted).toBe(true)
        })
      })
    }
    finally {
      await releaseHangingCall(running)
    }
  })

  it('SIGTERM と SIGINT を受け取った場合は、開発用サーバーを停止してから終了する', async () => {
    await explains('`SIGTERM` と `SIGINT` を受け取った場合のテストです。開発用サーバーを停止する処理が 2 回呼び出され、終了コードがそれぞれ 143 と 130 になることを確認します。')
    // ハンドラを登録すると既定の即終了が無効になるため、exit を自分で呼ばないと
    // シグナルを受けたまま止まらないプロセスになる。
    const harness = givenStepSync('テスト用の依存を持つサーバーとクライアントがある', () => makeHarness())
    const handle = await givenStep('サーバーを起動し、クライアントをトランスポートへ接続してある', async () => serveAndConnect(harness))
    try {
      whenStepSync('SIGTERM と SIGINT のハンドラを呼び出す', () => {
        harness.signals.listeners.get('SIGTERM')?.()
        harness.signals.listeners.get('SIGINT')?.()
      })

      thenStepSync('開発用サーバーの停止が 2 回呼び出され、終了コードが 143 と 130 になる', () => {
        expect(harness.shutdownDevServers).toHaveBeenCalledTimes(2)
        expect(harness.signals.exitCodes).toEqual([143, 130])
      })
    }
    finally {
      await harness.client.close()
      await handle.close()
    }
  })

  it('プロセスが終了する場合にも、開発用サーバーを停止する', async () => {
    await explains('プロセスの `exit` を受け取った場合のテストです。開発用サーバーを停止する処理が 1 回呼び出され、終了の再呼び出しが行われないことを確認します。')
    const harness = givenStepSync('テスト用の依存を持つサーバーとクライアントがある', () => makeHarness())
    const handle = await givenStep('サーバーを起動し、クライアントをトランスポートへ接続してある', async () => serveAndConnect(harness))
    try {
      whenStepSync('exit のハンドラを呼び出す', () => {
        harness.signals.listeners.get('exit')?.()
      })

      thenStepSync('開発用サーバーの停止が 1 回呼び出され、終了コードの呼び出しは無い', () => {
        expect(harness.shutdownDevServers).toHaveBeenCalledTimes(1)
        // 'exit' では同期処理しか動かないので、exit の呼び直しはしない。
        expect(harness.signals.exitCodes).toEqual([])
      })
    }
    finally {
      await harness.client.close()
      await handle.close()
    }
  })

  it('サーバーのインスタンス内部で発生したエラーを、標準エラー出力へ 1 行出力する', async () => {
    await explains('サーバーのインスタンスの `onerror` にエラーが通知された場合のテストです。標準エラー出力に、`error:` で始まるそのエラーのメッセージが出力されることを確認します。')
    // 不正な JSON-RPC やハンドラ不在は個別レスポンスにならず onerror にしか出てこない。
    // 拾っていないと完全沈黙になり、接続不能の分けができなくなる。
    const harness = givenStepSync('テスト用の依存を持つサーバーとクライアントがある', () => makeHarness())
    const handle = await givenStep('サーバーを起動し、クライアントをトランスポートへ接続してある', async () => serveAndConnect(harness))
    try {
      whenStepSync('インスタンスの onerror にエラーを通知する', () => {
        harness.servers[0]?.server.onerror?.(new Error('Unknown message type'))
      })

      thenStepSync('通知したエラーのメッセージが、error: 付きで標準エラー出力に出ている', () => {
        expect(harness.stderr.chunks.join('')).toContain('error: Unknown message type')
      })
    }
    finally {
      await harness.client.close()
      await handle.close()
    }
  })

  it('JSON-RPC として不正な行を受け取った場合は、標準エラー出力へ 1 行出力する', async () => {
    await explains('実際の標準入出力のトランスポートに、JSON-RPC として不正な行を書き込んだ場合のテストです。標準エラー出力に、`error:` で始まるメッセージが出力されることを確認します。')
    // 実際の StdioServerTransport を PassThrough の stdin につなぎ、不正な行を生で書き込む。
    const handle = givenStepSync('実際の標準入出力のトランスポートでサーバーを起動してある', () => {
      const harness = makeHarness({
        createTransport: (stdin, stdout) => new StdioServerTransport(stdin, stdout),
      })
      return { harness, handle: runMcpServe(harness.deps) }
    })
    try {
      whenStepSync('標準入力へ不正な行を書き込む', () => {
        handle.harness.stdin.write('{"jsonrpc":"2.0","foo":1}\n')
      })

      await thenStep('error: で始まる行が標準エラー出力に出ている', async () => {
        await vi.waitFor(() => {
          expect(handle.harness.stderr.chunks.join('')).toContain('error: ')
        })
      })
    }
    finally {
      await handle.handle.close()
    }
  })
})

/**
標準出力に書いた 1 行 1 件の応答から、指定した id の結果を待って返す。
*/
async function resultOfRequest(stdout: PassThrough, written: string[], id: number): Promise<unknown> {
  for (;;) {
    const found = written.join('').split('\n').slice(0, -1)
      .map((line): unknown => JSON.parse(line))
      .find(message => isRecord(message) && message['id'] === id)
    if (isRecord(found)) return found['result']
    await once(stdout, 'data')
  }
}

describe('runMcpServe (実 stdio transport)', () => {
  it('接続が確立した後に不正な行を受け取った場合は、標準エラー出力へ 1 件だけ出力する', async () => {
    await explains('接続の確立後に、JSON-RPC として不正な行を書き込んだ場合のテストです。同じエラーが重複して報告されず、標準エラー出力に `error:` で始まる行が 1 件だけ出力されることを確認します。')
    // 確定後の異常は serveStdio の onerror とインスタンスの onerror の両方に届くため、
    // 同じ Error を 2 回報告すると診断が重複する。
    const running = await givenStep('実際の標準入出力のトランスポートでサーバーを起動し、initialize を済ませてある', async () => {
      const harness = makeHarness({
        createTransport: (stdin, stdout) => new StdioServerTransport(stdin, stdout),
      })
      const handle = runMcpServe(harness.deps)
      harness.stdin.write(`${JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test-client', version: '0.0.0' } },
      })}\n`)
      harness.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`)
      await vi.waitFor(() => {
        if (harness.servers[0]?.isConnected() !== true) throw new Error('サーバーがまだ接続済みになっていません')
      })
      return { harness, handle }
    })
    try {
      await whenStep('標準入力へ不正な行を書き込み、エラーの行が出るのを待つ', async () => {
        running.harness.stdin.write('{"jsonrpc":"2.0","foo":1}\n')
        await vi.waitFor(() => {
          if (!running.harness.stderr.chunks.join('').includes('error: ')) throw new Error('エラーの行がまだ出ていません')
        })
        // 重複があれば直後の同期区間で 2 件目が届く。macrotask を数回回して取りこぼしを防ぐ。
        for (let turn = 0; turn < 5; turn += 1) {
          await new Promise<void>((resolve) => {
            setImmediate(resolve)
          })
        }
      })

      thenStepSync('error: で始まる行が標準エラー出力に 1 件だけ出ている', () => {
        expect(running.harness.stderr.chunks.filter(chunk => chunk.startsWith('error: '))).toHaveLength(1)
      })
    }
    finally {
      await running.handle.close()
    }
  })

  // Claude Code は server/discover の応答が待ち時間を超えると、同じ接続で initialize を送る。
  it.for([
    { name: '応答を待たない', waitForDiscover: false },
    { name: '応答を待つ', waitForDiscover: true },
  ])('`server/discover` の後に同じ接続で `initialize` を受け取っても、続くツールの呼び出しに応答する（$name 場合）', async ({ name, waitForDiscover }) => {
    await explains(`クライアントが \`server/discover\` に続けて \`initialize\` を送信する接続のテストです。\`server/discover\` の${name}場合に、\`initialize\` と \`tools/call\` の両方に応答することを確認します。`)
    const clientInfo = { name: 'test-client', version: '0.0.0' }
    const { harness, handle, stdout, written } = givenStepSync('実際の標準入出力のトランスポートで起動したサーバーがある', () => {
      const stdout = new PassThrough()
      const written: string[] = []
      stdout.on('data', (chunk: Buffer) => {
        written.push(chunk.toString('utf8'))
      })
      const echo: ToolDefinition = {
        name: 'echo',
        config: { title: 'Test tool', description: '接続の手順の検証', inputSchema: z.object({}) },
        handler: () => Promise.resolve({ content: [{ type: 'text', text: 'called' }] }),
      }
      const harness = makeHarness({
        createServer: () => createMcpServer([echo]),
        createTransport: stdin => new StdioServerTransport(stdin, stdout),
      })
      return { harness, handle: runMcpServe(harness.deps), stdout, written }
    })
    const send = (message: Readonly<Record<string, unknown>>): void => {
      harness.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
    }
    try {
      const results = await whenStep('server/discover、initialize、tools/call を順に送信する', async () => {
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
        if (waitForDiscover) await resultOfRequest(stdout, written, 1)
        send({ id: 2, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo } })
        const initialized = await resultOfRequest(stdout, written, 2)
        send({ method: 'notifications/initialized' })
        send({ id: 3, method: 'tools/call', params: { name: 'echo', arguments: {} } })
        return { initialized, called: await resultOfRequest(stdout, written, 3) }
      })

      thenStepSync('initialize が 2025-11-25 の版とサーバー名を返し、tools/call がツールの結果を返す', () => {
        expect(results.initialized).toMatchObject({ protocolVersion: '2025-11-25', serverInfo: { name: MCP_SERVER_NAME } })
        expect(results.called).toMatchObject({ content: [{ type: 'text', text: 'called' }] })
      })
    }
    finally {
      await handle.close()
    }
  })
})

describe('executeMcpServe', () => {
  afterEach(() => {
    process.exitCode = undefined
  })

  it('サーバーを起動する', async () => {
    await explains('サーバーを起動する `executeMcpServe` のテストです。クライアントが接続でき、サーバーが接続済みになり、終了コードが 0 のままになることを確認します。')
    const harness = givenStepSync('テスト用の依存を持つサーバーとクライアントがある', () => makeHarness())

    await whenStep('executeMcpServe でサーバーを起動し、クライアントをトランスポートへ接続する', async () => {
      await executeMcpServe(() => Promise.resolve(harness.deps))
      await harness.client.connect(harness.clientTransport)
    })
    try {
      thenStepSync('サーバーが接続済みで、終了コードが 0 のままになる', () => {
        expect(harness.servers[0]?.isConnected()).toBe(true)
        expect(process.exitCode ?? 0).toBe(0)
      })
    }
    finally {
      await harness.client.close()
    }
  })

  it('起動に失敗した場合は、標準エラー出力へ出力し、終了コードを 1 にする', async () => {
    await explains('トランスポートの作成が失敗する場合のテストです。標準エラー出力に、`error:` で始まる失敗の内容が出力され、終了コードが 1 になることを確認します。')
    const harness = givenStepSync('トランスポートの作成に失敗する依存がある', () => makeHarness({
      createTransport: () => {
        throw new Error('transport 生成に失敗')
      },
    }))

    await whenStep('executeMcpServe でサーバーを起動する', async () => {
      await executeMcpServe(() => Promise.resolve(harness.deps), harness.stderr)
    })

    thenStepSync('失敗の内容が error: 付きで標準エラー出力に出て、終了コードが 1 になる', () => {
      expect(harness.stderr.chunks.join('')).toContain('error: transport 生成に失敗')
      expect(process.exitCode).toBe(1)
    })
  })

  it('Error 以外の値が throw された場合も、標準エラー出力へ出力する', async () => {
    await explains('トランスポートの作成で、`Error` ではない文字列が throw された場合のテストです。標準エラー出力に、`error:` で始まるその文字列が出力され、終了コードが 1 になることを確認します。')
    const harness = givenStepSync('トランスポートの作成が文字列を throw する依存がある', () => makeHarness({
      createTransport: () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- 非 Error throw の整形ルートを検証する
        throw 'plain string failure'
      },
    }))

    await whenStep('executeMcpServe でサーバーを起動する', async () => {
      await executeMcpServe(() => Promise.resolve(harness.deps), harness.stderr)
    })

    thenStepSync('throw された文字列が error: 付きで標準エラー出力に出て、終了コードが 1 になる', () => {
      expect(harness.stderr.chunks.join('')).toContain('error: plain string failure')
      expect(process.exitCode).toBe(1)
    })
  })

  it('サーバーのインスタンスの作成に失敗した場合は、標準エラー出力へ 1 行出力し、終了コードを 1 にして、接続を閉じる', async () => {
    await explains('サーバーのインスタンスの作成が失敗する場合のテストです。クライアントの接続が失敗し、標準エラー出力に失敗の内容が 1 行だけ出力され、終了コードが 1 になることを確認します。')
    const harness = givenStepSync('インスタンスの作成に失敗する依存がある', () => makeHarness({
      createServer: () => {
        throw new Error('インスタンス生成に失敗')
      },
    }))

    const { connecting } = await whenStep('executeMcpServe でサーバーを起動し、クライアントの接続を試みる', async () => {
      await executeMcpServe(() => Promise.resolve(harness.deps), harness.stderr)
      return { connecting: rejectionOf(harness.client.connect(harness.clientTransport)) }
    })

    await thenStep('接続が失敗し、失敗の内容が 1 行だけ標準エラー出力に出て、終了コードが 1 になる', async () => {
      await expect(connecting).resolves.toBeInstanceOf(Error)
      await vi.waitFor(() => {
        expect(harness.stderr.chunks.join('')).toContain('error: インスタンス生成に失敗')
      })
      expect(harness.stderr.chunks.filter(chunk => chunk.includes('インスタンス生成に失敗'))).toHaveLength(1)
      expect(process.exitCode).toBe(1)
    })
  })
})

describe('mcpServeDefaultDependencies', () => {
  it('実プロセスの stdio と SDK の stdio transport を組み立てる', async () => {
    await explains('既定の依存を作る `mcpServeDefaultDependencies` のテストです。実際のプロセスの標準入出力とシグナルを使い、SDK の標準入出力のトランスポートを作成することを確認します。')
    const create = givenStepSync('既定の依存を作る関数がある', () => mcpServeDefaultDependencies)
    const dependencies = await whenStep('既定の依存を作る', async () => await create())

    thenStepSync('標準入出力とシグナルが実プロセスのもので、サーバーと transport が SDK の型で作られる', () => {
      expect(dependencies.stdin).toBe(process.stdin)
      expect(dependencies.stderr).toBe(process.stderr)
      // 終了接続の相手は実 process。ここがテストダブルのままだと SIGTERM で dev サーバが残る。
      expect(dependencies.signals).toBe(process)
      expect(typeof dependencies.shutdownDevServers).toBe('function')
      expect(dependencies.createServer()).toBeInstanceOf(McpServer)
      // start() は呼ばないため process.stdin へ listener は付かない。
      expect(dependencies.createTransport(new PassThrough(), new PassThrough())).toBeInstanceOf(StdioServerTransport)
    })
  })
})
