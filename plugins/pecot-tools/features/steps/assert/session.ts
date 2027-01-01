/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の実行のディレクトリ（リポの外）の中 */
import assert from 'node:assert/strict'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { PassThrough } from 'node:stream'

import { After, Before } from '@cucumber/cucumber'
import { Client, InMemoryTransport, type CallToolResult, type Tool, type Transport } from '@modelcontextprotocol/client'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { killRunningAwscli, resetAwscliProbe } from '../../../cli/src/infra/awscli.js'
import { createLoginRegistry } from '../../../cli/src/infra/sso/login-registry.js'
import { runMcpServe } from '../../../cli/src/mcp/serve.js'
import { createMcpServer } from '../../../cli/src/mcp/server.js'
import { allTools } from '../../../cli/src/mcp/tools/index.js'
import { FAKE_AWS_BIN_DIR, fakeAwsEnvironment, readCallLog, readPidFile, type FakeAwsEnvironment, type FakeAwsOptions } from '../../../cli/tests/_helpers/fake-aws.js'
import { drainStderr, makeTransport } from '../../../cli/tests/_helpers/mcp-stdio.js'
import { isTerminated } from '../../../cli/tests/_helpers/process.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { realAwscliEnvironment } from './awscli-environment.js'
import { REQUEST_TIMEOUT_MS, ServerProcess, waitFor, type ServerLaunch } from './server-process.js'

const AWSCLI_CALL_TIMEOUT_MS = 60_000
const EXIT_TIMEOUT_MS = 5000

/**
ツールの呼び出し 1 件。error は、JSON-RPC のエラーになったときだけ入る
*/
export interface ToolCall {
  readonly name: string
  readonly arguments: Readonly<Record<string, unknown>>
  readonly result?: CallToolResult
  readonly error?: Error
}

/**
エラーの名前と、そのエラーを発生させる awscli のテストダブルの設定
*/
export interface AwscliFailure {
  readonly name: string
  /**
  エラーの出力に含まれる、AWS のエラーの文
  */
  readonly message: string
  readonly install: () => void
}

interface RunningCall {
  readonly controller: AbortController
  /**
  呼び出しが失敗したときは、そのエラー
  */
  readonly settled: Promise<unknown>
}

/**
1 つの Scenario の、サーバとの接続と awscli の状態
*/
export interface Session {
  readonly world: AssertWorld
  readonly level: string
  readonly closers: (() => Promise<void> | void)[]
  readonly connectionErrors: Error[]
  readonly calls: ToolCall[]
  /**
  エラーごとの呼び出しで、順に発生させる awscli のエラー
  */
  readonly failures: AwscliFailure[]
  readonly originalEnvironment: Map<string, string | undefined>
  protocolVersion: string | undefined
  timeoutMs: number | undefined
  /**
  クライアントが、ツールの呼び出しの結果を待つ制限時間
  */
  callTimeoutMs: number
  /**
  AWS の操作に指定するプロファイル。無ければ指定しない
  */
  profile: string | undefined
  /**
  awscli が json の形式で出力するエラーを確かめる Scenario か
  */
  isJsonErrorExpected: boolean
  /**
  ログインの承認を待つ制限時間。無ければ製品の既定値
  */
  loginTimeoutMs: number | undefined
  /**
  承認の URL を待つ制限時間。無ければ製品の既定値
  */
  promptTimeoutMs: number | undefined
  launch: ServerLaunch
  fake: FakeAwsEnvironment | undefined
  awscliPid: number | undefined
  client: Promise<Client> | undefined
  server: ServerProcess | undefined
  running: RunningCall | undefined
  toolNames: readonly string[]
  /**
  tools/list が返したツールの定義
  */
  listedTools: readonly Tool[]
}

function noop(): void {
  // プロセスのシグナルと終了は、テストのプロセスに影響するので受け取らない
}

const sessions = new WeakMap<AssertWorld, Session>()
const LEVELS = new Set(['@system', '@system-integration', '@component-integration'])

