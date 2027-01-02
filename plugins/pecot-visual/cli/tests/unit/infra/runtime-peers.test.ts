/**
@module-tag component
*/
// 実行時依存の manifest が完全一致で書いた peer の版と、依存ルートの実体の版が一致することのチェック。
// 範囲の外の版が root に載る原因は、推移依存の別の版の hoist（uuid を overrides で揃えている理由）。

/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはリポジトリ内の追跡ファイルと install 済み manifest のみ */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

testFeature('PV-ALL-RUNTIME_ENVIRONMENT')

// tests/unit/infra → cli/
const CLI_ROOT = path.resolve(import.meta.dirname, '..', '..', '..')
const PLUGIN_ROOT = path.resolve(CLI_ROOT, '..')
const REPO_ROOT = path.resolve(PLUGIN_ROOT, '..', '..')
const RUNTIME_MANIFEST = path.join(PLUGIN_ROOT, 'assets', 'slidev', 'runtime', 'package.json')
const DEPENDENCY_ROOT = path.join(REPO_ROOT, 'node_modules')

/**
テーマが peerDependencies として要求する 11 件。theme-declaration.md の決まりで、manifest が完全一致の版で持つ。
*/
const PEER_NAMES: readonly string[] = [
  '@shikijs/langs',
  '@shikijs/themes',
  '@slidev/client',
  '@slidev/types',
  '@vueuse/core',
  'dayjs',
  'html2canvas',
  'lodash-es',
  'shiki',
  'uuid',
  'vue',
]

const EXACT_VERSION = /^\d+\.\d+\.\d+$/u

/**
JSON ファイルの `version` と `dependencies` を読む。無ければ `exists` を偽にして返す（呼び出したテストの Then が未 install として失敗させる）。
*/
function readJson(file: string): { readonly file: string, readonly exists: boolean, readonly version?: string, readonly dependencies?: Readonly<Record<string, string>> } {
  if (!existsSync(file)) return { file, exists: false }
  // eslint-disable-next-line no-restricted-syntax -- JSON.parse 戻りの narrowing
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as { version?: string, dependencies?: Record<string, string> }
  return { file, exists: true, ...parsed }
}

describe('manifest の peer と依存ルートの版', () => {
  it('テーマの peer 11 件は、完全一致の版で書かれている', async () => {
    await explains('実行時依存の `package.json` に書かれた、テーマの peer 11 件のテストです。11 件のすべてが `1.2.3` の形の完全一致の版で宣言されていることを確認します。')
    const { peerNames, runtime } = givenStepSync('実行時依存の package.json に、テーマの peer 11 件が書かれている', () => ({ peerNames: PEER_NAMES, runtime: readJson(RUNTIME_MANIFEST) }))
    const notExact = whenStepSync('完全一致でない peer を集める', () => {
      const dependencies = new Map(Object.entries(runtime.dependencies ?? {}))
      return peerNames
        .filter(name => !EXACT_VERSION.test(dependencies.get(name) ?? ''))
        .map(name => `${name}: ${dependencies.get(name) ?? '(宣言なし)'}`)
    })

    thenStepSync('実行時依存の package.json が存在し、11 件のすべてが完全一致の版で宣言されている', () => {
      expect(runtime.exists, `未 install または不在: ${runtime.file}`).toBe(true)
      expect(notExact, `完全一致の版でない peer:\n${notExact.join('\n')}`).toEqual([])
    })
  })

  it('peer 11 件の版は、依存ルートの node_modules/<name>/package.json の版と一致する', async () => {
    await explains('実行時依存の `package.json` と、依存ルートの `node_modules` にある、テーマの peer 11 件のテストです。11 件のすべてで、宣言した版と実際にインストールされた版が一致することを確認します。')
    const { peerNames, runtime } = givenStepSync('実行時依存の package.json に宣言した、テーマの peer 11 件と、依存ルートにインストールされた同じ名前のパッケージがある', () => ({ peerNames: PEER_NAMES, runtime: readJson(RUNTIME_MANIFEST) }))
    const { installed, mismatches } = whenStepSync('宣言した版と依存ルートの版が食い違う peer を集める', () => {
      const dependencies = new Map(Object.entries(runtime.dependencies ?? {}))
      const installed = peerNames.map(name => ({ name, ...readJson(path.join(DEPENDENCY_ROOT, ...name.split('/'), 'package.json')) }))
      const mismatches = installed
        .map(({ name, version }) => ({ name, declared: dependencies.get(name), actual: version }))
        .filter(({ declared, actual }) => declared !== actual)
        .map(({ name, declared = '(宣言なし)', actual = '(版なし)' }) => `${name}: manifest=${declared} / 依存ルート=${actual}`)
      return { installed, mismatches }
    })

    thenStepSync('実行時依存と各 peer の package.json が存在し、11 件のすべてで、宣言した版とインストールされた版が一致する', () => {
      expect(runtime.exists, `未 install または不在: ${runtime.file}`).toBe(true)
      for (const { exists, file } of installed) {
        expect(exists, `未 install または不在: ${file}`).toBe(true)
      }
      expect(mismatches, `版が食い違っている peer:\n${mismatches.join('\n')}`).toEqual([])
    })
  })
})
