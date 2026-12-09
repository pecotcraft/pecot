/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリと、写したプラグイン */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

export interface RunClaudeInput {
  readonly pluginDirs: readonly string[]
  readonly prompt: string
  readonly cwd: string
  readonly streamFile: string
  /**
  子を止めるまでの時間。省くと 25 分。step の timeout（30 分）より前に止める
  */
  readonly timeoutMs?: number
  /**
  前の依頼の result の後に順に送る依頼の文。これか onTurnEnd があると、最後の result まで標準入力を閉じない
  */
  readonly followUps?: readonly string[]
  /**
  result の行ごとに、次の依頼を送る前に呼ぶ。turn は 1 から数える
  */
  readonly onTurnEnd?: (turn: number, lines: readonly unknown[]) => Promise<void> | void
  readonly mcpConfigFile?: string
  readonly permissionMode?: string
  readonly extraAllowedTools?: readonly string[]
  /**
  プラグインのほかに接続を許すサーバの名前。system/init にほかのサーバがあれば子を止める
  */
  readonly allowedServers?: readonly string[]
}

const DEFAULT_TIMEOUT_MS = 25 * 60 * 1000

export interface RunClaudeResult {
  readonly exitCode: number
  readonly lines: readonly unknown[]
}

function pluginName(pluginDirectory: string): string {
  const manifest: unknown = JSON.parse(readFileSync(path.join(pluginDirectory, '.claude-plugin', 'plugin.json'), 'utf8'))
  if (typeof manifest !== 'object' || manifest === null || !('name' in manifest) || typeof manifest.name !== 'string') {
    throw new Error(`manifest に name がありません: ${pluginDirectory}`)
  }
  return manifest.name
}

/**
子に許すツール: スキル、写しの中の Read、写しの pecot のサーバのツール
*/
export function allowedTools(pluginDirectories: readonly string[]): string[] {
  const tools = ['Skill']
  for (const directory of pluginDirectories) {
    // 権限の規則は、絶対パスを // で始める
    tools.push(`Read(/${directory}/**)`)
    const server = path.basename(directory).replace(/^plugin-/, '')
    if (existsSync(path.join(directory, '.mcp.json'))) {
      tools.push(`mcp__plugin_${pluginName(directory)}_${server}`)
    }
  }
  return tools
}

function userMessage(prompt: string): string {
  return `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: prompt }] } })}\n`
}

