/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- SDK の型は mutable */
import { realpathSync } from 'node:fs'
import path from 'node:path'
import { PassThrough, Writable } from 'node:stream'

import { InMemoryTransport } from '@modelcontextprotocol/client'
import { McpServer } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { childStdin, setChildStdin } from '@pecot/workflow-core/infra/child-stdin.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../tests/_helpers/step.js'
import { defineTool } from '../../commands/registry.js'
import { exitWith, failWith } from '../../commands/tests/support.js'
import { makeTemporaryDirectory } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { createGitRepository } from '../../../../../../libs/workflow-core/tests/_helpers/git-repository.js'
import { outcomeOf, structuredOf, toolOutcomeOf } from '../../../tests/_helpers/mcp-client.js'
import { createMcpServer } from '../server.js'
import { defaultDependencies, executeMcpServe, installStdoutGuard, runMcpServe } from '../serve.js'
import type { McpServeDependencies, WritableTarget } from '../serve.js'
import { AttachingClient } from '../../../tests/_helpers/attaching-client.js'

interface FakeTarget extends WritableTarget {
  readonly chunks: string[]
}

function fakeTarget(): FakeTarget {
  const chunks: string[] = []
  return {
    chunks,
    write: (chunk, callback) => {
      chunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'))
      callback?.()
      return true
    },
  }
}

const initialExitCode = process.exitCode

afterEach(() => {
  setChildStdin('inherit')
  process.exitCode = initialExitCode
})

describe('installStdoutGuard', () => {
  it('返した Writable だけが本物の stdout に届き、ほかの書き込みは stderr に送る', async () => {
    await explains('MCP サーバーの標準出力を保護する `installStdoutGuard` のテストです。保護を設定した後に、返された `Writable` への書き込みだけが本物の標準出力に届き、標準出力へ直接書いた内容は標準エラー出力に送られることを確認します。')
    const stdout = fakeTarget()
    const stderr = fakeTarget()
    const protocol = givenStepSync('標準出力に保護を設定する', () => installStdoutGuard(stdout, stderr))
    whenStepSync('返された Writable と標準出力へ書く', () => {
      protocol.write('{"jsonrpc":"2.0"}\n')
      stdout.write('stray\n')
    })
    thenStepSync('Writable への書き込みだけが標準出力に届き、直接の書き込みは標準エラー出力に送られる', () => {
      expect(stdout.chunks).toEqual(['{"jsonrpc":"2.0"}\n'])
      expect(stderr.chunks).toEqual(['stray\n'])
    })
  })

  it('同じ stdout に 2 回設定しても、初回の Writable を返す', async () => {
    await explains('MCP サーバーの標準出力を保護する `installStdoutGuard` のテストです。同じ標準出力に 2 回設定した場合は、2 回目も初回と同じ `Writable` を返し、書き込みが重複しないことを確認します。')
    const stdout = fakeTarget()
    const stderr = fakeTarget()
    const first = givenStepSync('標準出力に保護を設定する', () => installStdoutGuard(stdout, stderr))
    const second = whenStepSync('同じ標準出力に保護を設定し直し、初回の Writable に書く', () => {
      const again = installStdoutGuard(stdout, stderr)
      first.write('x')
      return again
    })
    thenStepSync('初回と同じ Writable が返り、書き込みは重複しない', () => {
      expect(second).toBe(first)
      expect(stdout.chunks).toEqual(['x'])
    })
  })

  it('コールバックを encoding の位置に渡した書き込みでも、完了を通知する', async () => {
    await explains('MCP サーバーの標準出力を保護する `installStdoutGuard` のテストです。`encoding` の位置にコールバックを渡して書き込んだ場合に、そのコールバックが 1 回だけ呼ばれることを確認します。')
    const stdout = fakeTarget()
    const done = givenStepSync('標準出力に保護を設定し、コールバックを用意する', () => {
      installStdoutGuard(stdout, fakeTarget())
      return vi.fn()
    })
    whenStepSync('encoding の位置にコールバックを渡して書く', () => {
      const write: unknown = Reflect.get(stdout, 'write')
      if (typeof write !== 'function') throw new TypeError('write が関数ではありません')
      Reflect.apply(write, stdout, ['x', done])
    })
    thenStepSync('コールバックが 1 回呼ばれる', () => {
      expect(done).toHaveBeenCalledTimes(1)
    })
  })

  it('stdout への書き込みが失敗したら、stderr に error: の行を出力して終了コードを 1 にする', async () => {
    await explains('MCP サーバーの標準出力を保護する `installStdoutGuard` のテストです。標準出力への書き込みで `error` イベントが発生した場合に、標準エラー出力へ `error:` で始まる行を出力し、終了コードを 1 にすることを確認します。')
    const stderr = fakeTarget()
    const protocol = givenStepSync('標準出力に保護を設定する', () => installStdoutGuard(fakeTarget(), stderr))
    whenStepSync('error イベントを発生させる', () => {
      protocol.emit('error', new Error('EPIPE'))
    })
    thenStepSync('標準エラー出力に error: の行が出て、終了コードが 1 になる', () => {
      expect(stderr.chunks).toEqual(['error: failed to write to stdout: EPIPE\n'])
      expect(process.exitCode).toBe(1)
    })
  })
})

