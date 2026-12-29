// 共通の振る舞いの Scenario の状態と、サーバへのつなぎ
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリ配下のみ */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { After, type World } from '@cucumber/cucumber'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { z } from 'zod'

import { installFakeGit, repositoryReads } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import type { FakeGit } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import { TOOLS } from '../../../cli/src/commands/registry.js'
import { createMcpServer } from '../../../cli/src/mcp/server.js'
import type { Scenario } from '../../../cli/tests/parity/scenario.js'
import { baseEnvironment, createSandbox, destroySandbox } from '../../../cli/tests/parity/setup.js'
import type { Sandbox } from '../../../cli/tests/parity/setup.js'

import { createDoubleSandbox, doublesOf, hasDoubles } from './doubles.js'

const BUILT_SERVER = path.resolve(import.meta.dirname, '../../../cli/dist/main.js')
export const PROJECTS = '.pecot/config/projects'
export const CONFIG_NAME = 'ghes.example.com_acme_board_acme'
export const CONFIG_FILE = `${PROJECTS}/${CONFIG_NAME}.json`

const VALUES = z.record(z.string(), z.unknown())
const TEXT = z.looseObject({ type: z.string(), text: z.string().optional() })
export const RESULT = z.looseObject({ isError: z.boolean().optional(), content: z.array(TEXT), structuredContent: VALUES })

export type Result = z.infer<typeof RESULT>

interface ServerProcess {
  readonly cwd: string
  readonly environment: Record<string, string>
}

export interface CommonState {
  /**
  入力と期待結果の中の `<名前>` を置き換える値
  */
  readonly names: Map<string, unknown>
  readonly results: Result[]
  readonly closers: (() => Promise<void> | void)[]
  /**
  子プロセスのサーバの起動の条件。無ければ同じプロセスのサーバにつなぐ
  */
  server: ServerProcess | undefined
  /**
  同じプロセスのサーバが対象にするディレクトリ
  */
  project: string
  /**
  同じプロセスのサーバを呼び出す間だけ移るディレクトリ。git を読むツールが使う
  */
  callDirectory: string | undefined
  client: Client | undefined
  /**
  呼び出しを繰り返す回ごとの準備。空なら 1 回だけ呼ぶ
  */
  variants: (() => void)[]
  afterCall: (() => void) | undefined
  readonly saved: string[]
  /**
  後片付けの後に、応答の無い呼び出しが無いことを確かめる git のテストダブル
  */
  readonly fakeGits: FakeGit[]
}

// World は scenario-runs の AssertWorld を共有するので、この step の状態は World ごとの WeakMap で持つ
const STATES = new WeakMap<World, CommonState>()

export function stateOf(world: World): CommonState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: CommonState = { names: new Map(), results: [], closers: [], server: undefined, project: '', callDirectory: undefined, client: undefined, variants: [], afterCall: undefined, saved: [], fakeGits: [] }
  STATES.set(world, created)
  return created
}

After(async function (this: World) {
  const state = STATES.get(this)
  if (state === undefined) return
  const problems = state.fakeGits.flatMap(git => git.problems())
  for (const close of state.closers.toReversed()) await close()
  STATES.delete(this)
  assert.deepEqual(problems, [])
})

export function temporaryDirectory(world: World): string {
  const prefix = path.join(tmpdir(), 'pecot-common-')
  const directory = realpathSync(mkdtempSync(prefix))
  stateOf(world).closers.push(() => {
    rmSync(directory, { recursive: true, force: true })
  })
  return directory
}

export function writeTree(directory: string, files: Readonly<Record<string, string>>): void {
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(directory, relative)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, content)
  }
}

export function readIfExists(file: string): string | undefined {
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined
}

// 設定ファイル

export function configJson(extra: Readonly<Record<string, unknown>> = {}, host = 'ghes.example.com'): string {
  const config = {
    host,
    owner: 'acme',
    project: { number: 1, id: 'PVT_1', board_url: `https://${host}/users/acme/projects/1`, fields: { workflow: { id: 'PVTSSF_workflow', options: { backlog: 'o1', pending: 'o2', ready: 'o3', active: 'o4', in_review: 'o5', archived: 'o6' } } } },
    repositories: [{ owner: 'acme', name: 'demo', develop_branch: 'main' }],
    ...extra,
  }
  return `${JSON.stringify(config, undefined, 2)}\n`
}

