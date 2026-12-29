// SSO の 2 件を MCP 越しに呼ぶテストの接続。PATH を stub するため it.concurrent は使わない。

import { afterEach, beforeEach } from 'vitest'

import { resetAwscliProbe } from '../../src/infra/awscli.js'
import type { LoginRegistryOptions } from '../../src/infra/sso/login-registry.js'
import { closeMcp, connectMcp, type ConnectedMcp } from '../../src/mcp/tests/_client.js'
import { allTools } from '../../src/mcp/tools/index.js'
import type { FakeAws } from './fake-aws.js'
import { useLoginRegistry } from './login-registry.js'
import { isRecord } from './records.js'
import { step } from './step.js'

/**
tools/call の応答のうち、テストが見る部分。sentence は content の 1 つ目の text（成功の文か失敗の detail）。
*/
interface Called {
  readonly structured: Record<string, unknown>
  readonly isError: boolean
  readonly sentence: string
}

type Arguments = Readonly<Record<string, unknown>>

interface SsoSession {
  /**
  レジストリを差し替えたサーバへ接続する。共有インスタンスを使うとケース間で状態が混在する。
  */
  readonly connect: (options?: Readonly<LoginRegistryOptions>) => Promise<void>
  readonly callTool: (name: string, arguments_?: Arguments) => Promise<Called>
  readonly call: (name: string, arguments_?: Arguments) => Promise<Record<string, unknown>>
}

/**
SSO のツールを公開するサーバへの接続を、テストごとに用意して閉じる。ファイルの直下で 1 度だけ呼ぶ。
*/
export function useSsoSession(): SsoSession {
  const newRegistry = useLoginRegistry()
  const mcp: { connected: ConnectedMcp | undefined } = { connected: undefined }

  beforeEach(() => {
    resetAwscliProbe()
  })

  afterEach(async () => {
    if (mcp.connected !== undefined) await closeMcp(mcp.connected)
    mcp.connected = undefined
  })

  async function connect(options: Readonly<LoginRegistryOptions> = {}): Promise<void> {
    mcp.connected = await connectMcp(allTools({ loginRegistry: newRegistry(options) }))
  }

  async function callTool(name: string, arguments_: Arguments = {}): Promise<Called> {
    return step(`MCP で ${name} を呼ぶ`, async () => {
      if (mcp.connected === undefined) throw new Error('サーバへ接続できていません')
      const result = await mcp.connected.client.callTool({ name, arguments: { ...arguments_ } })
      const structured = result.structuredContent
      if (!isRecord(structured)) throw new Error(`${name} の structuredContent がありません`)
      const [first] = Array.isArray(result.content) ? result.content : []
      const sentence = first?.type === 'text' ? first.text : ''
      return { structured, isError: result.isError === true, sentence }
    })
  }

  async function call(name: string, arguments_: Arguments = {}): Promise<Record<string, unknown>> {
    const called = await callTool(name, arguments_)
    return called.structured
  }

  return { connect, callTool, call }
}

/**
`--version` の確認呼び出しを除いた awscli 呼び出しの件数。
*/
export function commandCallCount(instance: Readonly<FakeAws>): number {
  return instance.callLog().filter(call => call[0] !== '--version').length
}