const started: string[] = []

const TOOLS = [
  defineTool({
    name: 'slow',
    title: 'Test tool',
    writes: { destructive: true, idempotent: false },
    description: '時間がかかる',
    input: z.object({ name: z.string() }),
    output: z.strictObject({}),
    run: async (input) => {
      started.push(input.name)
      await new Promise((resolve) => {
        setTimeout(resolve, input.name === 'first' ? 80 : 0)
      })
      return await exitWith(0)
    },
  }),
  defineTool({
    name: 'hello',
    title: 'Test tool',
    writes: { destructive: true, idempotent: false },
    description: 'あいさつ',
    input: z.object({}),
    output: z.strictObject({}),
    run: async (_input, io) => {
      io.stdout('hello\n')
      return await exitWith(0)
    },
  }),
  defineTool({
    name: 'noisy_bug',
    title: 'Test tool',
    writes: { destructive: true, idempotent: false },
    description: '出力の後にプログラムの誤り',
    input: z.object({}),
    output: z.strictObject({}),
    run: async (_input, io) => {
      io.stdout('half\n')
      io.stderr('warn\n')
      return await failWith('boom')
    },
  }),
  defineTool({
    name: 'bug',
    title: 'Test tool',
    writes: { destructive: true, idempotent: false },
    description: 'プログラムの誤り',
    input: z.object({}),
    output: z.strictObject({}),
    run: async () => await failWith('boom'),
  }),
]

function dependenciesOver(stdin: PassThrough, stderr: FakeTarget, serverTransport: InMemoryTransport): McpServeDependencies {
  return {
    createServer: options => createMcpServer(TOOLS, options),
    createTransport: () => serverTransport,
    installStdoutGuard: () => new Writable(),
    stdin,
    stderr,
    environment: {},
    cwd: () => process.cwd(),
    changeDirectory: vi.fn(),
    unsetEnvironment: vi.fn(),
    onShutdown: [],
    signals: { on: vi.fn(), exit: vi.fn() },
  }
}

function stdioDependencies(stdin: PassThrough, stdout: PassThrough): McpServeDependencies {
  return {
    ...dependenciesOver(stdin, fakeTarget(), InMemoryTransport.createLinkedPair()[1]),
    createTransport: (input, output) => new StdioServerTransport(input, output),
    installStdoutGuard: () => stdout,
  }
}

function sendLine(stdin: PassThrough, message: Readonly<Record<string, unknown>>): void {
  stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
}

function slowCall(id: number, name: string): Record<string, unknown> {
  return { id, method: 'tools/call', params: { name: 'slow', arguments: { name } } }
}

async function initialize(stdin: PassThrough, stdout: PassThrough): Promise<void> {
  const answered = new Promise<void>((resolve) => {
    stdout.once('data', () => {
      resolve()
    })
  })
  sendLine(stdin, { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'raw', version: '0' } } })
  await answered
  sendLine(stdin, { method: 'notifications/initialized' })
}

describe('runMcpServe', () => {
  it('クライアントがツールを呼び出すと、その結果を返す', async () => {
    await explains('MCP サーバーを起動する `runMcpServe` のテストです。クライアントからツールを呼び出した場合に、コマンドの出力を含む成功の結果を返すことを確認します。')
    const client = await givenStep('サーバを起動してクライアントを接続する', async () => {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      runMcpServe(dependenciesOver(new PassThrough(), fakeTarget(), serverTransport))
      const connected = new AttachingClient({ name: 'test-client', version: '0.0.0' })
      await connected.connect(clientTransport)
      return connected
    })
    const result = await whenStep('hello ツールを呼ぶ', async () => await client.callTool({ name: 'hello', arguments: {} }))
    thenStepSync('コマンドの出力を含む成功の結果を返す', () => {
      expect(toolOutcomeOf(result)).toEqual({ isError: false, text: 'hello', structured: {} })
    })
  })

  it('実行中に stdin が閉じたら、待っている呼び出しはコマンドの本体を実行しない', async () => {
    await explains('MCP サーバーを起動する `runMcpServe` のテストです。1 件目のツールの実行中に標準入力が閉じた場合に、待機している 2 件目の呼び出しではコマンドの本体を実行しないことを確認します。')
    const { stdin, handle } = await givenStep('stdio でサーバを起動して初期化する', async () => {
      started.length = 0
      const input = new PassThrough()
      const output = new PassThrough()
      const running = runMcpServe(stdioDependencies(input, output))
      await initialize(input, output)
      return { stdin: input, stdout: output, handle: running }
    })
    await whenStep('2 件の呼び出しを送り、stdin を閉じる', async () => {
      sendLine(stdin, slowCall(2, 'first'))
      sendLine(stdin, slowCall(3, 'second'))
      stdin.end()
      await new Promise((resolve) => {
        setTimeout(resolve, 250)
      })
      await handle.close()
    })
    thenStepSync('1 件目だけが実行される', () => {
      expect(started).toEqual(['first'])
    })
  })
})

