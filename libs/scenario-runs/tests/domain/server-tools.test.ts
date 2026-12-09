import { describe, expect, it } from 'vitest'

import { definitionTools, missingServerTools } from '../../src/domain/server-tools.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

const OPTIONS = {
  plugin: 'pecot-w',
  server: 'pecot-workflow',
  tagPattern: 'pecot-workflow-v{version}',
  readDefinition: (): unknown => ({ entries: [{ surfaces: { mcp: { tool: 'board_show' } } }] }),
}

describe('server-tools', () => {
  it('定義書の entries から、MCP のツールの名前だけを並べる', async () => {
    await explains('定義書のツールの読み取りのテストです。定義書に、MCP の面を持たない項目や形の違う項目が混じる場合と、entries が無い場合に、MCP のツールの名前だけを返すことを確認します。')
    const definition = givenStepSync('MCP の面の無い項目と形の違う項目が混じる定義書', () => ({
      entries: [{ surfaces: { mcp: { tool: 'board_show' } } }, { surfaces: { cli: { command: 'board' } } }, { surfaces: 'mcp' }, 'entry', { surfaces: { mcp: { tool: 1 } } }],
    }))
    const tools = whenStepSync('ツールの名前を並べる', () => ({ found: definitionTools(definition), empty: definitionTools({}) }))
    thenStepSync('MCP のツールの名前だけを返す', () => {
      expect(tools.found).toEqual(['board_show'])
      expect(tools.empty).toEqual([])
    })
  })

  it('plugins に無いプラグインと、版の形でない version は、その旨で失敗する', async () => {
    await explains('読み込んだ版の読み取りのテストです。system/init の plugins に対象のプラグインが無い場合と、version が版の形でない場合に、それぞれの理由で失敗することを確認します。')
    const inits = givenStepSync('plugins に pecot-w の無い init と、version の壊れた init', () => ({
      absent: { plugins: [{ name: 'pecot-v', version: '1.0.0' }, 'plugin'] },
      empty: {},
      broken: { plugins: [{ name: 'pecot-w', version: 'latest' }] },
      none: { plugins: [{ name: 'pecot-w' }] },
    }))
    const messages = whenStepSync('欠けたツールを求める', () => ({
      absent: thrownMessage(() => missingServerTools(inits.absent, OPTIONS)),
      empty: thrownMessage(() => missingServerTools(inits.empty, OPTIONS)),
      broken: thrownMessage(() => missingServerTools(inits.broken, OPTIONS)),
      none: thrownMessage(() => missingServerTools(inits.none, OPTIONS)),
    }))
    thenStepSync('プラグインの一覧か version を添えて失敗する', () => {
      expect(messages.absent).toBe('system/init の plugins に pecot-w がありません: pecot-v, ')
      expect(messages.empty).toBe('system/init の plugins に pecot-w がありません: なし')
      expect(messages.broken).toBe('system/init の plugins の pecot-w の version が版の形でありません: "latest"')
      expect(messages.none).toBe('system/init の plugins の pecot-w の version が版の形でありません: undefined')
    })
  })

  it('先行版の version は、そのままタグの名前に入れる', async () => {
    await explains('先行版の読み取りのテストです。version が 1.2.3-rc.1 のような先行版の場合に、版の形と認め、そのままタグの名前に入れることを確認します。')
    const init = givenStepSync('pecot-w の version が先行版の init', () => ({
      plugins: [{ name: 'pecot-w', version: '1.2.3-rc.1' }],
      tools: ['mcp__plugin_pecot-w_pecot-workflow__board_show', 7],
    }))
    const result = whenStepSync('欠けたツールを求める', () => missingServerTools(init, OPTIONS))
    thenStepSync('先行版のタグと比べ、欠けたツールは無い', () => {
      expect(result).toEqual({ ref: 'pecot-workflow-v1.2.3-rc.1', missing: [] })
    })
  })
})
