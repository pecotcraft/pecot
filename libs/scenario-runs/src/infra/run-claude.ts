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

/**
子の claude を起動し、prompt だけを標準入力の stream-json で渡す。
出力の stream-json は streamFile に保存し、行ごとに読んだ配列を返す。
*/
export async function runClaude(input: RunClaudeInput): Promise<RunClaudeResult> {
  mkdirSync(input.cwd, { recursive: true })
  mkdirSync(path.dirname(input.streamFile), { recursive: true })
  const environment = { ...process.env }
  // 親のセッションが読み込んだプラグインを子に渡さない
  delete environment['CLAUDE_CODE_PLUGIN_DIRS']
  const arguments_ = [
    '-p',
    '--input-format', 'stream-json',
    '--replay-user-messages',
    '--output-format', 'stream-json',
    '--verbose',
    ...input.pluginDirs.flatMap(directory => ['--plugin-dir', directory]),
    '--allowedTools', allowedTools(input.pluginDirs).join(','),
  ]
  const child = spawn('claude', arguments_, { cwd: input.cwd, env: environment, stdio: ['pipe', 'pipe', 'pipe'] })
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
  child.stdin.end(userMessage(input.prompt))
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
  writeFileSync(input.streamFile, output)
  if (errors !== '') {
    writeFileSync(`${input.streamFile}.stderr`, errors)
  }
  if (state.wasStopped) {
    throw new Error(`子の claude が ${String(timeoutMs)} ミリ秒で終わらないので停止しました`)
  }
  return { exitCode, lines: parseLines(output) }
}
