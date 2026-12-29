// TOOLS の全ツールを MCP のツールとして、テンプレートを resource として登録するサーバ。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- zod と SDK の型は readonly にできない */
import { randomBytes } from 'node:crypto'
import path from 'node:path'

import { CLIENT_CAPABILITIES_META_KEY, McpServer, createRequestStateCodec, inputRequired, inputResponse } from '@modelcontextprotocol/server'
import type { CallToolResult, InputRequiredResult, InputRequests, ServerContext, StandardSchemaWithJSON } from '@modelcontextprotocol/server'
import { InMemoryTaskStore, TasksExtension, declaresTasksExtension } from '@modelcontextprotocol/server/ext/tasks'
import type { TaskHandle } from '@modelcontextprotocol/server/ext/tasks'
import { z } from 'zod'

import { CancelledError, InvalidValueError } from '@pecot/workflow-core/domain/errors.js'
import { parseOwnerRepository } from '@pecot/workflow-core/domain/repository-resolver.js'
import { gitToplevel } from '@pecot/workflow-core/infra/git.js'
import { cancelledBy } from '@pecot/workflow-core/infra/process-run.js'
import { AbortedError, createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import { exitCodeOfFailure } from '@pecot/workflow-core/commands-shared/failure.js'
import { InputRequired } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { CommandInputs, InputAnswer } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { FailureKind } from '@pecot/workflow-core/commands-shared/failure-kind.js'
import { isRecord } from '../commands/input-schema.js'
import { TOOLS } from '../commands/registry.js'
import type { PreparedCommand, ToolDefinition } from '../commands/registry.js'
import { UsageError } from '@pecot/workflow-core/commands-shared/usage-error.js'
import { readVersion } from '../version.js'
import { toolAnnotationsOf } from './annotations.js'
import { collectIo, standardOutputSchema, toAbortedResult, toolOutputSchema, toRejectedResult, toToolResult } from './result.js'
import type { CollectedIo } from './result.js'
import { UNDETERMINED_PREFIX, candidatesLine, unusableReason } from './session-directory.js'
import type { RepositoryCandidate } from './session-directory.js'
import { readTemplate, TEMPLATE_MIME_TYPE, TEMPLATE_RESOURCES, templateResourceName, templateUri } from './templates.js'

export const MCP_SERVER_NAME = 'pecot-workflow'

/**
呼び出しの間だけ作業ディレクトリと環境変数を変える先。既定は process
*/
export interface CallHost {
  readonly cwd: () => string
  /**
  作業ディレクトリを移す。失敗したら投げる
  */
  readonly changeDirectory: (directory: string) => void
  /**
  呼び出しの初めに写し、終わりに写しへ戻す環境変数
  */
  readonly environment: Record<string, string | undefined>
}

export interface McpServerOptions {
  /**
  起動のときに対象のリポを決められなかった理由。あるとき、directory が絶対パスでない呼び出しはコマンドを呼ばず、この理由を失敗（終了コード 1、kind は session-directory-unresolved）で返す。tools/list は変わらない
  */
  readonly unavailableReason?: string | undefined
  /**
  セッションのディレクトリが git の作業ツリーの外のとき、そのディレクトリ。あるとき、directory の無い呼び出しは unavailableReason と同じく失敗で返す
  */
  readonly sessionDirectoryOutsideGit?: string | undefined
  /**
  sessionDirectoryOutsideGit の直下の Git リポジトリ。instructions と、directory の無い呼び出しの失敗の detail に、directory の候補として並べる
  */
  readonly repositoryCandidates?: readonly RepositoryCandidate[]
  /**
  CLAUDE_PROJECT_DIR が Git リポジトリのサブディレクトリのとき、そのルート。directory の無い呼び出しの間だけ CLAUDE_PROJECT_DIR をこの値にする。入力の相対パスの起点は変えないので、作業ディレクトリは移さない
  */
  readonly sessionRoot?: string | undefined
  /**
  directory の git の root へ移る先。省けば process
  */
  readonly host?: CallHost
  /**
  プログラムの誤り（報告できる失敗でも使い方の誤りでもない例外）と、それまでに集めた出力を、切り分けのために伝える先。結果は kind が other の失敗にする
  */
  readonly reportUnexpected?: (error: unknown, collected: { readonly stdout: string, readonly stderr: string }) => void
  /**
  要求の取り消しでコマンドを止めたとき、その理由を伝える先（仕様が理由の記録を求める）
  */
  readonly reportCancelled?: (reason: string) => void
}

type Preparation
  = | { readonly kind: 'prepared', readonly command: PreparedCommand }
    | { readonly kind: 'rejected', readonly message: string }

function rejected(message: string): Preparation {
  return { kind: 'rejected', message: `invalid input: ${message}` }
}

/**
SDK に渡す入力のスキーマ。tools/list の形は定義書と同じ z.toJSONSchema の形に additionalProperties: false を足し、検証は素通しにする。
SDK に zod を渡すと、検証の後に未知のキーを捨てた値が届き、未知のキーを誤りにできない
*/
function passthroughSchema(definition: Readonly<ToolDefinition>): StandardSchemaWithJSON {
  const jsonSchema = (): Record<string, unknown> => ({ ...z.toJSONSchema(z.strictObject(definition.input.shape), { io: 'input' }), additionalProperties: false })
  return {
    '~standard': {
      version: 1,
      vendor: MCP_SERVER_NAME,
      jsonSchema: { input: jsonSchema, output: jsonSchema },
      validate: value => ({ value }),
    },
  }
}

function issuesMessage(error: Readonly<z.ZodError>): string {
  return error.issues.map(issue => issue.path.length === 0 ? issue.message : `${issue.path.join('.')}: ${issue.message}`).join('; ')
}

/**
入力を検証する。順は未知のキー → repo の形 → definition.parse。誤りならツールを呼ばない
*/
function prepare(definition: Readonly<ToolDefinition>, raw: unknown): Preparation {
  // arguments が配列や null なら SDK が先に -32602 で断るので、ここに来る非 object は省略（undefined）だけ
  const input = isRecord(raw) ? raw : {}
  const unknown = Object.keys(input).filter(key => !Object.hasOwn(definition.input.shape, key))
  if (unknown.length > 0) {
    return rejected(`unknown ${unknown.length === 1 ? 'key' : 'keys'} ${unknown.map(key => `'${key}'`).join(', ')}`)
  }
  const repository = input['repo']
  if (typeof repository === 'string' && !definition.hasOwnRepo) {
    try {
      parseOwnerRepository(repository)
    }
    catch (error: unknown) {
      if (!(error instanceof InvalidValueError)) throw error
      return rejected(`repo: ${error.message}`)
    }
  }
  try {
    return { kind: 'prepared', command: definition.parse(input) }
  }
  catch (error: unknown) {
    if (!(error instanceof z.ZodError)) throw error
    return rejected(issuesMessage(error))
  }
}

// 対象のリポを決められなかったとき、コマンドを呼ばずに理由を失敗で返す
function unresolvedResult(reason: string, kind: FailureKind): CallToolResult {
  const collected = collectIo()
  createOutput(false, collected.io).error(reason)
  return toToolResult({ exitCode: 1, stdout: collected.stdout(), kind, errors: collected.errors() })
}

function unexpectedMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

const PROCESS_HOST: CallHost = {
  cwd: () => process.cwd(),
  changeDirectory: (directory) => {
    process.chdir(directory)
  },
  // interface-env: none
  environment: process.env,
}

type Target
  = | { readonly kind: 'stay' }
    | { readonly kind: 'move' | 'project', readonly root: string }
    | { readonly kind: 'unresolved', readonly reason: string, readonly failure: FailureKind }

function withDirectoryHint(definition: Readonly<ToolDefinition>, reason: string, form: 'path' | 'absolute path'): string {
  return `${reason}\ncall ${definition.name} with directory: <${form} of the target Git repository>`
}

// 起動のときに決められなかったなら、相対パスの起点のセッションのディレクトリも無い
function unavailableReasonOf(definition: Readonly<ToolDefinition>, raw: unknown, options: Readonly<McpServerOptions>): string | undefined {
  if (options.unavailableReason === undefined) return undefined
  const directory = isRecord(raw) ? raw['directory'] : undefined
  return typeof directory === 'string' && path.isAbsolute(directory) ? undefined : withDirectoryHint(definition, options.unavailableReason, 'absolute path')
}

function outsideGitReason(session: string, candidates: readonly RepositoryCandidate[]): string {
  const reason = `${UNDETERMINED_PREFIX}: the session directory ${session} is not in a Git repository`
  const line = candidatesLine(session, candidates)
  return line === undefined ? reason : `${reason}\n${line}`
}

/**
コマンドを動かすリポを決める。directory があれば、その git の root を使う
*/
function targetOf(definition: Readonly<ToolDefinition>, directory: string | undefined, options: Readonly<McpServerOptions>): Target {
  if (directory !== undefined) {
    const root = gitToplevel({ cwd: directory, stripGitEnvironment: true })
    return root === undefined ? { kind: 'unresolved', reason: `directory ${directory} is not in a Git repository`, failure: 'git-unresolved' } : { kind: 'move', root }
  }
  const outside = options.sessionDirectoryOutsideGit
  if (outside !== undefined) return { kind: 'unresolved', reason: withDirectoryHint(definition, outsideGitReason(outside, options.repositoryCandidates ?? []), 'path'), failure: 'session-directory-unresolved' }
  return options.sessionRoot === undefined ? { kind: 'stay' } : { kind: 'project', root: options.sessionRoot }
}

interface Entered {
  readonly original: string | undefined
  readonly environment: Readonly<Record<string, string | undefined>>
}

// move は root へ移り、CLAUDE_PROJECT_DIR を root にする。project は CLAUDE_PROJECT_DIR だけを変える。移れなければ理由を返す。環境変数は移らないときも写す（GitHubClient が .env を読み込むため）
function enter(target: Target, host: CallHost): Entered | string {
  const environment = { ...host.environment }
  if (target.kind === 'project') Reflect.set(host.environment, 'CLAUDE_PROJECT_DIR', target.root)
  if (target.kind !== 'move') return { original: undefined, environment }
  try {
    const original = host.cwd()
    host.changeDirectory(target.root)
    Reflect.set(host.environment, 'CLAUDE_PROJECT_DIR', target.root)
    return { original, environment }
  }
  catch (error: unknown) {
    return unusableReason('directory', target.root, target.root, unexpectedMessage(error))
  }
}

function restoreEnvironment(current: Record<string, string | undefined>, saved: Readonly<Record<string, string | undefined>>): void {
  for (const name of Object.keys(current)) {
    if (!Object.hasOwn(saved, name)) Reflect.deleteProperty(current, name)
  }
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) Reflect.deleteProperty(current, name)
    else if (Reflect.get(current, name) !== value) Reflect.set(current, name, value)
  }
}

