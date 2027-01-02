/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { githubMcpServerParameters, sandboxToolCaller, toolResultValue } from '../../src/infra/github-mcp.js'
import type { ToolClient } from '../../src/infra/github-mcp.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

testFeature('SCENARIO_RUNS-COMMAND-SCENARIO_RUN')

async function noWait(): Promise<void> {
  await Promise.resolve()
}

describe('toolResultValue', () => {
  it.each([
    { case: 'JSON の text', result: { content: [{ type: 'text', text: '{"number":7,"url":"https://example.test/7"}' }] }, expected: { number: 7, url: 'https://example.test/7' } },
    { case: 'JSON でない text', result: { content: [{ type: 'text', text: 'created' }] }, expected: 'created' },
    { case: 'text でない block を含む結果', result: { content: [{ type: 'image', data: 'x' }, { type: 'text', text: '[1,2]' }] }, expected: [1, 2] },
    { case: 'content の無い結果', result: {}, expected: '' },
  ])('$case は、text を読んだ値を返す', async ({ result, expected }) => {
    await explains('公式の MCP のツールの結果を読む関数のテストです。text の block を結び、JSON なら読んだ値を、読めなければ文字のまま返すことを確認します。')
    const given = givenStepSync('公式の MCP のツールの結果がある', () => result)
    const value = whenStepSync('toolResultValue を呼び出す', () => toolResultValue(given))
    thenStepSync('text を読んだ値を返す', () => {
      expect(value).toEqual(expected)
    })
  })
})

describe('githubMcpServerParameters', () => {
  it('PECOT_GITHUB_MCP_SERVER の実行ファイルを、GH_TOKEN とプロキシを渡して stdio で起動する', async () => {
    await explains('github-mcp-server を起動する値を作る関数のテストです。PECOT_GITHUB_MCP_SERVER がある場合は、その実行ファイルを使います。GH_TOKEN は GITHUB_PERSONAL_ACCESS_TOKEN として渡し、プロキシの変数はそのまま渡すことを確認します。')
    const environment = givenStepSync('実行ファイル・トークン・プロキシの環境変数がある', () => ({ PECOT_GITHUB_MCP_SERVER: '/opt/github-mcp-server', GH_TOKEN: 'token-1', HTTPS_PROXY: 'http://proxy.test:3128', UNRELATED: 'x' }))
    const parameters = whenStepSync('githubMcpServerParameters を呼び出す', () => githubMcpServerParameters(environment))
    thenStepSync('実行ファイル・引数・環境変数を返す', () => {
      expect(parameters.command).toBe('/opt/github-mcp-server')
      expect(parameters.args).toEqual(['stdio', '--toolsets=all', '--features=issue_dependencies'])
      expect(parameters.env).toMatchObject({ GITHUB_PERSONAL_ACCESS_TOKEN: 'token-1', HTTPS_PROXY: 'http://proxy.test:3128' })
      expect(parameters.env).not.toHaveProperty('UNRELATED')
      expect(parameters.env).not.toHaveProperty('GH_TOKEN')
    })
  })

  it('PECOT_GITHUB_MCP_SERVER が無いと、PATH の github-mcp-server を使う', async () => {
    await explains('github-mcp-server を起動する値を作る関数のテストです。PECOT_GITHUB_MCP_SERVER が無い場合に、PATH の github-mcp-server を実行ファイルにすることを確認します。')
    const environment = givenStepSync('トークンだけの環境変数がある', () => ({ GH_TOKEN: 'token-1' }))
    const parameters = whenStepSync('githubMcpServerParameters を呼び出す', () => githubMcpServerParameters(environment))
    thenStepSync('実行ファイルが github-mcp-server になる', () => {
      expect(parameters.command).toBe('github-mcp-server')
    })
  })

  it('GH_TOKEN が無いと、起動前に例外を投げる', async () => {
    await explains('github-mcp-server を起動する値を作る関数のテストです。GH_TOKEN が無い場合に、起動せずに理由の例外を送出することを確認します。')
    const environment = givenStepSync('GH_TOKEN の無い環境変数がある', () => ({}))
    const message = whenStepSync('githubMcpServerParameters を呼び出す', () => thrownMessage(() => githubMcpServerParameters(environment)))
    thenStepSync('GH_TOKEN が無いことを示す例外を送出する', () => {
      expect(message).toBe('GH_TOKEN がありません。検証用のリポに書けるトークンを GH_TOKEN に置いてください')
    })
  })
})

