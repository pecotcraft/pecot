/* eslint-disable security/detect-non-literal-fs-filename -- 読むのはプラグインの中のファイルだけ */
// pecot-c はスキルだけを配る。MCP サーバ・hooks・bin を持たず、置いてよいものの外のファイルを配布物に入れないことを確かめる。
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { pluginRoot, readJson } from './_helpers/plugin.js'
import { step } from './_helpers/step.js'

const CLAUDE_MANIFEST = '.claude-plugin/plugin.json'
const AGENT_MANIFEST = 'plugin.json'
const AGENT_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json'

const ALLOWED_FILES = new Set([
  CLAUDE_MANIFEST,
  AGENT_MANIFEST,
  'README.md',
  'CHANGELOG.md',
  'project.json',
  'package.json',
  'vitest.config.ts',
  'tsconfig.json',
  'eslint.config.js',
  'test-layers.txt',
  '.gitignore',
  'scripts/tsc.mjs',
])
const ALLOWED_DIRECTORIES = ['skills/', 'tests/']
// 依存の導入とテストのレーンが作るもの。git は追跡しない
const GENERATED_DIRECTORIES = new Set(['node_modules', 'test-results'])
const FORBIDDEN = ['bin', 'hooks', '.mcp.json', 'mcp.json']

function pluginFiles(): readonly string[] {
  return readdirSync(pluginRoot, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => path.relative(pluginRoot, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .filter(file => !GENERATED_DIRECTORIES.has(file.split('/', 1)[0] ?? ''))
}

function isAllowed(file: string): boolean {
  return ALLOWED_FILES.has(file) || ALLOWED_DIRECTORIES.some(directory => file.startsWith(directory))
}

describe('プラグインの直下', () => {
  it('プラグインのファイルは、マニフェスト・スキル・README・CHANGELOG・テストと nx の project のファイルに限られる', async () => {
    await explains('pecot-coordinator の直下に置いたファイルのテストです。`node_modules` と `test-results` を除いたすべてのファイルが、置いてよいものの一覧に含まれることを確認します。')
    let files: readonly string[] = []
    await step('プラグインの下のファイルを集める', () => {
      files = pluginFiles()
    })
    await step('置いてよいものの外のファイルが無いことを確かめる', () => {
      expect(files).toContain(CLAUDE_MANIFEST)
      expect(files.filter(file => !isAllowed(file))).toEqual([])
    })
  })

  it('プラグインの直下に、bin・hooks のディレクトリと MCP サーバの登録ファイルが無い', async () => {
    await explains('pecot-coordinator の直下のテストです。`bin`・`hooks`・`.mcp.json`・`mcp.json` のいずれも存在しないことを確認します。')
    let present: readonly string[] = []
    await step('直下の bin・hooks・.mcp.json・mcp.json を探す', () => {
      present = FORBIDDEN.filter(name => existsSync(path.join(pluginRoot, name)))
    })
    await step('どれも存在しないことを確かめる', () => {
      expect(present).toEqual([])
    })
  })
})

describe('プラグインのマニフェスト', () => {
  it('2 つのマニフェストは mcpServers と hooks のキーを持たない', async () => {
    await explains('Claude Code 向けの `.claude-plugin/plugin.json` と Agent Plugins 1.0 の `plugin.json` のテストです。どちらにも `mcpServers` と `hooks` のキーが存在しないことを確認します。')
    let keys: readonly string[] = []
    await step('2 つのマニフェストのキーを読む', () => {
      keys = [CLAUDE_MANIFEST, AGENT_MANIFEST].flatMap(file => Object.keys(readJson(file)).map(key => `${file}: ${key}`))
    })
    await step('mcpServers と hooks のキーが無いことを確かめる', () => {
      expect(keys.length).toBeGreaterThan(0)
      expect(keys.filter(key => key.endsWith(': mcpServers') || key.endsWith(': hooks'))).toEqual([])
    })
  })

  it('2 つのマニフェストは name・version・repository が同じで、ルートの plugin.json が Agent Plugins 1.0 の $schema を持つ', async () => {
    await explains('2 つのマニフェストの一致のテストです。`name`・`version`・`repository` が同じ値で、ルートの `plugin.json` の `$schema` が Agent Plugins 1.0.0 であることを確認します。')
    let claude: Readonly<Record<string, unknown>> = {}
    let agent: Readonly<Record<string, unknown>> = {}
    await step('2 つのマニフェストを読む', () => {
      claude = readJson(CLAUDE_MANIFEST)
      agent = readJson(AGENT_MANIFEST)
    })
    await step('name・version・repository が一致し、$schema が 1.0.0 であることを確かめる', () => {
      expect(claude['name']).toBe('pecot-c')
      expect(typeof claude['version']).toBe('string')
      expect(typeof claude['repository']).toBe('string')
      expect({ name: agent['name'], version: agent['version'], repository: agent['repository'] })
        .toEqual({ name: claude['name'], version: claude['version'], repository: claude['repository'] })
      expect(agent['$schema']).toBe(AGENT_SCHEMA)
    })
  })
})