// 戻せなくても（コマンドがセッションのディレクトリを消したときなど）、結果は変えずに報告だけする
function leave(entered: Entered, host: CallHost, options: Readonly<McpServerOptions>, collected: CollectedIo): void {
  restoreEnvironment(host.environment, entered.environment)
  if (entered.original === undefined) return
  try {
    host.changeDirectory(entered.original)
  }
  catch (error: unknown) {
    options.reportUnexpected?.(error, { stdout: collected.stdout(), stderr: collected.stderr() })
  }
}

/**
長い待ちに入るコマンドのための口。onBackground は、コマンドが作業ディレクトリと呼び出しの順番を手放したときに呼ばれる
*/
interface BackgroundHooks {
  readonly supportsTasks: boolean
  readonly onBackground: () => void
}

async function invoke(definition: Readonly<ToolDefinition>, raw: unknown, options: Readonly<McpServerOptions>, signal: Readonly<AbortSignal>, inputs: CommandInputs, hooks: Readonly<BackgroundHooks>): Promise<CallToolResult | InputRequiredResult> {
  const collected = collectIo(signal, inputs)
  const host = options.host ?? PROCESS_HOST
  let exitCode: number
  let message: string | undefined
  try {
    const unavailable = unavailableReasonOf(definition, raw, options)
    if (unavailable !== undefined) return unresolvedResult(unavailable, 'session-directory-unresolved')
    const preparation = prepare(definition, raw)
    if (preparation.kind === 'rejected') return toRejectedResult(preparation.message)
    const target = targetOf(definition, preparation.command.directory, options)
    if (target.kind === 'unresolved') return unresolvedResult(target.reason, target.failure)
    const entered = enter(target, host)
    if (typeof entered === 'string') return unresolvedResult(entered, 'session-directory-unresolved')
    let hasLeft = false
    const leaveOnce = (): void => {
      if (hasLeft) return
      hasLeft = true
      leave(entered, host, options, collected)
    }
    const background = async <T>(work: () => Promise<T>): Promise<T> => {
      leaveOnce()
      hooks.onBackground()
      return await work()
    }
    try {
      exitCode = await preparation.command.run({ ...collected.io, background, supportsTasks: hooks.supportsTasks })
    }
    finally {
      leaveOnce()
    }
  }
  catch (error: unknown) {
    if (error instanceof InputRequired) return await toInputRequiredResult(definition, error)
    if (error instanceof CancelledError) {
      options.reportCancelled?.(error.message)
      return toAbortedResult()
    }
    // 使い方の誤りと確認の中止は error の行を出さないので、例外の文を message にする
    if (error instanceof UsageError || error instanceof AbortedError) message = error.message
    try {
      exitCode = exitCodeOfFailure(error, collected.io)
    }
    catch (error_: unknown) {
      options.reportUnexpected?.(error_, { stdout: collected.stdout(), stderr: collected.stderr() })
      return finish(definition, collected, { exitCode: 1, message: unexpectedMessage(error_), kind: 'other' }, options)
    }
  }
  return finish(definition, collected, { exitCode, message }, options)
}

