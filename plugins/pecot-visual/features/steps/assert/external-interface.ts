/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { mock } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'

import { Given, Then, When } from '@cucumber/cucumber'
import { Client } from '@modelcontextprotocol/client'
import type { Tool } from '@modelcontextprotocol/client'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { slideCreateDefaultDependencies } from '../../../cli/src/commands/slidev-project/create.js'
import type { ToolDefinition } from '../../../cli/src/mcp/server.js'
import { loadBundledSkills } from '../../../cli/src/infra/skills/catalog.js'
import { allTools } from '../../../cli/src/mcp/tools/index.js'
import { slideCreateTool } from '../../../cli/src/mcp/tools/slide-create.js'
import { toolRunning } from '../../../cli/tests/_helpers/in-process-server.js'
import { CLI_DIST, CLI_ROOT, drainStderr, makeTransport, serverEnvironment } from '../../../cli/tests/_helpers/mcp-stdio.js'
import { rejectionOf } from '../../../cli/tests/_helpers/rejection.js'
import { connectInProcess, inWork, parseWorkInput, placeDiagram, useInProcess } from './in-process-server.js'
import { isRecord, parseInput, resultOf, structuredOf } from './tool-call.js'

const LEGACY_VERSION = '2025-11-25'
const MODERN_VERSION = '2026-07-28'
const EXIT_TIMEOUT_MS = 10_000
const FIVE_SECONDS_MS = 5000
const NOTICE_INTERVAL_MS = 10_000
const SHORT_INTERVAL_MS = 20
const FIXTURE_THEME = path.join(CLI_ROOT, 'tests', 'fixtures', 'themes', 'with-declaration')
const THEME_URL = 'https://git.example.com/owner/theme.git'

// ---- 接続と終了 ----

interface Listing {
  readonly requested: string
  readonly negotiated: string | undefined
  readonly tools: readonly Tool[]
}

const pendingClients = new WeakMap<AssertWorld, readonly (readonly [version: string, client: Client])[]>()
const listings = new WeakMap<AssertWorld, readonly Listing[]>()

function listingsOf(world: AssertWorld): readonly Listing[] {
  const listed = listings.get(world)
  if (listed === undefined) throw new Error('先に When で tools/list を呼び出してください')
  return listed
}

Given('MCP のバージョン 2025-11-25 のクライアントと、2026-07-28 のクライアントがある', function (this: AssertWorld) {
  pendingClients.set(this, [
    [LEGACY_VERSION, new Client({ name: 'pecot-scenario', version: '0.0.0' })],
    [MODERN_VERSION, new Client({ name: 'pecot-scenario', version: '0.0.0' }, { versionNegotiation: { mode: { pin: MODERN_VERSION } } })],
  ])
})

When(/^それぞれのクライアントが pecot-visual の MCP サーバに接続し、`tools\/list` を呼び出す$/, async function (this: AssertWorld, block: string) {
  assert.equal(parseInput(block)['method'], 'tools/list')
  const listed: Listing[] = []
  const waiting = pendingClients.get(this) ?? []
  for (const [requested, client] of waiting) {
    const transport = makeTransport()
    const stderr = drainStderr(transport.stderr)
    try {
      await client.connect(transport)
      const { tools } = await client.listTools()
      listed.push({ requested, negotiated: client.getNegotiatedProtocolVersion(), tools })
    }
    finally {
      await client.close()
      this.attach(stderr(), { mediaType: 'text/plain', fileName: `${requested} のサーバの stderr` })
    }
  }
  listings.set(this, listed)
  this.attach(JSON.stringify(listed, undefined, 2), { mediaType: 'application/json', fileName: 'tools/list の結果' })
})

Then('どちらのクライアントも自分のバージョンで接続できる', function (this: AssertWorld) {
  assert.deepEqual(listingsOf(this).map(listing => listing.negotiated), [LEGACY_VERSION, MODERN_VERSION])
})

Then('どちらのクライアントにも pecot-visual のすべてのツールの同じ一覧が返る', async function (this: AssertWorld) {
  const { skills } = await loadBundledSkills()
  const [legacy, modern] = listingsOf(this).map(listing => listing.tools)
  assert.deepEqual(
    { names: new Set(legacy?.map(tool => tool.name)), same: isDeepStrictEqual(legacy, modern) },
    { names: new Set(allTools(skills).map(tool => tool.name)), same: true },
  )
})

