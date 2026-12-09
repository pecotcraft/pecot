import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { Server } from '@modelcontextprotocol/server'
import { describe, expect, it, onTestFinished } from 'vitest'

import { GithubMcp } from '../../src/infra/github-mcp.js'
import { explains } from '../_helpers/explains.js'
import { givenStep, thenStepSync, whenStep } from '../_helpers/step.js'

// 名前ごとに決まった文字を返す偽の GitHub MCP
async function fakeGithub(texts: Readonly<Record<string, string>>): Promise<GithubMcp> {
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- 偽物は schema の無い結果だけを返す
  const server = new Server({ name: 'github', version: '0.0.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler('tools/list', () => ({ tools: [] }))
  server.setRequestHandler('tools/call', (request) => {
    const text = texts[request.params.name]
    return text === undefined ? { content: [{ type: 'text', text: 'not found' }], isError: true } : { content: [{ type: 'text', text }] }
  })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0.0.0' })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  const github = new GithubMcp(client)
  onTestFinished(async () => {
    await github.close()
  })
  return github
}

describe('GithubMcp', () => {
  it('ツールの結果の文字が JSON なら値に、JSON でなければ文字のまま返す', async () => {
    await explains('公式の GitHub MCP の client のテストです。ツールの結果の文字が JSON の場合は読んだ値を、JSON でない場合は文字をそのまま返すことを確認します。')
    const github = await givenStep('list_branches が JSON、get_me が文を返す偽のサーバがある', () => fakeGithub({ list_branches: '[{"name":"main"}]', get_me: 'pecot' }))
    const results = await whenStep('2 つのツールを呼び出す', async () => [await github.call('list_branches', { owner: 'pecotcraft' }), await github.call('get_me', {})])
    thenStepSync('JSON は値に、文はそのままになる', () => {
      expect(results).toEqual([[{ name: 'main' }], 'pecot'])
    })
  })

  it('ツールがエラーの結果を返すと、ツールの名前と文字を含む例外を送出する', async () => {
    await explains('公式の GitHub MCP の client のテストです。ツールが `isError` の結果を返した場合に、ツールの名前と結果の文字を含む例外を送出することを確認します。')
    const github = await givenStep('どのツールも持たない偽のサーバがある', () => fakeGithub({}))
    const message = await whenStep('issue_read を呼び出す', async () => {
      try {
        await github.call('issue_read', {})
        return 'resolved'
      }
      catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    })
    thenStepSync('名前と文字を含む例外を送出する', () => {
      expect(message).toBe('issue_read が失敗しました: not found')
    })
  })
})
