/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import process from 'node:process'
import { createInterface } from 'node:readline'

import { Given, Then, When } from '@cucumber/cucumber'

import type { World } from '@cucumber/cucumber'

import { failureLog, assetPath, commandEnvironment, createRepository, createWorkspace, git, isRecord, pluginVersion, readJson, recordPassedAudit, REPO_ROOT, resultOf, runShell, stateOf } from './mcp-release-repository.ts'
import type { Plugin } from './mcp-release-repository.ts'
import { runReleaseAudit } from './mcp-audit.steps.ts'
import { literal } from './world.ts'
import type { CiWorld } from './world.ts'

const RESPONSE_TIMEOUT_MS = 120_000
const SKILLS_DIRECTORY = 'plugins/pecot-visual/skills/'
const PLUGIN = '(pecot-tools|pecot-workflow|pecot-visual)'

// 配列の要素ごとに、keys のキーをたどって、文字列を集める
function stringsOf(list: unknown, keys: readonly string[]): readonly string[] {
  if (!Array.isArray(list)) return []
  const names: string[] = []
  for (const entry of list) {
    let current: unknown = entry
    for (const key of keys) current = isRecord(current) ? new Map(Object.entries(current)).get(key) : undefined
    if (typeof current === 'string') names.push(current)
  }
  return names
}

interface Launch {
  readonly arguments?: readonly string[]
  readonly environment?: NodeJS.ProcessEnv
}

type Request = Readonly<{ method: string, params: Readonly<Record<string, unknown>> }>

// MCP サーバを起動し、initialize の後に requests を呼び出して、initialize の結果と、requests の順の結果を返す
async function callServer(command: string, cwd: string, requests: readonly Request[], launch: Launch = {}): Promise<readonly [initialized: unknown, ...results: unknown[]]> {
  const child = spawn(command, launch.arguments ?? [], { cwd, env: launch.environment ?? process.env, stdio: ['pipe', 'pipe', 'pipe'] })
  const errorChunks: string[] = []
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    errorChunks.push(chunk)
  })
  // 応答が無いときは、サーバを終了して、標準出力の読み取りを終える
  const timer = setTimeout(() => {
    child.kill('SIGKILL')
  }, RESPONSE_TIMEOUT_MS)
  const messages = [
    { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'ci-features', version: '0' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    ...requests.map((request, index) => ({ jsonrpc: '2.0', id: index + 1, ...request })),
  ]
  for (const message of messages) child.stdin.write(`${JSON.stringify(message)}\n`)
  const lines = createInterface({ input: child.stdout })
  const results = new Map<number, unknown>()
  try {
    for await (const line of lines) {
      if (line.trim() === '') continue
      const message: unknown = JSON.parse(line)
      if (!isRecord(message) || typeof message['id'] !== 'number') continue
      results.set(message['id'], message['result'])
      if (results.size === requests.length + 1) return [results.get(0), ...requests.map((_request, index) => results.get(index + 1))]
    }
    throw new Error(`MCP サーバの応答が無い: ${errorChunks.join('')}`)
  }
  finally {
    clearTimeout(timer)
    child.kill('SIGKILL')
  }
}

async function listTools(command: string, cwd: string): Promise<readonly string[]> {
  const [, result] = await callServer(command, cwd, [{ method: 'tools/list', params: {} }])
  return stringsOf(isRecord(result) ? result['tools'] : undefined, ['name'])
}

function tarballName(world: World, plugin: string): string {
  return `${plugin}-mcp-${pluginVersion(world, plugin)}.tgz`
}

// 一時ディレクトリのリポジトリで、リリースのタグを作成し、リリースの処理で npm パッケージを作成する
async function createPackage(world: CiWorld, plugin: Plugin): Promise<string> {
  // pecot-workflow は、2 つのパッケージを順に build する。その処理も実物の pnpm で確認する
  if (plugin === 'pecot-workflow') return buildAndCreatePackage(world, plugin)
  createRepository(world, [plugin])
  git(world, 'tag', `${plugin}-v${pluginVersion(world, plugin)}`, 'HEAD')
  await recordPassedAudit(world, plugin, git(world, 'rev-parse', 'HEAD^').trim())
  return publishPackage(world, plugin, '--skip-build')
}

// build の結果が存在しない状態から、npm パッケージを作成する
async function buildAndCreatePackage(world: CiWorld, plugin: Plugin): Promise<string> {
  createWorkspace(world, plugin)
  git(world, 'tag', `${plugin}-v${pluginVersion(world, plugin)}`, 'HEAD')
  await runReleaseAudit(world, plugin)
  return publishPackage(world, plugin)
}

