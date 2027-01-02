/**
@module-tag component-integration
*/
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { explains } from '../../tests/_helpers/explains.js'
import { testFeature } from '../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../tests/_helpers/step.js'
import { loadVersionFromPluginJson, pluginRoot, readVersion } from '../version.js'

testFeature('CI-WORKFLOW-RELEASE')

// version.ts 側の相対解決（src / dist で同じ 2 階層上）と独立に組んだ manifest パス。version.ts を src 直下から動かす変更を検知する。
const manifestPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../.claude-plugin/plugin.json',
)

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('readVersion', () => {
  it('同梱の plugin.json の version を返す', async () => {
    await explains('バージョンを取得する `readVersion` のテストです。同梱の `plugin.json` の `version` を返し、`x.y.z` の形になっていることを確認します。')
    // リテラル固定にしない（リリースの bump でテストを壊さない）。
    const expected = givenStepSync('同梱の plugin.json に version がある', () => loadVersionFromPluginJson(manifestPath))
    const version = whenStepSync('同梱のバージョンを読む', () => readVersion())
    thenStepSync('バージョンが plugin.json の version と同じで、x.y.z の形になっている', () => {
      expect(version).toBe(expected)
      expect(version).toMatch(/^\d+\.\d+\.\d+/)
    })
  })
})

describe('pluginRoot', () => {
  it('CLAUDE_PLUGIN_ROOT が別のディレクトリでも、ソースからの相対位置のプラグインのルートを返す', async () => {
    await explains('プラグインのルートを求める `pluginRoot` のテストです。`CLAUDE_PLUGIN_ROOT` に別のディレクトリを設定しても、その値を使わず、ソースファイルからの相対位置にあるプラグインのルートを返すことを確認します。')
    givenStepSync('CLAUDE_PLUGIN_ROOT に別のディレクトリが設定されている', () => {
      vi.stubEnv('CLAUDE_PLUGIN_ROOT', path.join(path.dirname(manifestPath), 'elsewhere'))
    })
    const root = whenStepSync('プラグインのルートを求める', () => pluginRoot())
    thenStepSync('ルートがソースからの相対位置のプラグインのルートになっている', () => {
      expect(root).toBe(path.resolve(path.dirname(manifestPath), '..'))
    })
  })
})

describe('loadVersionFromPluginJson', () => {
  it('有効な plugin.json から、version の文字列を返す', async () => {
    await explains('`plugin.json` から version を読み取る `loadVersionFromPluginJson` のテストです。有効な `plugin.json` を渡した場合に、`x.y.z` の形の `version` を返すことを確認します。')
    const target = givenStepSync('有効な plugin.json がある', () => manifestPath)
    const version = whenStepSync('plugin.json から version を読む', () => loadVersionFromPluginJson(target))
    thenStepSync('version が x.y.z の形になっている', () => {
      expect(version).toMatch(/^\d+\.\d+\.\d+/)
    })
  })

  it('JSON として読めないファイルなら、undefined を返す', async () => {
    await explains('`plugin.json` から version を読み取る `loadVersionFromPluginJson` のテストです。JSON として解釈できないファイルを渡した場合に、`undefined` を返すことを確認します。')
    const target = givenStepSync('JSON として読めないファイルがある', () => path.join(pluginRoot(), 'cli/src/version.ts'))
    const version = whenStepSync('ファイルから version を読む', () => loadVersionFromPluginJson(target))
    thenStepSync('version が undefined になっている', () => {
      expect(version).toBeUndefined()
    })
  })

  it('version のキーを持たない JSON なら、undefined を返す', async () => {
    await explains('`plugin.json` から version を読み取る `loadVersionFromPluginJson` のテストです。`version` のキーを含まない JSON ファイルを渡した場合に、`undefined` を返すことを確認します。')
    const target = givenStepSync('version のキーを持たない JSON がある', () => path.join(pluginRoot(), 'cli/tsconfig.json'))
    const version = whenStepSync('ファイルから version を読む', () => loadVersionFromPluginJson(target))
    thenStepSync('version が undefined になっている', () => {
      expect(version).toBeUndefined()
    })
  })

  it('ファイルが存在しなければ、undefined を返す', async () => {
    await explains('`plugin.json` から version を読み取る `loadVersionFromPluginJson` のテストです。存在しないファイルのパスを渡した場合に、`undefined` を返すことを確認します。')
    const target = givenStepSync('存在しないファイルのパスがある', () => path.join(pluginRoot(), 'no-such.json'))
    const version = whenStepSync('ファイルから version を読む', () => loadVersionFromPluginJson(target))
    thenStepSync('version が undefined になっている', () => {
      expect(version).toBeUndefined()
    })
  })
})