export interface RawServer {
  readonly child: ChildProcessWithoutNullStreams
  readonly exited: Promise<number | null>
  readonly stdout: () => string
  readonly stderr: () => string
  readonly send: (message: Readonly<Record<string, unknown>>) => void
}

const rawServers = new WeakMap<AssertWorld, RawServer>()
const exits = new WeakMap<AssertWorld, { readonly code: number | null, readonly lines: readonly string[] }>()

// SDK のクライアントでは終了コードを読めないので、プロセスを直に起動する
export async function startRawServer(world: AssertWorld, environment: Readonly<Record<string, string>> = {}): Promise<RawServer> {
  const child = spawn(process.execPath, [CLI_DIST], { env: serverEnvironment(environment), cwd: CLI_ROOT, stdio: 'pipe' })
  const stdout = drainStderr(child.stdout)
  const stderr = drainStderr(child.stderr)
  const exited = new Promise<number | null>((resolve) => {
    child.once('close', resolve)
  })
  world.afterScenario.push(async () => {
    child.kill()
    await exited
  })
  const send = (message: Readonly<Record<string, unknown>>): void => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
  }
  send({ id: 1, method: 'initialize', params: { protocolVersion: LEGACY_VERSION, capabilities: {}, clientInfo: { name: 'pecot-scenario', version: '0.0.0' } } })
  const deadline = performance.now() + EXIT_TIMEOUT_MS
  while (!stdout().includes('\n')) {
    if (performance.now() > deadline) throw new Error(`initialize の応答がありません: ${stderr()}`)
    await delay(20)
  }
  send({ method: 'notifications/initialized' })
  return { child, exited, stdout, stderr, send }
}

Given('クライアントが pecot-visual の MCP サーバに接続している', async function (this: AssertWorld) {
  const server = await startRawServer(this)
  rawServers.set(this, server)
  useToolLister(this, async request => await listRawTools(server, request))
})

type ListTools = (request: Readonly<Record<string, unknown>>) => Promise<readonly unknown[]>

const toolListers = new WeakMap<AssertWorld, ListTools>()
const listedTools = new WeakMap<AssertWorld, readonly Readonly<Record<string, unknown>>[]>()

/**
When の step が tools/list を呼び出す方法を、Given の step が決める
*/
export function useToolLister(world: AssertWorld, list: ListTools): void {
  toolListers.set(world, list)
}

export function recordTools(world: AssertWorld, tools: readonly unknown[]): void {
  listedTools.set(world, tools.filter(tool => isRecord(tool)))
}

export function listedToolsOf(world: AssertWorld): readonly Readonly<Record<string, unknown>>[] {
  const tools = listedTools.get(world)
  if (tools === undefined) throw new Error('先に When で tools/list を呼び出してください')
  return tools
}

async function listRawTools(server: RawServer, request: Readonly<Record<string, unknown>>): Promise<readonly unknown[]> {
  const received = server.stdout().length
  server.send({ id: 2, ...request })
  const deadline = performance.now() + EXIT_TIMEOUT_MS
  while (!server.stdout().slice(received).includes('\n')) {
    if (performance.now() > deadline) throw new Error(`tools/list の応答がありません: ${server.stderr()}`)
    await delay(20)
  }
  const response = parseInput(server.stdout().slice(received))
  const tools = isRecord(response['result']) ? response['result']['tools'] : undefined
  if (!Array.isArray(tools) || tools.length === 0) throw new Error(`ツールの一覧がありません: ${JSON.stringify(response)}`)
  return tools.map((tool: unknown) => tool)
}

async function listTools(world: AssertWorld, request: Readonly<Record<string, unknown>>): Promise<void> {
  const list = toolListers.get(world)
  if (list === undefined) throw new Error('MCP サーバに接続する Given がありません')
  recordTools(world, await list(request))
}

When(/^クライアントが `tools\/list` を呼び出す$/, async function (this: AssertWorld, block: string) {
  await listTools(this, parseInput(block))
})

When('クライアントが、ツールの一覧を取得する', async function (this: AssertWorld) {
  await listTools(this, { method: 'tools/list' })
})

Then(/^ツールの一覧に(?: `([^`]+)` が含まれない|、`([^`]+)` が無い)$/, function (this: AssertWorld, excluded: string | null, missing: string | null) {
  const names = listedToolsOf(this).map(tool => tool['name'])
  assert.deepEqual({ listed: names.length > 0, included: names.includes(excluded ?? missing) }, { listed: true, included: false })
})