async function publishPackage(world: World, plugin: Plugin, options = ''): Promise<string> {
  const published = await runShell(world, `bash plugins/${plugin}/cli/bin/publish-mcp-dist.sh ${options}`, stateOf(world).repository)
  assert.equal(published.status, 0, failureLog(published.output))
  world.attach(published.output, 'text/plain')
  const state = stateOf(world)
  state.installDirectory = path.join(state.root, 'install')
  mkdirSync(state.installDirectory)
  writeFileSync(path.join(state.installDirectory, 'package.json'), '{"private":true}\n')
  return assetPath(world, tarballName(world, plugin))
}

async function installPackage(world: World, tarball: string): Promise<void> {
  const installed = await runShell(world, `"$REAL_NPM" install "$PACKAGE" --no-audit --no-fund --fetch-timeout=30000 --fetch-retries=1 "--cache=$NPM_SHARED_CACHE" --prefer-offline`, stateOf(world).installDirectory, { PACKAGE: tarball })
  assert.equal(installed.status, 0, failureLog(installed.output))
  world.attach(installed.output, 'text/plain')
}

// npm パッケージが同梱する依存の、node_modules の中のパスとバージョン
function bundledVersions(directory: string): ReadonlyMap<string, string> {
  const versions = new Map<string, string>()
  const visit = (modules: string, prefix: string): void => {
    if (!existsSync(modules)) return
    const entries = readdirSync(modules, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const location = path.join(modules, entry.name)
      if (entry.name.startsWith('@')) {
        for (const scoped of readdirSync(location)) record(path.join(location, scoped), `${prefix}${entry.name}/${scoped}`)
      }
      else {
        record(location, `${prefix}${entry.name}`)
      }
    }
  }
  const record = (location: string, name: string): void => {
    const manifest = readJson(path.join(location, 'package.json'))
    versions.set(name, String(manifest['version']))
    visit(path.join(location, 'node_modules'), `${name}/node_modules/`)
  }
  visit(path.join(directory, 'node_modules'), '')
  return versions
}

// どのパッケージにも、今のバージョンより新しいバージョンだけを返すレジストリを起動する。返すバージョンの tarball は提供しない
async function startUpdatedRegistry(world: World): Promise<string> {
  const server = http.createServer((request, response) => {
    // 脆弱性の情報の問い合わせには、脆弱性が無いと応答する
    if (request.method !== 'GET') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end('{}')
      return
    }
    const name = decodeURIComponent((request.url ?? '/').slice(1))
    const version = '999.0.0'
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ 'name': name, 'dist-tags': { latest: version }, 'versions': { [version]: { name, version, dist: { tarball: `http://127.0.0.1:1/${name}.tgz` } } } }))
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  stateOf(world).cleanups.push(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve()
      })
    })
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('レジストリのポートを取得できない')
  return `http://127.0.0.1:${String(address.port)}`
}

Given(new RegExp(`^リリースの処理で作成した ${PLUGIN} の npm パッケージが、空のディレクトリに \`npm install\` でインストールされている$`), async function (this: CiWorld, plugin: Plugin) {
  const tarball = await createPackage(this, plugin)
  await installPackage(this, tarball)
})

Given(literal('pecot-tools に、MCP サーバの build の出力先 `cli/dist` が存在しない'), function (this: World) {
  createWorkspace(this, 'pecot-tools')
  const { repository } = stateOf(this)
  assert.equal(existsSync(path.join(repository, 'plugins/pecot-tools/cli/dist')), false)
})

Given('リリースの処理が、その状態から pecot-tools の npm パッケージを作成した', async function (this: CiWorld) {
  git(this, 'tag', `pecot-tools-v${pluginVersion(this, 'pecot-tools')}`, 'HEAD')
  await runReleaseAudit(this, 'pecot-tools')
  await publishPackage(this, 'pecot-tools')
})

Given(literal('その npm パッケージが、空のディレクトリに `npm install` でインストールされている'), async function (this: World) {
  const tarball = assetPath(this, tarballName(this, 'pecot-tools'))
  await installPackage(this, tarball)
})

Given('リリースの処理で作成した pecot-tools の npm パッケージがある', async function (this: CiWorld) {
  await createPackage(this, 'pecot-tools')
})

Given('npm パッケージの公開の後に、依存するパッケージのバージョンが npm で更新されている', async function (this: World) {
  stateOf(this).registry = await startUpdatedRegistry(this)
})