describe('runMcpServe のプログラムの誤り', () => {
  it('コマンドが想定外の例外を投げたら、stderr に error: の行で通知する', async () => {
    await explains('MCP サーバーを起動する `runMcpServe` のテストです。コマンドが想定外の例外を投げた場合に、結果を `isError` にし、標準エラー出力へ `error: Error: boom` を出力することを確認します。')
    const stderr = fakeTarget()
    const client = await givenStep('サーバを起動してクライアントを接続する', async () => {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      runMcpServe(dependenciesOver(new PassThrough(), stderr, serverTransport))
      const connected = new AttachingClient({ name: 'test-client', version: '0.0.0' })
      await connected.connect(clientTransport)
      return connected
    })
    const result = await whenStep('bug ツールを呼ぶ', async () => await client.callTool({ name: 'bug', arguments: {} }))
    thenStepSync('結果が isError になり、標準エラー出力に error: の行が出る', () => {
      expect(result.isError).toBe(true)
      expect(stderr.chunks.join('')).toContain('error: Error: boom')
      expect(stderr.chunks.join('')).not.toContain('so far')
    })
  })
})

describe('runMcpServe の途中までの出力', () => {
  it('想定外の例外のときは、途中まで集めた stdout と stderr も stderr に出力する', async () => {
    await explains('MCP サーバーを起動する `runMcpServe` のテストです。標準出力と標準エラー出力に書いた後でコマンドが想定外の例外を投げた場合に、それまでに集めた出力も標準エラー出力へ出力することを確認します。')
    const stderr = fakeTarget()
    const client = await givenStep('サーバを起動してクライアントを接続する', async () => {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      runMcpServe(dependenciesOver(new PassThrough(), stderr, serverTransport))
      const connected = new AttachingClient({ name: 'test-client', version: '0.0.0' })
      await connected.connect(clientTransport)
      return connected
    })
    await whenStep('noisy_bug ツールを呼ぶ', async () => {
      await client.callTool({ name: 'noisy_bug', arguments: {} })
    })
    thenStepSync('途中まで集めた stdout と stderr も標準エラー出力に出る', () => {
      const text = stderr.chunks.join('')
      expect(text).toContain('error: stdout so far: half')
      expect(text).toContain('error: stderr so far: warn')
    })
  })
})

describe('runMcpServe の失敗', () => {
  it('サーバーを作成できなければ、終了コードを 1 にして接続を閉じる', async () => {
    await explains('MCP サーバーを起動する `runMcpServe` のテストです。サーバーの作成で例外が発生した場合に、クライアントの接続が失敗し、終了コードが 1 になることを確認します。')
    const { client, clientTransport } = givenStepSync('サーバの作成が失敗する設定で起動する', () => {
      const [transport, serverTransport] = InMemoryTransport.createLinkedPair()
      runMcpServe({
        ...dependenciesOver(new PassThrough(), fakeTarget(), serverTransport),
        createServer: () => {
          throw new Error('no server')
        },
      })
      return { client: new AttachingClient({ name: 'test-client', version: '0.0.0' }), clientTransport: transport }
    })
    const failure = await whenStep('クライアントを接続する', async () => {
      try {
        await client.connect(clientTransport, { timeout: 2000 })
      }
      catch (error: unknown) {
        return error
      }
      return
    })
    thenStepSync('接続が失敗し、終了コードが 1 になる', () => {
      expect(failure).toBeInstanceOf(Error)
      expect(process.exitCode).toBe(1)
    })
  })
})

