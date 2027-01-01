/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリと、プラグインの .mcp.json */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'
import { Client } from '@modelcontextprotocol/client'
import { SKILLS_EXTENSION_ID, SkillsClient, type Skill } from '@modelcontextprotocol/client/ext/skills'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { CLI_ROOT, drainStderr, makeTransport, serverEnvironment } from '../../../cli/tests/_helpers/mcp-stdio.js'
import { sourceSkills } from '../../../cli/tests/_helpers/skill-files.js'
import { assertNotListed, listedToolsOf, recordTools, useToolLister } from './external-interface.js'
import { connectDefaultInProcess } from './in-process-server.js'
import { launchOf, recordLaunch } from './node-runtime.js'
import { invokeTool, isRecord, parseInput, resultOf, structuredOf, useCaller } from './tool-call.js'

const PLUGIN_ROOT = path.resolve(CLI_ROOT, '..')
const EXIT_TIMEOUT_MS = 10_000
const EVIDENCE_SKILL = 'skill://v-evidence'
const REFERENCE_URI = `${EVIDENCE_SKILL}/references/evidence-spec.md`
const SKILLS_SWITCH = 'PECOTV_SKILLS'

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

async function readSkillFile(world: AssertWorld, file: string): Promise<void> {
  await invokeTool(world, 'skill_read', { uri: `${EVIDENCE_SKILL}/${file}` })
}

When('エージェントが、v-evidence のスキルの `SKILL.md` を読み込む', async function (this: AssertWorld) {
  await readSkillFile(this, 'SKILL.md')
})

When('エージェントが、v-evidence のスキルの `SKILL.md` が参照するファイルを読み込む', async function (this: AssertWorld) {
  await invokeTool(this, 'skill_read', { uri: REFERENCE_URI })
})

When('エージェントが、v-evidence のスキルに無いファイルの読み込みを要求する', async function (this: AssertWorld) {
  await readSkillFile(this, 'references/none.md')
})

When('エージェントが、スキルのディレクトリの外にあるファイルの読み込みを要求する', async function (this: AssertWorld) {
  await readSkillFile(this, '../../package.json')
})

Then('読み込んだ内容が、MCP の Resources の同じファイルの内容と一致する', async function (this: AssertWorld) {
  const client = await connectDefaultInProcess(this)
  const { contents } = await client.readResource({ uri: present(requestedUris.get(this), '先に When でスキルのファイルを読み込んでください') })
  assert.deepEqual(structuredOf(this)['contents'], contents)
})

Then('スキルのほかのファイルの URI が返る', function (this: AssertWorld) {
  const { content } = resultOf(this)
  const blocks: readonly unknown[] = Array.isArray(content) ? content : []
  const links = blocks.filter(block => isRecord(block)).filter(block => block['type'] === 'resource_link').map(link => link['uri'])
  assert.ok(links.includes(REFERENCE_URI), JSON.stringify(links))
})

function assertDescribed(world: AssertWorld, expected: readonly string[]): void {
  const description = String(listedToolsOf(world).find(tool => tool['name'] === 'skill_read')?.['description'])
  assert.deepEqual(expected.filter(text => !description.includes(text)), [], description)
}

Then('skill_read の説明に、すべてのスキルの `SKILL.md` の URI が記載されている', function (this: AssertWorld) {
  assertDescribed(this, sourceSkills().map(skill => skill.uri))
})

// 用途は、SKILL.md の description の文と同じにする
Then('skill_read の説明に、スキルごとの用途が記載されている', function (this: AssertWorld) {
  assertDescribed(this, sourceSkills().map(skill => skill.description.trim()))
})

function assertGuided(world: AssertWorld, uris: readonly string[]): void {
  const detail = String(structuredOf(world)['detail'])
  assert.deepEqual(uris.filter(uri => !detail.includes(uri)), [], detail)
}

Then('すべてのスキルの `SKILL.md` の URI が案内される', function (this: AssertWorld) {
  assertGuided(this, sourceSkills().map(skill => skill.uri))
})

Then('同じスキルにあるファイルの URI が案内される', function (this: AssertWorld) {
  assertGuided(this, [REFERENCE_URI])
})

Then('指定したファイルの内容は返らない', function (this: AssertWorld) {
  assert.equal(JSON.stringify(resultOf(this)).includes('@pecot/pecot-visual-plugin'), false)
})

// ---- Resources と Skills Extension ----

const listedResources = new WeakMap<AssertWorld, readonly Readonly<Record<string, unknown>>[]>()
const listedSkills = new WeakMap<AssertWorld, readonly Skill[]>()
const readTexts = new WeakMap<AssertWorld, ReadonlyMap<string, unknown>>()

