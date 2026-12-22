/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World と SDK の型は mutable */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario が作った一時のディレクトリの中 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { After, Given, Then, When, type World } from '@cucumber/cucumber'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { TasksClientExtension } from '@modelcontextprotocol/client/ext/tasks'
import type { CallToolOutcome } from '@modelcontextprotocol/client/ext/tasks'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { z } from 'zod'

import { getEnvironmentVariableName } from '../../../../../../../libs/workflow-core/src/infra/github/auth.js'
import { startFakeGithub } from '../../../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, ResponseRule } from '../../../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { TOOLS } from '../../../../src/commands/registry.js'
import { createMcpServer } from '../../../../src/mcp/server.js'

const MINUTE = 60 * 1000
const HEAD_SHA = '1111111111111111111111111111111111111111'
const PAGE_TITLE = 'pecot-workflow-playwright の確かめのページ'
const MCP_CONFIG = path.resolve(import.meta.dirname, '../../../../../.mcp.json')
const PLAYWRIGHT_SERVER = 'pecot-workflow-playwright'

const ARGUMENTS = z.record(z.string(), z.unknown())
const STRUCTURED = z.looseObject({ outcome: z.string().optional(), pages: z.array(z.string()).optional() })
const TEXT = z.looseObject({ text: z.string().optional() })
const RESULT = z.looseObject({ isError: z.boolean().optional(), structuredContent: STRUCTURED.optional(), content: z.array(TEXT).optional() })
const SERVER = z.looseObject({ command: z.string().optional(), args: z.array(z.string()).optional() })
const SERVERS = z.looseObject({ mcpServers: z.record(z.string(), SERVER) })

type Result = z.infer<typeof RESULT>

interface PrToolsState {
  rules: ResponseRule[]
  declaresTasks: boolean
  hidesGh: boolean
  github: FakeGithub | undefined
  result: Result | undefined
  outcome: CallToolOutcome | undefined
  tasks: TasksClientExtension | undefined
  clone: { readonly directory: string, readonly snapshot: string } | undefined
  page: string | undefined
  temporary: string[]
  closers: (() => Promise<void>)[]
  restore: (() => void) | undefined
}

// World は scenario-runs の AssertWorld を共有するので、この step の状態は World ごとの WeakMap で持つ
const STATES = new WeakMap<World, PrToolsState>()

function stateOf(world: World): PrToolsState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: PrToolsState = { rules: [], declaresTasks: false, hidesGh: false, github: undefined, result: undefined, outcome: undefined, tasks: undefined, clone: undefined, page: undefined, temporary: [], closers: [], restore: undefined }
  STATES.set(world, created)
  return created
}

function temporaryDirectory(state: PrToolsState, prefix: string): string {
  const directory = mkdtempSync(path.join(tmpdir(), prefix))
  state.temporary.push(directory)
  return directory
}

function get(path_: string, body: unknown, times = 100): ResponseRule {
  return { match: { method: 'GET', path: path_ }, respond: { status: 200, body }, times }
}

// open でコンフリクトの無い PR と、チェックの一覧。checkRuns は、読むたびに先頭から 1 つずつ返す
function pullRequestRules(reference: string, checkRuns: readonly (readonly unknown[])[]): readonly ResponseRule[] {
  const [repository = '', number = ''] = reference.split('#', 2)
  const last = checkRuns.at(-1) ?? []
  return [
    get(`/repos/${repository}/issues/${number}/timeline`, []),
    get(`/repos/${repository}/pulls/${number}`, { number: Number(number), state: 'open', merged: false, mergeable: true, head: { sha: HEAD_SHA } }),
    ...checkRuns.slice(0, -1).map(runs => get(`/repos/${repository}/commits/${HEAD_SHA}/check-runs`, { total_count: runs.length, check_runs: runs }, 1)),
    get(`/repos/${repository}/commits/${HEAD_SHA}/check-runs`, { total_count: last.length, check_runs: last }),
    get(`/repos/${repository}/commits/${HEAD_SHA}/status`, { state: 'pending', statuses: [] }),
  ]
}

