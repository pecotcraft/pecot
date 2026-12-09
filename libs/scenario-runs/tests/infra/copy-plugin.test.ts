/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { copyPlugin } from '../../src/infra/copy-plugin.js'
import { explains } from '../_helpers/explains.js'
import { thrownMessage } from '../_helpers/thrown.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

function temporaryDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'scenario-runs-copy-'))
  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true })
  })
  return directory
}

function write(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'))
}

describe('copyPlugin', () => {
  it('プラグインを写し、pecot のサーバだけを作業ツリーで build したものの起動に替える', async () => {
    await explains('プラグインの写しのテストです。依存・結果のディレクトリとリンクを持つプラグインの場合に、それらを除いて写すことを確認します。`.mcp.json` の pecot のサーバだけを、作業ツリーの `cli/dist/main.js` の起動に替えます。')
    const root = givenStepSync('pecot のサーバとほかのサーバを持つプラグインがある', () => {
      const directory = temporaryDirectory()
      const plugin = path.join(directory, 'repo/plugins/pecot-tools')
      write(path.join(plugin, '.claude-plugin/plugin.json'), '{"name":"pecot-t"}\n')
      write(path.join(plugin, '.mcp.json'), JSON.stringify({ mcpServers: { 'pecot-tools': { command: 'npx' }, 'other': { command: 'other' } } }))
      write(path.join(plugin, 'mcp.json'), JSON.stringify({ mcpServers: { other: { command: 'other' } } }))
      write(path.join(plugin, 'skills/t/SKILL.md'), '# t\n')
      write(path.join(plugin, 'node_modules/x/index.js'), '')
      write(path.join(plugin, 'cli/coverage/index.html'), '')
      symlinkSync('../../shared', path.join(plugin, 'vendor'))
      return directory
    })
    const copy = whenStepSync('プラグインを写す', () => copyPlugin({ repoRoot: path.join(root, 'repo'), name: 'pecot-tools', runDirectory: path.join(root, 'run') }))
    thenStepSync('pecot のサーバを替え、依存とリンクを除いた写しを作る', () => {
      expect(copy).toBe(path.join(root, 'run/plugin-pecot-tools'))
      expect(readJson(path.join(copy, '.mcp.json'))).toEqual({ mcpServers: {
        'pecot-tools': { type: 'stdio', command: 'node', args: [path.join(root, 'repo/plugins/pecot-tools/cli/dist/main.js')] },
        'other': { command: 'other' },
      } })
      expect(readJson(path.join(copy, 'mcp.json'))).toEqual({ mcpServers: { other: { command: 'other' } } })
      expect(['skills/t/SKILL.md', 'node_modules', 'cli/coverage', 'vendor'].map(file => existsSync(path.join(copy, file)))).toEqual([true, false, false, false])
    })
  })

  it('manifest の無いプラグインは例外にする', async () => {
    await explains('プラグインの写しのテストです。`.claude-plugin/plugin.json` の無いディレクトリの場合に、プラグインのパスを含むエラーを投げることを確認します。')
    const root = givenStepSync('manifest の無いディレクトリがある', () => temporaryDirectory())
    const message = whenStepSync('プラグインを写す', () => thrownMessage(() => copyPlugin({ repoRoot: root, name: 'missing', runDirectory: path.join(root, 'run') })))
    thenStepSync('プラグインのパスを含むエラーを投げる', () => {
      expect(message).toBe('プラグインが見つかりません: plugins/missing')
    })
  })
})
