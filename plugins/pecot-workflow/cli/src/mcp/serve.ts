// `main.ts` が読むサーバの本体。stdout は JSON-RPC 専用にし、stdin が閉じたら接続を閉じる。
// pecot-tools の serve.ts と骨格が同じ。終了のときは、待っている子プロセス（runProcess）を止める。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- 引数は Node の stream。mutable な型でしか公開されていない */
import { Writable } from 'node:stream'
import type { Readable } from 'node:stream'

import type { McpServer, Transport } from '@modelcontextprotocol/server'
import { StdioServerTransport, serveStdio } from '@modelcontextprotocol/server/stdio'
import type { StdioServerHandle } from '@modelcontextprotocol/server/stdio'

import { setChildStdin } from '@pecot/workflow-core/infra/child-stdin.js'
import { gitToplevel } from '@pecot/workflow-core/infra/git.js'
import { killRunningProcesses } from '@pecot/workflow-core/infra/process-run.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import { UNDETERMINED_PREFIX, repositoryCandidates, resolveSessionDirectory, unusableReason } from './session-directory.js'
import { createMcpServer } from './server.js'
import type { McpServerOptions } from './server.js'

/**
process.stdout / process.stderr のうち、ガードが使う面
*/
export interface WritableTarget {
  write(chunk: string | Uint8Array, callback?: (error?: Error | null) => void): boolean
}

// 二重に張ると、2 回目が転送用の write を元の write として束縛し、JSON-RPC が stderr へ回る。張り済みなら初回の Writable を返す
const installedGuards = new WeakMap<WritableTarget, Writable>()

// stdout の書き込み失敗は、ガードと SDK の onerror に同じ Error で届く。1 回だけ報告する
const reportedErrors = new WeakSet<Readonly<Error>>()

function discard(): void {
  // stdout には何も出さない
}

function reportTo(target: WritableTarget): (message: string) => void {
  const output = createOutput(false, {
    stdout: discard,
    stderr: (text) => {
      target.write(text)
    },
  })
  return (message) => {
    output.error(message)
  }
}

async function closeQuietly(handle: StdioServerHandle): Promise<void> {
  try {
    await handle.close()
  }
  catch {
    // 終了処理中の失敗は、報告先が無い
  }
}

/**
stdout を JSON-RPC 専用にする。返した Writable だけが本物の stdout へ届き、ほかの書き込みは stderr へ逃がす。同じ stdout に対しては冪等
*/
export function installStdoutGuard(stdout: WritableTarget, stderr: WritableTarget): Writable {
  const installed = installedGuards.get(stdout)
  if (installed !== undefined) return installed

  type WriteCallback = (error?: Error | null) => void
  const isOriginalWrite = stdout.write.bind(stdout)

  const isForwardToStderr = (chunk: string | Uint8Array, encodingOrCallback?: BufferEncoding | WriteCallback, callback?: WriteCallback): boolean => {
    const done = typeof encodingOrCallback === 'function' ? encodingOrCallback : callback
    // eslint-disable-next-line no-restricted-syntax -- stdout へ書かれた生の chunk を、行に整えず stderr へ逃がす
    const isWritten = stderr.write(chunk)
    done?.()
    return isWritten
  }
  Object.defineProperty(stdout, 'write', { value: isForwardToStderr, writable: true, configurable: true })

  const protocolStdout = new Writable({
    write(chunk: string | Uint8Array, _encoding: BufferEncoding, callback: WriteCallback): void {
      isOriginalWrite(chunk, callback)
    },
  })
  // EPIPE は error イベントで上がる。拾わないと uncaught 例外で落ちる
  protocolStdout.on('error', (error: Readonly<Error>) => {
    reportedErrors.add(error)
    reportTo(stderr)(`failed to write to stdout: ${error.message}`)
    process.exitCode = 1
  })
  installedGuards.set(stdout, protocolStdout)
  return protocolStdout
}

const SIGTERM_EXIT_CODE = 143
const SIGINT_EXIT_CODE = 130

/**
SIGTERM / SIGINT / 'exit' の配線先。既定は process 本体で、テストはフェイクを渡す
*/
export interface ProcessSignals {
  on(event: 'SIGTERM' | 'SIGINT' | 'exit', listener: () => void): void
  exit(code: number): void
}

