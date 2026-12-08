// Claude Code の manifest と、Agent Plugins 1.0 の plugin.json・mcp.json・Copilot 向けの定義を比べる。
/* eslint-disable security/detect-non-literal-fs-filename -- プラグインの直下の固定のファイルだけを読む */
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { MCP_SERVER_NAME } from '../src/mcp/server.js'
import { explains } from './_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

const PLUGIN_ROOT = path.resolve(import.meta.dirname, '../..')
const PACKAGE_NAME = '@pecot/visual-mcp'
// 利用者が入力する層の名前。ツールの名前空間と Copilot CLI のインストール先になる。
const PLUGIN_NAME = 'pecot-v'
const PLAYWRIGHT_SERVER_NAME = 'pecot-visual-playwright'

const ServerSchema = z.strictObject({
  type: z.string().optional(),
  command: z.string(),
  args: z.array(z.string()),
  env: z.unknown().optional(),
})
const McpSchema = z.object({ $schema: z.string().optional(), mcpServers: z.record(z.string(), ServerSchema) })
const ManifestSchema = z.looseObject({ $schema: z.string().optional(), name: z.string(), version: z.string(), description: z.string().optional() })

function readText(file: string): string {
  return readFileSync(path.join(PLUGIN_ROOT, file), 'utf8')
}

function readJson(file: string): unknown {
  return JSON.parse(readText(file))
}

// データ置き場の変数名だけを伏せる。
function maskDataDirectory(arguments_: readonly string[]): readonly string[] {
  return arguments_.map(argument => argument.replace(/\$\{(?:CLAUDE_)?PLUGIN_DATA\}/, '<data>'))
}

interface AgentDefinition {
  readonly keys: ReadonlyMap<string, string>
  readonly body: string
}

// frontmatter をトップレベルのキーごとの生の行に分け、本文と合わせて返す。
function splitDefinition(text: string): AgentDefinition | undefined {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text)
  if (match === null) return undefined
  const keys = new Map<string, string[]>()
  let current: string[] | undefined
  const lines = (match[1] ?? '').split('\n')
  for (const line of lines) {
    const key = /^([a-z][\w-]*):/i.exec(line)?.[1]
    if (key !== undefined) {
      current = []
      keys.set(key, current)
    }
    current?.push(line)
  }
  return { keys: new Map([...keys].map(([key, lines]) => [key, lines.join('\n')])), body: text.slice(match[0].length) }
}

const claudeManifest = ManifestSchema.parse(readJson('.claude-plugin/plugin.json'))
const manifest = ManifestSchema.parse(readJson('plugin.json'))
const claudeMcp = McpSchema.parse(readJson('.mcp.json'))
const mcpRaw = z.record(z.string(), z.unknown()).parse(readJson('mcp.json'))
const mcp = McpSchema.parse(mcpRaw)
const claudeServers = new Map(Object.entries(claudeMcp.mcpServers))
const agentPluginsServers = new Map(Object.entries(mcp.mcpServers))