When('クライアントが接続を閉じる', async function (this: AssertWorld, _block: string) {
  const server = rawServers.get(this)
  if (server === undefined) throw new Error('MCP サーバに接続する Given がありません')
  server.child.stdin.end()
  const timer = setTimeout(() => {
    server.child.kill('SIGKILL')
  }, EXIT_TIMEOUT_MS)
  const code = await server.exited
  clearTimeout(timer)
  exits.set(this, { code, lines: server.stdout().split('\n').filter(line => line !== '') })
  this.attach(`${server.stdout()}\n${server.stderr()}`, { mediaType: 'text/plain', fileName: 'サーバの出力' })
})

Then('MCP サーバのプロセスが終了コード 0 で終了する', function (this: AssertWorld) {
  const exit = exits.get(this)
  const foreign = (exit?.lines ?? []).filter((line) => {
    const message: unknown = JSON.parse(line)
    return !isRecord(message) || message['jsonrpc'] !== '2.0'
  })
  assert.deepEqual({ code: exit?.code, foreign }, { code: 0, foreign: [] })
})

// ---- 結果と入力の形 ----

function textBlocks(world: AssertWorld): readonly string[] {
  const { content } = resultOf(world)
  const blocks: readonly unknown[] = Array.isArray(content) ? content : []
  return blocks.map(block => (isRecord(block) ? String(block['text']) : ''))
}

function placeThemelessProject(world: AssertWorld): void {
  const project = inWork(world, '/work/talk')
  mkdirSync(path.join(project, 'pages'), { recursive: true })
  writeFileSync(path.join(project, 'slides.md'), '---\ntheme: none\n---\n\n# 見出し\n')
  useInProcess(world)
}

Given(/^テーマを参照していない Slidev のプロジェクト `\/work\/talk` がある$/, function (this: AssertWorld) {
  placeThemelessProject(this)
})

Given('テーマを参照していない Slidev のプロジェクトがある', function (this: AssertWorld) {
  placeThemelessProject(this)
})

Then('結果の `content` に、`structuredContent` と同じ内容の JSON のテキストがある', function (this: AssertWorld) {
  const structured = structuredOf(this)
  const same = textBlocks(this).filter((text) => {
    try {
      return isDeepStrictEqual(JSON.parse(text), structured)
    }
    catch {
      return false
    }
  })
  assert.equal(same.length, 1, JSON.stringify(resultOf(this)))
})

Then('結果の `detail` に、失敗の理由と対処の方法が記載される', function (this: AssertWorld) {
  assert.match(String(structuredOf(this)['detail']), /does not reference a theme[\s\S]*slide_sync/)
})

Then('結果の `isError` が `true` になり、`content` に、`input_path` が必要であることが記載される', function (this: AssertWorld) {
  const text = textBlocks(this).join('\n')
  assert.deepEqual(
    { isError: resultOf(this)['isError'], explained: /Input validation error[\s\S]*input_path/.test(text) },
    { isError: true, explained: true },
    text,
  )
})

Given('作業ディレクトリに、図 `flow.drawio` が保存されている', function (this: AssertWorld) {
  placeDiagram(this)
  useInProcess(this)
})

Then('結果の `isError` が `true`、`kind` が `invalid-path` になり、`invalidPaths` に `input_path=flow.drawio` がある', function (this: AssertWorld) {
  const { kind, invalidPaths } = structuredOf(this)
  assert.deepEqual({ isError: resultOf(this)['isError'], kind, invalidPaths }, { isError: true, kind: 'invalid-path', invalidPaths: ['input_path=flow.drawio'] })
})

// ---- 実行の順番 ----

const completions = new WeakMap<AssertWorld, readonly string[]>()

When('エージェントが、完了まで 5 秒を要するツールを呼び出し、その完了を待たずに、1 秒未満で完了するツールを呼び出す', async function (this: AssertWorld, block: string) {
  const client = await connectInProcess(this, [
    toolRunning('five_seconds_tool', () => delay(FIVE_SECONDS_MS)),
    toolRunning('quick_tool', () => Promise.resolve()),
  ])
  const completed: string[] = []
  await Promise.all(block.split('\n').map(async (line) => {
    const name = String(parseInput(line)['name'])
    await client.callTool({ name, arguments: {} })
    completed.push(name)
  }))
  completions.set(this, completed)
})

Then('1 件目の結果が、2 件目の結果より先に返る', function (this: AssertWorld) {
  assert.deepEqual(completions.get(this), ['five_seconds_tool', 'quick_tool'])
})

