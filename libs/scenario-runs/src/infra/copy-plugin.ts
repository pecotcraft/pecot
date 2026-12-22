/* eslint-disable security/detect-non-literal-fs-filename -- パスは作業ツリーのプラグインと、リポの外の実行のディレクトリ */
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

// 写しに含めないディレクトリ。サーバは作業ツリーで build したものを起動するので、依存と結果は要らない
const SKIPPED_DIRECTORIES = new Set(['node_modules', 'test-results', 'coverage'])

// pecot のサーバの名前は、プラグインのディレクトリの名前と同じ。サーバを持たないプラグインは、どの設定にも項目が無い
const MCP_CONFIG_FILES: readonly string[] = ['.mcp.json']

// claude plugin eval は子に PATH と EVAL_* だけを渡すので、mock の GitHub の接続先とトークンは EVAL_* で受けてサーバに渡す。未設定なら空で、サーバは未設定として扱う
const SERVER_ENVIRONMENT = {
  PECOT_GITHUB_API_URL: '${EVAL_GITHUB_API_URL:-}',
  PECOT_GITHUB_COM_TOKEN: '${EVAL_GITHUB_TOKEN:-}',
}

interface McpConfig {
  mcpServers?: Record<string, unknown>
}

function isMcpConfig(value: unknown): value is McpConfig {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function shouldCopy(source: string): boolean {
  // プラグインの外を指すリンクを CLI は読まずに拒否するので、リンクはすべて写さない（scenario-run.md の手順）
  return !SKIPPED_DIRECTORIES.has(path.basename(source)) && !lstatSync(source).isSymbolicLink()
}

function replaceServer(configPath: string, serverName: string, serverMain: string): void {
  if (!existsSync(configPath)) {
    return
  }
  const parsed: unknown = JSON.parse(readFileSync(configPath, 'utf8'))
  if (!isMcpConfig(parsed) || parsed.mcpServers === undefined || !Object.hasOwn(parsed.mcpServers, serverName)) {
    return
  }
  const mcpServers = { ...parsed.mcpServers, [serverName]: { type: 'stdio', command: 'node', args: [serverMain], env: SERVER_ENVIRONMENT } }
  writeFileSync(configPath, `${JSON.stringify({ ...parsed, mcpServers }, undefined, 2)}\n`)
}

export interface CopyPluginInput {
  readonly repoRoot: string
  readonly name: string
  readonly runDirectory: string
}

/**
作業ツリーの plugins/<name> を runDirectory/plugin-<name> に写し、写しのパスを返す。
pecot のサーバの項目だけを、作業ツリーで build したサーバを node で起動する形に替える。
*/
export function copyPlugin(input: CopyPluginInput): string {
  const source = path.join(input.repoRoot, 'plugins', input.name)
  if (!existsSync(path.join(source, '.claude-plugin', 'plugin.json'))) {
    throw new Error(`プラグインが見つかりません: plugins/${input.name}`)
  }
  const destination = path.join(input.runDirectory, `plugin-${input.name}`)
  mkdirSync(input.runDirectory, { recursive: true })
  cpSync(source, destination, { recursive: true, filter: shouldCopy })
  const serverMain = path.join(source, 'cli', 'dist', 'main.js')
  for (const file of MCP_CONFIG_FILES) {
    replaceServer(path.join(destination, file), input.name, serverMain)
  }
  return destination
}