Before(function (this: AssertWorld, { pickle }) {
  const level = pickle.tags.find(tag => LEVELS.has(tag.name))?.name
  if (level === undefined) return
  sessions.set(this, {
    world: this,
    level,
    closers: [],
    connectionErrors: [],
    calls: [],
    failures: [],
    originalEnvironment: new Map(),
    protocolVersion: undefined,
    timeoutMs: undefined,
    callTimeoutMs: AWSCLI_CALL_TIMEOUT_MS,
    profile: undefined,
    isJsonErrorExpected: false,
    loginTimeoutMs: undefined,
    promptTimeoutMs: undefined,
    launch: {},
    fake: undefined,
    awscliPid: undefined,
    client: undefined,
    server: undefined,
    running: undefined,
    toolNames: [],
    listedTools: [],
  })
})

After(async function (this: AssertWorld) {
  const session = sessions.get(this)
  if (session === undefined) return
  for (const close of session.closers.toReversed()) await close()
  restoreEnvironment(session)
})

export function sessionOf(world: AssertWorld): Session {
  const session = sessions.get(world)
  if (session === undefined) throw new Error('Scenario にテストレベルのタグがありません')
  return session
}

/**
Scenario の後に削除するディレクトリ
*/
export function scenarioDirectory(session: Session, name: string): string {
  const directory = path.join(session.world.runDirectory, name)
  mkdirSync(directory, { recursive: true })
  session.closers.push(() => {
    rmSync(session.world.runDirectory, { recursive: true, force: true })
  })
  return directory
}

function restoreEnvironment(session: Session): void {
  for (const [name, value] of session.originalEnvironment) {
    if (value === undefined) Reflect.deleteProperty(process.env, name)
    else Reflect.set(process.env, name, value)
  }
  session.originalEnvironment.clear()
  resetAwscliProbe()
}

/**
テストのプロセスの中のサーバが起動する awscli を切り替える
*/
function applyEnvironment(session: Session, environment: Readonly<Record<string, string>>): void {
  for (const [name, value] of Object.entries(environment)) {
    const original: unknown = Reflect.get(process.env, name)
    session.originalEnvironment.set(name, typeof original === 'string' ? original : undefined)
    Reflect.set(process.env, name, value)
  }
}

/**
PATH の aws を awscli のテストダブルにする。@system のサーバには、起動するときの環境変数で渡す
*/
export function installFakeAws(session: Session, options: Readonly<FakeAwsOptions> = {}): FakeAwsEnvironment {
  restoreEnvironment(session)
  const fake = fakeAwsEnvironment(options)
  session.closers.push(() => {
    rmSync(fake.directory, { recursive: true, force: true })
  })
  session.fake = fake
  if (session.level === '@component-integration') applyEnvironment(session, fake.env)
  return fake
}

export function removeAws(session: Session): void {
  restoreEnvironment(session)
  applyEnvironment(session, { PATH: scenarioDirectory(session, 'empty-path') })
}

interface FakeOutput {
  readonly stdout?: string
  readonly stderr?: string
  readonly exitCode?: number
}

function writeFakeOutput(directory: string, name: string, output: FakeOutput): void {
  writeFileSync(path.join(directory, `${name}.stdout`), output.stdout ?? '')
  writeFileSync(path.join(directory, `${name}.stderr`), output.stderr ?? '')
  writeFileSync(path.join(directory, `${name}.exit`), String(output.exitCode ?? 0))
}

/**
指定した出力を返す awscli のテストダブルにする。byOption を渡すと、option の値が outputs のキーと同じ呼び出しにはその出力を返す
*/
export function installFakeOutput(
  session: Session,
  output: FakeOutput,
  byOption?: { readonly option: string, readonly outputs: Readonly<Record<string, FakeOutput>> },
): void {
  const directory = scenarioDirectory(session, 'fixtures')
  writeFakeOutput(directory, 'generated', output)
  const outputs = Object.entries(byOption?.outputs ?? {})
  for (const [value, valueOutput] of outputs) {
    writeFakeOutput(directory, `generated@${value.replaceAll(/[^\w.-]/g, '_')}`, valueOutput)
  }
  installFakeAws(session, { fixture: 'generated', fixtureDir: directory, ...(byOption !== undefined && { fixtureOption: byOption.option }) })
}

export function fakeOf(session: Session): FakeAwsEnvironment {
  return session.fake ?? installFakeAws(session)
}

/**
awscli のテストダブルが受け取った引数。版の確認の呼び出しも含む
*/
export function awscliCalls(session: Session): readonly (readonly string[])[] {
  return readCallLog(fakeOf(session).callLogPath)
}