describe('defaultDependencies', () => {
  it('実際の stdio のトランスポートとサーバーを作成する', async () => {
    await explains('既定の依存を返す `defaultDependencies` のテストです。サーバーの作成で `McpServer` を、トランスポートの作成で `StdioServerTransport` を返すことを確認します。')
    const dependencies = givenStepSync('既定の依存がある', () => defaultDependencies())
    const created = whenStepSync('サーバとトランスポートを作る', () => ({
      server: dependencies.createServer({ reportUnexpected: vi.fn() }),
      transport: dependencies.createTransport(new PassThrough(), new PassThrough()),
    }))
    thenStepSync('McpServer と StdioServerTransport が作られる', () => {
      expect(created.server).toBeInstanceOf(McpServer)
      expect(created.transport).toBeInstanceOf(StdioServerTransport)
    })
  })

  it('環境変数と cwd は実プロセスのものを使い、作業ディレクトリは process.chdir で移す', async () => {
    await explains('既定の依存を返す `defaultDependencies` のテストです。環境変数に `CLAUDE_PLUGIN_ROOT` などの 5 つのキーがあり、`cwd` が実プロセスの作業ディレクトリを返すことを確認します。')
    const dependencies = givenStepSync('既定の依存がある', () => defaultDependencies())
    const cwd = whenStepSync('作業ディレクトリを求める', () => dependencies.cwd())
    thenStepSync('環境変数のキーが 5 つで、cwd は実プロセスのものになる', () => {
      expect(new Set(Object.keys(dependencies.environment))).toEqual(new Set(['CLAUDE_PLUGIN_ROOT', 'PLUGIN_ROOT', 'COPILOT_PLUGIN_ROOT', 'COPILOT_SESSION_CWD', 'CLAUDE_PROJECT_DIR']))
      expect(cwd).toBe(process.cwd())
    })
  })

  it('unsetEnvironment は、実際にプロセスの環境変数を消す', async () => {
    await explains('既定の依存を返す `defaultDependencies` のテストです。`unsetEnvironment` に名前を渡した場合に、実プロセスの環境変数からその名前が消えることを確認します。')
    const name = 'PECOT_TEST_UNSET_ENVIRONMENT'
    givenStepSync('環境変数が設定されている', () => {
      process.env['PECOT_TEST_UNSET_ENVIRONMENT'] = 'value'
    })
    whenStepSync('環境変数を消す', () => {
      defaultDependencies().unsetEnvironment(name)
    })
    thenStepSync('環境変数がプロセスから消える', () => {
      expect(Object.hasOwn(process.env, name)).toBe(false)
    })
  })

  it('changeDirectory は、実際に作業ディレクトリを移動する', async () => {
    await explains('既定の依存を返す `defaultDependencies` のテストです。`changeDirectory` を呼んだ場合に、プロセスの作業ディレクトリが指定したディレクトリに変わることを確認します。')
    const original = process.cwd()
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- makeTemporaryDirectory の一時ディレクトリ
    const target = givenStepSync('移動先の一時ディレクトリを用意する', () => realpathSync(makeTemporaryDirectory()))
    const moved = whenStepSync('changeDirectory で移動し、移動後の作業ディレクトリを控えて元に戻す', () => {
      try {
        defaultDependencies().changeDirectory(target)
        return process.cwd()
      }
      finally {
        process.chdir(original)
      }
    })
    thenStepSync('作業ディレクトリが移動先に変わり、元の作業ディレクトリに戻せる', () => {
      expect(moved).toBe(target)
      expect(process.cwd()).toBe(original)
    })
  })
})

