import process from 'node:process'

import { Client } from '@modelcontextprotocol/client'
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio'

import type { ToolCaller } from './sandbox-snapshot.js'
import { requireSandboxToolCall } from './sandbox-target.js'
import { retryOnServerError } from './server-error.js'

// issue_dependency_write は機能フラグ issue_dependencies の下にある
const SERVER_ARGUMENTS: readonly string[] = ['stdio', '--toolsets=all', '--features=issue_dependencies']
const PROXY_VARIABLES: ReadonlySet<string> = new Set(['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy', 'SSL_CERT_FILE'])
const CALL_TIMEOUT_MS = 5 * 60 * 1000

export interface GithubMcpOptions {
  readonly environment?: Readonly<Record<string, string | undefined>>
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isTextBlock(value: unknown): value is { readonly type: 'text', readonly text: string } {
  return isRecord(value) && value['type'] === 'text' && typeof value['text'] === 'string'
}

/**
ツールの結果の text を結び、JSON なら読んだ値を、読めなければ文字のまま返す
*/
export function toolResultValue(result: unknown): unknown {
  const content = isRecord(result) && Array.isArray(result['content']) ? result['content'] : []
  const text = content.filter(block => isTextBlock(block)).map(block => block.text).join('\n')
  try {
    const parsed: unknown = JSON.parse(text)
    return parsed
  }
  catch {
    return text
  }
}

/**
github-mcp-server を起動する値。実行ファイルは PECOT_GITHUB_MCP_SERVER、無ければ PATH の github-mcp-server。トークンは GH_TOKEN を渡す
*/
export function githubMcpServerParameters(environment: Readonly<Record<string, string | undefined>>): { command: string, args: string[], env: Record<string, string> } {
  const token = environment['GH_TOKEN']
  if (token === undefined || token === '') throw new Error('GH_TOKEN がありません。検証用のリポに書けるトークンを GH_TOKEN に置いてください')
  const proxies = Object.entries(environment).filter((entry): entry is [string, string] => PROXY_VARIABLES.has(entry[0]) && entry[1] !== undefined)
  return {
    command: environment['PECOT_GITHUB_MCP_SERVER'] ?? 'github-mcp-server',
    args: [...SERVER_ARGUMENTS],
    env: { ...getDefaultEnvironment(), ...Object.fromEntries(proxies), GITHUB_PERSONAL_ACCESS_TOKEN: token },
  }
}

export interface GithubMcp extends ToolCaller {
  close(): Promise<void>
}

function createdProjectNumber(value: unknown): unknown {
  if (!isRecord(value)) return undefined
  return value['number'] ?? (isRecord(value['project']) ? value['project']['number'] : undefined)
}

/**
MCP のクライアントのうち、ツールを呼ぶ口と閉じる口
*/
export interface ToolClient {
  callTool(request: { readonly name: string, readonly arguments: Readonly<Record<string, unknown>> }, options: { readonly timeout: number }): Promise<{ readonly isError?: unknown, readonly content?: unknown }>
  close(): Promise<void>
}

/**
クライアントを、書き込みを検証用のリポとボードだけに通す ToolCaller にする。create_project で作った project には書いてよい
*/
export function sandboxToolCaller(client: ToolClient, sleep?: (milliseconds: number) => Promise<void>): GithubMcp {
  // このテストが create_project で作った project。検証用のボードのほかに書いてよい
  const createdProjects = new Set<number>()
  return {
    async call(name, arguments_, completed) {
      requireSandboxToolCall(name, arguments_, createdProjects)
      const value = await retryOnServerError(async () => {
        const result = await client.callTool({ name, arguments: { ...arguments_ } }, { timeout: CALL_TIMEOUT_MS })
        const read = toolResultValue(result)
        if (result.isError === true) throw new Error(`公式の MCP の ${name} が失敗しました: ${typeof read === 'string' ? read : JSON.stringify(read)}`)
        return read
      }, sleep, undefined, completed)
      const created = name === 'projects_write' && arguments_['method'] === 'create_project' ? createdProjectNumber(value) : undefined
      if (typeof created === 'number') createdProjects.add(created)
      return value
    },
    async close() {
      await client.close()
    },
  }
}

/**
公式の GitHub MCP サーバ（github-mcp-server）に stdio でつなぐ。書き込みは検証用のリポとボードだけに通す
*/
export async function connectGithubMcp(options: GithubMcpOptions = {}): Promise<GithubMcp> {
  const transport = new StdioClientTransport({ ...githubMcpServerParameters(options.environment ?? process.env), stderr: 'inherit' })
  const client = new Client({ name: 'pecot-ci-sandbox-writer', version: '0.0.0' })
  await client.connect(transport)
  return sandboxToolCaller(client)
}
