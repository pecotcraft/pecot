/**
@module-tag component
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 読むのはプラグインの中のファイルだけ */
// pecot-c はスキルだけを配る。MCP サーバ・hooks・bin を持たず、置いてよいものの外のファイルを配布物に入れないことを確かめる。
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { pluginRoot, readJson } from './_helpers/plugin.js'
import { givenStep, thenStep, whenStep } from './_helpers/step.js'

testFeature('PC-ALL-RUNTIME_ENVIRONMENT')

const CLAUDE_MANIFEST = '.claude-plugin/plugin.json'

const ALLOWED_FILES = new Set([
  CLAUDE_MANIFEST,
  'README.md',
  'CHANGELOG.md',
  'project.json',
  'package.json',
  'vitest.config.ts',
  'tsconfig.json',
  'eslint.config.js',
  '.gitignore',
])
const ALLOWED_DIRECTORIES = ['skills/', 'tests/', 'features/']
// 依存の導入とテストスイートが作るもの。git は追跡しない
const GENERATED_DIRECTORIES = new Set(['node_modules', 'test-results'])
const FORBIDDEN = ['bin', 'hooks', '.mcp.json']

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
  it('プラグインのファイルは、マニフェスト・スキル・README・CHANGELOG・テスト・シナリオと nx の project のファイルに限られる', async () => {
    await explains('pecot-coordinator の直下に置いたファイルのテストです。`node_modules` と `test-results` を除いたすべてのファイルが、置いてよいものの一覧に含まれることを確認します。')
    await givenStep('プラグインの直下にファイルが置いてある', () => pluginRoot)
    const files = await whenStep('プラグインの下のファイルを集める', () => pluginFiles())
    await thenStep('置いてよいものの外のファイルが無い', () => {
      expect(files).toContain(CLAUDE_MANIFEST)
      expect(files.filter(file => !isAllowed(file))).toEqual([])
    })
  })

  it('プラグインの直下に、bin・hooks のディレクトリと MCP サーバの登録ファイルが無い', async () => {
    await explains('pecot-coordinator の直下のテストです。`bin`・`hooks`・`.mcp.json` のいずれも存在しないことを確認します。')
    await givenStep('プラグインの直下にファイルが置いてある', () => pluginRoot)
    const present = await whenStep('直下の bin・hooks・.mcp.json を探す', () => FORBIDDEN.filter(name => existsSync(path.join(pluginRoot, name))))
    await thenStep('どれも存在しない', () => {
      expect(present).toEqual([])
    })
  })
})

describe('プラグインのマニフェスト', () => {
  it('マニフェストは mcpServers と hooks のキーを持たない', async () => {
    await explains('Claude Code 向けの `.claude-plugin/plugin.json` のテストです。`mcpServers` と `hooks` のキーが存在しないことを確認します。')
    await givenStep('Claude Code 向けのマニフェストがある', () => CLAUDE_MANIFEST)
    const keys = await whenStep('マニフェストのキーを読む', () => Object.keys(readJson(CLAUDE_MANIFEST)))
    await thenStep('mcpServers と hooks のキーが無い', () => {
      expect(keys.length).toBeGreaterThan(0)
      expect(keys.filter(key => key === 'mcpServers' || key === 'hooks')).toEqual([])
    })
  })

  it('マニフェストは name が pecot-c で、version と repository を文字列で持つ', async () => {
    await explains('Claude Code 向けの `.claude-plugin/plugin.json` の項目のテストです。`name` が `pecot-c` で、`version` と `repository` が文字列であることを確認します。')
    await givenStep('Claude Code 向けのマニフェストがある', () => CLAUDE_MANIFEST)
    const claude = await whenStep('マニフェストを読む', () => readJson(CLAUDE_MANIFEST))
    await thenStep('name が pecot-c で、version と repository が文字列になっている', () => {
      expect(claude['name']).toBe('pecot-c')
      expect(typeof claude['version']).toBe('string')
      expect(typeof claude['repository']).toBe('string')
    })
  })
})
