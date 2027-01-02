/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { loadFilterRule } from '../src/filters.js'
import { lintText } from '../src/lint-text.js'
import { at, lint, sentence } from './helpers/strings.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../tools/living-docs/src/vitest/step.js'
import { explains } from './helpers/explains.js'
import { testFeature } from './helpers/test-feature.js'

testFeature('TEXT_RULES-LIBRARY-LINT_TEXT')

const DISABLE = '<!-- textlint-disable -->'
const LONG = `${'設定の一覧を順に確認し、'.repeat(3)}${'x'.repeat(80)}。`
const ENABLE = '<!-- textlint-enable -->'

describe('textlint-disable のコメント', () => {
  it.each([
    ['.vue のブロックの外のコメント', '.vue', `${DISABLE}\n<template>\n  <p>${sentence}</p>\n</template>\n${ENABLE}\n<script>\nconst a = '${sentence}'\n</script>\n`, at(7, 12)],
    ['.vue の style のコメント', '.vue', `<style>\n/* ${DISABLE} */\n/* ${sentence} */\n/* ${ENABLE} */\n/* ${sentence} */\n</style>\n`, at(5, 4)],
    ['.feature の説明が続くコメント', '.feature', `# 引用 ${DISABLE}\nFeature: ${sentence}\n\n  # 引用の終わり ${ENABLE}\n  Scenario: ${sentence}\n`, at(5, 13)],
    ['.feature の説明の間のコメント', '.feature', `Feature: 名前\n  ${sentence}\n  # ${DISABLE}\n  ${sentence}\n  # ${ENABLE}\n`, at(2, 3)],
    ['.py の # のコメント', '.py', `# ${DISABLE}\na = "${sentence}"\n# ${ENABLE}\nb = "${sentence}"\n`, at(4, 6)],
  ])('%s で範囲を無効にすると、その外の指摘だけを返す', async (name, extension, text, hit) => {
    await explains(`検査を無効にするコメントのテストです。\`${name}\` で範囲を無効にしたとき、その外の指摘だけを返すことを確認します。`)
    const source = givenStepSync('無効にした範囲の中と外に違反がある', () => text)
    const actual = await whenStep('規則にかける', () => lint(source, extension))
    thenStepSync('範囲の外の指摘だけになる', () => {
      expect(actual).toEqual([hit])
    })
  })

  it.each([
    ['.py の文字列', '.py', `a = "例 ${DISABLE}"\nb = "${sentence}"\n`, at(2, 6)],
    ['.feature のコメントのバッククォート', '.feature', `# \`${DISABLE}\` の例\nFeature: ${sentence}\n`, at(2, 10)],
    ['.vue の style のコメントのバッククォート', '.vue', `<style>\n/* \`${DISABLE}\` の例 */\n/* ${sentence} */\n</style>\n`, at(3, 4)],
    ['.feature の Scenario の名前', '.feature', `Feature: 例 ${DISABLE}\n  Scenario: ${sentence}\n`, at(2, 13)],
  ])('%s に記載した textlint-disable は、文章として扱い、検査を無効にしない', async (name, extension, text, hit) => {
    await explains(`検査を無効にするコメントのテストです。\`${name}\` に \`textlint-disable\` を記載した場合に、後ろの違反の指摘を返すことを確認します。`)
    const source = givenStepSync('文章の中に textlint-disable がある', () => text)
    const actual = await whenStep('規則にかける', () => lint(source, extension))
    thenStepSync('後ろの違反の指摘が返る', () => {
      expect(actual).toEqual([hit])
    })
  })

  it.each([
    ['前の行に句点が無い', `// 引用は次のとおりです\n// ${DISABLE}\n// ${LONG}\n// ${ENABLE}\n`, []],
    ['範囲の中の行に句点が無い', `// ${DISABLE}\n// 引用の題\n// ${ENABLE}\n// ${LONG}\n`, [4]],
  ])('続いた行の // のコメントで%s場合も、無効にした範囲の前後の行を、別の文として検査する', async (name, text, lines) => {
    await explains(`検査を無効にするコメントのテストです。続いた行の \`//\` のコメントで、\`${name}\` 場合に、範囲の前後の行を 1 つの文につなげないことを確認します。`)
    const source = givenStepSync('コメントの行が続いている', () => text)
    const actual = await whenStep('規則にかける', () => lint(source, '.ts', 'sentence-length'))
    thenStepSync('範囲の外の指摘だけになる', () => {
      expect(actual.map(hit => hit.line)).toEqual(lines)
    })
  })

  it('閉じていない HTML コメントに空白が多くあっても、すぐに検査を終える', async () => {
    await explains('検査を無効にするコメントのテストです。閉じていない HTML コメントに語が 60 個ある Markdown を渡した場合に、時間切れにならず、指摘が 0 件になることを確認します。')
    const text = givenStepSync('閉じていない HTML コメントを持つ HTML ブロックがある', () => `<details>\n<!-- ${'word '.repeat(60)}\n\n-->\n</details>\n`)
    const findings = await whenStep('規則にかける', () => lintText(text, 'markdown'))
    thenStepSync('指摘が無い', () => {
      expect(findings).toEqual([])
    })
  })
})

describe('loadFilterRule', () => {
  it('関数ではないモジュールを読み込むと、TypeError を投げる', async () => {
    await explains('フィルターを読み込む `loadFilterRule` のテストです。関数ではないモジュール `yaml` を読み込んだ場合に、`TypeError` で失敗することを確認します。')
    const name = givenStepSync('関数ではないモジュール yaml がある', () => 'yaml')
    const failure = whenStepSync('モジュールを読み込んで、失敗を受け取る', () => {
      try {
        loadFilterRule(name)
      }
      catch (error) {
        return error
      }
      return new Error('読み込みが失敗しませんでした')
    })
    thenStepSync('TypeError になる', () => {
      expect(failure).toBeInstanceOf(TypeError)
    })
  })
})