interface Ended {
  readonly exitCode: number
  readonly message: string | undefined
  /**
  無ければコマンドが io で渡した kind
  */
  readonly kind?: FailureKind
}

// SDK の検証に任せると、合わない結果は structuredContent の無い文字列だけになるので、ここで検証する
function finish(definition: Readonly<ToolDefinition>, collected: CollectedIo, ended: Ended, options: Readonly<McpServerOptions>): CallToolResult {
  const stdout = collected.stdout()
  const stderr = collected.stderr()
  const outcome = {
    exitCode: ended.exitCode,
    stdout,
    kind: ended.kind ?? collected.kind(),
    message: ended.message,
    resultLine: collected.resultLine(),
    warnings: collected.warnings(),
    errors: collected.errors(),
    log: collected.log(),
  }
  const raw = collected.data()
  if (ended.exitCode === 0) {
    const parsed = definition.output.safeParse(raw)
    if (parsed.success) return toToolResult({ ...outcome, data: parsed.data })
    options.reportUnexpected?.(parsed.error, { stdout, stderr })
    // 書き込みが済んだ後の食い違いもありうるので、呼び直さないよう伝える。項目は失敗と同じく省略可の形で検証して残す
    const message = `the command finished, but its data does not match the output schema: ${issuesMessage(parsed.error)}; the operation may already be done, so do not call it again`
    return toToolResult({ ...outcome, exitCode: 1, errors: [], kind: 'other', message, data: partialData(definition, raw, stdout, stderr, options) })
  }
  return toToolResult({ ...outcome, data: partialData(definition, raw, stdout, stderr, options) })
}

