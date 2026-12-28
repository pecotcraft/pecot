/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリと、プラグインの .mcp.json */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'
import { Client } from '@modelcontextprotocol/client'
import { SKILLS_EXTENSION_ID, SkillsClient, type Skill } from '@modelcontextprotocol/client/ext/skills'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { CLI_ROOT, drainStderr, makeTransport, serverEnvironment } from '../../../cli/tests/_helpers/mcp-stdio.js'
import { sourceSkills } from '../../../cli/tests/_helpers/skill-files.js'
import { listedToolsOf, recordTools, useToolLister } from './external-interface.js'
import { connectDefaultInProcess } from './in-process-server.js'
import { launchOf, recordLaunch } from './node-runtime.js'
import { isRecord, parseInput, resultOf, structuredOf, useCaller } from './tool-call.js'

const PLUGIN_ROOT = path.resolve(CLI_ROOT, '..')
const EXIT_TIMEOUT_MS = 10_000

function present<T>(value: T | undefined, missing: string): T {
  if (value === undefined) throw new Error(missing)
  return value
}

const requestedUris = new WeakMap<AssertWorld, string>()

// ---- MCP サーバだけを追加したクライアント ----

function useDefaultServer(world: AssertWorld): void {
  useCaller(world, async (name, input) => {
    requestedUris.set(world, String(input['uri']))
    const client = await connectDefaultInProcess(world)
    return await client.callTool({ name, arguments: { ...input } })
  })
  useToolLister(world, async () => {
    const client = await connectDefaultInProcess(world)
    const { tools } = await client.listTools()
    return tools
  })
}

Given('利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している', function (this: AssertWorld) {
  useDefaultServer(this)
})

Given('Skills Extension に対応したクライアントが、pecot-visual の MCP サーバだけを使用している', function (this: AssertWorld) {
  useDefaultServer(this)
})

// ---- skill_read の結果 ----

Then(/^結果の `structuredContent` の `contents` が、同じ URI の `resources\/read` の `contents` と一致する$/, async function (this: AssertWorld) {
  const client = await connectDefaultInProcess(this)
  const { contents } = await client.readResource({ uri: present(requestedUris.get(this), '先に When で skill_read を呼び出してください') })
  assert.deepEqual(structuredOf(this)['contents'], contents)
})