export function configFiles(content: string = configJson()): Record<string, string> {
  return { [CONFIG_FILE]: content, [`${PROJECTS}/.active`]: `${CONFIG_NAME}.json\n` }
}

/**
同じプロセスのサーバが対象にする、git の無いディレクトリを作る
*/
export function projectDirectory(world: World, files: Readonly<Record<string, string>> = {}): string {
  const state = stateOf(world)
  const directory = temporaryDirectory(world)
  writeTree(directory, files)
  state.project = directory
  return directory
}

// git

export function isolatedEnvironment(home: string): Record<string, string> {
  return {
    PATH: process.env['PATH'] ?? '/usr/bin:/bin',
    HOME: home,
    GIT_CEILING_DIRECTORIES: path.dirname(home),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    HTTP_PROXY: 'http://127.0.0.1:9',
    HTTPS_PROXY: 'http://127.0.0.1:9',
    NO_PROXY: '127.0.0.1,localhost',
  }
}

export function git(cwd: string, arguments_: readonly string[], environment: Readonly<Record<string, string>> = isolatedEnvironment(cwd)): string {
  return execFileSync('git', arguments_, { cwd, env: environment, encoding: 'utf8', stdio: 'pipe' })
}

/**
remote を持つ、コミットが 1 つの git リポを作る
*/
export function createRepository(world: World, directory: string, remotes: Readonly<Record<string, string>> = {}): string {
  mkdirSync(directory, { recursive: true })
  if (hasDoubles(world)) {
    mkdirSync(path.join(directory, '.git'))
    doublesOf(world).git.respond(directory, repositoryReads(directory, { remotes }))
    return directory
  }
  git(directory, ['init', '-q', '-b', 'main'])
  git(directory, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '--allow-empty', '-m', 'init'])
  for (const [name, url] of Object.entries(remotes)) git(directory, ['remote', 'add', name, url])
  return directory
}

/**
origin を bare リポにつないだ作業リポを作り、そのリポで動く子プロセスのサーバを使う
*/
export function sandboxOf(world: World, host: string, branches: Scenario['setup']['repo']['branches'] = []): Sandbox {
  if (hasDoubles(world)) {
    const double = createDoubleSandbox(world, host)
    stateOf(world).server = { cwd: double.repositoryDirectory, environment: baseEnvironment(double) }
    return double
  }
  const sandbox = createSandbox({
    id: 'common',
    tool: '',
    arguments: {},
    setup: { repo: { owner: 'acme', name: 'demo', host, branch: 'main', commits: [], branches, tags: [], files: {} }, cwd: '.', data: {}, env: {}, ghToken: undefined },
  })
  const state = stateOf(world)
  state.closers.push(() => {
    destroySandbox(sandbox)
  })
  state.server = { cwd: sandbox.repositoryDirectory, environment: baseEnvironment(sandbox) }
  return sandbox
}

/**
git の実物を使わず、決まった出力を返すコマンドを置いたディレクトリを作る。PATH の先頭に足して使う
*/
export function fakeGit(world: World, repository: string, slug = 'acme/demo'): string {
  const bin = temporaryDirectory(world)
  const git = installFakeGit(bin)
  const reads = repositoryReads(repository, { remotes: { origin: `git@ghes.example.com:${slug}.git` } })
  // 同じプロセスのサーバは cwd を移せないので、cwd でも作業リポの応答を返す
  git.respond(process.cwd(), reads)
  git.respond(repository, {
    ...reads,
    'worktree list': { stdout: `${repository}  0123456 [main]\n`, isOptional: true },
    'rev-parse --verify origin/main': { stdout: `${'1'.repeat(40)}\n`, isOptional: true },
  })
  stateOf(world).fakeGits.push(git)
  return bin
}

/**
同じプロセスのサーバの PATH を、git のテストダブルだけのディレクトリにする。実物の git と gh は起動できない
*/
export function useFakeGit(world: World, slug?: string): void {
  const state = stateOf(world)
  const previous = process.env['PATH']
  process.env['PATH'] = fakeGit(world, state.project, slug)
  state.closers.push(() => {
    if (previous === undefined) delete process.env['PATH']
    else process.env['PATH'] = previous
  })
}

// サーバとのつなぎ

