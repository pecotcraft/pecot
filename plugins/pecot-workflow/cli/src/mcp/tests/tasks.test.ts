/**
@module-tag component-integration
*/
// 2026-07-28 の版でつなぎ、MCP の tasks を宣言したクライアントへ、長い待ちに入るツールが task で結果を返すことを確かめる。
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { TasksClientExtension } from '@modelcontextprotocol/client/ext/tasks'
import { setTimeout as delay } from 'node:timers/promises'

import { afterEach, describe, expect, it } from 'vitest'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { z } from 'zod'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStep, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import { defineTool } from '../../commands/registry.js'
import type { ToolDefinition } from '../../commands/registry.js'
import { exitWith } from '../../commands/tests/support.js'
import { createMcpServer } from '../server.js'

testFeature('PW-MCP-COMMON')

const TOOLS: readonly ToolDefinition[] = [
  defineTool({
    name: 'pr_wait',
    title: 'Test tool',
    description: '待ってから終了コードで終わる',
    input: z.object({ code: z.int(), waits: z.boolean() }),
    output: z.strictObject({}),
    run: async (input, io) => {
      const work = async (): Promise<0> => {
        await delay(20)
        return await exitWith(input.code)
      }
      return input.waits && io.background !== undefined ? await io.background(work) : await work()
    },
  }),
]

const closers: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const close of closers.splice(0)) await close()
})

async function connect(): Promise<TasksClientExtension> {
  const tasks = new TasksClientExtension()
  const client = new Client({ name: 'test-client', version: '0.0.0' }, { extensions: [tasks], versionNegotiation: { mode: { pin: '2026-07-28' } } })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const handle = serveStdio(() => createMcpServer(TOOLS), { transport: serverTransport })
  await client.connect(clientTransport)
  closers.push(async () => {
    await client.close()
    await handle.close()
  })
  return tasks
}

describe('tasks を宣言したクライアントからの tools/call', () => {
  it.for([
    { name: '成功で終わる', code: 0, isError: false },
    { name: '失敗で終わる', code: 1, isError: true },
  ])('待ちに入ったツールが $name と、task を completed にして tools/call と同じ形の結果を返す', async ({ name, code, isError }) => {
    await explains(`待ちに入ったツールの結果を task で返すテストです。ツールが「${name}」場合に、task の状態が \`completed\` になることを確認します。失敗は、\`isError\` の結果として返ります。`)
    const tasks = await givenStep('クライアントが MCP の tasks を宣言してつないでいる', connect)
    const { outcome, settled } = await whenStep('待ちに入るツールを呼び出し、task の終わりを待つ', async () => {
      const called = await tasks.callTool({ name: 'pr_wait', arguments: { code, waits: true } })
      return { outcome: called.kind, settled: called.kind === 'task' ? await tasks.waitFor(called.task.taskId, { pollIntervalMs: 10 }) : undefined }
    })
    thenStepSync('task が completed になり、結果の isError がツールの成否と一致する', () => {
      expect(outcome).toBe('task')
      expect(settled?.status).toBe('completed')
      expect(settled?.status === 'completed' ? settled.result['isError'] === true : undefined).toBe(isError)
    })
  })

  it('ツールが待たずに終わると、task を作成せず、結果をそのまま返す', async () => {
    await explains('待ちに入らないツールの結果のテストです。クライアントが tasks を宣言していても、待たずに終わる呼び出しには task を作成せず、結果を返すことを確認します。')
    const tasks = await givenStep('クライアントが MCP の tasks を宣言してつないでいる', connect)
    const called = await whenStep('待たずに終わるツールを呼び出す', async () => await tasks.callTool({ name: 'pr_wait', arguments: { code: 0, waits: false } }))
    thenStepSync('結果をそのまま返す', () => {
      expect(called.kind).toBe('result')
    })
  })
})
