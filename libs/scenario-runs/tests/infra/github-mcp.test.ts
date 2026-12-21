import { describe, expect, it } from 'vitest'

import { githubMcpServerParameters, toolResultValue } from '../../src/infra/github-mcp.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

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
    await explains('github-mcp-server を起動する値を作る関数のテストです。PECOT_GITHUB_MCP_SERVER がある場合にその実行ファイルを使い、GH_TOKEN を GITHUB_PERSONAL_ACCESS_TOKEN に、プロキシの変数をそのまま渡すことを確認します。')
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

  it('GH_TOKEN が無いと、起動する前に例外にする', async () => {
    await explains('github-mcp-server を起動する値を作る関数のテストです。GH_TOKEN が無い場合に、起動せずに理由の例外を送出することを確認します。')
    const environment = givenStepSync('GH_TOKEN の無い環境変数がある', () => ({}))
    const message = whenStepSync('githubMcpServerParameters を呼び出す', () => thrownMessage(() => githubMcpServerParameters(environment)))
    thenStepSync('GH_TOKEN が無いことを示す例外を送出する', () => {
      expect(message).toBe('GH_TOKEN がありません。検証用のリポに書けるトークンを GH_TOKEN に置いてください')
    })
  })
})
