/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

// 配布物の official-mcp.md の Copilot CLI の形。組み込みのサーバを同じ名前で上書きして features を渡す
export const COPILOT_OFFICIAL_MCP = {
  mcpServers: {
    'github-mcp-server': {
      type: 'http',
      url: 'https://api.githubcopilot.com/mcp/x/all',
      headers: { 'X-MCP-Features': 'issue_dependencies,mcp_apps_disable_form_deferral' },
      tools: ['*'],
    },
  },
}

export interface RunCopilotInput {
  readonly pluginDirs: readonly string[]
  readonly prompt: string
  readonly cwd: string
  readonly outputFile: string
  /**
  --agent に渡すエージェント（pecot-w:w-implementer など）
  */
  readonly agent?: string | undefined
  readonly useOfficialMcp?: boolean
  /**
  子に足す環境変数。BYOK の応答役（COPILOT_PROVIDER_BASE_URL など）を渡す
  */
  readonly environment?: Readonly<Record<string, string>>
  readonly timeoutMs?: number
}

export interface RunCopilotResult {
  readonly exitCode: number
  readonly lines: readonly unknown[]
}

const DEFAULT_TIMEOUT_MS = 25 * 60 * 1000

/**
配布物の cuj-run.md の形で子の copilot を起動する
*/
export function copilotArguments(input: RunCopilotInput): string[] {
  return [
    ...input.pluginDirs.flatMap(directory => ['--plugin-dir', directory]),
    '--trust-folder',
    '--allow-all-tools',
    '--output-format', 'json',
    ...(input.agent === undefined ? [] : ['--agent', input.agent]),
    ...(input.useOfficialMcp === true
      ? ['--additional-mcp-config', JSON.stringify(COPILOT_OFFICIAL_MCP), '--mcp-github-auth', 'github-mcp-server=https://api.githubcopilot.com']
      : []),
    '-p', input.prompt,
  ]
}

function parseLines(output: string): unknown[] {
  return output.split('\n').filter(line => line.trimStart().startsWith('{')).map((line): unknown => {
    try {
      return JSON.parse(line)
    }
    catch {
      return { unparsed: line }
    }
  })
}

/**
子の copilot を -p で起動し、JSON の出力を outputFile に保存して行ごとに返す
*/
export async function runCopilot(input: RunCopilotInput): Promise<RunCopilotResult> {
  mkdirSync(input.cwd, { recursive: true })
  mkdirSync(path.dirname(input.outputFile), { recursive: true })
  const environment = { ...process.env, ...input.environment, COPILOT_PLUGIN_DIR_ONLY: 'true', COPILOT_AUTO_UPDATE: 'false' }
  const child = spawn('copilot', copilotArguments(input), { cwd: input.cwd, env: environment, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  let errors = ''
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    output += chunk
  })
  child.stderr.on('data', (chunk: string) => {
    errors += chunk
  })
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const state = { wasStopped: false }
  const timer = setTimeout(() => {
    state.wasStopped = true
    child.kill('SIGKILL')
  }, timeoutMs)
  let exitCode: number
  try {
    exitCode = await new Promise<number>((resolve, reject) => {
      child.on('error', reject)
      child.on('close', (code) => {
        resolve(code ?? 1)
      })
    })
  }
  finally {
    clearTimeout(timer)
  }
  writeFileSync(input.outputFile, output)
  if (errors !== '') {
    writeFileSync(`${input.outputFile}.stderr`, errors)
  }
  if (state.wasStopped) {
    throw new Error(`子の copilot が ${String(timeoutMs)} ミリ秒で終わらないので停止しました`)
  }
  return { exitCode, lines: parseLines(output) }
}
