// MCP サーバをテストのプロセスの中で起動する。vitest を読まないので、Cucumber.js の step 定義からも使える。
import { InMemoryTransport } from '@modelcontextprotocol/client'
import { serveStdio, type StdioServerHandle } from '@modelcontextprotocol/server/stdio'
import { z } from 'zod'

import { mcpServeDefaultDependencies } from '../../src/mcp/serve.js'
import { createMcpServer, type ToolDefinition } from '../../src/mcp/server.js'

export interface InProcessServer {
  readonly handle: StdioServerHandle
  readonly clientTransport: InMemoryTransport
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
export function serveInProcess(tools: readonly ToolDefinition[], options: { readonly progressIntervalMs?: number } = {}): InProcessServer {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const handle = serveStdio(() => createMcpServer(tools, options), { transport: serverTransport })
  return { handle, clientTransport }
}

/**
main.ts が起動するものと同じサーバを、テストのプロセスの中で起動する
*/
export async function serveDefaultInProcess(): Promise<InProcessServer> {
  // 実装で mcpServeDefaultDependencies が Promise を返す
  const { createServer } = await Promise.resolve(mcpServeDefaultDependencies())
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  return { handle: serveStdio(createServer, { transport: serverTransport }), clientTransport }
}

/**
入力が無く、run が完了すると名前だけを返すツール
*/
export function toolRunning(name: string, run: () => Promise<void>): ToolDefinition {
  return {
    name,
    config: { title: 'Test tool', inputSchema: z.object({}) },
    handler: async () => {
      await run()
      return { content: [{ type: 'text', text: name }] }
    },
  }
}