When('利用者が、空のディレクトリで、npm 12 の `npm install` で npm パッケージをインストールする', async function (this: World, commandLine: string) {
  const state = stateOf(this)
  assert.ok(state.registry !== undefined)
  const result = await runShell(this, commandLine, state.installDirectory, { PACKAGE: assetPath(this, tarballName(this, 'pecot-tools')), REGISTRY: state.registry })
  state.result = result
  this.attach(result.output, 'text/plain')
})

When(new RegExp(`^クライアントが \`node_modules/\\.bin/${PLUGIN}-mcp\` を起動し、\`tools/list\` を呼び出す$`), async function (this: World, _plugin: string, commandLine: string) {
  const state = stateOf(this)
  state.toolNames = await listTools(path.join(state.installDirectory, commandLine.trim()), state.installDirectory)
  this.attach(JSON.stringify(state.toolNames, undefined, 2), 'application/json')
})

const initializeResults = new WeakMap<World, unknown>()

When(literal('クライアントが `node_modules/.bin/pecot-tools-mcp` を起動し、`initialize` を呼び出す'), async function (this: World, commandLine: string) {
  const { installDirectory } = stateOf(this)
  const [initialized] = await callServer(path.join(installDirectory, commandLine.trim()), installDirectory, [])
  initializeResults.set(this, initialized)
  this.attach(JSON.stringify(initialized, undefined, 2), 'application/json')
})

Then(/^`serverInfo` の `name` が `(pecot-tools|pecot-visual)` の応答が返る$/, function (this: World, name: string) {
  const initialized = initializeResults.get(this)
  assert.ok(isRecord(initialized) && isRecord(initialized['serverInfo']), JSON.stringify(initialized))
  assert.equal(initialized['serverInfo']['name'], name)
})

const DEV_ENGINES = { packageManager: { name: 'pnpm' } }
const PUBLISHED_VISUAL = /^@pecot\/visual-mcp@.+$/

function userRepository(world: World): string {
  return path.join(stateOf(world).root, 'user-repository')
}

// npx のキャッシュは Scenario ごとに作成し、1 回目の実行を、npm パッケージのインストールから始める
function npxEnvironment(world: World): NodeJS.ProcessEnv {
  return { ...commandEnvironment(world), npm_config_cache: path.join(stateOf(world).root, 'npx-cache') }
}

// プラグインの .mcp.json に登録したコマンドを実行する。公開する前なので、npm パッケージの名前の代わりに、作成したファイルを指定する
async function startWithNpx(world: World): Promise<void> {
  const { root } = stateOf(world)
  const data = path.join(root, 'plugin-data')
  mkdirSync(data, { recursive: true })
  const servers = readJson(path.join(REPO_ROOT, 'plugins/pecot-visual/.mcp.json'))['mcpServers']
  assert.ok(isRecord(servers) && isRecord(servers['pecot-visual']))
  const { command, args: registered } = servers['pecot-visual']
  assert.ok(typeof command === 'string' && Array.isArray(registered))
  const tarball = `file:${assetPath(world, tarballName(world, 'pecot-visual'))}`
  const launched = registered.map(argument => PUBLISHED_VISUAL.test(String(argument)) ? tarball : String(argument).replaceAll('${CLAUDE_PLUGIN_DATA}', () => data))
  assert.ok(launched.includes(tarball), launched.join(' '))
  const [initialized] = await callServer(command, userRepository(world), [], { arguments: launched, environment: npxEnvironment(world) })
  initializeResults.set(world, initialized)
  world.attach(JSON.stringify(initialized, undefined, 2), 'application/json')
}

Given('リリースの処理が pecot-visual の npm パッケージを作成した', async function (this: CiWorld) {
  await createPackage(this, 'pecot-visual')
})

// --prefix を指定しない npx が失敗することを確認し、devEngines が npx に影響するリポジトリであることを保証する
Given(literal('利用者のリポジトリの `package.json` の `devEngines` に、`pnpm` が指定されている'), async function (this: World) {
  const directory = userRepository(this)
  mkdirSync(directory)
  writeFileSync(path.join(directory, 'package.json'), `${JSON.stringify({ name: 'user-repository', private: true, devEngines: DEV_ENGINES })}\n`)
  const refused = await runShell(this, 'npx --yes node --version', directory, { npm_config_cache: path.join(stateOf(this).root, 'refused-cache') })
  assert.notEqual(refused.status, 0, refused.output)
  assert.match(refused.output, /EBADDEVENGINES/)
})