interface FakeCall {
  readonly name: string
  readonly arguments: Readonly<Record<string, unknown>>
}

// 呼び出しを控え、決めた結果を返す MCP のクライアントのテストダブル
function fakeClient(results: ReadonlyMap<string, { readonly isError?: boolean, readonly text: string }>): { client: ToolClient, calls: FakeCall[], closed: () => boolean } {
  const calls: FakeCall[] = []
  let isClosed = false
  const client: ToolClient = {
    callTool(request) {
      calls.push(request)
      const result = results.get(request.name) ?? { text: '{}' }
      return Promise.resolve({ isError: result.isError, content: [{ type: 'text', text: result.text }] })
    },
    close() {
      isClosed = true
      return Promise.resolve()
    },
  }
  return { client, calls, closed: () => isClosed }
}

async function rejectedMessage(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  }
  catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
  throw new Error('例外が送出されませんでした')
}

describe('sandboxToolCaller', () => {
  it('検証用のリポへの書き込みは、クライアントに渡して結果の JSON を返す', async () => {
    await explains('公式の MCP のクライアントを包む関数のテストです。検証用のリポへの書き込みをクライアントに渡し、結果の text を読んだ値を返すことを確認します。')
    const fake = givenStepSync('issue_write が Issue の番号を返すクライアントがある', () => fakeClient(new Map([['issue_write', { text: '{"number":12}' }]])))
    const value = await whenStep('検証用のリポに issue_write を呼ぶ', () => sandboxToolCaller(fake.client).call('issue_write', { owner: 'pecotcraft', repo: 'pecot-sandbox', method: 'create' }))
    thenStepSync('クライアントに渡り、結果の JSON を返す', () => {
      expect(value).toEqual({ number: 12 })
      expect(fake.calls.map(call => call.name)).toEqual(['issue_write'])
    })
  })

  it('検証用のリポの外への書き込みは、クライアントへ渡さず例外を投げる', async () => {
    await explains('公式の MCP のクライアントを包む関数のテストです。検証用のリポの外へ書き込む呼び出しを、クライアントへ渡す前に止めることを確認します。')
    const fake = givenStepSync('クライアントがある', () => fakeClient(new Map()))
    const message = await whenStep('このリポに issue_write を呼ぶ', () => rejectedMessage(sandboxToolCaller(fake.client).call('issue_write', { owner: 'pecotcraft', repo: 'pecot', method: 'create' })))
    thenStepSync('クライアントに渡さず、repo を示す例外を送出する', () => {
      expect(message).toContain('repo が pecot です')
      expect(fake.calls).toEqual([])
    })
  })

  it('ツールの結果が isError なら、ツールの名前と結果の文で例外にする', async () => {
    await explains('公式の MCP のクライアントを包む関数のテストです。ツールの結果が isError のときに、ツールの名前と結果の文を含む例外を送出することを確認します。')
    const fake = givenStepSync('create_branch が isError を返すクライアントがある', () => fakeClient(new Map([['create_branch', { isError: true, text: 'Reference already exists' }]])))
    const message = await whenStep('検証用のリポに create_branch を呼ぶ', () => rejectedMessage(sandboxToolCaller(fake.client).call('create_branch', { owner: 'pecotcraft', repo: 'pecot-sandbox', branch: 'cuj/1-x' })))
    thenStepSync('ツールの名前と結果の文の例外を送出する', () => {
      expect(message).toBe('公式の MCP の create_branch が失敗しました: Reference already exists')
    })
  })

  it('要求の完了を確認できると、呼び直さずに、確認した結果を返す', async () => {
    await explains('公式の MCP のクライアントを包む関数のテストです。PR の作成の後に 502 が返り、作成の完了を確認できた場合に、同じツールを呼び直さないことを確認します。')
    const fake = givenStepSync('create_pull_request に 502 を返すクライアントがある', () => fakeClient(new Map([['create_pull_request', { isError: true, text: 'failed to create pull request: POST https://api.github.com/repos/pecotcraft/pecot-sandbox/pulls: 502  []' }]])))
    const value = await whenStep('完了を確認する関数を指定して、create_pull_request を呼ぶ', () => sandboxToolCaller(fake.client, noWait).call('create_pull_request', { owner: 'pecotcraft', repo: 'pecot-sandbox', head: 'cuj/1' }, () => ({ value: { number: 12 } })))
    thenStepSync('1 回だけ呼び、確認した結果を返す', () => {
      expect(value).toEqual({ number: 12 })
      expect(fake.calls).toHaveLength(1)
    })
  })

  it('ツールの結果が GitHub の 5xx なら、待ってから呼び直し、次の結果を返す', async () => {
    await explains('公式の MCP のクライアントを包む関数のテストです。github-mcp-server が GitHub の 502 を isError で返した場合に、待ってから同じツールを呼び直し、次の結果を返すことを確認します。')
    const calls: string[] = []
    const results = [{ isError: true, text: 'failed to get issue: GET https://api.github.com/repos/pecotcraft/pecot-sandbox/issues/1: 502  []' }, { isError: false, text: '{"number":1}' }]
    const client = givenStepSync('1 回目に 502 を返し、2 回目に結果を返すクライアントがある', (): ToolClient => ({
      callTool(request) {
        calls.push(request.name)
        const result = results.shift() ?? { isError: false, text: '{}' }
        return Promise.resolve({ isError: result.isError, content: [{ type: 'text', text: result.text }] })
      },
      close: () => Promise.resolve(),
    }))
    const waits: number[] = []
    const value = await whenStep('検証用のリポに issue_dependency_write を呼ぶ', () => sandboxToolCaller(client, (milliseconds) => {
      waits.push(milliseconds)
      return Promise.resolve()
    }).call('issue_dependency_write', { owner: 'pecotcraft', repo: 'pecot-sandbox', issue_number: 1 }))
    thenStepSync('1 回待ってから呼び直し、2 回目の結果を返す', () => {
      expect(value).toEqual({ number: 1 })
      expect(calls).toEqual(['issue_dependency_write', 'issue_dependency_write'])
      expect(waits).toHaveLength(1)
    })
  })

  it.each([
    { case: '結果の最上位の number', text: '{"number":42}' },
    { case: '結果の project の number', text: '{"project":{"number":42}}' },
  ])('create_project で作った project には、$case の番号で書き込める', async ({ text }) => {
    await explains('公式の MCP のクライアントを包む関数のテストです。create_project で作った project の番号を控え、その project への書き込みを通すことを確認します。')
    const fake = givenStepSync('create_project が project の番号を返すクライアントがある', () => fakeClient(new Map([['projects_write', { text }]])))
    const caller = sandboxToolCaller(fake.client)
    await whenStep('create_project を呼び、作った project に書き込む', async () => {
      await caller.call('projects_write', { owner: 'pecotcraft', method: 'create_project', title: 'x' })
      await caller.call('projects_write', { owner: 'pecotcraft', method: 'add_project_item', project_number: 42 })
    })
    thenStepSync('2 つの呼び出しがクライアントに渡る', () => {
      expect(fake.calls).toHaveLength(2)
    })
  })

  it('作っていない project への書き込みは、例外にする', async () => {
    await explains('公式の MCP のクライアントを包む関数のテストです。検証用のボードでも、create_project で作った project でもない project への書き込みを止めることを確認します。')
    const fake = givenStepSync('create_project の結果に番号の無いクライアントがある', () => fakeClient(new Map([['projects_write', { text: 'created' }]])))
    const caller = sandboxToolCaller(fake.client)
    const message = await whenStep('create_project の後に、別の project に書き込む', async () => {
      await caller.call('projects_write', { owner: 'pecotcraft', method: 'create_project', title: 'x' })
      return rejectedMessage(caller.call('projects_write', { owner: 'pecotcraft', method: 'add_project_item', project_number: 42 }))
    })
    thenStepSync('project_number を示す例外を送出する', () => {
      expect(message).toContain('project_number が 42 です')
    })
  })

  it('close は、クライアントを閉じる', async () => {
    await explains('公式の MCP のクライアントを包む関数のテストです。close でクライアントの接続を閉じることを確認します。')
    const fake = givenStepSync('クライアントがある', () => fakeClient(new Map()))
    await whenStep('close を呼ぶ', () => sandboxToolCaller(fake.client).close())
    thenStepSync('クライアントが閉じる', () => {
      expect(fake.closed()).toBe(true)
    })
  })
})
