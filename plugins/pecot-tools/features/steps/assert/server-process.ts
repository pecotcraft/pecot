import { spawn } from 'node:child_process'
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'

import { ReadBuffer, serializeMessage, type JSONRPCMessage, type Transport } from '@modelcontextprotocol/client'

import { CLI_DIST, CLI_ROOT, drainStderr, serverEnvironment } from '../../../cli/tests/_helpers/mcp-stdio.js'

export const REQUEST_TIMEOUT_MS = 15_000
const POLL_INTERVAL_MS = 20

/**
probe が値を返すまで待ち、その値を返す
*/
export async function waitFor<T>(description: string, timeoutMs: number, probe: () => T | undefined): Promise<T> {
  const deadline = performance.now() + timeoutMs
  for (;;) {
    const value = probe()
    if (value !== undefined) return value
    if (performance.now() > deadline) throw new Error(`${String(timeoutMs)} ミリ秒待っても、${description}`)
    await sleep(POLL_INTERVAL_MS)
  }
}

function lines(text: string): readonly string[] {
  return text.split('\n').filter(line => line !== '')
}

function parsedOrUndefined(line: string): unknown {
  try {
    return JSON.parse(line)
  }
  catch {
    // 改行の前まで届いた行は、次に読むときに解析し直す
    return undefined
  }
}

export interface ServerExit {
  readonly code: number | undefined
  readonly elapsedMs: number
}

export interface ServerLaunch {
  readonly entry?: string
  readonly extraArguments?: readonly string[]
  readonly cwd?: string
}

/**
build したサーバのプロセス。SDK の StdioClientTransport は、標準出力の全文と終了コードを返さないので、自分で起動する
*/
export class ServerProcess {
  readonly #child
  readonly #exited: Promise<number | undefined>
  readonly stderr: () => string
  stdout = ''
  exit: ServerExit | undefined

  constructor(
    environment: Readonly<Record<string, string>>,
    { entry = CLI_DIST, extraArguments = [], cwd = CLI_ROOT }: ServerLaunch = {},
  ) {
    this.#child = spawn(process.execPath, [entry, ...extraArguments], {
      env: serverEnvironment(environment),
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    this.#child.stdout.setEncoding('utf8')
    this.#child.stdout.on('data', (chunk: string) => {
      this.stdout += chunk
    })
    this.stderr = drainStderr(this.#child.stderr)
    this.#exited = new Promise((resolve) => {
      this.#child.once('close', (code: number | null) => {
        resolve(code ?? undefined)
      })
    })
  }

  /**
  終了を促して、終了するまで待つ。終了しなければ SIGKILL で止め、終了コードを undefined にする
  */
  async #settle(stop: () => void): Promise<ServerExit> {
    if (this.exit !== undefined) return this.exit
    const start = performance.now()
    stop()
    const timer = setTimeout(() => {
      this.#child.kill('SIGKILL')
    }, REQUEST_TIMEOUT_MS)
    const code = await this.#exited
    clearTimeout(timer)
    this.exit = { code, elapsedMs: performance.now() - start }
    return this.exit
  }

  outputLines(): readonly string[] {
    return lines(this.stdout)
  }

  errorLines(): readonly string[] {
    return lines(this.stderr())
  }

  /**
  JSON-RPC の行を 1 行送る。id のある行は、その応答が届くまで待つ
  */
  async send(line: string): Promise<void> {
    this.#child.stdin.write(`${line}\n`)
    const message: unknown = JSON.parse(line)
    if (typeof message !== 'object' || message === null || !('id' in message)) return
    const { id } = message
    await waitFor(`id ${String(id)} の応答が届きません。stderr: ${this.stderr()}`, REQUEST_TIMEOUT_MS, () => this.response(id))
  }

  /**
  標準出力から、id が一致する応答を探す
  */
  response(id: unknown): object | undefined {
    return this.outputLines()
      .map(line => parsedOrUndefined(line))
      .find((message): message is object =>
        typeof message === 'object' && message !== null && 'id' in message && message.id === id)
  }

  async closeInput(): Promise<ServerExit> {
    return this.#settle(() => {
      this.#child.stdin.end()
    })
  }

  async kill(signal: NodeJS.Signals): Promise<ServerExit> {
    return this.#settle(() => {
      this.#child.kill(signal)
    })
  }

  /**
  SDK の Client が、このプロセスの標準入出力で通信する transport
  */
  transport(): Transport {
    const buffer = new ReadBuffer()
    const { stdin, stdout } = this.#child
    const transport: Transport = {
      start: () => {
        stdout.on('data', (chunk: string) => {
          buffer.append(chunk)
          for (let message = buffer.readMessage(); message !== null; message = buffer.readMessage()) {
            transport.onmessage?.(message)
          }
        })
        this.#child.once('close', () => transport.onclose?.())
        return Promise.resolve()
      },
      // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- SDK の型
      send: (message: JSONRPCMessage) => {
        stdin.write(serializeMessage(message))
        return Promise.resolve()
      },
      close: async () => {
        await this.closeInput()
      },
    }
    return transport
  }
}