When('クライアントが、MCP の Resources の一覧を取得する', async function (this: AssertWorld) {
  const client = await connectDefaultInProcess(this)
  const { resources } = await client.listResources()
  listedResources.set(this, resources)
  this.attach(JSON.stringify(resources, undefined, 2), { mediaType: 'application/json', fileName: 'resources/list の結果' })
})

Then('すべてのスキルの `SKILL.md` の URI・名前・説明・形式が返る', function (this: AssertWorld) {
  const resources = present(listedResources.get(this), '先に When で Resources の一覧を取得してください')
  assert.deepEqual(
    resources.map(({ uri, name, description, mimeType }) => ({ uri, name, description, mimeType })),
    sourceSkills().map(({ uri, name, description }) => ({ uri, name, description, mimeType: 'text/markdown' })),
  )
})

async function listSkills(world: AssertWorld): Promise<readonly Skill[]> {
  const { skills } = await new SkillsClient(await connectDefaultInProcess(world)).list()
  return skills
}

When('クライアントが、スキルの一覧を取得する', async function (this: AssertWorld) {
  const skills = await listSkills(this)
  listedSkills.set(this, skills)
  this.attach(JSON.stringify(skills, undefined, 2), { mediaType: 'application/json', fileName: 'skills/list の結果' })
})

function skillsOf(world: AssertWorld): readonly Skill[] {
  return present(listedSkills.get(world), '先に When でスキルの一覧を取得してください')
}

Then('すべてのスキルの URI・名前・説明が返る', function (this: AssertWorld) {
  assert.deepEqual(
    skillsOf(this).map(({ uri, frontmatter: { name, description } }) => ({ uri, name, description })),
    sourceSkills().map(({ uri, name, description }) => ({ uri, name, description })),
  )
})

function resourceUris(skill: Skill): readonly string[] {
  return Array.isArray(skill.resources) ? skill.resources.map(({ uri }) => uri) : []
}

Then('スキルごとに、そのスキルのすべてのファイルの URI が返る', function (this: AssertWorld) {
  assert.deepEqual(
    skillsOf(this).map(skill => new Set(resourceUris(skill))),
    sourceSkills().map(skill => new Set(skill.files.keys())),
  )
})

When('クライアントが、スキルの一覧にあるすべての URI のファイルを読み込む', async function (this: AssertWorld) {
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

Then('どの URI の内容も、pecot-visual のスキルの同じファイルと一致する', function (this: AssertWorld) {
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
  const environment = new Map(Object.entries(pluginEnvironmentOf(this)))
  assert.equal(environment.get(SKILLS_SWITCH), 'off')
})

// .mcp.json の command は公開済みの npm パッケージを起動するので、build したサーバに置き換え、env だけを渡す
When('Claude Code が、プラグインの設定で起動した MCP サーバに接続する', async function (this: AssertWorld) {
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

Then('MCP サーバは、Resources と Skills Extension を提供しない', function (this: AssertWorld) {
  const declared = present(capabilities.get(this), 'When で MCP サーバに接続してください')
  const { extensions } = declared
  assert.deepEqual(
    { tools: 'tools' in declared, resources: 'resources' in declared, skills: isRecord(extensions) && Object.hasOwn(extensions, SKILLS_EXTENSION_ID) },
    { tools: true, resources: false, skills: false },
  )
})

Then('スキルを読み込むツールが、ツールの一覧に含まれない', function (this: AssertWorld) {
  assertNotListed(this, 'skill_read')
})

// ---- スキルのファイルが無いサーバ ----

const installedServers = new WeakMap<AssertWorld, string>()

Given('インストールされた MCP サーバに、スキルのファイルが無い', function (this: AssertWorld) {
  const root = path.join(this.runDirectory, 'installed')
  mkdirSync(path.join(root, 'cli'), { recursive: true })
  cpSync(path.join(CLI_ROOT, 'dist'), path.join(root, 'cli', 'dist'), { recursive: true })
  symlinkSync(path.join(CLI_ROOT, 'node_modules'), path.join(root, 'cli', 'node_modules'))
  symlinkSync(path.resolve(PLUGIN_ROOT, '../../node_modules'), path.join(root, 'node_modules'))
  assert.equal(existsSync(path.join(root, 'skills')), false)
  installedServers.set(this, path.join(root, 'cli', 'dist', 'main.js'))
})

When('クライアントが、MCP サーバを起動する', async function (this: AssertWorld) {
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

Then('スキルを読み込めなかった理由が、標準エラー出力に表示される', function (this: AssertWorld) {
  const skills = path.join(this.runDirectory, 'installed', 'skills')
  const { stderr } = launchOf(this)
  assert.deepEqual({ prefix: stderr.startsWith('error: '), directory: stderr.includes(skills), reason: stderr.includes('ENOENT') }, { prefix: true, directory: true, reason: true }, stderr)
})