describe('executeMcpServe', () => {
  it('待ち受けを始める前に、子プロセスの stdin を切り離す', async () => {
    await explains('MCP サーバーを起動する `executeMcpServe` のテストです。起動した場合に、終了コード 0 を返し、子プロセスの標準入力の設定が `ignore` になることを確認します。')
    const { stdin, serverTransport } = givenStepSync('標準入力とトランスポートがある', () => ({ stdin: new PassThrough(), serverTransport: InMemoryTransport.createLinkedPair()[1] }))
    const code = whenStepSync('サーバを起動する', () => {
      try {
        return executeMcpServe(() => dependenciesOver(stdin, fakeTarget(), serverTransport))
      }
      finally {
        stdin.end()
      }
    })
    thenStepSync('終了コードが 0 で、子プロセスの stdin の設定が ignore になる', () => {
      expect(code).toBe(0)
      expect(childStdin()).toBe('ignore')
    })
  })

  it('起動に失敗したら、stderr に error: の行を出力して 1 を返す', async () => {
    await explains('MCP サーバーを起動する `executeMcpServe` のテストです。トランスポートの作成で例外が発生した場合に、標準エラー出力へ `error:` で始まる行を出力し、終了コード 1 を返すことを確認します。')
    const stderr = givenStepSync('標準エラー出力の記録先がある', () => fakeTarget())
    const code = whenStepSync('トランスポートの作成が失敗する設定で起動する', () => executeMcpServe(() => ({
      ...dependenciesOver(new PassThrough(), stderr, InMemoryTransport.createLinkedPair()[1]),
      createTransport: () => {
        throw new Error('no transport')
      },
    })))
    thenStepSync('標準エラー出力に error: の行が出て、終了コードが 1 になる', () => {
      expect(stderr.chunks).toEqual(['error: no transport\n'])
      expect(code).toBe(1)
    })
  })

  it('Error でない値で失敗しても、文字列にして通知する', async () => {
    await explains('MCP サーバーを起動する `executeMcpServe` のテストです。`Error` でない値が投げられた場合に、その値を文字列にして `error:` の行で標準エラー出力へ出力することを確認します。')
    const stderr = givenStepSync('標準エラー出力の記録先がある', () => fakeTarget())
    whenStepSync('Error でない値を投げる設定で起動する', () => {
      executeMcpServe(() => ({
        ...dependenciesOver(new PassThrough(), stderr, InMemoryTransport.createLinkedPair()[1]),
        createTransport: () => {
          // eslint-disable-next-line @typescript-eslint/only-throw-error -- Error でない値の扱いを確かめる
          throw 'plain'
        },
      }))
    })
    thenStepSync('値を文字列にした error: の行が出る', () => {
      expect(stderr.chunks).toEqual(['error: plain\n'])
    })
  })
})

function environmentOf(pluginRoot: string, session?: string): Record<string, string> {
  return { CLAUDE_PLUGIN_ROOT: pluginRoot, ...session !== undefined && { COPILOT_SESSION_CWD: session } }
}

// サーバが、directory の無い hello ツールの呼び出しの理由に足す案内
function withHint(reason: string): string {
  return `${reason}\n  call hello with directory: <absolute path of the target Git repository>`
}

const CWD_READ_REASON = 'cannot determine the target repository: cannot read the current directory: ENOENT: no such file or directory, uv_cwd'

