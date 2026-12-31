/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'
import { Client } from '@modelcontextprotocol/client'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import type { ToolDefinition } from '../../../cli/src/mcp/server.js'
import { allTools } from '../../../cli/src/mcp/tools/index.js'
import { serveDefaultInProcess, serveInProcess, type InProcessServer } from '../../../cli/tests/_helpers/in-process-server.js'
import { CLI_ROOT } from '../../../cli/tests/_helpers/mcp-stdio.js'
import { isSystem } from './system-doubles.js'
import { parseInput, resultOf, useCaller } from './tool-call.js'
import { CALL_TIMEOUT_MS, serverSetupOf, withServer } from './visual.js'

const FIXTURE_DIAGRAM = path.join(CLI_ROOT, 'tests', 'fixtures', 'drawio', 'minimal.drawio')

const clients = new WeakMap<AssertWorld, Client>()

/**
.feature の /work を、Scenario の作業ディレクトリに置き換える
*/
export function inWork(world: AssertWorld, featurePath: string): string {
  return path.join(world.childCwd, path.posix.relative('/work', featurePath))
}

function localize(world: AssertWorld, value: unknown): unknown {
  if (typeof value !== 'string') return value
  if (value.startsWith('file:/work/')) return `file:${inWork(world, value.slice('file:'.length))}`
  return value.startsWith('/work/') ? inWork(world, value) : value
}

export function localizeInput(world: AssertWorld, input: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).map(([key, value]) => [key, localize(world, value)]))
}

export function parseWorkInput(world: AssertWorld, block: string): Record<string, unknown> {
  return localizeInput(world, parseInput(block))
}

/**
テストのプロセスの中で MCP サーバを起動して接続する。extraTools は同じ名前のツールを置き換える
*/
export async function connectInProcess(world: AssertWorld, extraTools: readonly ToolDefinition[] = [], options: { readonly progressIntervalMs?: number } = {}): Promise<Client> {
  const existing = clients.get(world)
  if (existing !== undefined) return existing
  const names = new Set(extraTools.map(tool => tool.name))
  const tools = [...allTools().filter(tool => !names.has(tool.name)), ...extraTools]
  return await connectTo(world, serveInProcess(tools, options))
}

/**
main.ts が起動するものと同じ MCP サーバに、テストのプロセスの中で接続する
*/
export async function connectDefaultInProcess(world: AssertWorld): Promise<Client> {
  return clients.get(world) ?? await connectTo(world, await serveDefaultInProcess())
}

async function connectTo(world: AssertWorld, { handle, clientTransport }: InProcessServer): Promise<Client> {
  const client = new Client({ name: 'pecot-scenario', version: '0.0.0' })
  await client.connect(clientTransport)
  clients.set(world, client)
  world.afterScenario.push(async () => {
    await client.close()
    await handle.close()
  })
  return client
}

// 接続は最初の呼び出しまで遅らせる。後の Given が、テスト用のツールを足したサーバに接続できる
export function useInProcess(world: AssertWorld): void {
  useCaller(world, async (name, input) => {
    const client = await connectInProcess(world)
    return await client.callTool({ name, arguments: localizeInput(world, input) })
  })
}

// build した MCP サーバを、呼び出しごとに起動する
export function useBuiltServer(world: AssertWorld, environment: Readonly<Record<string, string>> = {}): void {
  const setup = serverSetupOf(world)
  useCaller(world, async (name, input) => await withServer(
    world,
    async client => await client.callTool({ name, arguments: localizeInput(world, input) }, { timeout: CALL_TIMEOUT_MS }),
    { ...setup?.environment, ...environment },
    setup?.entry,
  ))
}

export function placeDiagram(world: AssertWorld): void {
  mkdirSync(world.childCwd, { recursive: true })
  copyFileSync(FIXTURE_DIAGRAM, inWork(world, '/work/flow.drawio'))
}

Given('エージェントが pecot-visual の MCP サーバに接続している', function (this: AssertWorld) {
  useInProcess(this)
})

Given('draw.io の図が保存されている', function (this: AssertWorld) {
  placeDiagram(this)
  if (isSystem(this) || serverSetupOf(this) !== undefined) useBuiltServer(this)
  else useInProcess(this)
})

Then(/^`(\/work\/[^`]+)` が作成される$/, function (this: AssertWorld, file: string) {
  assert.ok(existsSync(inWork(this, file)), JSON.stringify(resultOf(this)))
})

Then(/^`(\/work\/[^`]+)` は作成されない$/, function (this: AssertWorld, file: string) {
  assert.equal(existsSync(inWork(this, file)), false)
})

Then('Slidev のプロジェクトが作成される', function (this: AssertWorld) {
  const project = inWork(this, '/work/talk')
  assert.deepEqual({ failed: resultOf(this)['isError'] === true, created: existsSync(project) }, { failed: false, created: true }, JSON.stringify(resultOf(this)))
})

Then('Slidev のプロジェクトは作成されない', function (this: AssertWorld) {
  const project = inWork(this, '/work/talk')
  assert.equal(existsSync(project), false)
})

Then('結果はエラーにならない', function (this: AssertWorld) {
  assert.notEqual(resultOf(this)['isError'], true, JSON.stringify(resultOf(this)['content']))
})