function parseLines(output: string): unknown[] {
  return output.split('\n').filter(line => line.trim() !== '').map((line): unknown => JSON.parse(line))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseLine(line: string): unknown {
  try {
    return JSON.parse(line)
  }
  catch {
    return undefined
  }
}

/**
system/init の mcp_servers のうち、プラグインのものでも allowed にも無いサーバの名前
*/
export function unexpectedServers(line: unknown, allowed: readonly string[]): string[] {
  return isRecord(line) && line['type'] === 'system' && line['subtype'] === 'init' && Array.isArray(line['mcp_servers'])
    ? line['mcp_servers']
        .filter(server => isRecord(server) && server['source'] !== 'plugin' && !allowed.includes(String(server['name'])))
        .map(server => (isRecord(server) ? String(server['name']) : ''))
    : []
}

function commandArguments(input: RunClaudeInput): string[] {
  return [
    '-p',
    '--input-format', 'stream-json',
    '--replay-user-messages',
    '--output-format', 'stream-json',
    '--verbose',
    ...input.pluginDirs.flatMap(directory => ['--plugin-dir', directory]),
    '--allowedTools', [...allowedTools(input.pluginDirs), ...(input.extraAllowedTools ?? [])].join(','),
    ...(input.mcpConfigFile === undefined ? [] : ['--mcp-config', input.mcpConfigFile]),
    ...(input.permissionMode === undefined ? [] : ['--permission-mode', input.permissionMode]),
    // 依頼を順に送る起動では、PostToolUse などのフックの結果も Then で読む
    ...(input.followUps === undefined ? [] : ['--include-hook-events']),
  ]
}

/**
子の claude を起動し、依頼の文を標準入力の stream-json で渡す。followUps は前の依頼の result の後に送る。
出力の stream-json は streamFile に保存し、行ごとに読んだ配列を返す。
*/
export async function runClaude(input: RunClaudeInput): Promise<RunClaudeResult> {
  mkdirSync(input.cwd, { recursive: true })
  mkdirSync(path.dirname(input.streamFile), { recursive: true })
  const environment = { ...process.env }
  // 親のセッションが読み込んだプラグインを子に渡さない
  delete environment['CLAUDE_CODE_PLUGIN_DIRS']
  const child = spawn('claude', commandArguments(input), { cwd: input.cwd, env: environment, stdio: ['pipe', 'pipe', 'pipe'] })
  const followUps = input.followUps ?? []
  const isInteractive = input.followUps !== undefined || input.onTurnEnd !== undefined
  const unexpectedNames: string[] = []
  const failures: unknown[] = []
  const state = { wasStopped: false, stdinClosed: false, turn: 0, pending: '' }
  const received: unknown[] = []
  let output = ''
  let errors = ''
  let chain = Promise.resolve()
  const stop = (): void => {
    child.kill('SIGKILL')
  }
  const onResult = async (): Promise<void> => {
    state.turn += 1
    try {
      await input.onTurnEnd?.(state.turn, [...received])
    }
    catch (error) {
      failures.push(error)
      stop()
      return
    }
    const next = followUps[state.turn - 1]
    if (next === undefined) {
      child.stdin.end()
    }
    else {
      child.stdin.write(userMessage(next))
    }
  }
  const onLine = (text: string): void => {
    const line = parseLine(text)
    received.push(line)
    const unexpected = input.allowedServers === undefined ? [] : unexpectedServers(line, input.allowedServers)
    if (unexpected.length > 0) {
      unexpectedNames.push(...unexpected)
      stop()
      return
    }
    if (!isInteractive || !isRecord(line) || line['type'] !== 'result') {
      return
    }
    const previous = chain
    chain = (async () => {
      await previous
      await onResult()
    })()
  }
  // 止めた子の標準入力への書き込みの失敗は、close の終了コードで扱う
  child.stdin.on('error', () => {
    state.stdinClosed = true
  })
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    output += chunk
    state.pending += chunk
    const parts = state.pending.split('\n')
    state.pending = parts.pop() ?? ''
    for (const part of parts) {
      if (part.trim() !== '') onLine(part)
    }
  })
  child.stderr.on('data', (chunk: string) => {
    errors += chunk
  })
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const timer = setTimeout(() => {
    state.wasStopped = true
    stop()
  }, timeoutMs)
  if (isInteractive) {
    child.stdin.write(userMessage(input.prompt))
  }
  else {
    child.stdin.end(userMessage(input.prompt))
  }
  let exitCode: number
  try {
    exitCode = await new Promise<number>((resolve, reject) => {
      child.on('error', reject)
      child.on('close', (code) => {
        resolve(code ?? 1)
      })
    })
    await chain
  }
  finally {
    clearTimeout(timer)
  }
  writeFileSync(input.streamFile, output)
  if (errors !== '') {
    writeFileSync(`${input.streamFile}.stderr`, errors)
  }
  if (state.wasStopped) {
    throw new Error(`子の claude が ${String(timeoutMs)} ミリ秒で終わらないので停止しました`)
  }
  if (unexpectedNames.length > 0) {
    throw new Error(`想定外の MCP サーバが子に接続されたので停止しました: ${unexpectedNames.join(', ')}`)
  }
  const [failure] = failures
  if (failure !== undefined) {
    throw failure instanceof Error ? failure : new Error('result の後の呼び出しが失敗しました', { cause: failure })
  }
  return { exitCode, lines: parseLines(output) }
}