const PLUGIN_SCHEMA = /^https:\/\/agent-plugins\.org\/schemas\/(\d+\.\d+\.\d+)\/plugin\.schema\.json$/
const MCP_SCHEMA = /^https:\/\/agent-plugins\.org\/schemas\/(\d+\.\d+\.\d+)\/mcp\.schema\.json$/
// Agent Plugins 1.0 の plugin.json は閉じたスキーマ。
const ALLOWED_MANIFEST_KEYS = new Set(['$schema', 'name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'extensions'])
// npx が取る package は版まで固定する。@latest だと起動のたびに最新を取りに行く。
const PINNED_VERSION = /^\d+\.\d+\.\d+$/
const pinnedVersion = (spec: string): string => spec.slice(spec.lastIndexOf('@') + 1)

const hasPluginFile = (file: string): boolean => existsSync(path.join(PLUGIN_ROOT, file))
const byCodePoint = (a: string, b: string): number => (a < b ? -1 : Number(a > b))
const agentFiles = (directory: string): readonly string[] => readdirSync(path.join(PLUGIN_ROOT, directory)).filter(file => file.endsWith('.md')).toSorted(byCodePoint)

describe('プラグインの 2 組の manifest', () => {
  it('.claude-plugin/plugin.json の name は pecot-v', async () => {
    await explains('Claude Code 向けの manifest（`.claude-plugin/plugin.json`）のテストです。`name` がプラグインの名前 `pecot-v` であることを確認します。')
    const loaded = givenStepSync('Claude Code の manifest がある', () => claudeManifest)
    const name = whenStepSync('manifest の name を読む', () => loaded.name)
    thenStepSync('name がプラグインの名前 pecot-v である', () => {
      expect(name).toBe(PLUGIN_NAME)
    })
  })

  it('plugin.json の name・version が .claude-plugin/plugin.json と一致する', async () => {
    await explains('Agent Plugins 向けの `plugin.json` と、Claude Code 向けの manifest の整合のテストです。`name` と `version` が、両方の manifest で一致することを確認します。')
    const manifests = givenStepSync('Agent Plugins 向けと Claude Code 向けの manifest がある', () => ({ agentPlugins: manifest, claudeCode: claudeManifest }))
    const identities = whenStepSync('2 つの manifest の name と version を読む', () => ({
      agentPlugins: [manifests.agentPlugins.name, manifests.agentPlugins.version],
      claudeCode: [manifests.claudeCode.name, manifests.claudeCode.version],
    }))
    thenStepSync('2 つの manifest の name と version が一致する', () => {
      expect(identities.agentPlugins).toEqual(identities.claudeCode)
    })
  })

  it('plugin.json と mcp.json の $schema が、同じ版の Agent Plugins のスキーマを指す', async () => {
    await explains('`plugin.json` と `mcp.json` の `$schema` のテストです。どちらも同じ版の Agent Plugins のスキーマを指していることを確認します。')
    const schemas = givenStepSync('plugin.json と mcp.json の $schema がある', () => ({ plugin: manifest.$schema ?? '', mcp: mcp.$schema ?? '' }))
    const { pluginVersion, mcpVersion } = whenStepSync('2 つの $schema から版を取り出す', () => {
      const pluginVersion = PLUGIN_SCHEMA.exec(schemas.plugin)?.[1]
      const mcpVersion = MCP_SCHEMA.exec(schemas.mcp)?.[1]
      return { pluginVersion, mcpVersion }
    })
    thenStepSync('2 つの $schema が同じ版を指す', () => {
      expect(pluginVersion).toBeDefined()
      expect(mcpVersion).toBe(pluginVersion)
    })
  })

  it('plugin.json は 1.0 の閉じたスキーマに無いキーを持たず、description を持つ', async () => {
    await explains('Agent Plugins 1.0 の `plugin.json` の項目のテストです。閉じたスキーマに存在しないキーを持たず、`description` が空でないことを確認します。')
    const loaded = givenStepSync('Agent Plugins 向けの plugin.json がある', () => manifest)
    const { unknownKeys, description } = whenStepSync('許可外のキーと description を取り出す', () => ({
      unknownKeys: Object.keys(loaded).filter(key => !ALLOWED_MANIFEST_KEYS.has(key)),
      description: loaded.description,
    }))
    thenStepSync('許可外のキーが無く、description が空でない', () => {
      expect(unknownKeys).toEqual([])
      expect(description).toMatch(/\S/)
    })
  })

  it('mcp.json は $schema と mcpServers だけを持つ', async () => {
    await explains('Agent Plugins 向けの `mcp.json` の項目のテストです。最上位のキーが `$schema` と `mcpServers` だけであることを確認します。')
    const raw = givenStepSync('Agent Plugins 向けの mcp.json がある', () => mcpRaw)
    const keys = whenStepSync('mcp.json の最上位のキーを並べる', () => Object.keys(raw).toSorted(byCodePoint))
    thenStepSync('最上位のキーが $schema と mcpServers だけである', () => {
      expect(keys).toEqual(['$schema', 'mcpServers'])
    })
  })

  it('MCP のサーバは 2 組とも MCP_SERVER_NAME と playwright の 2 つ', async () => {
    await explains('MCP のサーバーの定義のテストです。`mcp.json` と `.mcp.json` のどちらも、サーバーが `MCP_SERVER_NAME` と playwright の 2 つだけであることを確認します。')
    const definitions = givenStepSync('2 組の MCP の定義がある', () => ({ agentPlugins: mcp.mcpServers, claudeCode: claudeMcp.mcpServers }))
    const names = whenStepSync('2 組のサーバ名を並べる', () => ({
      agentPlugins: Object.keys(definitions.agentPlugins).toSorted(byCodePoint),
      claudeCode: Object.keys(definitions.claudeCode).toSorted(byCodePoint),
    }))
    thenStepSync('2 組のサーバ名が MCP_SERVER_NAME と playwright の 2 つである', () => {
      const expected = [MCP_SERVER_NAME, PLAYWRIGHT_SERVER_NAME].toSorted(byCodePoint)
      expect(names.agentPlugins).toEqual(expected)
      expect(names.claudeCode).toEqual(expected)
    })
  })

  it('旧 .github/plugin/plugin.json を持たない（1.0 形式では Copilot CLI が読まない）', async () => {
    await explains('旧い形式の定義が残っていないことのテストです。`.github/plugin/plugin.json` が存在しないことを確認します。')
    const legacyFile = givenStepSync('旧 plugin.json のパスがある', () => '.github/plugin/plugin.json')
    const isPresent = whenStepSync('旧 plugin.json の有無を調べる', () => hasPluginFile(legacyFile))
    thenStepSync('旧 plugin.json が存在しない', () => {
      expect(isPresent).toBe(false)
    })
  })
})

describe('MCP のサーバの起動', () => {
  const pinned = `${PACKAGE_NAME}@${claudeManifest.version}`

  it('.mcp.json は npx で、plugin.json と同じ版の npm の package を起動する', async () => {
    await explains('Claude Code 向けの `.mcp.json` の起動の定義のテストです。`npx` で、`plugin.json` と同じ版の npm の package を起動することを確認します。')
    const servers = givenStepSync('Claude Code 向けの .mcp.json のサーバの定義がある', () => claudeServers)
    const server = whenStepSync('MCP_SERVER_NAME のサーバの定義を取り出す', () => servers.get(MCP_SERVER_NAME))
    thenStepSync('npx で、plugin.json と同じ版の package を起動する指定になる', () => {
      expect(server).toEqual({ command: 'npx', args: ['--prefix=${CLAUDE_PLUGIN_DATA}', '-y', pinned] })
    })
  })

  it('mcp.json は stdio の npx で、plugin.json と同じ版の npm の package を起動する', async () => {
    await explains('Agent Plugins 向けの `mcp.json` の起動の定義のテストです。`stdio` の `npx` で、`plugin.json` と同じ版の npm の package を起動することを確認します。')
    const servers = givenStepSync('Agent Plugins 向けの mcp.json のサーバの定義がある', () => agentPluginsServers)
    const server = whenStepSync('MCP_SERVER_NAME のサーバの定義を取り出す', () => servers.get(MCP_SERVER_NAME))
    thenStepSync('stdio の npx で、plugin.json と同じ版の package を起動する指定になる', () => {
      expect(server).toEqual({ type: 'stdio', command: 'npx', args: ['--prefix=${PLUGIN_DATA}', '-y', pinned] })
    })
  })

  it.for([MCP_SERVER_NAME, PLAYWRIGHT_SERVER_NAME])('%s の 2 組の args は、データ置き場の変数名だけが違う', async (name) => {
    await explains('2 組の MCP の定義の整合のテストです。それぞれのサーバーの `args` が、データ置き場の変数名を除いて一致することを確認します。')
    const servers = givenStepSync('2 組のサーバの定義がある', () => ({ agentPlugins: agentPluginsServers, claudeCode: claudeServers }))
    const { agentPlugins, claudeCode } = whenStepSync('2 組の args を取り出し、データ置き場の変数名を伏せる', () => {
      const agentPlugins = maskDataDirectory(servers.agentPlugins.get(name)?.args ?? [])
      const claudeCode = maskDataDirectory(servers.claudeCode.get(name)?.args ?? [])
      return { agentPlugins, claudeCode }
    })
    thenStepSync('伏せた 2 組の args が一致する', () => {
      expect(agentPlugins).toEqual(claudeCode)
    })
  })

  it('playwright のサーバは、データ置き場を --prefix にした npx で版を固定した package を起動する', async () => {
    await explains('playwright のサーバーの起動の定義のテストです。データ置き場を `--prefix` にした `npx` で、版を固定した package を起動し、`stdio` で接続することを確認します。')
    const servers = givenStepSync('playwright のサーバの定義がある', () => ({ claudeCode: claudeServers, agentPlugins: agentPluginsServers }))
    const server = whenStepSync('playwright のサーバの定義を取り出す', () => servers.claudeCode.get(PLAYWRIGHT_SERVER_NAME))
    const packageSpec = whenStepSync('起動する package の指定を取り出す', () => server?.args.find(argument => !argument.startsWith('-')))
    thenStepSync('npx の指定が版を固定し、type が stdio になる', () => {
      expect([server?.command, server?.args[0], server?.env]).toEqual(['npx', '--prefix=${CLAUDE_PLUGIN_DATA}', undefined])
      expect(pinnedVersion(packageSpec ?? '')).toMatch(PINNED_VERSION)
      expect(servers.agentPlugins.get(PLAYWRIGHT_SERVER_NAME)?.type).toBe('stdio')
    })
  })

  it('プラグインの直下に bin/ を持たない', async () => {
    await explains('プラグインの構成のテストです。プラグインの直下に `bin/` が存在しないことを確認します。')
    const directory = givenStepSync('プラグインの直下の bin/ のパスがある', () => 'bin')
    const isPresent = whenStepSync('bin/ の有無を調べる', () => hasPluginFile(directory))
    thenStepSync('bin/ が存在しない', () => {
      expect(isPresent).toBe(false)
    })
  })
})

describe('Copilot CLI 向けの定義', () => {
  const copilotAgentsDirectory = 'com.github.copilot/agents'

  it('com.github.copilot/hooks/hooks.json があり、旧 hooks/hooks-copilot.json は無い', async () => {
    await explains('Copilot CLI 向けの hook の定義のテストです。`com.github.copilot/hooks/hooks.json` が存在し、旧い `hooks/hooks-copilot.json` が存在しないことを確認します。')
    const files = givenStepSync('hook の定義と旧ファイルのパスがある', () => ({ current: 'com.github.copilot/hooks/hooks.json', legacy: 'hooks/hooks-copilot.json' }))
    const { readCurrent, isLegacyPresent } = whenStepSync('hooks.json の読み込みと旧ファイルの有無を調べる', () => ({
      readCurrent: () => readJson(files.current),
      isLegacyPresent: hasPluginFile(files.legacy),
    }))
    thenStepSync('hooks.json が読め、旧ファイルが存在しない', () => {
      expect(readCurrent).not.toThrow()
      expect(isLegacyPresent).toBe(false)
    })
  })

  it('com.github.copilot/agents は symlink でない実ディレクトリで、ファイル名の集合が agents/*.md と同じ', async () => {
    await explains('Copilot CLI 向けのエージェントの定義のテストです。`com.github.copilot/agents` がシンボリックリンクではない実ディレクトリで、ファイル名の集合が `agents/*.md` と一致することを確認します。')
    const directories = givenStepSync('agents と Copilot 向けの agents のディレクトリがある', () => ({ original: 'agents', copy: copilotAgentsDirectory }))
    const { isRealDirectory, originalFiles, copyFiles } = whenStepSync('実ディレクトリかどうかと、ファイル名の一覧を調べる', () => ({
      isRealDirectory: lstatSync(path.join(PLUGIN_ROOT, directories.copy)).isDirectory(),
      originalFiles: agentFiles(directories.original),
      copyFiles: agentFiles(directories.copy),
    }))
    thenStepSync('実ディレクトリで、ファイル名の集合が agents/*.md と同じである', () => {
      expect(isRealDirectory).toBe(true)
      expect(originalFiles.length).toBeGreaterThan(0)
      expect(copyFiles).toEqual(originalFiles)
    })
  })

  // auto は定義に model があると 400 model_not_supported で失敗する（#416）。
  it.for(agentFiles(copilotAgentsDirectory))('com.github.copilot/agents/%s は model を持たず、name・description・本文が agents/ と同じ', async (file) => {
    await explains('Copilot CLI 向けのエージェントの定義のテストです。各ファイルが `model` を持たず、`name`・`description`・本文が `agents/` の同名のファイルと一致することを確認します。')
    const paths = givenStepSync('Copilot 向けと元の定義のファイルがある', () => ({ copy: path.join(copilotAgentsDirectory, file), original: path.join('agents', file) }))
    const { copy, original } = whenStepSync('Copilot 向けと元の定義を読み分ける', () => {
      const copy = splitDefinition(readText(paths.copy))
      const original = splitDefinition(readText(paths.original))
      return { copy, original }
    })
    thenStepSync('model が無く、name・description・本文が元の定義と同じである', () => {
      expect(copy?.keys.has('model')).toBe(false)
      expect([copy?.keys.get('name'), copy?.keys.get('description'), copy?.body]).toEqual([original?.keys.get('name'), original?.keys.get('description'), original?.body])
    })
  })
})