// ---- 進捗の通知 ----

interface Notice {
  readonly atMs: number
  readonly message: string | undefined
}

interface OccupiedServer {
  readonly client: Client
  readonly release: () => void
  readonly occupying: Promise<unknown>
}

const occupied = new WeakMap<AssertWorld, OccupiedServer>()
const notices = new WeakMap<AssertWorld, readonly Notice[]>()

export async function occupy(world: AssertWorld, extraTools: readonly ToolDefinition[] = []): Promise<void> {
  const started = Promise.withResolvers<undefined>()
  const gate = Promise.withResolvers<undefined>()
  const occupier = toolRunning('running_tool', async () => {
    started.resolve(undefined)
    await gate.promise
  })
  const client = await connectInProcess(world, [occupier, ...extraTools])
  const occupying = client.callTool({ name: 'running_tool', arguments: {} })
  await started.promise
  const release = (): void => {
    gate.resolve(undefined)
  }
  occupied.set(world, { client, occupying, release })
}

export function occupiedOf(world: AssertWorld): OccupiedServer {
  const server = occupied.get(world)
  if (server === undefined) throw new Error('先に Given でツールを実行してください')
  return server
}

const longTools = new WeakMap<AssertWorld, PromiseWithResolvers<undefined>>()

Given('同じ MCP サーバで、完了まで 20 秒以上を要するツールが実行されている', async function (this: AssertWorld) {
  const gate = Promise.withResolvers<undefined>()
  longTools.set(this, gate)
  await occupy(this, [toolRunning('long_tool', () => gate.promise)])
})

// 通知の周期は既定値のまま使い、setInterval の時計だけを進める
When('エージェントが、`progressToken` を指定して、完了まで 20 秒以上を要する別のツールを呼び出す', async function (this: AssertWorld, block: string) {
  const { client, release, occupying } = occupiedOf(this)
  const received: Notice[] = []
  let nowMs = 0
  const advance = async (toMs: number): Promise<void> => {
    while (nowMs < toMs) {
      nowMs += 1000
      mock.timers.tick(1000)
      // 往復 1 回で、送信済みの通知がすべて届く
      await client.listTools()
    }
  }
  mock.timers.enable({ apis: ['setInterval'] })
  try {
    const called = client.callTool({ name: String(parseInput(block)['name']), arguments: {} }, {
      onprogress: ({ message }) => {
        received.push({ atMs: nowMs, message })
      },
    })
    await client.listTools()
    await advance(25_000)
    release()
    await occupying
    await advance(46_000)
    longTools.get(this)?.resolve(undefined)
    await called
  }
  finally {
    mock.timers.reset()
  }
  notices.set(this, received)
  this.attach(JSON.stringify(received, undefined, 2), { mediaType: 'application/json', fileName: '進捗の通知' })
})

function noticeTimes(world: AssertWorld, message: string): readonly number[] {
  return (notices.get(world) ?? []).filter(notice => notice.message === message).map(notice => notice.atMs / NOTICE_INTERVAL_MS)
}

Then('実行の順番を待つ間、待機中であることを伝える通知が 10 秒間隔で届く', function (this: AssertWorld) {
  assert.deepEqual(noticeTimes(this, 'long_tool: waiting in queue'), [0, 1, 2])
})

Then('ツールの実行中も、完了するまで、通知が 10 秒間隔で届く', function (this: AssertWorld) {
  assert.deepEqual(noticeTimes(this, 'long_tool: running'), [3, 4])
})

// ---- 取り消し ----

interface Cancellable {
  readonly controller: AbortController
  readonly outcome: Promise<unknown>
}

const cancellables = new WeakMap<AssertWorld, Cancellable>()

function cancellableOf(world: AssertWorld): Cancellable {
  const call = cancellables.get(world)
  if (call === undefined) throw new Error('先に Given でツールを呼び出してください')
  return call
}

async function cancel(world: AssertWorld): Promise<void> {
  const { controller, outcome } = cancellableOf(world)
  controller.abort()
  assert.ok(await outcome instanceof Error)
}

function startCall(world: AssertWorld, client: Client, call: { readonly name: string, readonly arguments: Record<string, unknown> }, onprogress?: () => void): void {
  const controller = new AbortController()
  const outcome = rejectionOf(client.callTool(call, { signal: controller.signal, ...(onprogress !== undefined && { onprogress }) }))
  cancellables.set(world, { controller, outcome })
}