// 失敗の結果は SDK とクライアントが検証しない。省略可の形に合わなければ、kind などを保ち、ツールの項目だけを捨てる
function partialData(definition: Readonly<ToolDefinition>, raw: Readonly<Record<string, unknown>>, stdout: string, stderr: string, options: Readonly<McpServerOptions>): Readonly<Record<string, unknown>> | undefined {
  const parsed = definition.output.partial().safeParse(raw)
  if (parsed.success) return parsed.data
  options.reportUnexpected?.(parsed.error, { stdout, stderr })
  return undefined
}

/**
requestState に署名して入れる中身。tool は、ほかのツールが出した requestState を拒むために持つ
*/
const RequestStatePayloadSchema = z.strictObject({ tool: z.string(), state: z.string() })
type RequestStatePayload = z.output<typeof RequestStatePayloadSchema>

// serveStdio は 1 つの接続でも factory を何度も呼ぶので、鍵はプロセスで 1 つにする。
// 有効期限は、ツールの待機（10 分）より長く、.mcp.json の打ち切り（900000 ms）と同じ 15 分
const REQUEST_STATE_CODEC = createRequestStateCodec<RequestStatePayload>({ key: randomBytes(32), ttlSeconds: 15 * 60 })

async function toInputRequiredResult(definition: Readonly<ToolDefinition>, error: Readonly<InputRequired>): Promise<InputRequiredResult> {
  const inputRequests: InputRequests = Object.fromEntries(Object.entries(error.requests).map(([key, request]) => [key, inputRequired.elicitUrl({ url: request.url, message: request.message })]))
  const requestState = await REQUEST_STATE_CODEC.mint({ tool: definition.name, state: error.state })
  return inputRequired({ inputRequests, requestState })
}