export interface McpServeDependencies {
  /**
  終了時の後始末。別のプロセスグループで待っている子は、サーバが終わっても残るので止める
  */
  readonly onShutdown: readonly (() => void)[]
  readonly signals: ProcessSignals
  /**
  options.unavailableReason か sessionDirectoryOutsideGit があるとき、サーバは directory の無い呼び出しに理由を返す
  */
  readonly createServer: (options: Readonly<McpServerOptions>) => McpServer
  readonly createTransport: (stdin: Readable, stdout: Writable) => Transport
  /**
  stdout のガードを張り、JSON-RPC 専用の Writable を返す
  */
  readonly installStdoutGuard: () => Writable
  readonly stdin: Readable
  readonly stderr: WritableTarget
  /**
  セッションのディレクトリの判定に使う環境変数。読む名前は session-directory.ts にある
  */
  readonly environment: Readonly<Record<string, string | undefined>>
  /**
  起動したときの作業ディレクトリを読む。読めない（消えている）ときは投げる
  */
  readonly cwd: () => string
  /**
  作業ディレクトリを移す。失敗したら投げる
  */
  readonly changeDirectory: (directory: string) => void
  /**
  サーバのプロセスの環境変数を消す
  */
  readonly unsetEnvironment: (name: string) => void
}

function runShutdown(dependencies: Readonly<McpServeDependencies>): void {
  for (const hook of dependencies.onShutdown) hook()
}