/**
版の確認を除く、awscli の呼び出し
*/
export function operationCalls(session: Session): readonly (readonly string[])[] {
  return awscliCalls(session).filter(arguments_ => arguments_[0] !== '--version')
}

export function serverOf(session: Session): ServerProcess {
  if (session.server !== undefined) return session.server
  // awscli のテストダブルは bash のスクリプトなので、PATH に node と coreutils も残す
  const PATH = `${FAKE_AWS_BIN_DIR}:${path.dirname(process.execPath)}:/usr/bin:/bin`
  const server = new ServerProcess({ ...fakeOf(session).env, PATH }, session.launch)
  session.server = server
  session.closers.push(async () => {
    await server.kill('SIGTERM')
    session.world.attach(server.stdout, { mediaType: 'text/plain', fileName: 'サーバの stdout' })
    session.world.attach(server.stderr(), { mediaType: 'text/plain', fileName: 'サーバの stderr' })
  })
  return server
}

/**
テストのプロセスの中でサーバを起動する。awscli だけがテストダブルになる
*/
function inMemoryTransport(session: Session): Transport {
  // Given が awscli の状態を決めていなければ、正常に応答するテストダブルにする
  if (session.originalEnvironment.size === 0) installFakeAws(session)
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const loginRegistry = createLoginRegistry({
    ...(session.loginTimeoutMs !== undefined && { timeoutMs: session.loginTimeoutMs }),
    ...(session.promptTimeoutMs !== undefined && { promptTimeoutMs: session.promptTimeoutMs }),
  })
  const stdin = new PassThrough()
  const handle = runMcpServe({
    createServer: () => createMcpServer(allTools({
      loginRegistry,
      ...(session.timeoutMs !== undefined && { timeoutMs: session.timeoutMs }),
    })),
    createTransport: () => serverTransport,
    installStdoutGuard: () => new PassThrough(),
    stdin,
    stderr: process.stderr,
    onShutdown: [],
    signals: { on: noop, exit: noop },
  })
  session.closers.push(async () => {
    killRunningAwscli()
    loginRegistry.shutdown()
    await handle.close()
  })
  return clientTransport
}

/**
build したサーバから、PATH の実物の awscli を起動する。資格情報は、Scenario の設定ファイルからだけ読ませる
*/
function realAwscliTransport(session: Session): Transport {
  const directory = scenarioDirectory(session, 'aws')
  const transport = makeTransport(realAwscliEnvironment(directory))
  const stderr = drainStderr(transport.stderr)
  session.closers.push(() => {
    session.world.attach(stderr(), { mediaType: 'text/plain', fileName: 'サーバの stderr' })
  })
  return transport
}

function transportOf(session: Session): Transport {
  if (session.level === '@system') return serverOf(session).transport()
  return session.level === '@system-integration' ? realAwscliTransport(session) : inMemoryTransport(session)
}

async function connect(session: Session): Promise<Client> {
  const client = new Client(
    { name: 'pecot-tools-features', version: '0.0.0' },
    session.protocolVersion === undefined ? {} : { versionNegotiation: { mode: { pin: session.protocolVersion } } },
  )
  // eslint-disable-next-line unicorn/prefer-add-event-listener -- SDK の Protocol は onerror で通知する
  client.onerror = (error: Readonly<Error>) => {
    session.connectionErrors.push(error)
  }
  const transport = transportOf(session)
  session.closers.push(async () => client.close())
  await client.connect(transport, { timeout: REQUEST_TIMEOUT_MS })
  return client
}

export async function clientOf(session: Session): Promise<Client> {
  session.client ??= connect(session)
  return session.client
}

export async function callTool(session: Session, name: string, input: Readonly<Record<string, unknown>>): Promise<ToolCall> {
  const client = await clientOf(session)
  const arguments_ = { ...input, ...(session.profile !== undefined && { profile: session.profile }) }
  let call: ToolCall
  try {
    call = { name, arguments: arguments_, result: await client.callTool({ name, arguments: arguments_ }, { timeout: session.callTimeoutMs }) }
  }
  catch (error: unknown) {
    if (!(error instanceof Error)) throw error
    call = { name, arguments: arguments_, error }
  }
  session.calls.push(call)
  session.world.attach(
    JSON.stringify({ arguments: arguments_, result: call.result, ...(call.error !== undefined && { error: String(call.error) }) }, undefined, 2),
    { mediaType: 'application/json', fileName: `${name} の結果` },
  )
  return call
}

