/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリと、プラグインの hooks.json */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Before } from '@cucumber/cucumber'
import { Client } from '@modelcontextprotocol/client'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { CLI_ROOT, drainStderr, makeTransport } from '../../../cli/tests/_helpers/mcp-stdio.js'
import { doubledEnvironment } from './system-doubles.js'

export const PLUGIN_ROOT = path.resolve(CLI_ROOT, '..')

const FIXTURE_THEMES = path.join(CLI_ROOT, 'tests', 'fixtures', 'themes')
const HOOKS_FILE = path.join(PLUGIN_ROOT, 'hooks', 'hooks.json')
export const CALL_TIMEOUT_MS = 180_000
const PASSED_ENVIRONMENT: ReadonlySet<string> = new Set(['NODE_EXTRA_CA_CERTS', 'PLAYWRIGHT_BROWSERS_PATH', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy'])

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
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

// Claude Code は MCP のサーバに利用者の環境変数を渡すので、Chromium の置き場所・プロキシ・認証局の証明書も渡す
export function pluginEnvironment(world: AssertWorld, overrides: Readonly<Record<string, string>> = {}): Record<string, string> {
  const environment: Record<string, string> = { CLAUDE_PLUGIN_DATA: path.join(world.runDirectory, 'plugin-data') }
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && PASSED_ENVIRONMENT.has(name)) Object.assign(environment, { [name]: value })
  }
  return { ...environment, ...doubledEnvironment(world), ...overrides }
}

/**
useBuiltServer が起動する MCP サーバの、起動するファイルと環境変数。entry を省略すると cli/dist のサーバにする
*/
export interface ServerSetup {
  readonly entry?: string
  readonly environment?: Readonly<Record<string, string>>
}

const setups = new WeakMap<AssertWorld, ServerSetup>()

export function setupServer(world: AssertWorld, setup: ServerSetup): void {
  setups.set(world, setup)
}

export function serverSetupOf(world: AssertWorld): ServerSetup | undefined {
  return setups.get(world)
}

const builtServerWorlds = new WeakSet<AssertWorld>()

Before({ tags: '@system or @system-integration', name: 'build した MCP サーバを使用する Scenario を記録する' }, function (this: AssertWorld) {
  builtServerWorlds.add(this)
})

/**
build した MCP サーバを使用する、システムテストかシステム統合テストの Scenario
*/
export function isBuiltServerUsed(world: AssertWorld): boolean {
  return builtServerWorlds.has(world)
}

export async function withServer<T>(world: AssertWorld, use: (client: Client) => Promise<T>, overrides: Readonly<Record<string, string>> = {}, entry?: string): Promise<T> {
  const transport = makeTransport(pluginEnvironment(world, overrides), { cwd: world.childCwd, ...(entry !== undefined && { entry }) })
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
Slidev のプロジェクトの名前と、それが参照するテーマの写しの名前（省略すると <name>-theme）。prepareTheme は写したテーマを書き換える
*/
export interface ProjectDirectoryOptions {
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
テーマの fixture を写し、それを参照する Slidev のプロジェクトを slide_create で作る。Slidev のプロジェクトのパスを返す
*/
export async function createProjectDirectory(world: AssertWorld, options?: ProjectDirectoryOptions): Promise<string> {
  const name = options?.name ?? 'talk'
  const theme = copyTheme(world, options?.themeName ?? `${name}-theme`)
  options?.prepareTheme?.(theme)
  const projectDirectory = path.join(world.childCwd, name)
  const created = await withServer(world, async client => await client.callTool({ name: 'slide_create', arguments: { project_dir: projectDirectory, theme: `file:${theme}` } }, { timeout: CALL_TIMEOUT_MS }))
  world.attach(JSON.stringify(created, undefined, 2), { mediaType: 'application/json', fileName: `${name} の slide_create の結果` })
  if (created.isError === true) {
    throw new Error(`slide_create が Slidev のプロジェクトを作れませんでした: ${JSON.stringify(created.content)}`)
  }
  return projectDirectory
}

/**
テーマの宣言で、規則 text-constraints/max-chars の重大度を warn にする
*/
export function setMaxCharsToWarn(theme: string): void {
  const file = path.join(theme, 'pecot-theme.json')
  const declaration: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!isRecord(declaration) || !isRecord(declaration['lint'])) throw new Error(`${file} に lint がありません`)
  const lint = declaration['lint']
  const rules = isRecord(lint['rules']) ? lint['rules'] : {}
  writeFileSync(file, JSON.stringify({ ...declaration, lint: { ...lint, rules: { ...rules, 'text-constraints/max-chars': 'warn' } } }, undefined, 2))
}