export async function connect(world: World): Promise<Client> {
  const state = stateOf(world)
  if (state.client !== undefined) return state.client
  const client = new Client({ name: 'test-client', version: '0.0.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } })
  if (state.server === undefined) {
    const previous = process.env['CLAUDE_PROJECT_DIR']
    process.env['CLAUDE_PROJECT_DIR'] = state.project
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    const handle = serveStdio(() => createMcpServer(TOOLS), { transport: serverTransport })
    state.closers.push(async () => {
      await client.close()
      await handle.close()
      if (previous === undefined) delete process.env['CLAUDE_PROJECT_DIR']
      else process.env['CLAUDE_PROJECT_DIR'] = previous
    })
    await client.connect(clientTransport)
  }
  else {
    state.closers.push(async () => {
      await client.close()
    })
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [BUILT_SERVER], env: state.server.environment, cwd: state.server.cwd, stderr: 'inherit' }))
  }
  state.client = client
  return client
}

/**
文字列の中の `<名前>` を置き換える。文字列全体が名前なら、文字列でない値にも置き換える
*/
export function expand(world: World, value: unknown): unknown {
  const { names } = stateOf(world)
  if (typeof value === 'string') {
    const whole = names.get(value)
    if (whole !== undefined) return whole
    return value.replaceAll(/<[^<>]+>/gu, (name) => {
      const found = names.get(name)
      return typeof found === 'string' ? found : name
    })
  }
  if (Array.isArray(value)) return value.map(item => expand(world, item))
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, expand(world, item)]))
}

export function expandText(world: World, text: string): string {
  return String(expand(world, text))
}

// Allure の添付は相対パスに書かれるので、呼び出しの後にすぐ元のディレクトリへ戻る
async function callIn<T>(directory: string | undefined, call: () => Promise<T>): Promise<T> {
  if (directory === undefined) return await call()
  const previous = process.cwd()
  process.chdir(directory)
  try {
    return await call()
  }
  finally {
    process.chdir(previous)
  }
}

const CALL = z.strictObject({ name: z.string(), arguments: VALUES })

// doc string の 1 行を 1 回の呼び出しにする
export async function callLines(world: World, input: string, timeout?: number): Promise<void> {
  const state = stateOf(world)
  const client = await connect(world)
  const rounds = state.variants.length === 0 ? [undefined] : state.variants
  const lines = input.split('\n').filter(text => text.trim() !== '')
  for (const prepare of rounds) {
    prepare?.()
    for (const line of lines) {
      const call = CALL.parse(JSON.parse(line))
      const expanded = VALUES.parse(expand(world, call.arguments))
      const raw = await callIn(state.server === undefined ? state.callDirectory : undefined, async () => await client.callTool({ name: call.name, arguments: expanded }, timeout === undefined ? undefined : { timeout }))
      world.attach(JSON.stringify(raw, undefined, 2), { mediaType: 'application/json', fileName: `${call.name} の結果` })
      state.results.push(RESULT.parse(raw))
      state.afterCall?.()
    }
  }
}

// doc string の全部の行を、結果を待たずに同じ接続で送る。結果は行の順に並べる
export async function callLinesAtOnce(world: World, input: string): Promise<void> {
  const state = stateOf(world)
  const client = await connect(world)
  const calls = input.split('\n').filter(text => text.trim() !== '').map(line => CALL.parse(JSON.parse(line)))
  const raws = await Promise.all(calls.map(async call => await client.callTool({ name: call.name, arguments: VALUES.parse(expand(world, call.arguments)) })))
  for (const raw of raws) {
    world.attach(JSON.stringify(raw, undefined, 2), { mediaType: 'application/json', fileName: 'ツールの結果' })
    state.results.push(RESULT.parse(raw))
  }
}

// 作業ツリーのファイルの内容（.git の下を除く）と、ブランチの先頭
export function snapshotOf(repository: string): { files: Record<string, string>, branches: string } {
  const files = new Map<string, string>()
  const walk = (relative: string): void => {
    const entries = readdirSync(path.join(repository, relative), { withFileTypes: true })
    for (const entry of entries) {
      const child = path.join(relative, entry.name)
      if (!entry.isDirectory()) files.set(child, readFileSync(path.join(repository, child), 'utf8'))
      else if (child !== '.git') walk(child)
    }
  }
  walk('')
  return { files: Object.fromEntries(files), branches: git(repository, ['for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads']) }
}