describe('executeMcpServe のセッションのディレクトリ', () => {
  const hello = { name: 'hello', arguments: {} }

  it('cwd がプラグインのルートの外なら、作業ディレクトリを移さずに起動する', async () => {
    await explains('セッションのディレクトリを扱う `executeMcpServe` のテストです。作業ディレクトリがプラグインのルートの外にある場合は、ディレクトリを移動せず、ツールを呼び出して成功の結果を返すことを確認します。')
    const { changeDirectory, clientTransport, dependencies } = givenStepSync('プラグインのルートの外を cwd とする依存がある', () => {
      const pluginRoot = makeTemporaryDirectory()
      const change = vi.fn()
      const [transport, serverTransport] = InMemoryTransport.createLinkedPair()
      return { changeDirectory: change, clientTransport: transport, dependencies: { ...dependenciesOver(new PassThrough(), fakeTarget(), serverTransport), environment: environmentOf(pluginRoot, pluginRoot), cwd: () => process.cwd(), changeDirectory: change } }
    })
    const { code, result } = await whenStep('サーバを起動し、クライアントを接続して hello ツールを呼ぶ', async () => {
      const started = executeMcpServe(() => dependencies)
      const client = new AttachingClient({ name: 'test-client', version: '0.0.0' })
      await client.connect(clientTransport)
      return { code: started, result: await client.callTool(hello) }
    })
    thenStepSync('終了コードが 0 で、ディレクトリを移動せず、成功の結果を返す', () => {
      expect(code).toBe(0)
      expect(changeDirectory).not.toHaveBeenCalled()
      expect(toolOutcomeOf(result)).toEqual({ isError: false, text: 'hello', structured: {} })
    })
  })

  it('決まったディレクトリへ、待ち受けを始める前に 1 回だけ移動する', async () => {
    await explains('セッションのディレクトリを扱う `executeMcpServe` のテストです。作業ディレクトリがプラグインのルートにあり、セッションのディレクトリが決まっている場合に、待ち受けを始める前に 1 回だけそのディレクトリへ移動することを確認します。')
    const { session, order, dependencies } = givenStepSync('プラグインのルートを cwd とし、セッションのディレクトリを決める依存がある', () => {
      const pluginRoot = makeTemporaryDirectory()
      const sessionDirectory = makeTemporaryDirectory()
      const calls: string[] = []
      const [, serverTransport] = InMemoryTransport.createLinkedPair()
      const built: McpServeDependencies = {
        ...dependenciesOver(new PassThrough(), fakeTarget(), serverTransport),
        environment: environmentOf(pluginRoot, sessionDirectory),
        cwd: () => pluginRoot,
        changeDirectory: (directory) => {
          calls.push(`chdir ${directory}`)
        },
        createTransport: () => {
          calls.push('listen')
          return serverTransport
        },
      }
      return { session: sessionDirectory, order: calls, dependencies: built }
    })
    const code = whenStepSync('サーバを起動する', () => executeMcpServe(() => dependencies))
    thenStepSync('終了コードが 0 で、待ち受けの前に 1 回だけ移動する', () => {
      expect(code).toBe(0)
      expect(order).toEqual([`chdir ${session}`, 'listen'])
    })
  })

  it('ディレクトリを決められなくても起動し、tools/list は変えず、どのツールも理由を返してコマンドを呼ばない', async () => {
    await explains('セッションのディレクトリを扱う `executeMcpServe` のテストです。プラグインのルートで起動され、セッションのディレクトリが渡されない場合は、ツールの一覧を変えずにどのツールも理由を含む失敗を返し、コマンドを実行しないことを確認します。')
    const { changeDirectory, clientTransport, dependencies, reason, stderr } = givenStepSync('プラグインのルートを cwd とし、セッションのディレクトリを渡さない依存がある', () => {
      started.length = 0
      const pluginRoot = makeTemporaryDirectory()
      const target = fakeTarget()
      const [transport, serverTransport] = InMemoryTransport.createLinkedPair()
      const change = vi.fn()
      return {
        changeDirectory: change,
        clientTransport: transport,
        stderr: target,
        dependencies: { ...dependenciesOver(new PassThrough(), target, serverTransport), environment: environmentOf(pluginRoot), cwd: () => pluginRoot, changeDirectory: change },
        reason: `cannot determine the target repository: the server was started in the plugin directory (${pluginRoot}) and the host passed no session directory (COPILOT_SESSION_CWD); upgrade GitHub Copilot CLI to 1.0.106 or later, start the server in the target repository, or pass directory to the tool`,
      }
    })
    const { code, listed, result } = await whenStep('サーバを起動し、tools/list・hello・slow を呼ぶ', async () => {
      const started0 = executeMcpServe(() => dependencies)
      const client = new AttachingClient({ name: 'test-client', version: '0.0.0' })
      await client.connect(clientTransport)
      const tools = await client.listTools()
      const hello0 = await client.callTool(hello)
      await client.callTool({ name: 'slow', arguments: { name: 'x' } })
      return { code: started0, listed: tools, result: hello0 }
    })
    thenStepSync('起動は成功し、ツールの一覧は変わらず、どのツールも理由を返してコマンドを呼ばない', () => {
      expect(code).toBe(0)
      expect(stderr.chunks).toEqual([`error: ${reason}\n`])
      expect(listed.tools.map(tool => tool.name)).toEqual(['slow', 'hello', 'noisy_bug', 'bug'])
      expect(result.isError).toBe(true)
      expect(outcomeOf(result)).toEqual({ isError: true, detail: withHint(reason), warnings: [] })
      expect(structuredOf(result)).toEqual({ kind: 'session-directory-unresolved', detail: withHint(reason) })
      expect(started).toEqual([])
      expect(changeDirectory).not.toHaveBeenCalled()
    })
  })

  it('移動に失敗したら、決められなかった場合として扱い、理由を返す', async () => {
    await explains('セッションのディレクトリを扱う `executeMcpServe` のテストです。セッションのディレクトリへの移動で例外が発生した場合に、ディレクトリを決められなかった場合と同じく、理由を含む失敗を返すことを確認します。')
    const { clientTransport, dependencies, reason, stderr } = givenStepSync('移動に失敗する依存がある', () => {
      const pluginRoot = makeTemporaryDirectory()
      const session = makeTemporaryDirectory()
      const target = fakeTarget()
      const [transport, serverTransport] = InMemoryTransport.createLinkedPair()
      const built: McpServeDependencies = {
        ...dependenciesOver(new PassThrough(), target, serverTransport),
        environment: environmentOf(pluginRoot, session),
        cwd: () => pluginRoot,
        changeDirectory: () => {
          throw new Error('EACCES')
        },
      }
      return { clientTransport: transport, dependencies: built, stderr: target, reason: `cannot determine the target repository: COPILOT_SESSION_CWD is not a usable directory: ${session}: EACCES` }
    })
    const { code, result } = await whenStep('サーバを起動し、クライアントを接続して hello ツールを呼ぶ', async () => {
      const started0 = executeMcpServe(() => dependencies)
      const client = new AttachingClient({ name: 'test-client', version: '0.0.0' })
      await client.connect(clientTransport)
      return { code: started0, result: await client.callTool(hello) }
    })
    thenStepSync('起動は成功し、標準エラー出力と結果に理由が出る', () => {
      expect(code).toBe(0)
      expect(stderr.chunks).toEqual([`error: ${reason}\n`])
      expect(outcomeOf(result)).toEqual({ isError: true, detail: withHint(reason), warnings: [] })
    })
  })

  it('cwd を取得できなくても起動し、取得できない旨と元の失敗を理由にして返す', async () => {
    await explains('セッションのディレクトリを扱う `executeMcpServe` のテストです。作業ディレクトリが削除されていて `cwd` を取得できない場合に、起動を続け、取得できない旨と元の例外を含む理由で失敗を返すことを確認します。')
    const { changeDirectory, clientTransport, dependencies, stderr } = givenStepSync('cwd を取得できない依存がある', () => {
      const target = fakeTarget()
      const [transport, serverTransport] = InMemoryTransport.createLinkedPair()
      const change = vi.fn()
      const built: McpServeDependencies = {
        ...dependenciesOver(new PassThrough(), target, serverTransport),
        cwd: () => {
          throw new Error('ENOENT: no such file or directory, uv_cwd')
        },
        changeDirectory: change,
      }
      return { changeDirectory: change, clientTransport: transport, dependencies: built, stderr: target }
    })
    const { code, result } = await whenStep('サーバを起動し、クライアントを接続して hello ツールを呼ぶ', async () => {
      const started0 = executeMcpServe(() => dependencies)
      const client = new AttachingClient({ name: 'test-client', version: '0.0.0' })
      await client.connect(clientTransport)
      return { code: started0, result: await client.callTool(hello) }
    })
    thenStepSync('起動は成功し、取得できない旨の理由が出て、ディレクトリを移動しない', () => {
      expect(code).toBe(0)
      expect(stderr.chunks).toEqual([`error: ${CWD_READ_REASON}\n`])
      expect(outcomeOf(result)).toEqual({ isError: true, detail: withHint(CWD_READ_REASON), warnings: [] })
      expect(changeDirectory).not.toHaveBeenCalled()
    })
  })

  it.for([
    { label: 'git の外の cwd', inGit: false, project: undefined },
    { label: 'git の中の cwd', inGit: true, project: undefined },
    { label: 'git の外の CLAUDE_PROJECT_DIR', inGit: true, project: 'outside' },
  ])('移った後のセッションのディレクトリが git の外かを、サーバに渡す（$label）', async ({ inGit, project }) => {
    await explains('セッションのディレクトリを扱う `executeMcpServe` のテストです。移った後のセッションのディレクトリが git の作業ツリーの外なら、`sessionDirectoryOutsideGit` としてサーバに渡すことを確認します。セッションのディレクトリは `CLAUDE_PROJECT_DIR` で、無ければ cwd です。')
    const { clientTransport, dependencies, received, session } = givenStepSync('セッションのディレクトリの場所を決めた依存がある', () => {
      const cwd = inGit ? createGitRepository() : makeTemporaryDirectory()
      const outside = makeTemporaryDirectory()
      const calls: (string | undefined)[] = []
      const [transport, serverTransport] = InMemoryTransport.createLinkedPair()
      const built: McpServeDependencies = {
        ...dependenciesOver(new PassThrough(), fakeTarget(), serverTransport),
        environment: project === undefined ? {} : { CLAUDE_PROJECT_DIR: outside },
        cwd: () => cwd,
        createServer: (options) => {
          calls.push(options.sessionDirectoryOutsideGit)
          return createMcpServer(TOOLS, options)
        },
      }
      return { clientTransport: transport, dependencies: built, received: calls, session: project === undefined ? cwd : outside }
    })
    const code = await whenStep('サーバを起動し、クライアントを接続する', async () => {
      const started0 = executeMcpServe(() => dependencies)
      await new AttachingClient({ name: 'test-client', version: '0.0.0' }).connect(clientTransport)
      return started0
    })
    thenStepSync('git の外のときだけ、そのディレクトリをサーバに渡す', () => {
      expect(code).toBe(0)
      expect(received).toEqual([project === undefined && inGit ? undefined : session])
    })
  })

  it.for([
    { label: 'Copilot CLI の起動', copilot: true },
    { label: 'Claude Code の起動', copilot: false },
  ])('継いだ CLAUDE_PROJECT_DIR を消すのは、COPILOT_PLUGIN_ROOT があるときだけにする（$label）', async ({ copilot }) => {
    await explains('セッションのディレクトリを扱う `executeMcpServe` のテストです。`COPILOT_PLUGIN_ROOT` がある場合だけ、Git の外の `CLAUDE_PROJECT_DIR` をプロセスから消し、移った先の Git リポジトリで判定することを確認します。')
    const { clientTransport, dependencies, inherited, received, unsetEnvironment } = givenStepSync('継いだ CLAUDE_PROJECT_DIR を持つ依存がある', () => {
      const cwd = createGitRepository()
      const inheritedDirectory = makeTemporaryDirectory()
      const calls: (string | undefined)[] = []
      const unset = vi.fn()
      const [transport, serverTransport] = InMemoryTransport.createLinkedPair()
      const built: McpServeDependencies = {
        ...dependenciesOver(new PassThrough(), fakeTarget(), serverTransport),
        environment: { CLAUDE_PROJECT_DIR: inheritedDirectory, ...copilot && { COPILOT_PLUGIN_ROOT: makeTemporaryDirectory() } },
        cwd: () => cwd,
        unsetEnvironment: unset,
        createServer: (options) => {
          calls.push(options.sessionDirectoryOutsideGit)
          return createMcpServer(TOOLS, options)
        },
      }
      return { clientTransport: transport, dependencies: built, inherited: inheritedDirectory, received: calls, unsetEnvironment: unset }
    })
    const code = await whenStep('サーバを起動し、クライアントを接続する', async () => {
      const started0 = executeMcpServe(() => dependencies)
      await new AttachingClient({ name: 'test-client', version: '0.0.0' }).connect(clientTransport)
      return started0
    })
    thenStepSync('COPILOT_PLUGIN_ROOT があるときだけ CLAUDE_PROJECT_DIR を消す', () => {
      expect(code).toBe(0)
      expect(unsetEnvironment.mock.calls).toEqual(copilot ? [['CLAUDE_PROJECT_DIR']] : [])
      expect(received).toEqual([copilot ? undefined : inherited])
    })
  })

  it('git の外のセッションのディレクトリなら、直下の Git リポジトリを directory の候補としてサーバに渡す', async () => {
    await explains('セッションのディレクトリを扱う `executeMcpServe` のテストです。セッションのディレクトリが git の作業ツリーの外なら、直下の Git リポジトリを `repositoryCandidates` としてサーバに渡すことを確認します。')
    const { clientTransport, clone, dependencies, received } = givenStepSync('git の外のセッションのディレクトリの直下に Git リポジトリがある', () => {
      const session = makeTemporaryDirectory()
      const cloneDirectory = path.join(session, 'pecot')
      createGitRepository(undefined, cloneDirectory)
      const calls: unknown[] = []
      const [transport, serverTransport] = InMemoryTransport.createLinkedPair()
      const built: McpServeDependencies = {
        ...dependenciesOver(new PassThrough(), fakeTarget(), serverTransport),
        environment: {},
        cwd: () => session,
        createServer: (options) => {
          calls.push(options.repositoryCandidates)
          return createMcpServer(TOOLS, options)
        },
      }
      return { clientTransport: transport, clone: cloneDirectory, dependencies: built, received: calls }
    })
    const code = await whenStep('サーバを起動し、クライアントを接続する', async () => {
      const started0 = executeMcpServe(() => dependencies)
      await new AttachingClient({ name: 'test-client', version: '0.0.0' }).connect(clientTransport)
      return started0
    })
    thenStepSync('直下の Git リポジトリを directory の候補としてサーバに渡す', () => {
      expect(code).toBe(0)
      expect(received).toEqual([[{ directory: clone }]])
    })
  })

  it('依存の組み立てに失敗したら、stderr に error: の行を出力して 1 を返す', async () => {
    await explains('MCP サーバーを起動する `executeMcpServe` のテストです。依存の組み立てで例外が発生した場合に、標準エラー出力へ `error:` で始まる行を出力し、終了コード 1 を返すことを確認します。')
    // eslint-disable-next-line unicorn/consistent-boolean-name -- 差し替えた write のスパイで、真偽値ではない
    const stderrSpy = givenStepSync('標準エラー出力への書き込みを差し替える', () => {
      // eslint-disable-next-line unicorn/consistent-boolean-name -- 差し替えた write のスパイで、真偽値ではない
      const spy = vi.spyOn(process.stderr, 'write')
      spy.mockImplementation(() => true)
      return spy
    })
    const code = whenStepSync('依存の組み立てが失敗する設定で起動する', () => executeMcpServe(() => {
      throw new Error('no dependencies')
    }))
    thenStepSync('終了コードが 1 になり、標準エラー出力に error: の行が出る', () => {
      try {
        expect(code).toBe(1)
        expect(stderrSpy).toHaveBeenCalledWith('error: no dependencies\n')
      }
      finally {
        stderrSpy.mockRestore()
      }
    })
  })
})
