import { describe, expect, it } from 'vitest'
import { loadFilterRule } from '../src/filters.js'
import { at, lint, sentence } from './helpers/strings.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../interface-spec/src/vitest/step.js'
import { explains } from './helpers/explains.js'

const DISABLE = '<!-- textlint-disable -->'
const ENABLE = '<!-- textlint-enable -->'

describe('textlint-disable のコメント', () => {
  it.each([
    ['.vue のブロックの外のコメント', '.vue', `${DISABLE}\n<template>\n  <p>${sentence}</p>\n</template>\n${ENABLE}\n<script>\nconst a = '${sentence}'\n</script>\n`, at(7, 12)],
    ['.vue の style のコメント', '.vue', `<style>\n/* ${DISABLE} */\n/* ${sentence} */\n/* ${ENABLE} */\n/* ${sentence} */\n</style>\n`, at(5, 4)],
    ['.feature の説明が続くコメント', '.feature', `# 引用 ${DISABLE}\nFeature: ${sentence}\n\n  # 引用の終わり ${ENABLE}\n  Scenario: ${sentence}\n`, at(5, 13)],
    ['.py の # のコメント', '.py', `# ${DISABLE}\na = "${sentence}"\n# ${ENABLE}\nb = "${sentence}"\n`, at(4, 6)],
  ])('%s で範囲を無効にすると、その後ろの指摘だけを返す', async (name, extension, text, hit) => {
    await explains(`検査を無効にするコメントのテストです。\`${name}\` で範囲を無効にしたとき、その後ろの指摘だけを返すことを確認します。`)
    const source = givenStepSync('無効にした範囲の中と後ろに違反がある', () => text)
    const actual = await whenStep('規則にかける', () => lint(source, extension))
    thenStepSync('範囲の後ろの指摘だけになる', () => {
      expect(actual).toEqual([hit])
    })
  })

  it.each([
    ['.py の文字列', '.py', `a = "例 ${DISABLE}"\nb = "${sentence}"\n`, at(2, 6)],
    ['.feature の Scenario の名前', '.feature', `Feature: 例 ${DISABLE}\n  Scenario: ${sentence}\n`, at(2, 13)],
  ])('%s に記載した textlint-disable は、コメントではないので、検査を無効にしない', async (name, extension, text, hit) => {
    await explains(`検査を無効にするコメントのテストです。\`${name}\` に \`textlint-disable\` を記載した場合に、後ろの違反の指摘を返すことを確認します。`)
    const source = givenStepSync('コメントではない場所に textlint-disable がある', () => text)
    const actual = await whenStep('規則にかける', () => lint(source, extension))
    thenStepSync('後ろの違反の指摘が返る', () => {
      expect(actual).toEqual([hit])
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
