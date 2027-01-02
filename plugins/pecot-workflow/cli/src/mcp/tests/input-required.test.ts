/**
@module-tag component-integration
*/
// コマンドが投げた InputRequired を input_required の結果にし、呼び直しで答えと requestState をコマンドに渡す受け渡しを確かめる。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- SDK の型は mutable */
import { InMemoryTransport } from '@modelcontextprotocol/client'
import type { ElicitRequestURLParams, ElicitResult } from '@modelcontextprotocol/client'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { InputRequired } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { CommandInputs, InputAnswer } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { createGitRepository } from '../../../../../../libs/workflow-core/tests/_helpers/git-repository.js'
import { useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { AttachingClient } from '../../../tests/_helpers/attaching-client.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { toolOutcomeOf } from '../../../tests/_helpers/mcp-client.js'
import { givenStep, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import { defineTool } from '../../commands/registry.js'
import type { CommandIo, ToolDefinition } from '../../commands/registry.js'
import { createMcpServer } from '../server.js'
import type { CallHost, McpServerOptions } from '../server.js'

testFeature('PW-MCP-COMMON')

useIsolatedEnvironment()

const PAGE_URL = 'https://example.com/apps/new'
const PAGE_MESSAGE = 'Open the page and press Create.'
const FIRST_STATE = 'round-1'

interface Round {
  readonly supportsUrl: boolean | undefined
  readonly answer: InputAnswer | undefined
  readonly state: string | undefined
}

const rounds: Round[] = []

function recordRound(inputs: CommandInputs | undefined): void {
  rounds.push({ supportsUrl: inputs?.supportsUrl, answer: inputs?.answer('page'), state: inputs?.state })
}

const OUTPUT = z.strictObject({ action: z.string() })

// 1 回目は URL を開く要求を出し、呼び直しで答えを data に返す。URL モードを宣言していないクライアントには要求を出さない
async function askForPage(io: CommandIo): Promise<0> {
  recordRound(io.inputs)
  await Promise.resolve()
  if (io.inputs?.supportsUrl !== true) {
    io.data?.({ action: 'unsupported' })
    return 0
  }
  if (io.inputs.state === undefined) throw new InputRequired({ page: { url: PAGE_URL, message: PAGE_MESSAGE } }, FIRST_STATE)
  const answer = io.inputs.answer('page')
  io.data?.({ action: answer.kind === 'url' ? answer.action : 'missing' })
  return 0
}

const PAGE_SPEC = {
  name: 'page_install',
  title: 'Test tool',
  writes: { destructive: false, idempotent: true },
  description: 'URL を開いてもらう',
  input: z.object({}),
  output: OUTPUT,
}

const PAGE_TOOL = defineTool({ ...PAGE_SPEC, run: async (_input, io) => await askForPage(io) })

// 呼び直しでも要求を出し続ける別のツール。ほかのツールの requestState を拒むことの確かめに使う
const OTHER_TOOL = defineTool({
  name: 'other_install',
  title: 'Test tool',
  writes: { destructive: false, idempotent: true },
  description: '別のツール',
  input: z.object({}),
  output: OUTPUT,
  run: async (_input, io) => {
    recordRound(io.inputs)
    await Promise.resolve()
    io.data?.({ action: 'other' })
    return 0
  },
})

type Era = '2026-07-28' | '2025'

interface ClientOptions {
  readonly era: Era
  /**
  無ければ、クライアントは elicitation の URL モードを宣言しない
  */
  readonly browser?: (request: ElicitRequestURLParams) => ElicitResult
  /**
  false なら、input_required を自動で呼び直さず、結果として受け取る
  */
  readonly autoFulfill?: boolean
}

interface Connection {
  readonly client: AttachingClient
  readonly close: () => Promise<void>
}

const connections: Connection[] = []

// Claude Code と同じく serveStdio で待ち受ける。2025 版のクライアントは initialize でつなぐ
async function connect(tools: readonly ToolDefinition[], options: Readonly<ClientOptions>, serverOptions: Readonly<McpServerOptions> = {}): Promise<Connection> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const handle = serveStdio(() => createMcpServer(tools, serverOptions), { transport: serverTransport })
  const { browser } = options
  const client = new AttachingClient({ name: 'test-client', version: '0.0.0' }, {
    capabilities: browser === undefined ? {} : { elicitation: { url: {} } },
    ...options.era === '2026-07-28' && { versionNegotiation: { mode: { pin: '2026-07-28' } } },
    ...options.autoFulfill === false && { inputRequired: { autoFulfill: false } },
  })
  if (browser !== undefined) {
    client.setRequestHandler('elicitation/create', (request) => {
      const { params } = request
      if (params.mode !== 'url') throw new Error(`URL モードでない elicitation です: ${JSON.stringify(params)}`)
      return browser(params)
    })
  }
  await client.connect(clientTransport)
  const connection = {
    client,
    close: async () => {
      await client.close()
      await handle.close()
    },
  }
  connections.push(connection)
  return connection
}

afterEach(async () => {
  await Promise.all(connections.splice(0).map(async (connection) => {
    await connection.close()
  }))
  rounds.length = 0
})

describe('入力の要求と呼び直し', () => {
  it.for<{ readonly era: Era }>([
    { era: '2026-07-28' },
    { era: '2025' },
  ])('$era の接続で、コマンドが入力を求めると URL を提示し、呼び直しで答えと状態をコマンドに渡す', async ({ era }) => {
    await explains(`${era} の版で接続したクライアントへの、URL モードの入力の要求のテストです。コマンドが求めた URL をクライアントに提示し、呼び直しで利用者の操作と最初に渡した状態をコマンドが受け取ることを確認します。`)
    const shown: ElicitRequestURLParams[] = []
    const { client } = await givenStep('URL モードを宣言したクライアントがサーバにつながっている', async () => await connect([PAGE_TOOL], {
      era,
      browser: (request) => {
        shown.push(request)
        return { action: 'accept' }
      },
    }))
    const result = await whenStep('入力を求めるツールを呼び出す', async () => await client.callTool({ name: 'page_install', arguments: {} }))
    thenStepSync('クライアントに URL と案内の文を提示する', () => {
      expect(shown.map(request => ({ url: request.url, message: request.message }))).toEqual([{ url: PAGE_URL, message: PAGE_MESSAGE }])
    })
    thenStepSync('1 回目は答えと状態が無く、呼び直しで利用者の操作と状態を受け取って成功を返す', () => {
      expect(rounds).toEqual([
        { supportsUrl: true, answer: { kind: 'missing' }, state: undefined },
        { supportsUrl: true, answer: { kind: 'url', action: 'accept' }, state: FIRST_STATE },
      ])
      const outcome = toolOutcomeOf(result)
      expect(outcome.isError).toBe(false)
      expect(outcome.structured).toEqual({ action: 'accept' })
    })
  })

  it.for<{ readonly era: Era }>([
    { era: '2026-07-28' },
    { era: '2025' },
  ])('$era の接続で、クライアントが URL モードを宣言していないと、コマンドに URL を出せないことを伝える', async ({ era }) => {
    await explains(`${era} の版で接続したクライアントが、elicitation の URL モードを宣言していない場合のテストです。コマンドが受け取る宣言の有無が偽になることを確認します。`)
    const { client } = await givenStep('URL モードを宣言していないクライアントがサーバにつながっている', async () => await connect([PAGE_TOOL], { era }))
    const result = await whenStep('入力を求めるツールを呼び出す', async () => await client.callTool({ name: 'page_install', arguments: {} }))
    thenStepSync('コマンドは宣言が無いと受け取り、要求を出さずに成功を返す', () => {
      expect(rounds).toEqual([{ supportsUrl: false, answer: { kind: 'missing' }, state: undefined }])
      expect(toolOutcomeOf(result).structured).toEqual({ action: 'unsupported' })
    })
  })

  it('利用者が URL の提示を断ると、呼び直しでコマンドに decline を渡す', async () => {
    await explains('2026-07-28 の版の接続で、利用者が URL の提示を断った場合のテストです。呼び直しでコマンドの受け取る答えが `decline` になることを確認します。')
    const { client } = await givenStep('URL の提示を断るクライアントがサーバにつながっている', async () => await connect([PAGE_TOOL], { era: '2026-07-28', browser: () => ({ action: 'decline' }) }))
    const result = await whenStep('入力を求めるツールを呼び出す', async () => await client.callTool({ name: 'page_install', arguments: {} }))
    thenStepSync('コマンドは呼び直しで decline を受け取る', () => {
      expect(rounds.map(round => round.answer)).toEqual([{ kind: 'missing' }, { kind: 'url', action: 'decline' }])
      expect(toolOutcomeOf(result).structured).toEqual({ action: 'decline' })
    })
  })
})

const InputRequiredResultSchema = z.looseObject({ resultType: z.literal('input_required'), requestState: z.string(), inputRequests: z.record(z.string(), z.unknown()) })

// 自動の呼び直しを止めたクライアントで 1 回目を呼び、input_required の結果を受け取る
async function firstRound(client: AttachingClient): Promise<z.output<typeof InputRequiredResultSchema>> {
  const raw = await client.callTool({ name: 'page_install', arguments: {} }, { allowInputRequired: true })
  return InputRequiredResultSchema.parse(raw)
}

// SDK の callTool の型は呼び直しの項目（inputResponses・requestState）を持たないので、変数に置いて渡す
function retryOf(name: string, requestState: string, inputResponses?: Readonly<Record<string, unknown>>): Parameters<AttachingClient['callTool']>[0] {
  const retry = { name, arguments: {}, requestState, ...inputResponses !== undefined && { inputResponses } }
  return retry
}

// requestState の本体（v1. と署名の間）の 1 字を変える
function tampered(state: string): string {
  const index = state.indexOf('.') + 1
  return `${state.slice(0, index)}${state.charAt(index) === 'A' ? 'B' : 'A'}${state.slice(index + 1)}`
}

describe('requestState の検証', () => {
  it('呼び直しの requestState を書き換えると、コマンドを呼ばずに要求を拒む', async () => {
    await explains('サーバが署名した `requestState` の改ざんの検出のテストです。書き換えた `requestState` で呼び直した場合に、コマンドを実行せずに Invalid Params の誤りで拒否することを確認します。')
    const { client, first } = await givenStep('自動で呼び直さないクライアントが、1 回目の input_required を受け取っている', async () => {
      const connection = await connect([PAGE_TOOL], { era: '2026-07-28', browser: () => ({ action: 'accept' }), autoFulfill: false })
      return { ...connection, first: await firstRound(connection.client) }
    })
    const outcome = await whenStep('書き換えた requestState で呼び直す', async () => {
      try {
        return await client.callTool(retryOf('page_install', tampered(first.requestState), { page: { action: 'accept' } }))
      }
      catch (error: unknown) {
        return error
      }
    })
    thenStepSync('Invalid Params の誤りで拒み、コマンドは 1 回目の分しか呼ばれない', () => {
      expect(outcome).toMatchObject({ code: -32_602 })
      expect(outcome instanceof Error ? outcome.message : outcome).toContain('Invalid or expired requestState')
      expect(rounds).toHaveLength(1)
    })
  })

  it('ほかのツールが出した requestState で呼ぶと、コマンドを呼ばずに入力の誤りを返す', async () => {
    await explains('`requestState` を出したツールの確認のテストです。あるツールの出した `requestState` を、別のツールの呼び出しに付けた場合の動作として、コマンドを実行せずに `invalid-input` の失敗を返すことを確認します。')
    const { client, first } = await givenStep('自動で呼び直さないクライアントが、入力を求めるツールの requestState を受け取っている', async () => {
      const connection = await connect([PAGE_TOOL, OTHER_TOOL], { era: '2026-07-28', browser: () => ({ action: 'accept' }), autoFulfill: false })
      return { ...connection, first: await firstRound(connection.client) }
    })
    const result = await whenStep('その requestState を付けて別のツールを呼び出す', async () => await client.callTool(retryOf('other_install', first.requestState)))
    thenStepSync('入力の誤りを返し、別のツールのコマンドは呼ばれない', () => {
      const outcome = toolOutcomeOf(result)
      expect(outcome.isError).toBe(true)
      expect(outcome.structured).toMatchObject({ kind: 'invalid-input', detail: 'invalid input: requestState was not issued by other_install' })
      expect(rounds).toHaveLength(1)
    })
  })
})

describe('入力を求めたときの後片付け', () => {
  it('コマンドが入力を求めて止まっても、作業ディレクトリと環境変数を呼び出しの前に戻す', async () => {
    await explains('入力 `directory` を渡した呼び出しで、コマンドが入力を求めた場合のテストです。1 回目と呼び直しのどちらも、終わった後で作業ディレクトリと環境変数を呼び出しの前の状態に戻すことを確認します。')
    const environment: Record<string, string | undefined> = {}
    const moves: string[] = []
    const host: CallHost = {
      cwd: () => '/session',
      changeDirectory: (directory) => {
        moves.push(directory)
      },
      environment,
    }
    const leaky = defineTool({
      ...PAGE_SPEC,
      run: async (_input, io) => {
        environment['PECOT_TEST_ROUND'] = String(rounds.length + 1)
        return await askForPage(io)
      },
    })
    const repository = await givenStep('git のリポがあり、URL モードを宣言したクライアントがサーバにつながっている', async () => {
      const root = createGitRepository()
      await connect([leaky], { era: '2026-07-28', browser: () => ({ action: 'accept' }) }, { host })
      return root
    })
    const result = await whenStep('リポを directory に渡して、入力を求めるツールを呼び出す', async () => await connections[0]?.client.callTool({ name: 'page_install', arguments: { directory: repository } }))
    thenStepSync('どちらの回もリポへ移ってから元へ戻り、足された環境変数は残らない', () => {
      expect(toolOutcomeOf(result ?? {}).structured).toEqual({ action: 'accept' })
      expect(moves).toEqual([repository, '/session', repository, '/session'])
      expect(environment).toEqual({})
    })
  })
})
