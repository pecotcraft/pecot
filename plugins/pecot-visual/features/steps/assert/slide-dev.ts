/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { setImmediate as nextTurn, setTimeout as delay } from 'node:timers/promises'

import { Before, Given, Then, When } from '@cucumber/cucumber'
import { Client } from '@modelcontextprotocol/client'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { ensureProjectThemeLinked, linkedThemeDefaultDependencies } from '../../../cli/src/commands/slidev-project/linked-theme.js'
import { pluginDependencyRoot } from '../../../cli/src/infra/_shared/dependency-root.js'
import { createDevServerRegistry, devServerDefaultDependencies } from '../../../cli/src/mcp/dev-server-registry.js'
import type { DevServerChild } from '../../../cli/src/mcp/dev-server-registry.js'
import { slideDevTool } from '../../../cli/src/mcp/tools/slide-dev.js'
import type { EnsureThemeLinked } from '../../../cli/src/mcp/tools/slide-dev.js'
import { drainStderr, makeTransport } from '../../../cli/tests/_helpers/mcp-stdio.js'
import { copyFixtureTheme } from '../../../cli/tests/_helpers/theme-fixtures.js'
import { listedToolsOf, startRawServer } from './external-interface.js'
import type { RawServer } from './external-interface.js'
import { connectInProcess, inWork, localizeInput } from './in-process-server.js'
import { recordProjectFiles } from './project-files.js'
import { callTool, invokeTool, isRecord, resultOf, structuredOf, useCaller } from './tool-call.js'
import { CALL_TIMEOUT_MS, createProjectDirectory, pluginEnvironment } from './visual.js'

const THEME_PACKAGE = 'slidev-theme-pecotv-test-declared'
const RELEASE_TIMEOUT_MS = 15_000
const POLL_MS = 50
const FIFTEEN_SECONDS_MS = 15_000
const PLUGIN_ERROR = 'vite-plugins.ts の設定の誤り'
const DEFAULT_PORT_LIMIT = 3034
const PREVIEW_PORT = 4000

// ---- ポート ----

const ports = new WeakMap<AssertWorld, Map<number, number>>()

async function listen(): Promise<{ readonly port: number, readonly close: () => Promise<void> }> {
  const server = createServer()
  server.listen(0, '0.0.0.0')
  await once(server, 'listening')
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('ポートの番号を特定できませんでした')
  return {
    port: address.port,
    close: async () => {
      server.close()
      await once(server, 'close')
    },
  }
}

function portsOf(world: AssertWorld): Map<number, number> {
  const mapped = ports.get(world) ?? new Map<number, number>()
  ports.set(world, mapped)
  return mapped
}

// 並列で実行するテストと競合しないよう、.feature のポートを OS が割り当てたポートに置き換える
export async function localPort(world: AssertWorld, featurePort: number): Promise<number> {
  const mapped = portsOf(world).get(featurePort)
  if (mapped !== undefined) return mapped
  const { port, close } = await listen()
  await close()
  portsOf(world).set(featurePort, port)
  return port
}

export function expectedPort(world: AssertWorld, featurePort: string): number {
  const port = Number(featurePort)
  return portsOf(world).get(port) ?? port
}

function expectedUrl(world: AssertWorld, featurePort: string): string {
  return `http://localhost:${String(expectedPort(world, featurePort))}`
}

async function occupyPort(world: AssertWorld, featurePort: number): Promise<void> {
  const { port, close } = await listen()
  world.afterScenario.push(close)
  portsOf(world).set(featurePort, port)
}

async function isListening(port: number): Promise<boolean> {
  const socket = connect({ port, host: '127.0.0.1' })
  try {
    await once(socket, 'connect')
    return true
  }
  catch {
    return false
  }
  finally {
    socket.destroy()
  }
}

async function isReleased(port: number): Promise<boolean> {
  const deadline = performance.now() + RELEASE_TIMEOUT_MS
  while (await isListening(port)) {
    if (performance.now() > deadline) return false
    await delay(POLL_MS)
  }
  return true
}