const ClientCapabilitiesSchema = z.looseObject({ elicitation: z.looseObject({ url: z.unknown() }).optional() })

// 2026-07-28 の要求は envelope に宣言を持つ。2025 版の接続は initialize の宣言を読む（SDK もこの順で決める）
function canElicitUrl(server: McpServer, context: ServerContext): boolean {
  const { envelope } = context.mcpReq
  const perRequest: unknown = envelope === undefined ? undefined : Reflect.get(envelope, CLIENT_CAPABILITIES_META_KEY)
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- 2025 版の initialize の宣言は、ここでしか読めない
  const declared = perRequest ?? server.server.getClientCapabilities()
  const parsed = ClientCapabilitiesSchema.safeParse(declared)
  return parsed.success && parsed.data.elicitation?.url !== undefined
}

function answerOf(context: ServerContext, key: string): InputAnswer {
  const view = inputResponse(context.mcpReq.inputResponses, key)
  return view.kind === 'elicit' ? { kind: 'url', action: view.action } : { kind: 'missing' }
}

/**
ツールの呼び出しの要求から、コマンドに渡す入力の要求の宣言と答えを作る。requestState がほかのツールのものなら、拒む理由を返す
*/
function commandInputsOf(server: McpServer, definition: Readonly<ToolDefinition>, context: ServerContext): CommandInputs | string {
  // 署名の検証は SDK が ServerOptions.requestState.verify で済ませ、ここには復号した中身が届く
  const verified = context.mcpReq.requestState()
  let state: string | undefined
  if (verified !== undefined) {
    const payload = RequestStatePayloadSchema.safeParse(verified)
    if (!payload.success || payload.data.tool !== definition.name) return `invalid input: requestState was not issued by ${definition.name}`
    state = payload.data.state
  }
  return { supportsUrl: canElicitUrl(server, context), answer: key => answerOf(context, key), state }
}

// 呼び出しごとに cwd と環境変数を移し、コマンドは .pecot/ の状態ファイルも読み書きするので、呼び出しは 1 件ずつ実行する。接続が複数あっても共有する
const sequence: { tail: Promise<boolean> } = { tail: Promise.resolve(true) }

// task には、順番を先に手放す関数を渡す。長い待ちに入るコマンドが、ほかの呼び出しを止めないようにする
async function inSequence(signal: Readonly<AbortSignal>, options: Readonly<McpServerOptions>, task: (release: () => void) => Promise<CallToolResult | InputRequiredResult>): Promise<CallToolResult | InputRequiredResult> {
  const previous = sequence.tail
  const turn = Promise.withResolvers<boolean>()
  sequence.tail = turn.promise
  await previous
  try {
    // 待っている間に中断（notifications/cancelled）か接続の切断があれば、本体を呼ばない。応答は届かない
    if (!signal.aborted) {
      return await task(() => {
        turn.resolve(true)
      })
    }
    options.reportCancelled?.(cancelledBy(signal).message)
    return toAbortedResult()
  }
  finally {
    turn.resolve(true)
  }
}

export const MCP_INSTRUCTIONS = [
  'Templates for Issues, comments and PRs are the pecot-template:// resources.',
  'Write a copy to .pecot/tmp/output/ under the project root and fill it in; its frontmatter keys are the argument names of the official GitHub MCP tool that writes it.',
  'Pass new Issues through issue_check, then write them with the official tools (issue_write, issue_dependency_write). Write comments with add_issue_comment or update_issue_comment.',
  'Pass a PR through pr_check, then write it with create_pull_request or update_pull_request.',
  'In a batch of Issues, blocked_by and {{issue:key}} point at another Issue by its key, the file name without the extension.',
  'When the session directory is not in the target repository, pass the path of its clone in directory to every tool.',
].join(' ')

/**
サーバの instructions。セッションのディレクトリが Git の外なら、directory の候補を足す
*/
export function instructionsOf(options: Readonly<McpServerOptions>): string {
  const session = options.sessionDirectoryOutsideGit
  if (session === undefined) return MCP_INSTRUCTIONS
  const line = candidatesLine(session, options.repositoryCandidates ?? [])
  return `${MCP_INSTRUCTIONS} The session directory ${session} is not in a Git repository.${line === undefined ? '' : ` ${line}.`}`
}

