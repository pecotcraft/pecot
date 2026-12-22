/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは actions/ の下のファイルだけ */
// actions/ が AI に向けたものを持たないことを確かめる（spec 031 の FR-010）。ワークフローの claude-code-action の行だけは AI を呼ぶ。
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { givenStep, thenStep, whenStep } from './_helpers/step.js'

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..')
const ACTIONS_ROOT = path.resolve(PROJECT_ROOT, '..', '..', 'actions')
const AGENT_FILES = new Set(['SKILL.md', 'plugin.json', '.mcp.json', 'mcp.json'])
const SKIPPED = new Set(['node_modules', 'coverage', 'test-results', 'tests'])

function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (SKIPPED.has(entry.name)) return []
    const full = path.join(directory, entry.name)
    return !entry.isDirectory() || entry.name === 'agents' ? full : files(full)
  })
}

// ソースは libs/actions/、利用者が読む action.yml・dist とワークフローは actions/ にある
const ALL = [...files(PROJECT_ROOT), ...files(ACTIONS_ROOT)]
const relative = (file: string): string => path.relative(file.startsWith(`${ACTIONS_ROOT}${path.sep}`) ? ACTIONS_ROOT : PROJECT_ROOT, file)
// action の中身。src・action.yml・dist・package.json
const SHIPPED = ALL.filter(file => /^(?:src\/|[a-z-]+\/(?:action\.yml|dist\/)|package\.json$)/u.test(relative(file)))

describe('actions/ の中身', () => {
  it('SKILL.md・agents/・plugin.json・.mcp.json・mcp.json を持たない', async () => {
    await explains('`actions/` の下のファイルの一覧のテストです。エージェントに向けた `SKILL.md`・`agents/`・`plugin.json`・`.mcp.json`・`mcp.json` が存在しないことを確認します。')
    await givenStep('actions の下のファイルの一覧がある', () => ALL)
    const found = await whenStep('エージェント向けのファイルとディレクトリを抽出する', () => ALL.filter(file => AGENT_FILES.has(path.basename(file)) || path.basename(file) === 'agents').map(file => relative(file)))
    await thenStep('エージェント向けのものが 1 つも無い', () => {
      expect(found).toEqual([])
    })
  })

  it('action の中身と package.json に、MCP の SDK と mcp__ のツール名が無い', async () => {
    await explains('action として配る `src/`・`action.yml`・`dist/`・`package.json` のテストです。MCP の SDK（`@modelcontextprotocol/`）と `mcp__` で始まるツール名が含まれないことを確認します。')
    await givenStep('配布する action の中身のファイルの一覧がある', () => SHIPPED)
    const found = await whenStep('MCP の SDK か mcp__ のツール名を含むファイルを抽出する', () => SHIPPED.filter(file => /@modelcontextprotocol\/|\bmcp__/u.test(readFileSync(file, 'utf8'))).map(file => relative(file)))
    await thenStep('該当するファイルが 1 つも無い', () => {
      expect(found).toEqual([])
    })
  })

  it('ワークフローの mcp__ のツール名は、claude-code-action の --allowedTools の行にだけ出る', async () => {
    await explains('利用者のリポに置く pecot-actions のワークフロー（`workflows/`）のテストです。`mcp__` のツール名が 1 行以上あり、どれも claude-code-action の `--allowedTools` の行にだけ現れることを確認します。')
    await givenStep('ワークフローのファイルの一覧がある', () => ALL.filter(file => relative(file).startsWith('workflows/')))
    const lines = await whenStep('ワークフローから mcp__ を含む行を抽出する', () => ALL.filter(file => relative(file).startsWith('workflows/'))
      .flatMap(file => readFileSync(file, 'utf8').split('\n').filter(line => line.includes('mcp__')).map(line => `${relative(file)}: ${line.trim()}`)))
    await thenStep('mcp__ を含む行は 1 行以上あり、すべて --allowedTools の行になっている', () => {
      expect(lines.length).toBeGreaterThan(0)
      expect(lines.filter(line => !line.includes('--allowedTools'))).toEqual([])
    })
  })
})