const PASSED = [{ name: 'ci-result', status: 'completed', conclusion: 'success' }]
const RUNNING = [{ name: 'ci-result', status: 'in_progress' }]

// 入力の `$名前` を、同じ名前の環境変数の値に置き換える
function expand(input: string, extra: Readonly<Record<string, string>> = {}): Record<string, unknown> {
  // eslint-disable-next-line security/detect-object-injection -- name は .feature に書いた変数の名前
  const text = input.replaceAll(/\$([A-Z_]+)/gu, (whole, name: string) => extra[name] ?? process.env[name] ?? whole)
  return ARGUMENTS.parse(JSON.parse(text))
}

function snapshotOf(directory: string): string {
  const git = (arguments_: readonly string[]): string => execFileSync('git', [...arguments_], { cwd: directory, encoding: 'utf8' })
  return JSON.stringify({ head: git(['rev-parse', 'HEAD']), index: git(['ls-files', '--stage']), status: git(['status', '--porcelain']) })
}

async function useFakeGithub(state: PrToolsState): Promise<void> {
  state.github = await startFakeGithub(state.rules)
  const tokenName = getEnvironmentVariableName('github.com')
  // eslint-disable-next-line security/detect-object-injection -- tokenName は製品が読む環境変数の名前
  const saved = { path: process.env['PATH'], api: process.env['PECOT_GITHUB_API_URL'], token: process.env[tokenName] }
  process.env['PECOT_GITHUB_API_URL'] = state.github.url
  Reflect.set(process.env, tokenName, 'ghs_faketoken')
  if (state.hidesGh) {
    // git だけがあり、gh の無い PATH にする
    const bin = temporaryDirectory(state, 'pecot-pr-tools-bin-')
    symlinkSync(execFileSync('which', ['git'], { encoding: 'utf8' }).trim(), path.join(bin, 'git'))
    process.env['PATH'] = bin
  }
  state.restore = () => {
    const values: readonly (readonly [string, string | undefined])[] = [['PATH', saved.path], ['PECOT_GITHUB_API_URL', saved.api], [tokenName, saved.token]]
    for (const [name, value] of values) {
      if (value === undefined) Reflect.deleteProperty(process.env, name)
      else Reflect.set(process.env, name, value)
    }
  }
}

const BUILT_SERVER = fileURLToPath(new URL('../../../../dist/main.js', import.meta.url))
const MARKDOWN_CSS = fileURLToPath(new URL('../../../../assets/github-markdown-light.css', import.meta.url))

function definedEnvironment(): Record<string, string> {
  return Object.fromEntries(Object.entries(process.env).flatMap(([name, value]) => value === undefined ? [] : [[name, value]]))
}

// GitHub のテストダブルを使う Scenario は同じプロセスのサーバに、テスト環境に書き込む Scenario は build したサーバの子プロセスにつなぐ。
// Cucumber の worker は process.chdir() を使えないので、directory を渡すツールは子プロセスで動かす
async function connect(state: PrToolsState, client: Client, directory: string | undefined): Promise<void> {
  if (directory === undefined || state.rules.length > 0) {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    const handle = serveStdio(() => createMcpServer(TOOLS), { transport: serverTransport })
    state.closers.push(async () => {
      await client.close()
      await handle.close()
    })
    await client.connect(clientTransport)
    return
  }
  state.closers.push(async () => {
    await client.close()
  })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [BUILT_SERVER], env: { ...definedEnvironment(), NODE_USE_ENV_PROXY: '1' }, cwd: directory, stderr: 'inherit' }))
}