// ---- slide_dev の呼び出し ----

interface FakePreview {
  readonly port: number
  running: boolean
}

interface FakeSlidev {
  readonly previews: FakePreview[]
  readonly busyDefaultPorts: Set<number>
  responds: boolean
  waitedMs: number
}

const systemScenarios = new WeakSet<AssertWorld>()
const fakes = new WeakMap<AssertWorld, FakeSlidev>()

Before({ tags: '@system or @system-integration', name: 'build した MCP サーバを使用する Scenario を記録する' }, function (this: AssertWorld) {
  systemScenarios.add(this)
})

function fakeOf(world: AssertWorld): FakeSlidev {
  const fake = fakes.get(world) ?? { previews: [], busyDefaultPorts: new Set<number>(), responds: true, waitedMs: 0 }
  fakes.set(world, fake)
  return fake
}

function fakeChild(fake: FakeSlidev, port: number): DevServerChild {
  // eslint-disable-next-line unicorn/prefer-event-target -- ChildProcess と同じ on を使う
  const emitter = new EventEmitter()
  const preview: FakePreview = { port, running: true }
  fake.previews.push(preview)
  return {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: () => {
      preview.running = false
      setImmediate(() => emitter.emit('exit'))
      return true
    },
    on: emitter.on.bind(emitter),
  }
}

// テーマのリンクは実際に作成し、取得したテーマの保存先だけを実行のディレクトリにする
function linkThemeFor(world: AssertWorld): EnsureThemeLinked {
  return async (directory, context) => await ensureProjectThemeLinked(
    directory,
    { ...linkedThemeDefaultDependencies(pluginDependencyRoot(), context), storeRoot: () => path.join(world.runDirectory, 'plugin-data', 'themes') },
  )
}

async function connectWithFakeSlidev(world: AssertWorld): Promise<Client> {
  const fake = fakeOf(world)
  const real = devServerDefaultDependencies()
  const registry = createDevServerRegistry({
    ...real,
    spawn: ({ port }) => fakeChild(fake, port),
    // 既定のポートは、実行する環境で使用中のことがある
    isPortFree: async port => port <= DEFAULT_PORT_LIMIT ? !fake.busyDefaultPorts.has(port) : await real.isPortFree(port),
    probe: () => Promise.resolve(fake.responds),
    delay: async (ms) => {
      fake.waitedMs += ms
      await nextTurn()
    },
  })
  const linkTheme = linkThemeFor(world)
  return await connectInProcess(world, [slideDevTool(() => registry, undefined, () => linkTheme)])
}

async function connectBuiltServer(world: AssertWorld): Promise<Client> {
  const transport = makeTransport(pluginEnvironment(world), { cwd: world.childCwd })
  const stderr = drainStderr(transport.stderr)
  const client = new Client({ name: 'pecot-scenario', version: '0.0.0' })
  await client.connect(transport)
  world.afterScenario.push(async () => {
    await client.close()
    world.attach(stderr(), { mediaType: 'text/plain', fileName: 'サーバの stderr' })
  })
  return client
}

async function useSlideDev(world: AssertWorld): Promise<Client> {
  mkdirSync(world.childCwd, { recursive: true })
  const client = systemScenarios.has(world) ? await connectBuiltServer(world) : await connectWithFakeSlidev(world)
  useCaller(world, async (name, input) => {
    const port = input['port']
    const localized = { ...localizeInput(world, input), ...typeof port === 'number' && { port: await localPort(world, port) } }
    return await client.callTool({ name, arguments: localized }, { timeout: CALL_TIMEOUT_MS })
  })
  return client
}

async function placeProject(world: AssertWorld): Promise<Client> {
  await createProjectDirectory(world)
  return await useSlideDev(world)
}

async function launchPreview(world: AssertWorld, featurePort: number): Promise<void> {
  recordProjectFiles(world)
  const started = await callTool(world, 'slide_dev', { dir: '/work/talk', port: featurePort })
  if (started['isError'] === true) throw new Error(`プレビューを起動できませんでした: ${JSON.stringify(started)}`)
}

