// build した MCP のサーバを、URL モードを宣言しない stdio のクライアント（MCP Inspector の --cli と同じ）で起動して app_create を呼ぶ。
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { describe, expect, it } from 'vitest'

import { createGitRepository } from '../../../../../libs/workflow-core/tests/_helpers/git-repository.js'
import { makeTemporaryDirectory } from '../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { AttachingClient } from '../_helpers/attaching-client.js'
import { toolOutcomeOf } from '../_helpers/mcp-client.js'
import type { ToolOutcome } from '../_helpers/mcp-client.js'
import { builtServer, builtServerProblem } from '../parity/built-server.js'
import { explains } from '../_helpers/explains.js'
import { givenStep, thenStep, thenStepSync, whenStep } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'

const TEST_TIMEOUT_MS = 30_000

describe('build した MCP のサーバの app_create', () => {
  it('ツールの一覧に app_create があり、持ち主の違うリポを渡すと App を作成せずに invalid-repos を返す', { timeout: TEST_TIMEOUT_MS }, async (context) => {
    await verifies(context, 'PW-APP-CREATE-06')
    await explains('build した MCP のサーバを、URL モードを宣言しないクライアントで起動した場合のテストです。ツールの一覧に `app_create` が存在し、持ち主の違う 2 つのリポを渡すと `invalid-repos` を返すことを確認します。')
    const problem = await givenStep('MCP のサーバが build されている', () => builtServerProblem())
    const client = new AttachingClient({ name: 'inspector-like-client', version: '0.0.0' })
    const session = createGitRepository()
    const environment = { PATH: process.env['PATH'] ?? '/usr/bin:/bin', HOME: makeTemporaryDirectory(), CLAUDE_PROJECT_DIR: session, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }
    const observed = await whenStep('サーバを起動し、tools/list と、持ち主の違う 2 つのリポでの app_create を呼ぶ', async () => {
      await client.connect(new StdioClientTransport({ command: builtServer.command, args: [...builtServer.args], env: environment, cwd: session, stderr: 'ignore' }))
      try {
        const { tools } = await client.listTools()
        const outcome: ToolOutcome = toolOutcomeOf(await client.callTool({ name: 'app_create', arguments: { repos: ['acme/a', 'other/b'], owner_type: 'organization' } }))
        return { names: tools.map(tool => tool.name), outcome }
      }
      finally {
        await client.close()
      }
    })
    await thenStep('一覧に app_create があり、結果は invalid-repos の失敗になる', () => {
      expect(problem).toBeUndefined()
      expect(observed.names).toContain('app_create')
      expect(observed.outcome.isError).toBe(true)
      expect(observed.outcome.structured['kind']).toBe('invalid-input')
      expect(observed.outcome.structured['problems']).toMatchObject([{ code: 'invalid-repos' }])
      expect(JSON.stringify(observed.outcome.structured['problems'])).toMatch(/same owner/u)
    })
    thenStepSync('App の作成画面の URL を提示していない', () => {
      expect(JSON.stringify(observed.outcome.structured)).not.toContain('settings/apps/new')
    })
  })
})