// テンプレートはリポに依存しないので、対象のリポを決められないときも読める
function registerTemplates(server: McpServer): void {
  for (const template of TEMPLATE_RESOURCES) {
    const uri = templateUri(template)
    server.registerResource(
      templateResourceName(template),
      uri,
      { title: template.title, description: template.description, mimeType: TEMPLATE_MIME_TYPE },
      () => ({ contents: [{ uri, mimeType: TEMPLATE_MIME_TYPE, text: readTemplate(template) }] }),
    )
  }
}

// task は接続をまたいで読まれるので、store はプロセスで 1 つにする
const TASK_STORE = new InMemoryTaskStore()
const TASKS = new TasksExtension(TASK_STORE)
const BACKGROUND = 'background'

/**
ツールを呼ぶ。コマンドが長い待ちに入り、クライアントが MCP の tasks を宣言していれば、task を返して待ちを続ける。
待つ前に終わった呼び出しと、tasks を宣言しないクライアントには、結果をそのまま返す
*/
function isToolResult(result: CallToolResult | InputRequiredResult): result is CallToolResult {
  return 'content' in result
}

// 待ちに入った後のコマンドは入力を求めないので、結果は CallToolResult になる
async function settleTask(running: Promise<CallToolResult | InputRequiredResult>, handle: Readonly<TaskHandle>, options: Readonly<McpServerOptions>): Promise<void> {
  try {
    const result = await running
    await handle.complete(isToolResult(result) ? result : toToolResult({ exitCode: 1, stdout: '', kind: 'other', message: 'the command asked for input after it started to wait' }))
  }
  catch (error: unknown) {
    options.reportUnexpected?.(error, { stdout: '', stderr: '' })
    // ツールの失敗は、tasks に対応しないクライアントと同じ isError の結果で返す。fail は JSON-RPC のエラーだけに使う
    await handle.complete(toToolResult({ exitCode: 1, stdout: '', kind: 'other', message: unexpectedMessage(error) }))
  }
}

async function call(definition: Readonly<ToolDefinition>, raw: unknown, options: Readonly<McpServerOptions>, context: ServerContext, inputs: CommandInputs): Promise<CallToolResult | InputRequiredResult> {
  const isSupportsTasks = declaresTasksExtension(context)
  const stop = new AbortController()
  const signal = AbortSignal.any([context.mcpReq.signal, stop.signal])
  const entered = Promise.withResolvers<typeof BACKGROUND>()
  const running = inSequence(signal, options, async release => await invoke(definition, raw, options, signal, inputs, {
    supportsTasks: isSupportsTasks,
    onBackground: () => {
      release()
      entered.resolve(BACKGROUND)
    },
  }))
  if (!isSupportsTasks) return await running
  const first = await Promise.race([running, entered.promise])
  if (first !== BACKGROUND) return first
  const task = await TASKS.create(context)
  const handle = TASK_STORE.handle(task.taskId)
  handle.signal.addEventListener('abort', () => {
    stop.abort(handle.signal.reason)
  }, { once: true })
  void settleTask(running, handle, options)
  return task
}

/**
MCP サーバを作り、tools のそれぞれをツールとして、テンプレートを resource として登録する。並びは tools の順
*/
export function createMcpServer(tools: readonly ToolDefinition[] = TOOLS, options: Readonly<McpServerOptions> = {}): McpServer {
  const server = new McpServer({ name: MCP_SERVER_NAME, version: readVersion() }, { instructions: instructionsOf(options), extensions: [TASKS], requestState: { verify: async (state, context) => await REQUEST_STATE_CODEC.verify(state, context) } })
  registerTemplates(server)
  for (const definition of tools) {
    server.registerTool(
      definition.name,
      { title: definition.title, description: definition.description, inputSchema: passthroughSchema(definition), outputSchema: standardOutputSchema(toolOutputSchema(definition.output)), annotations: toolAnnotationsOf(definition) },
      async (arguments_, serverContext) => {
        const inputs = commandInputsOf(server, definition, serverContext)
        return typeof inputs === 'string' ? toRejectedResult(inputs) : await call(definition, arguments_, options, serverContext, inputs)
      },
    )
  }
  return server
}