async function callTool(world: World, name: string, input: string): Promise<void> {
  const state = stateOf(world)
  if (state.rules.length > 0) await useFakeGithub(state)
  const arguments_ = expand(input)
  const { directory } = arguments_
  if (typeof directory === 'string') state.clone = { directory, snapshot: snapshotOf(directory) }
  const tasks = state.declaresTasks ? new TasksClientExtension() : undefined
  const client = new Client({ name: 'test-client', version: '0.0.0' }, { ...tasks !== undefined && { extensions: [tasks] }, versionNegotiation: { mode: { pin: '2026-07-28' } } })
  await connect(state, client, typeof directory === 'string' ? directory : undefined)
  if (tasks === undefined) {
    const raw = await client.callTool({ name, arguments: arguments_ }, { timeout: 20 * MINUTE })
    world.attach(JSON.stringify(raw, undefined, 2), { mediaType: 'application/json', fileName: `${name} の結果` })
    state.result = RESULT.parse(raw)
    return
  }
  state.tasks = tasks
  state.outcome = await tasks.callTool({ name, arguments: arguments_ })
  world.attach(JSON.stringify(state.outcome, undefined, 2), { mediaType: 'application/json', fileName: `${name} の呼び出しの結果` })
}

function resultOf(world: World): Result {
  const { result } = stateOf(world)
  if (result === undefined) throw new Error('ツールの結果がありません')
  if (result.isError === true) throw new Error(`ツールが失敗しました: ${JSON.stringify(result)}`)
  return result
}

function savedPage(name: string): string {
  return path.join(process.env['CUJ_WORK'] ?? '', 'pages', name)
}

Given(/^PR `([\w.-]+\/[\w.-]+#\d+)` の head の commit のチェックが、すべて成功している$/u, function (this: World, reference: string) {
  stateOf(this).rules.push(...pullRequestRules(reference, [PASSED]))
})

Given(/^PR `([\w.-]+\/[\w.-]+#\d+)` の head の commit のチェックが、実行中になっている$/u, function (this: World, reference: string) {
  stateOf(this).rules.push(...pullRequestRules(reference, [RUNNING, RUNNING, PASSED]))
})

Given('環境変数に GitHub のトークンがあり、gh が導入されていない', function (this: World) {
  stateOf(this).hidesGh = true
})

Given('クライアントが MCP の tasks への対応を宣言している', function (this: World) {
  stateOf(this).declaresTasks = true
})

Given('作業ディレクトリの下に `page.html` がある', function (this: World) {
  const state = stateOf(this)
  state.page = path.join(temporaryDirectory(state, 'pecot-playwright-work-'), 'page.html')
  writeFileSync(state.page, `<!doctype html><title>${PAGE_TITLE}</title><p>page</p>\n`)
})

When(/^エージェントが `(pr_wait|pr_attachment_render|pr_attachment_create)` を次の入力で呼び出す$/u, { timeout: 25 * MINUTE }, async function (this: World, name: string, input: string) {
  await callTool(this, name, input)
})

// .mcp.json の起動の引数のまま、Playwright MCP の実物を起動する。データ置き場だけを、リポの外のディレクトリにする
When('エージェントが、pecot-workflow の Playwright MCP の `browser_navigate` を次の入力で呼び出す', { timeout: 10 * MINUTE }, async function (this: World, input: string) {
  const state = stateOf(this)
  if (state.page === undefined) throw new Error('page.html がありません')
  const config: unknown = JSON.parse(readFileSync(MCP_CONFIG, 'utf8'))
  const server = new Map(Object.entries(SERVERS.parse(config).mcpServers)).get(PLAYWRIGHT_SERVER)
  const data = path.join(homedir(), '.cache', 'pecot', 'playwright-mcp')
  mkdirSync(data, { recursive: true })
  const command = server?.command ?? ''
  const serverArguments = (server?.args ?? []).map(argument => argument.replace('${CLAUDE_PLUGIN_DATA}', () => data))
  // CI のコンテナには Google Chrome が無いので、同じ版の Playwright MCP で Chromium を取得し、Chromium で開く
  const packageIndex = serverArguments.findIndex(argument => argument.startsWith('@playwright/mcp@'))
  execFileSync(command, [...serverArguments.slice(0, packageIndex + 1), 'install-browser', 'chromium'], { env: definedEnvironment(), stdio: 'pipe', timeout: 5 * MINUTE })
  const transport = new StdioClientTransport({
    command,
    args: serverArguments,
    cwd: path.dirname(state.page),
    // npx がレジストリとプロキシの設定を読めるよう、環境変数をそのまま渡す
    env: { ...definedEnvironment(), PLAYWRIGHT_MCP_BROWSER: 'chromium' },
  })
  const client = new Client({ name: 'test-client', version: '0.0.0' })
  state.closers.push(async () => {
    await client.close()
  })
  await client.connect(transport)
  const raw = await client.callTool({ name: 'browser_navigate', arguments: expand(input, { PAGE: state.page }) }, { timeout: 5 * MINUTE })
  this.attach(JSON.stringify(raw, undefined, 2), { mediaType: 'application/json', fileName: 'browser_navigate の結果' })
  state.result = RESULT.parse(raw)
})

