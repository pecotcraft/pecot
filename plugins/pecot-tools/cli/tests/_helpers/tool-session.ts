// awscli のテストダブルと、MCP のサーバへの接続を、テストごとに用意して片付ける。
// PATH を stub するため it.concurrent は使わない。ensureAwscli の memo は毎ケース捨てる。

import { afterEach, beforeEach, expect } from 'vitest'

import { resetAwscliProbe } from '../../src/infra/awscli.js'
import { closeMcp, connectMcp, type ConnectedMcp } from '../../src/mcp/tests/_client.js'
import { allTools } from '../../src/mcp/tools/index.js'
import { useFakeAws, type FakeAws, type FakeAwsOptions } from './fake-aws.js'
import { isRecord } from './records.js'
import { step } from './step.js'

export type RawResult = Awaited<ReturnType<ConnectedMcp['client']['callTool']>>

export interface ToolSession {
  readonly client: () => ConnectedMcp['client']
  /**
  MCP のサーバへ接続済みであることを確かめたうえで、awscli のテストダブルを PATH の先頭に置く。
  */
  readonly installed: (options?: Readonly<FakeAwsOptions>) => FakeAws
  /**
  tools/call を送り、応答をそのまま返す。
  */
  readonly callRaw: (name: string, arguments_: Readonly<Record<string, unknown>>) => Promise<RawResult>
  /**
  tools/call の structuredContent を Record として取り出す。
  */
  readonly call: (
    name: string,
    arguments_?: Readonly<Record<string, unknown>>,
  ) => Promise<{ readonly isError: unknown, readonly structured: Record<string, unknown> }>
  /**
  直近のテストダブルが受け取った引数。`--version` の確認呼び出しも含む。
  */
  readonly callLog: () => readonly (readonly string[])[]
  /**
  isError の応答の形と、awscli が起動しないことを確かめ、structuredContent を返す。
  */
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- SDK の応答は mutable な型
  readonly assertIsError: (name: string, result: Readonly<RawResult>) => Record<string, unknown>
}

/**
`--version` の確認呼び出しを除いた awscli 呼び出し。
*/
export function commandCalls(instance: Readonly<FakeAws>): readonly (readonly string[])[] {
  return instance.callLog().filter(call => call[0] !== '--version')
}

/**
`describe` / ファイルの直下で 1 度だけ呼ぶ。
*/
export function useToolSession(options: Readonly<{ timeoutMs?: number }> = {}): ToolSession {
  const fakeAws = useFakeAws()
  const mcp: { connected: ConnectedMcp | undefined } = { connected: undefined }

  beforeEach(async () => {
    resetAwscliProbe()
    mcp.connected = await connectMcp(allTools(options))
  })

  afterEach(async () => {
    if (mcp.connected !== undefined) await closeMcp(mcp.connected)
    mcp.connected = undefined
  })

  const client: ToolSession['client'] = () => {
    if (mcp.connected === undefined) throw new Error('サーバへ接続できていません')
    return mcp.connected.client
  }
  const callLog: ToolSession['callLog'] = () => fakeAws.current().callLog()
  const callRaw: ToolSession['callRaw'] = async (name, arguments_) =>
    step(`MCP で ${name} を呼ぶ`, async () => client().callTool({ name, arguments: { ...arguments_ } }))

  return {
    client,
    callLog,
    callRaw,
    installed: (fakeOptions = {}) => {
      client()
      return fakeAws.install(fakeOptions)
    },
    call: async (name, arguments_ = {}) => {
      const result = await callRaw(name, arguments_)
      const structured = result.structuredContent
      if (!isRecord(structured)) throw new Error(`${name} の structuredContent がありません`)
      return { isError: result.isError, structured }
    },
    assertIsError: (name, result) => {
      const structured = result.structuredContent
      expect(result.isError, `${name} が isError にならなかった`).toBe(true)
      if (!isRecord(structured)) throw new Error(`${name} の structuredContent がありません`)
      expect(['not-allowed', 'invalid-input'], `${name} の kind`).toContain(structured['kind'])
      expect(typeof structured['detail']).toBe('string')
      expect(structured).not.toHaveProperty('reason')
      // awscli は起動しないので log は載らない。
      expect(structured).not.toHaveProperty('stderr')
      expect(structured).not.toHaveProperty('log')
      expect(callLog(), `${name} で awscli が起動した`).toEqual([])
      return structured
    },
  }
}
