/**
@module-tag component
*/
// DECK_LINT_RULE_IDS が本体の deck lint プラグインの規則と一致することと、宣言の無いテーマの既定値の規則数を固定する。
// プラグインと設定は import せず、ファイルを読んで確かめる。

import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { DECK_LINT_RULE_IDS, REFERENCE_FREE_RULE_IDS } from '../../../src/domain/slidev-theme/deck-lint-rules.js'
import { DEFAULT_THEME_DECLARATION } from '../../../src/domain/slidev-theme/defaults.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

testFeature('PV-MCP-SLIDE_LINT')

// tests/unit/domain → plugins/pecot-visual
const PLUGIN_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..')
const SLIDEV_ASSETS = path.join(PLUGIN_ROOT, 'assets', 'slidev')
const CONFIG_PATH = path.join(SLIDEV_ASSETS, 'deck-lint.config.js')
const ESLINT_PLUGINS = path.join(SLIDEV_ASSETS, 'scripts', 'eslint')

const RULE_LINE = /'([a-z-]+\/[a-z-]+)'\s*:\s*'(?:error|warn|off)'/gu

// 設定の項目を読む関数。規則の実装がこれらを（直接でも、読み込み用の util 経由でも）使うと、宣言が無いと働かない。
const SETTINGS_READERS = ['readThemeSettings', 'loadLayoutReference', 'loadConstraintsFor']

const SIX_READERS: ReadonlySet<string> = new Set([
  'slidev-pages-lint/no-unknown-props',
  'slidev-pages-lint/validate-clicks',
  'slidev-pages-lint/require-matching-length',
  'slidev-pages-lint/no-missing-marker-cell',
  'slidev-pages-lint/no-scaled-drawio',
  'text-constraints/max-chars',
])

// 宣言で指定できず、常に動く規則
const FIXED_RULE = 'slidev-pages-lint/valid-frontmatter'

function compare(a: string, b: string): number {
  return a.localeCompare(b)
}

/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは本体のプラグインの固定パスだけ */
function ruleSource(id: string): string {
  const [plugin = '', rule = ''] = id.split('/', 2)
  return readFileSync(path.join(ESLINT_PLUGINS, plugin, 'lib', 'rules', `${rule}.ts`), 'utf8')
}

function isReadingSettings(id: string): boolean {
  const source = ruleSource(id)
  return SETTINGS_READERS.some(reader => source.includes(reader))
}

describe('DECK_LINT_RULE_IDS', () => {
  it('テーマの宣言で指定できる規則の一覧が、valid-frontmatter を除く本体の lint プラグインの 15 個の規則と一致する', async () => {
    await explains('`DECK_LINT_RULE_IDS` のテストです。本体の 2 つのプラグインの推奨設定から `valid-frontmatter` を除いた 15 個の規則名と、一覧が順序を除いて一致することを確認します。')
    const plugins = givenStepSync('本体の lint プラグイン slidev-pages-lint と text-constraints がある', () => ['slidev-pages-lint', 'text-constraints'])
    const fromPlugins = whenStepSync('プラグインの推奨設定から規則名を読む', () => plugins.flatMap((plugin) => {
      const text = readFileSync(path.join(ESLINT_PLUGINS, plugin, 'index.ts'), 'utf8')
      const recommended = text.slice(text.indexOf('configs.recommended'))
      return recommended.matchAll(RULE_LINE).map(match => match[1] ?? '').toArray()
    }).filter(id => id !== FIXED_RULE))
    thenStepSync('規則名が 15 個あり、一覧の内容が順序を除いて一致する', () => {
      expect(fromPlugins).toHaveLength(15)
      expect(DECK_LINT_RULE_IDS).toHaveLength(15)
      expect(DECK_LINT_RULE_IDS.toSorted(compare)).toEqual(fromPlugins.toSorted(compare))
    })
  })

  it('規則の一覧に、同じ規則名が重複して含まれない', async () => {
    await explains('`DECK_LINT_RULE_IDS` に同じ規則名が 2 回以上含まれないことを確認するテストです。')
    const ruleIds = givenStepSync('テーマの宣言で指定できる規則の一覧がある', () => DECK_LINT_RULE_IDS)
    const uniqueCount = whenStepSync('規則名の重複を除いた個数を数える', () => new Set(ruleIds).size)
    thenStepSync('個数が一覧の長さと同じになる', () => {
      expect(uniqueCount).toBe(DECK_LINT_RULE_IDS.length)
    })
  })

  it('deck-lint.config.js の固定の規則は valid-frontmatter だけで、ほかは受け取った rules を設定に使う', async () => {
    await explains('`deck-lint.config.js` のソースを読んで検証するテストです。固定の規則が `valid-frontmatter` の `error` だけで、`defineDeckLintConfig` だけを公開し、`pecot-theme.json` に依存しないことを確認します。')
    const configPath = givenStepSync('deck-lint.config.js がある', () => CONFIG_PATH)
    const text = whenStepSync('deck-lint.config.js を読む', () => readFileSync(configPath, 'utf8'))
    thenStepSync('固定の規則が valid-frontmatter だけで、defineDeckLintConfig だけを公開し、pecot-theme.json に依存しない', () => {
      expect(text.matchAll(RULE_LINE).map(match => match[0]).toArray()).toEqual([`'${FIXED_RULE}': 'error'`])
      expect(text).toContain('export function defineDeckLintConfig')
      expect(text).not.toContain('export default')
      expect(text).not.toContain('pecot-theme.json')
    })
  })
})