export async function startPreview(world: AssertWorld, featurePort: number): Promise<void> {
  await placeProject(world)
  await launchPreview(world, featurePort)
}

// Slidev は、起動の後に変更した描き込みの設定を読み込まない
export async function restartPreview(world: AssertWorld, featurePort: number): Promise<void> {
  await callTool(world, 'slide_dev', { dir: '/work/talk', stop: true })
  if (!await isReleased(await localPort(world, featurePort))) throw new Error('起動中のプレビューを停止できませんでした')
  await launchPreview(world, featurePort)
}

function specifyTheme(world: AssertWorld, spec: string): void {
  const file = inWork(world, '/work/talk/package.json')
  const manifest: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!isRecord(manifest) || !isRecord(manifest['dependencies'])) throw new Error(`${file} に dependencies がありません`)
  writeFileSync(file, JSON.stringify({ ...manifest, dependencies: { ...manifest['dependencies'], [THEME_PACKAGE]: spec } }, undefined, 2))
}

// ---- 起動とポート ----

Given(/^テーマを参照している Slidev のプロジェクト `\/work\/talk` があり、プレビューは起動していない$/, async function (this: AssertWorld) {
  await placeProject(this)
})

Given(/^Slidev のプロジェクト `\/work\/talk` のプレビューは起動していない$/, async function (this: AssertWorld) {
  await placeProject(this)
})

Given(/^Slidev のプロジェクト `\/work\/talk` があり、ポート (\d+) はほかのプロセスが使用している$/, async function (this: AssertWorld, port: string) {
  if (Number(port) <= DEFAULT_PORT_LIMIT) fakeOf(this).busyDefaultPorts.add(Number(port))
  else await occupyPort(this, Number(port))
  await placeProject(this)
})

Given('Slidev のプロジェクトのプレビューが起動している', async function (this: AssertWorld) {
  await startPreview(this, PREVIEW_PORT)
})

Given(/^Slidev のプロジェクト `\/work\/talk` のプレビューがポート (\d+) で起動している$/, async function (this: AssertWorld, port: string) {
  await startPreview(this, Number(port))
})

Given(/^Slidev のプロジェクト `\/work\/talk` のプレビューがポート (\d+) で起動し、ポート (\d+) はほかのプロセスが使用している$/, async function (this: AssertWorld, port: string, busyPort: string) {
  await occupyPort(this, Number(busyPort))
  await startPreview(this, Number(port))
})

Given(/^プレビューの起動の後に、`\/work\/talk\/package\.json` でテーマの指定を変更している$/, function (this: AssertWorld) {
  specifyTheme(this, copyFixtureTheme('with-declaration', path.join(this.childCwd, 'new-theme')).spec)
})