Given('同じ MCP サーバで、ほかのツールが実行されている', async function (this: AssertWorld) {
  await occupy(this, [])
})

Given('エージェントが次の入力で呼び出した `drawio_create` が、実行の順番を待っている', async function (this: AssertWorld, block: string) {
  const { client } = occupiedOf(this)
  startCall(this, client, { name: 'drawio_create', arguments: parseWorkInput(this, block) })
  await client.listTools()
})

When('エージェントが `drawio_create` の呼び出しを取り消し、その後に実行中のツールが完了する', async function (this: AssertWorld, _block: string) {
  const { client, release, occupying } = occupiedOf(this)
  await cancel(this)
  await client.listTools()
  release()
  await occupying
  // 後ろに並べた呼び出しが返れば、取り消した呼び出しの番は終わっている
  await client.callTool({ name: 'drawio_create', arguments: { input_path: inWork(this, '/work/flow.drawio') } })
})

interface FetchingCreate {
  readonly finished: Promise<unknown>
  readonly finishFetch: () => void
  readonly noticesAfterCancel: string[]
}

const fetchingCreates = new WeakMap<AssertWorld, FetchingCreate>()

Given('エージェントが `progressToken` と次の入力を指定して呼び出した `slide_create` が、テーマを取得している', async function (this: AssertWorld, block: string) {
  const theme = path.join(this.childCwd, 'fetched-theme')
  mkdirSync(this.childCwd, { recursive: true })
  cpSync(FIXTURE_THEME, theme, { recursive: true })
  const fetching = Promise.withResolvers<undefined>()
  const fetched = Promise.withResolvers<undefined>()
  const finished = Promise.withResolvers<unknown>()
  // git と pnpm での取得のテストダブル。本物と同じく、signal の中断で失敗する
  const tool = slideCreateTool(() => ({
    ...slideCreateDefaultDependencies(),
    themeStoreRoot: () => path.join(this.runDirectory, 'themes'),
    fetchTheme: async (_spec, { signal }) => {
      const aborted = Promise.withResolvers<never>()
      signal?.addEventListener('abort', () => {
        aborted.reject(new Error('テーマの取得を中断しました'))
      }, { once: true })
      fetching.resolve(undefined)
      await Promise.race([fetched.promise, aborted.promise])
      return { name: 'slidev-theme-pecotv-test-declared', directory: theme, reused: false }
    },
  }))
  const client = await connectInProcess(this, [{
    ...tool,
    handler: async (...handlerArguments) => {
      const running = tool.handler(...handlerArguments)
      finished.resolve(running)
      return await running
    },
  }], { progressIntervalMs: SHORT_INTERVAL_MS })
  const noticesAfterCancel: string[] = []
  // eslint-disable-next-line unicorn/prefer-add-event-listener -- 取り消した呼び出しへの通知は onerror に届く
  client.onerror = (error) => {
    noticesAfterCancel.push(error.message)
  }
  const input = parseWorkInput(this, block)
  startCall(this, client, { name: 'slide_create', arguments: { ...input, theme: String(input['theme']).replace('<リポジトリの URL>', () => THEME_URL) } }, () => {
    if (cancellables.get(this)?.controller.signal.aborted === true) noticesAfterCancel.push('onprogress')
  })
  await fetching.promise
  const finishFetch = (): void => {
    fetched.resolve(undefined)
  }
  fetchingCreates.set(this, { finished: finished.promise, noticesAfterCancel, finishFetch })
})

function fetchingOf(world: AssertWorld): FetchingCreate {
  const create = fetchingCreates.get(world)
  if (create === undefined) throw new Error('先に Given で slide_create を呼び出してください')
  return create
}

When('エージェントがその呼び出しを取り消す', async function (this: AssertWorld, _block: string) {
  const { finished, finishFetch } = fetchingOf(this)
  await cancel(this)
  // 取り消しが伝わらなければ、ここで取得が完了し、Slidev のプロジェクトが作成される
  await delay(SHORT_INTERVAL_MS)
  finishFetch()
  this.attach(JSON.stringify(await finished, undefined, 2), { mediaType: 'application/json', fileName: 'サーバの中の slide_create の結果' })
  await delay(SHORT_INTERVAL_MS * 5)
})

Then('取り消しの後、その呼び出しの進捗の通知は届かない', function (this: AssertWorld) {
  assert.deepEqual(fetchingOf(this).noticesAfterCancel, [])
})