describe('REFERENCE_FREE_RULE_IDS', () => {
  it('宣言ファイルを持たないテーマの既定値は、設定を読まない 9 個の規則を、すべて error とした設定になる', async () => {
    await explains('`DEFAULT_THEME_DECLARATION` の lint の規則のテストです。`REFERENCE_FREE_RULE_IDS` の 9 個の規則が、すべて `error` として指定されていることを確認します。')
    const ruleIds = givenStepSync('設定を読まない規則の一覧と、宣言ファイルを持たないテーマの既定値がある', () => REFERENCE_FREE_RULE_IDS)
    const rules = whenStepSync('既定値の lint の規則を取り出す', () => DEFAULT_THEME_DECLARATION.lint.rules)
    thenStepSync('規則が 9 個あり、すべて error として指定されている', () => {
      expect(ruleIds).toHaveLength(9)
      expect(rules).toEqual(
        Object.fromEntries(ruleIds.map(id => [id, 'error'])),
      )
    })
  })

  it('設定を読まない規則の一覧は、全 15 個から設定を読む 6 個を除いたものと一致する', async () => {
    await explains('`REFERENCE_FREE_RULE_IDS` のテストです。`DECK_LINT_RULE_IDS` の 15 個から、設定の項目を読む 6 個を除いた規則名と、順序を除いて一致することを確認します。')
    const readers = givenStepSync('規則の一覧 15 個と、設定を読む 6 個の規則がある', () => SIX_READERS)
    const rest = whenStepSync('全 15 個から設定を読む 6 個を除く', () => DECK_LINT_RULE_IDS.filter(id => !readers.has(id)))
    thenStepSync('残りが、設定を読まない規則の一覧と順序を除いて一致する', () => {
      expect(REFERENCE_FREE_RULE_IDS.toSorted(compare)).toEqual(rest.toSorted(compare))
    })
  })

  it('設定を読むと定めた 6 個の規則は、実装でも設定の項目を読み込んでいる', async () => {
    await explains('`no-unknown-props` や `max-chars` など、設定を読むと定めた 6 個の規則の実装を調べるテストです。ソースに `readThemeSettings` などの読み込み関数が含まれていることを確認します。')
    const six = givenStepSync('設定を読むと定めた 6 個の規則がある', () => [...SIX_READERS])
    const readings = whenStepSync('6 個の規則のソースが設定を読むかを調べる', () => six.map(id => [id, isReadingSettings(id)]))
    thenStepSync('どの規則も設定を読み込んでいる', () => {
      expect(readings).toEqual(six.map(id => [id, true]))
    })
  })

  it('設定を読まない規則のうち textlint を除く 8 個は、実装でも設定の項目を読み込まない', async () => {
    await explains('`REFERENCE_FREE_RULE_IDS` から `text-constraints/textlint` を除いた 8 個の規則の実装を調べるテストです。ソースに設定を読み込む関数が含まれていないことを確認します。')
    const others = givenStepSync('設定を読まない規則から textlint を除いた規則がある', () => REFERENCE_FREE_RULE_IDS.filter(entry => entry !== 'text-constraints/textlint'))
    const readings = whenStepSync('8 個の規則のソースが設定を読むかを調べる', () => others.map(id => [id, isReadingSettings(id)]))
    thenStepSync('規則が 8 個あり、どの規則も設定を読み込まない', () => {
      expect(others).toHaveLength(8)
      expect(readings).toEqual(others.map(id => [id, false]))
    })
  })

  it('textlint 規則は項目の宣言を読むが、referencesDirectories が空の場合は何も報告しない', async () => {
    await explains('`text-constraints/textlint` の実装を調べるテストです。設定の読み込み関数を使っていることと、`referencesDirectories` が空の場合に `null` を返す処理がソースに含まれていることを確認します。')
    const ruleId = givenStepSync('textlint 規則がある', () => 'text-constraints/textlint')
    const source = whenStepSync('textlint 規則と constraint-loader のソースを調べる', () => ({
      reading: isReadingSettings(ruleId),
      loader: readFileSync(path.join(ESLINT_PLUGINS, 'text-constraints', 'lib', 'utils', 'constraint-loader.ts'), 'utf8'),
    }))
    thenStepSync('設定を読み、referencesDirectories が空の場合に null を返す処理がある', () => {
      expect(source.reading).toBe(true)
      expect(source.loader).toMatch(/referencesDirectories\.length === 0\)\s*\{\s*return null/u)
    })
  })
})