Then(/^結果の `outcome` が `([A-Z_]+)` になる$/u, function (this: World, expected: string) {
  const outcome = resultOf(this).structuredContent?.outcome
  if (outcome !== expected) throw new Error(`outcome が ${expected} でない: ${JSON.stringify(stateOf(this).result)}`)
})

Then('呼び出しの結果として、task が返る', function (this: World) {
  const { outcome } = stateOf(this)
  if (outcome?.kind !== 'task') throw new Error(`task が返っていない: ${JSON.stringify(outcome)}`)
})

Then(/^チェックがすべて成功すると、task の結果の `outcome` が `([A-Z_]+)` になる$/u, { timeout: MINUTE }, async function (this: World, expected: string) {
  const { outcome, tasks } = stateOf(this)
  if (tasks === undefined || outcome?.kind !== 'task') throw new Error(`task が返っていない: ${JSON.stringify(outcome)}`)
  const finished = await tasks.waitFor(outcome.task.taskId, { pollIntervalMs: 100 })
  this.attach(JSON.stringify(finished, undefined, 2), { mediaType: 'application/json', fileName: 'task の結果' })
  const result = finished.status === 'completed' ? RESULT.parse(finished.result) : undefined
  if (result?.structuredContent?.outcome !== expected) throw new Error(`task の結果の outcome が ${expected} でない: ${JSON.stringify(finished)}`)
})

Then(/^保存先に `([\w.-]+)` が保存され、結果の `pages` にそのパスがある$/u, function (this: World, name: string) {
  const pages = resultOf(this).structuredContent?.pages ?? []
  if (!pages.includes(savedPage(name)) || !existsSync(savedPage(name))) throw new Error(`${savedPage(name)} が保存されていないか、結果に無い: ${JSON.stringify(pages)}`)
})

Then(/^保存された `([\w.-]+)` が、github-markdown-css と、GitHub が描画した本文を含む$/u, function (this: World, name: string) {
  const html = readFileSync(savedPage(name), 'utf8')
  if (!html.includes(readFileSync(MARKDOWN_CSS, 'utf8').trimEnd()) || !/<h1[^>]*>.*描かせる文書/su.test(html)) throw new Error(`ページに CSS か描画した本文が無い: ${html.slice(0, 2000)}`)
})

Then('テスト環境のリポの clone の作業ツリー・index・HEAD は変わらない', function (this: World) {
  const { clone } = stateOf(this)
  if (clone === undefined) throw new Error('入力に directory がありません')
  const after = snapshotOf(clone.directory)
  if (after !== clone.snapshot) throw new Error(`clone が変わった: ${clone.snapshot} → ${after}`)
})

Then('`page.html` のページが開く', function (this: World) {
  const { result } = stateOf(this)
  const text = (result?.content ?? []).map(each => each.text ?? '').join('\n')
  if (result?.isError === true || !text.includes(PAGE_TITLE)) throw new Error(`ページが開いていない: ${JSON.stringify(result)}`)
})

After(async function (this: World) {
  const state = stateOf(this)
  for (const close of state.closers) await close()
  state.restore?.()
  await state.github?.close()
  for (const directory of state.temporary) rmSync(directory, { recursive: true, force: true })
})