Given('Claude Code がそのリポジトリで同じコマンドを 1 回実行した', async function (this: World) {
  await startWithNpx(this)
  initializeResults.delete(this)
})

When(literal('Claude Code がそのリポジトリで `npx --prefix=${CLAUDE_PLUGIN_DATA} -y @pecot/visual-mcp@<バージョン>` を実行して接続する'), async function (this: World, commandLine: string) {
  assert.equal(commandLine.trim(), 'npx --prefix=${CLAUDE_PLUGIN_DATA} -y @pecot/visual-mcp@<バージョン>')
  await startWithNpx(this)
})

Then(new RegExp(`^${PLUGIN} のインタフェース定義書と同じ名前のツールが返る$`), function (this: World, plugin: string) {
  const definition = readJson(path.join(REPO_ROOT, 'plugins', plugin, 'interface/generated.json'))
  const expected = stringsOf(definition['entries'], ['surfaces', 'mcp', 'tool'])
  assert.ok(expected.length > 0)
  assert.deepEqual(new Set(stateOf(this).toolNames), new Set(expected))
  assert.equal(stateOf(this).toolNames.length, expected.length)
})

// npm パッケージを作成した commit のスキルのファイルの、URI と内容
function committedSkills(world: World): ReadonlyMap<string, unknown> {
  const commit = `pecot-visual-v${pluginVersion(world, 'pecot-visual')}`
  const files = git(world, 'ls-tree', '-r', '-z', '--name-only', commit, '--', SKILLS_DIRECTORY).split('\0').filter(file => file !== '')
  return new Map(files.map(file => [`skill://${file.slice(SKILLS_DIRECTORY.length)}`, git(world, 'show', `${commit}:${file}`)]))
}

const readSkills = new WeakMap<World, ReadonlyMap<string, unknown>>()

When(/^クライアントが `node_modules\/\.bin\/pecot-visual-mcp` を起動し、スキルのすべてのファイルを `resources\/read` で読む$/, async function (this: World, commandLine: string) {
  const { installDirectory } = stateOf(this)
  const uris = committedSkills(this).keys().toArray()
  const [, ...results] = await callServer(path.join(installDirectory, commandLine.trim()), installDirectory, uris.map(uri => ({ method: 'resources/read', params: { uri } })))
  readSkills.set(this, new Map(results.map((result, index) => [uris.at(index) ?? '', stringsOf(isRecord(result) ? result['contents'] : undefined, ['text'])[0]])))
})

Then(/^どのファイルの内容も、npm パッケージを作成した commit の `plugins\/pecot-visual\/skills\/` のファイルと一致する$/, function (this: World) {
  const committed = committedSkills(this)
  assert.ok(committed.size > 0)
  assert.deepEqual(readSkills.get(this), committed)
})

const readTemplates = new WeakMap<World, string | undefined>()

When(/^クライアントが `node_modules\/\.bin\/pecot-workflow-mcp` を起動し、`(pecot-template:[^`]+)` を `resources\/read` で読む$/, async function (this: World, uri: string, commandLine: string) {
  const { installDirectory } = stateOf(this)
  const [, result] = await callServer(path.join(installDirectory, commandLine.trim()), installDirectory, [{ method: 'resources/read', params: { uri } }])
  readTemplates.set(this, stringsOf(isRecord(result) ? result['contents'] : undefined, ['text'])[0])
})

Then(/^npm パッケージを作成した commit の `(plugins\/pecot-workflow\/[^`]+)` と同じ内容が返る$/, function (this: World, file: string) {
  const committed = git(this, 'show', `pecot-workflow-v${pluginVersion(this, 'pecot-workflow')}:${file}`)
  assert.ok(committed.length > 0)
  assert.equal(readTemplates.get(this), committed)
})

Then('インストールされた依存のバージョンが、公開の時点で解決したバージョンと同じになる', function (this: World) {
  assert.equal(resultOf(this).status, 0, resultOf(this).output)
  const state = stateOf(this)
  const installed = path.join(state.installDirectory, 'node_modules/@pecot/tools-mcp')
  const extracted = path.join(state.root, 'extracted')
  mkdirSync(extracted)
  const tarball = assetPath(this, tarballName(this, 'pecot-tools'))
  execFileSync('tar', ['-xzf', tarball, '-C', extracted])
  const published = bundledVersions(path.join(extracted, 'package'))
  assert.ok(published.size > 0)
  assert.deepEqual(bundledVersions(installed), published)
})