Then(/^結果の `content` に、`uri` が `([^`]+)` の `resource_link` がある$/, function (this: AssertWorld, uri: string) {
  const { content } = resultOf(this)
  const blocks: readonly unknown[] = Array.isArray(content) ? content : []
  const links = blocks.filter(block => isRecord(block)).filter(block => block['type'] === 'resource_link').map(link => link['uri'])
  assert.ok(links.includes(uri), JSON.stringify(links))
})

Then('`skill_read` の説明に、すべてのスキルの `SKILL.md` の URI と、`SKILL.md` の `description` の文がある', function (this: AssertWorld) {
  const description = String(listedToolsOf(this).find(tool => tool['name'] === 'skill_read')?.['description'])
  const missing = sourceSkills().flatMap(skill => [skill.uri, skill.description.trim()]).filter(text => !description.includes(text))
  assert.deepEqual(missing, [], description)
})

Then(/^結果の `detail` に、すべてのスキルの `SKILL\.md` の URI と、`([^`]+)` がある$/, function (this: AssertWorld, uri: string) {
  const detail = String(structuredOf(this)['detail'])
  assert.deepEqual([...sourceSkills().map(skill => skill.uri), uri].filter(expected => !detail.includes(expected)), [], detail)
})

Then('結果に `package.json` の内容は無い', function (this: AssertWorld) {
  assert.equal(JSON.stringify(resultOf(this)).includes('@pecot/pecot-visual-plugin'), false)
})

// ---- Resources と Skills Extension ----

const listedResources = new WeakMap<AssertWorld, readonly Readonly<Record<string, unknown>>[]>()
const listedSkills = new WeakMap<AssertWorld, readonly Skill[]>()
const readTexts = new WeakMap<AssertWorld, ReadonlyMap<string, unknown>>()

When(/^クライアントが `resources\/list` を呼び出す$/, async function (this: AssertWorld, block: string) {
  assert.equal(parseInput(block)['method'], 'resources/list')
  const client = await connectDefaultInProcess(this)
  const { resources } = await client.listResources()
  listedResources.set(this, resources)
  this.attach(JSON.stringify(resources, undefined, 2), { mediaType: 'application/json', fileName: 'resources/list の結果' })
})

Then('結果の `resources` に、すべてのスキルの `SKILL.md` の `uri`・`name`・`description`・`mimeType` がある', function (this: AssertWorld) {
  const resources = present(listedResources.get(this), '先に When で resources/list を呼び出してください')
  assert.deepEqual(
    resources.map(({ uri, name, description, mimeType }) => ({ uri, name, description, mimeType })),
    sourceSkills().map(({ uri, name, description }) => ({ uri, name, description, mimeType: 'text/markdown' })),
  )
})

async function listSkills(world: AssertWorld): Promise<readonly Skill[]> {
  const { skills } = await new SkillsClient(await connectDefaultInProcess(world)).list()
  return skills
}

When(/^クライアントが `skills\/list` を呼び出す$/, async function (this: AssertWorld, block: string) {
  assert.equal(parseInput(block)['method'], 'skills/list')
  const skills = await listSkills(this)
  listedSkills.set(this, skills)
  this.attach(JSON.stringify(skills, undefined, 2), { mediaType: 'application/json', fileName: 'skills/list の結果' })
})

function skillsOf(world: AssertWorld): readonly Skill[] {
  return present(listedSkills.get(world), '先に When で skills/list を呼び出してください')
}

Then('結果の `skills` に、すべてのスキルの `uri` と、`frontmatter` の `name`・`description` がある', function (this: AssertWorld) {
  assert.deepEqual(
    skillsOf(this).map(({ uri, frontmatter: { name, description } }) => ({ uri, name, description })),
    sourceSkills().map(({ uri, name, description }) => ({ uri, name, description })),
  )
})

function resourceUris(skill: Skill): readonly string[] {
  return Array.isArray(skill.resources) ? skill.resources.map(({ uri }) => uri) : []
}

Then('スキルごとの `resources` に、そのスキルのすべてのファイルの `uri` がある', function (this: AssertWorld) {
  assert.deepEqual(
    skillsOf(this).map(skill => new Set(resourceUris(skill))),
    sourceSkills().map(skill => new Set(skill.files.keys())),
  )
})

When(/^クライアントが、Skills Extension の一覧にあるすべての URI を `resources\/read` で読み出す$/, async function (this: AssertWorld, block: string) {
  assert.equal(parseInput(block)['method'], 'resources/read')
  const client = await connectDefaultInProcess(this)
  const skills = await listSkills(this)
  const texts = new Map<string, unknown>()
  const uris = skills.flatMap(skill => resourceUris(skill))
  for (const uri of uris) {
    const { contents } = await client.readResource({ uri })
    texts.set(uri, contents.map(content => ('text' in content ? content.text : undefined)).at(0))
  }
  readTexts.set(this, texts)
})

Then(/^どの URI の `text` も、`plugins\/pecot-visual\/skills\/` の同じパスのファイルと一致する$/, function (this: AssertWorld) {
  assert.deepEqual(readTexts.get(this), new Map(sourceSkills().flatMap(skill => [...skill.files])))
})

// ---- プラグインを導入した Claude Code ----

const pluginServers = new WeakMap<AssertWorld, Readonly<Record<string, unknown>>>()
const capabilities = new WeakMap<AssertWorld, Readonly<Record<string, unknown>>>()

function pluginEnvironmentOf(world: AssertWorld): Record<string, string> {
  const environment = present(pluginServers.get(world), '先に Given でプラグインを導入してください')['env']
  return isRecord(environment) ? Object.fromEntries(Object.entries(environment).map(([name, value]) => [name, String(value)])) : {}
}

Given('利用者が、Claude Code に pecot-visual のプラグインを導入している', function (this: AssertWorld) {
  const { mcpServers } = parseInput(readFileSync(path.join(PLUGIN_ROOT, '.mcp.json'), 'utf8'))
  const server = isRecord(mcpServers) ? mcpServers['pecot-visual'] : undefined
  if (!isRecord(server)) throw new TypeError('.mcp.json に pecot-visual がありません')
  pluginServers.set(this, server)
})

Given(/^プラグインの `\.mcp\.json` が、環境変数 `([^`]+)` に `([^`]+)` を指定している$/, function (this: AssertWorld, name: string, value: string) {
  const environment = Object.entries(pluginEnvironmentOf(this))
  assert.equal(new Map(environment).get(name), value)
})

// .mcp.json の command は公開済みの npm パッケージを起動するので、build したサーバに置き換え、env だけを渡す
When('Claude Code が、プラグインの `.mcp.json` の設定で pecot-visual の MCP サーバを起動し、接続する', async function (this: AssertWorld, _block: string) {
  const transport = makeTransport(pluginEnvironmentOf(this))
  const stderr = drainStderr(transport.stderr)
  const client = new Client({ name: 'claude-code', version: '0.0.0' })
  try {
    await client.connect(transport)
    capabilities.set(this, { ...client.getServerCapabilities() })
    const { tools } = await client.listTools()
    recordTools(this, tools)
  }
  finally {
    await client.close()
    this.attach(stderr(), { mediaType: 'text/plain', fileName: 'サーバの stderr' })
  }
})

Then('サーバの capability に、`resources` と Skills Extension が無い', function (this: AssertWorld) {
  const declared = present(capabilities.get(this), 'When で MCP サーバに接続してください')
  const { extensions } = declared
  assert.deepEqual(
    { tools: 'tools' in declared, resources: 'resources' in declared, skills: isRecord(extensions) && Object.hasOwn(extensions, SKILLS_EXTENSION_ID) },
    { tools: true, resources: false, skills: false },
  )
})

// ---- スキルのファイルが無いサーバ ----

const installedServers = new WeakMap<AssertWorld, string>()

Given(/^インストールされた pecot-visual の MCP サーバに、`skills\/` のディレクトリが無い$/, function (this: AssertWorld) {
  const root = path.join(this.runDirectory, 'installed')
  mkdirSync(path.join(root, 'cli'), { recursive: true })
  cpSync(path.join(CLI_ROOT, 'dist'), path.join(root, 'cli', 'dist'), { recursive: true })
  symlinkSync(path.join(CLI_ROOT, 'node_modules'), path.join(root, 'cli', 'node_modules'))
  symlinkSync(path.resolve(PLUGIN_ROOT, '../../node_modules'), path.join(root, 'node_modules'))
  assert.equal(existsSync(path.join(root, 'skills')), false)
  installedServers.set(this, path.join(root, 'cli', 'dist', 'main.js'))
})

When('クライアントが MCP サーバを起動する', async function (this: AssertWorld, _block: string) {
  const entry = present(installedServers.get(this), '先に Given で MCP サーバを用意してください')
  const child = spawn(process.execPath, [entry], { env: serverEnvironment(), cwd: this.runDirectory, stdio: 'pipe' })
  const stderr = drainStderr(child.stderr)
  const timer = setTimeout(() => {
    child.kill('SIGKILL')
  }, EXIT_TIMEOUT_MS)
  const code = await new Promise<number | null>((resolve) => {
    child.once('close', resolve)
  })
  clearTimeout(timer)
  recordLaunch(this, { version: process.versions.node, exitCode: code ?? undefined, stderr: stderr() })
  this.attach(stderr(), { mediaType: 'text/plain', fileName: 'サーバの stderr' })
})

Then(/^標準エラー出力に、`skills\/` を読み込めなかった理由が表示される$/, function (this: AssertWorld) {
  const skills = path.join(this.runDirectory, 'installed', 'skills')
  const { stderr } = launchOf(this)
  assert.deepEqual({ prefix: stderr.startsWith('error: '), directory: stderr.includes(skills), reason: stderr.includes('ENOENT') }, { prefix: true, directory: true, reason: true }, stderr)
})
