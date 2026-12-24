/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリと、プラグインの hooks.json */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Client } from '@modelcontextprotocol/client'
import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { CLI_ROOT, drainStderr, makeTransport } from '../../../cli/tests/_helpers/mcp-stdio.js'

const PLUGIN_ROOT = path.resolve(CLI_ROOT, '..')

const FIXTURE_THEMES = path.join(CLI_ROOT, 'tests', 'fixtures', 'themes')
const HOOKS_FILE = path.join(PLUGIN_ROOT, 'hooks', 'hooks.json')
export const CALL_TIMEOUT_MS = 180_000
const PASSED_ENVIRONMENT: ReadonlySet<string> = new Set(['PLAYWRIGHT_BROWSERS_PATH', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy'])

interface HookCall {
  readonly tool: string
  readonly isError: boolean
  readonly result: unknown
}

interface PostWriteState {
  readonly talkDirectory: string
  readonly page: string
  calls: readonly HookCall[]
}

// Scenario ごとの World に、talk-dir とフックの呼び出しの結果を結びつける
const states = new WeakMap<AssertWorld, PostWriteState>()

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stateOf(world: AssertWorld): PostWriteState {
  const state = states.get(world)
  if (state === undefined) {
    throw new Error('先に「手元のディレクトリに、テーマを参照するスライドの talk-dir がある」を置いてください')
  }
  return state
}

/**
hooks.json の PostToolUse のうち、Write に合う mcp_tool のフック
*/
export function postWriteHooks(): readonly Readonly<Record<string, unknown>>[] {
  const parsed: unknown = JSON.parse(readFileSync(HOOKS_FILE, 'utf8'))
  const groups: readonly unknown[] = isRecord(parsed) && isRecord(parsed['hooks']) && Array.isArray(parsed['hooks']['PostToolUse']) ? parsed['hooks']['PostToolUse'] : []
  const hooks: Readonly<Record<string, unknown>>[] = []
  for (const group of groups) {
    if (!isRecord(group) || !String(group['matcher']).split('|').includes('Write')) continue
    const entries: readonly unknown[] = Array.isArray(group['hooks']) ? group['hooks'] : []
    hooks.push(...entries.filter(hook => isRecord(hook)).filter(hook => hook['type'] === 'mcp_tool'))
  }
  return hooks
}

// Claude Code がフックの input の ${...} を埋めるのと同じ値を入れる
export function hookInput(input: unknown, values: Readonly<Record<string, string>>): Record<string, unknown> {
  const entries = isRecord(input) ? Object.entries(input) : []
  return Object.fromEntries(entries.map(([key, value]) => [key, typeof value === 'string' ? value.replaceAll(/\$\{([^}]+)\}/gu, (whole, name: string) => new Map(Object.entries(values)).get(name) ?? whole) : value]))
}

export async function withServer<T>(world: AssertWorld, use: (client: Client) => Promise<T>, overrides: Readonly<Record<string, string>> = {}): Promise<T> {
  // Claude Code は MCP のサーバに利用者の環境変数を渡すので、Chromium の置き場所とプロキシも渡す
  const environment: Record<string, string> = { CLAUDE_PLUGIN_DATA: path.join(world.runDirectory, 'plugin-data'), ...overrides }
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && PASSED_ENVIRONMENT.has(name)) Object.assign(environment, { [name]: value })
  }
  const transport = makeTransport(environment, { cwd: world.childCwd })
  const stderr = drainStderr(transport.stderr)
  const client = new Client({ name: 'pecot-cuj', version: '0.0.0' })
  try {
    await client.connect(transport)
    return await use(client)
  }
  finally {
    await client.close()
    world.attach(stderr(), { mediaType: 'text/plain', fileName: 'サーバの stderr' })
  }
}

/**
talk-dir の名前と、それが参照するテーマの写しの名前（省略すると <name>-theme）。prepareTheme は写したテーマを書き換える
*/
export interface TalkDirectoryOptions {
  readonly name: string
  readonly themeName?: string
  readonly prepareTheme?: (theme: string) => void
}

/**
テーマの fixture を、install の要る dependencies を外して作業ディレクトリに写す。写したテーマのパスを返す
*/
export function copyTheme(world: AssertWorld, name: string): string {
  const theme = path.join(world.childCwd, name)
  mkdirSync(world.childCwd, { recursive: true })
  cpSync(path.join(FIXTURE_THEMES, 'with-declaration'), theme, { recursive: true })
  const manifestPath = path.join(theme, 'package.json')
  const manifest: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'))
  // file: の指定は install しないので、写しのテーマの dependencies を外す
  writeFileSync(manifestPath, JSON.stringify(isRecord(manifest) ? { ...manifest, dependencies: undefined } : manifest, undefined, 2))
  return theme
}

/**
テーマの fixture を写し、それを参照する talk-dir を slide_create で作る。talk-dir のパスを返す
*/
export async function createTalkDirectory(world: AssertWorld, options?: TalkDirectoryOptions): Promise<string> {
  const name = options?.name ?? 'talk'
  const theme = copyTheme(world, options?.themeName ?? `${name}-theme`)
  options?.prepareTheme?.(theme)
  const talkDirectory = path.join(world.childCwd, name)
  const created = await withServer(world, async client => await client.callTool({ name: 'slide_create', arguments: { project_dir: talkDirectory, theme: `file:${theme}` } }, { timeout: CALL_TIMEOUT_MS }))
  world.attach(JSON.stringify(created, undefined, 2), { mediaType: 'application/json', fileName: `${name} の slide_create の結果` })
  if (created.isError === true) {
    throw new Error(`slide_create が talk-dir を作れませんでした: ${JSON.stringify(created.content)}`)
  }
  return talkDirectory
}

Given('手元のディレクトリに、テーマを参照するスライドの talk-dir がある', async function (this: AssertWorld) {
  const talkDirectory = await createTalkDirectory(this)
  states.set(this, { talkDirectory, page: path.join(talkDirectory, 'pages', 'cuj-page.md'), calls: [] })
})

When('talk-dir の pages に次のページを Write した入力で、pecot-visual の PostToolUse のフックを build したサーバに対して動かす', async function (this: AssertWorld, block: string) {
  const state = stateOf(this)
  // Write のツールが書くのと同じに、ページを書いてからフックを動かす
  mkdirSync(path.dirname(state.page), { recursive: true })
  writeFileSync(state.page, `${block}\n`)
  const hooks = postWriteHooks()
  const values = { 'tool_input.file_path': state.page, 'cwd': state.talkDirectory }
  state.calls = await withServer(this, async (client) => {
    const calls: HookCall[] = []
    for (const hook of hooks) {
      const tool = String(hook['tool'])
      const result = await client.callTool({ name: tool, arguments: hookInput(hook['input'], values) }, { timeout: CALL_TIMEOUT_MS })
      calls.push({ tool, isError: result.isError === true, result })
    }
    return calls
  })
  this.attach(JSON.stringify(state.calls, undefined, 2), { mediaType: 'application/json', fileName: 'フックの呼び出しの結果' })
})

Then('pages へ書いた後、PostToolUse のフックが pecot-visual のツールをエラー無く呼ぶ', function (this: AssertWorld) {
  const { calls } = stateOf(this)
  const failed = calls.filter(call => call.isError)
  if (calls.length === 0 || failed.length > 0) {
    throw new Error(`PostToolUse のフックの結果が、エラーの無い 1 件以上でありません（${String(calls.length)} 件、エラー ${String(failed.length)} 件）: ${JSON.stringify(calls)}`)
  }
})
