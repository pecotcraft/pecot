import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

// 配布物の official-mcp.md と同じ URL。認証はクラウドのプロキシが Network secrets のトークンを差し込む
export const OFFICIAL_MCP_URL = 'https://api.githubcopilot.com/mcp/x/all?features=issue_dependencies,mcp_apps_disable_form_deferral'

/**
公式の GitHub MCP のツールを呼び、結果の文字を JSON として読む。テストの側から検証用のリポとボードを読み書きする
*/
export class GithubMcp {
  readonly #client: Client

  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- SDK の型
  constructor(client: Client) {
    this.#client = client
  }

  async call(name: string, arguments_: Readonly<Record<string, unknown>>): Promise<unknown> {
    const result = await this.#client.callTool({ name, arguments: { ...arguments_ } })
    const blocks: readonly unknown[] = Array.isArray(result.content) ? result.content : []
    const text = blocks
      .map(block => (typeof block === 'object' && block !== null && 'text' in block && typeof block.text === 'string' ? block.text : ''))
      .join('\n')
    if (result.isError === true) {
      throw new Error(`${name} が失敗しました: ${text}`)
    }
    try {
      const parsed: unknown = JSON.parse(text)
      return parsed
    }
    catch {
      return text
    }
  }

  async close(): Promise<void> {
    await this.#client.close()
  }
}

export async function connectGithubMcp(url: string = OFFICIAL_MCP_URL): Promise<GithubMcp> {
  const client = new Client({ name: 'pecot-scenario-runs', version: '0.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url)))
  return new GithubMcp(client)
}