Then(/^結果の `event` が `([^`]+)`、`url` が `http:\/\/localhost:(\d+)` になる$/, function (this: AssertWorld, event: string, port: string) {
  const structured = structuredOf(this)
  assert.deepEqual({ event: structured['event'], url: structured['url'] }, { event, url: expectedUrl(this, port) })
})

Then('`url` に接続すると、Slidev のページが返る', async function (this: AssertWorld) {
  const response = await fetch(String(structuredOf(this)['url']))
  const html = await response.text()
  this.attach(html, { mediaType: 'text/html', fileName: 'プレビューのページ' })
  assert.deepEqual({ status: response.status, slidev: html.includes('slidev:version') }, { status: 200, slidev: true })
})

Then(/^結果の `port` が `(\d+)`、`url` が `http:\/\/localhost:(\d+)` になる$/, function (this: AssertWorld, port: string, urlPort: string) {
  const structured = structuredOf(this)
  assert.deepEqual({ port: structured['port'], url: structured['url'] }, { port: expectedPort(this, port), url: expectedUrl(this, urlPort) })
})

Then('結果の `detail` に、どのポートを使用するかを利用者に質問することが記載され、プレビューは起動しない', function (this: AssertWorld) {
  const detail = String(structuredOf(this)['detail'])
  assert.deepEqual({ asks: detail.includes('ask which port to use'), previews: fakeOf(this).previews }, { asks: true, previews: [] }, detail)
})

Then(/^結果の `reused` が `true`、`url` が `http:\/\/localhost:(\d+)` になる$/, function (this: AssertWorld, port: string) {
  const structured = structuredOf(this)
  assert.deepEqual({ reused: structured['reused'], url: structured['url'] }, { reused: true, url: expectedUrl(this, port) })
})

Then(/^結果の `url` が `http:\/\/localhost:(\d+)` になり、ポート (\d+) のプレビューは停止する$/, async function (this: AssertWorld, port: string, stoppedPort: string) {
  assert.deepEqual(
    { url: structuredOf(this)['url'], released: await isReleased(expectedPort(this, stoppedPort)) },
    { url: expectedUrl(this, port), released: true },
  )
})

Then(/^`http:\/\/localhost:(\d+)` のプレビューは停止しない$/, function (this: AssertWorld, port: string) {
  assert.deepEqual(fakeOf(this).previews, [{ port: expectedPort(this, port), running: true }])
})

Given('Slidev のプロジェクトが、テーマを npm のバージョンで指定している', async function (this: AssertWorld) {
  await placeProject(this)
  specifyTheme(this, '^1.0.0')
  // slide_create を使用しないプロジェクトには、pecot-visual が作成する vite.config.ts が無い
  rmSync(inWork(this, '/work/talk/vite.config.ts'))
})

When('エージェントが、スライドのプレビューを起動する', async function (this: AssertWorld) {
  await invokeTool(this, 'slide_dev', { dir: '/work/talk', port: PREVIEW_PORT })
})

// ---- 停止 ----

const rawServers = new WeakMap<AssertWorld, RawServer>()

function rawServerOf(world: AssertWorld): RawServer {
  const server = rawServers.get(world)
  if (server === undefined) throw new Error('先に Given でプレビューを起動してください')
  return server
}

// SDK のクライアントは、接続を閉じるときに SIGTERM も送るので、標準入力だけを閉じられない
Given(/^エージェントが `slide_dev` を呼び出し、ポート (\d+) でプレビューを起動している$/, async function (this: AssertWorld, featurePort: string) {
  const directory = await createProjectDirectory(this)
  const port = await localPort(this, Number(featurePort))
  const server = await startRawServer(this, pluginEnvironment(this))
  rawServers.set(this, server)
  server.send({ id: 2, method: 'tools/call', params: { name: 'slide_dev', arguments: { dir: directory, port } } })
  const deadline = performance.now() + CALL_TIMEOUT_MS
  while (!server.stdout().includes('"id":2')) {
    if (performance.now() > deadline) throw new Error(`slide_dev の応答がありません: ${server.stderr()}`)
    await delay(POLL_MS)
  }
  if (!await isListening(port)) throw new Error(`プレビューを起動できませんでした: ${server.stdout()}`)
})

async function hasExited(server: RawServer): Promise<boolean> {
  await server.exited
  return true
}

When('クライアントが MCP サーバの標準入力を閉じる', function (this: AssertWorld, _block: string) {
  rawServerOf(this).child.stdin.end()
})

When('クライアントが MCP サーバのプロセスに `SIGTERM` を送信する', function (this: AssertWorld, _block: string) {
  rawServerOf(this).child.kill('SIGTERM')
})

Then(/^結果の `stopped` が `true` になり、ポート (\d+) に接続できなくなる$/, async function (this: AssertWorld, port: string) {
  assert.deepEqual({ stopped: structuredOf(this)['stopped'], released: await isReleased(expectedPort(this, port)) }, { stopped: true, released: true })
})

Then('結果に `isError` が無く、`stopped` が `false` になる', function (this: AssertWorld) {
  assert.deepEqual({ failed: 'isError' in resultOf(this), stopped: structuredOf(this)['stopped'] }, { failed: false, stopped: false })
})

Then(/^ポート (\d+) に接続できなくなる$/, async function (this: AssertWorld, port: string) {
  assert.equal(await isReleased(expectedPort(this, port)), true)
})

Then(/^ポート (\d+) に接続できなくなり、MCP サーバのプロセスも終了する$/, async function (this: AssertWorld, port: string) {
  const isServerExited = await Promise.race([
    hasExited(rawServerOf(this)),
    delay(RELEASE_TIMEOUT_MS, false, { ref: false }),
  ])
  assert.deepEqual({ released: await isReleased(expectedPort(this, port)), exited: isServerExited }, { released: true, exited: true })
})

// ---- 起動の失敗 ----

Given(/^Slidev のプロジェクト `\/work\/talk` の `setup\/vite-plugins\.ts` は、実行すると例外を送出する$/, async function (this: AssertWorld) {
  await placeProject(this)
  mkdirSync(inWork(this, '/work/talk/setup'), { recursive: true })
  writeFileSync(inWork(this, '/work/talk/setup/vite-plugins.ts'), `export default () => {\n  throw new Error('${PLUGIN_ERROR}')\n}\n`)
})

Given(/^Slidev のプロジェクト `\/work\/talk` のプレビューは、起動してから 15 秒を経過しても応答しない$/, async function (this: AssertWorld) {
  fakeOf(this).responds = false
  await placeProject(this)
})

Then('結果の `detail` に、Slidev のプロジェクトのルートを指定することが記載される', function (this: AssertWorld) {
  assert.match(String(structuredOf(this)['detail']), /specify the root of a Slidev project/)
})

Then('結果の `detail` に、`slide_sync` の呼び出しが案内される', function (this: AssertWorld) {
  assert.match(String(structuredOf(this)['detail']), /slide_sync/)
})

Then('結果の `log` に例外の内容が記載され、`detail` に、`log` の原因を修正してから `slide_dev` を呼び出すことが記載される', function (this: AssertWorld) {
  const structured = structuredOf(this)
  assert.deepEqual(
    { logged: JSON.stringify(structured['log']).includes(PLUGIN_ERROR), explained: String(structured['detail']).includes('fix the cause shown in log, then call `slide_dev` again') },
    { logged: true, explained: true },
    JSON.stringify(structured),
  )
})

Then('起動の途中のプレビューは停止する', function (this: AssertWorld) {
  const { previews, waitedMs } = fakeOf(this)
  assert.deepEqual({ waitedMs, running: previews.map(preview => preview.running) }, { waitedMs: FIFTEEN_SECONDS_MS, running: [false] })
})

Then(/^結果の `detail` に、`setup\/` の設定を確認してから `slide_dev` を呼び出すことが記載される$/, function (this: AssertWorld) {
  assert.match(String(structuredOf(this)['detail']), /check the settings in setup\/ .*then call `slide_dev` again/)
})

// ---- ツールの説明 ----

function descriptionOf(world: AssertWorld): string {
  return String(listedToolsOf(world).find(tool => tool['name'] === 'slide_dev')?.['description'])
}

Then(/^`slide_dev` の説明に、起動した PC にネットワークで接続できるすべての端末から、`http:\/\/<IP アドレス>:<port>` で開けることの記載がある$/, function (this: AssertWorld) {
  assert.match(descriptionOf(this), /every device that can reach this machine over the network .*http:\/\/<IPv4 address>:<port>/)
})

Then('`slide_dev` の説明に、発表者用の画面をパスワード無しで開けることの記載がある', function (this: AssertWorld) {
  assert.match(descriptionOf(this), /presenter view .*without a password/)
})

Then('`slide_dev` の説明に、ファイルを変更できるのは `localhost` で開いたときだけであることの記載がある', function (this: AssertWorld) {
  assert.match(descriptionOf(this), /files can be changed only from a preview opened at localhost/i)
})