// SIGTERM / SIGINT は既定の即終了が無効になるので、明示的に exit する
function installShutdownHandlers(dependencies: Readonly<McpServeDependencies>): void {
  dependencies.signals.on('SIGTERM', () => {
    runShutdown(dependencies)
    dependencies.signals.exit(SIGTERM_EXIT_CODE)
  })
  dependencies.signals.on('SIGINT', () => {
    runShutdown(dependencies)
    dependencies.signals.exit(SIGINT_EXIT_CODE)
  })
  dependencies.signals.on('exit', () => {
    runShutdown(dependencies)
  })
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
MCP サーバを stdio で待ち受ける。factory は 1 接続で複数回呼ばれうるので、createServer と onerror の設定以外の副作用を持たせない。
stdin が閉じたら接続を閉じる
*/
export function runMcpServe(dependencies: Readonly<McpServeDependencies>): StdioServerHandle {
  const protocolStdout = dependencies.installStdoutGuard()
  const transport = dependencies.createTransport(dependencies.stdin, protocolStdout)
  const reportError = reportTo(dependencies.stderr)
  installShutdownHandlers(dependencies)

  // 接続とインスタンスの onerror に同じ Error が流れるので、1 回だけ報告する
  const report = (error: Readonly<Error>): void => {
    if (reportedErrors.has(error)) return
    reportedErrors.add(error)
    reportError(error.message)
  }
  const reportUnexpected: NonNullable<McpServerOptions['reportUnexpected']> = (error, collected) => {
    reportError(error instanceof Error ? (error.stack ?? error.message) : String(error))
    if (collected.stdout !== '') reportError(`stdout so far: ${collected.stdout}`)
    if (collected.stderr !== '') reportError(`stderr so far: ${collected.stderr}`)
  }
  const reportCancelled: NonNullable<McpServerOptions['reportCancelled']> = (reason) => {
    // eslint-disable-next-line no-restricted-syntax -- 取り消しの理由の記録。失敗ではないので error の行にしない
    dependencies.stderr.write(`cancelled: ${reason}\n`)
  }

  const handle = serveStdio(
    () => {
      try {
        const server = dependencies.createServer({ reportUnexpected, reportCancelled })
        // eslint-disable-next-line unicorn/prefer-add-event-listener -- SDK の Protocol は onerror 経由で通知する
        server.server.onerror = report
        return server
      }
      catch (error: unknown) {
        // 起動に失敗したプロセスは待ち受けても役に立たない
        process.exitCode = 1
        void closeQuietly(handle)
        throw error
      }
    },
    { transport, onerror: report },
  )
  return handle
}

// セッションのディレクトリの判定が読む環境変数
function hostEnvironment(): Record<string, string | undefined> {
  return {
    CLAUDE_PLUGIN_ROOT: process.env['CLAUDE_PLUGIN_ROOT'],
    PLUGIN_ROOT: process.env['PLUGIN_ROOT'],
    COPILOT_PLUGIN_ROOT: process.env['COPILOT_PLUGIN_ROOT'],
    COPILOT_SESSION_CWD: process.env['COPILOT_SESSION_CWD'],
    CLAUDE_PROJECT_DIR: process.env['CLAUDE_PROJECT_DIR'],
  }
}

export function defaultDependencies(): McpServeDependencies {
  return {
    createServer: options => createMcpServer(undefined, options),
    createTransport: (stdin, stdout) => new StdioServerTransport(stdin, stdout),
    onShutdown: [killRunningProcesses],
    signals: process,
    /* v8 ignore next -- 実 process.stdout を差し替えるので、単体テストからは起動しない（ガード本体は偽の stream で確かめる） */
    installStdoutGuard: () => installStdoutGuard(process.stdout, process.stderr),
    stdin: process.stdin,
    stderr: process.stderr,
    environment: hostEnvironment(),
    cwd: () => process.cwd(),
    changeDirectory: (directory) => {
      process.chdir(directory)
    },
    unsetEnvironment: (name) => {
      // interface-env: none
      Reflect.deleteProperty(process.env, name)
    },
  }
}

type SessionTarget
  = | { readonly kind: 'unavailable', readonly reason: string }
    | { readonly kind: 'moved', readonly directory: string }

/**
対象のリポを見るディレクトリを決めて移る。決められない（cwd を読めない、判定の結果、移るのに失敗）ときは理由を返す
*/
function moveToSessionDirectory(dependencies: Readonly<McpServeDependencies>): SessionTarget {
  let cwd: string
  try {
    cwd = dependencies.cwd()
  }
  catch (error: unknown) {
    return { kind: 'unavailable', reason: `${UNDETERMINED_PREFIX}: cannot read the current directory: ${messageOf(error)}` }
  }
  const decision = resolveSessionDirectory(dependencies.environment, cwd)
  if (decision.kind === 'stay') return { kind: 'moved', directory: cwd }
  if (decision.kind === 'undetermined') return { kind: 'unavailable', reason: decision.reason }
  try {
    dependencies.changeDirectory(decision.directory)
    return { kind: 'moved', directory: decision.directory }
  }
  catch (error: unknown) {
    return { kind: 'unavailable', reason: unusableReason(decision.variable, decision.value, decision.directory, messageOf(error)) }
  }
}

// Copilot CLI の起動では、CLAUDE_PROJECT_DIR はシェルから継いだ値なので、プロセスから消して projectRoot に使わせない
function withoutInheritedProjectDirectory(dependencies: Readonly<McpServeDependencies>): Readonly<Record<string, string | undefined>> {
  const { environment } = dependencies
  if (!isSet(environment['COPILOT_PLUGIN_ROOT']) || environment['CLAUDE_PROJECT_DIR'] === undefined) return environment
  dependencies.unsetEnvironment('CLAUDE_PROJECT_DIR')
  return { ...environment, CLAUDE_PROJECT_DIR: undefined }
}

function isSet(value: string | undefined): value is string {
  return value !== undefined && value !== ''
}

// directory の無い呼び出しが使うセッションのディレクトリ。projectRoot と同じく CLAUDE_PROJECT_DIR を先に見る
function sessionOptions(target: SessionTarget, environment: Readonly<Record<string, string | undefined>>): Pick<McpServerOptions, 'unavailableReason' | 'sessionDirectoryOutsideGit' | 'repositoryCandidates'> {
  if (target.kind === 'unavailable') return { unavailableReason: target.reason }
  const fromEnvironment = environment['CLAUDE_PROJECT_DIR']
  const session = isSet(fromEnvironment) ? fromEnvironment : target.directory
  return gitToplevel({ cwd: session, stripGitEnvironment: true }) === undefined ? { sessionDirectoryOutsideGit: session, repositoryCandidates: repositoryCandidates(session) } : {}
}

/**
サーバの本体。子プロセスの stdin を切り離してから待ち受ける。起動できたら 0、同期の起動の失敗は stderr に出して 1 を返す
*/
export function executeMcpServe(buildDependencies: () => McpServeDependencies = defaultDependencies): number {
  let dependencies: McpServeDependencies
  try {
    dependencies = buildDependencies()
  }
  catch (error: unknown) {
    reportTo(process.stderr)(messageOf(error))
    return 1
  }
  // 子が JSON-RPC のパイプ（fd 0）を読むと、メッセージを食う
  setChildStdin('ignore')
  try {
    // 移るのは起動の 1 回だけ。決められなくても起動し、ツールの呼び出しで理由を返す（起動に失敗したサーバは、ホストにはツールが無いように見える）
    const target = moveToSessionDirectory(dependencies)
    if (target.kind === 'unavailable') reportTo(dependencies.stderr)(target.reason)
    const session = sessionOptions(target, withoutInheritedProjectDirectory(dependencies))
    runMcpServe({ ...dependencies, createServer: options => dependencies.createServer({ ...options, ...session }) })
    return 0
  }
  catch (error: unknown) {
    reportTo(dependencies.stderr)(messageOf(error))
    return 1
  }
}