/**
同じツールを、入力の順に呼び出す
*/
export async function callInOrder(session: Session, name: string, inputs: readonly Readonly<Record<string, unknown>>[]): Promise<void> {
  for (const input of inputs) await callTool(session, name, input)
}

/**
Given で決めたエラーを順に発生させ、エラーごとにツールを呼び出す
*/
export async function callForEachFailure(session: Session, name: string, input: Readonly<Record<string, unknown>>): Promise<void> {
  assert.notEqual(session.failures.length, 0, 'Given で awscli のエラーを決めていません')
  for (const { install } of session.failures) {
    install()
    await callTool(session, name, input)
  }
}

export async function listToolNames(session: Session): Promise<readonly string[]> {
  const client = await clientOf(session)
  const { tools } = await client.listTools(undefined, { timeout: REQUEST_TIMEOUT_MS })
  session.listedTools = tools
  session.toolNames = tools.map(tool => tool.name)
  return session.toolNames
}

/**
呼び出しの結果。JSON-RPC のエラーになった呼び出しでは例外にする
*/
export function resultOf(call: ToolCall): CallToolResult {
  if (call.result === undefined) throw new Error(`${call.name} が JSON-RPC のエラーになりました: ${String(call.error)}`)
  return call.result
}

export function structuredOf(call: ToolCall): Readonly<Record<string, unknown>> {
  const { structuredContent } = resultOf(call)
  if (!isRecord(structuredContent)) throw new Error(`${call.name} の結果に structuredContent がありません: ${JSON.stringify(call.result)}`)
  return structuredContent
}

export function textsOf(call: ToolCall): readonly string[] {
  return resultOf(call).content.map(block => (block.type === 'text' ? block.text : ''))
}

export function callsOf(session: Session): readonly ToolCall[] {
  assert.notEqual(session.calls.length, 0, 'まだツールを呼び出していません')
  return session.calls
}

export function lastCallOf(session: Session): ToolCall {
  const last = session.calls.at(-1)
  if (last === undefined) throw new Error('まだツールを呼び出していません')
  return last
}

/**
起動した awscli のプロセスが、まだ動いていることを確認してから記録する
*/
export async function recordAwscliProcess(session: Session, isTarget: (arguments_: readonly string[]) => boolean): Promise<void> {
  // テストダブルは PID を書いてから引数を記録するので、記録があれば PID はその呼び出しのもの
  await waitFor('awscli が起動しません', REQUEST_TIMEOUT_MS, () => awscliCalls(session).find(arguments_ => isTarget(arguments_)))
  const pid = readPidFile(fakeOf(session).pidFilePath)
  if (pid === undefined || isTerminated(pid)) throw new Error(`awscli のプロセスが動いていません: ${String(pid)}`)
  session.awscliPid = pid
}

/**
記録した awscli のプロセスが終了するまで待つ。記録が無ければ、最後に起動したプロセスを確かめる
*/
export async function assertAwscliTerminated(session: Session): Promise<void> {
  assert.notEqual(operationCalls(session).length, 0, 'awscli の操作が起動していません')
  const pid = session.awscliPid ?? readPidFile(fakeOf(session).pidFilePath)
  if (pid === undefined) throw new Error('awscli が起動していません')
  await waitFor(`awscli のプロセス ${String(pid)} が動いています`, EXIT_TIMEOUT_MS, () => isTerminated(pid) || undefined)
}

/**
ツールの呼び出しを始め、結果を待たずに、起動した awscli のプロセスを記録する
*/
export async function startCall(session: Session, name: string, isTarget: (arguments_: readonly string[]) => boolean): Promise<void> {
  const client = await clientOf(session)
  const controller = new AbortController()
  const settled = (async () => {
    try {
      return await client.callTool({ name, arguments: {} }, { signal: controller.signal, timeout: REQUEST_TIMEOUT_MS })
    }
    catch (error: unknown) {
      return error
    }
  })()
  session.running = { controller, settled }
  await recordAwscliProcess(session, isTarget)
}
