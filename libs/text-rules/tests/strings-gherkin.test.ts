/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { at, lint, sentence } from './helpers/strings.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../tools/living-docs/src/vitest/step.js'
import { explains } from './helpers/explains.js'
import { testFeature } from './helpers/test-feature.js'

testFeature('TEXT_RULES-COMMAND-PECOT_TEXT_LINT')

describe('strings plugin: Gherkin', () => {
  it('Rule・Background・Examples の名前と、複数行の説明と、* の step の違反を、元のファイルの行と桁で返す', async () => {
    await explains('`.feature` のファイルから文を取り出す strings plugin のテストです。Rule・Background・Scenario Outline の Examples の名前、2 行の説明、`*` で始まる step に違反がある場合に、それぞれの行と桁で指摘を返すことを確認します。')
    const source = givenStepSync('.feature のいろいろな位置に違反の文がある', () => [
      'Feature: 名前',
      '  1 行目の説明です。',
      `  ${sentence}`,
      '',
      `  Rule: ${sentence}`,
      '',
      '    Background:',
      `      * ${sentence}`,
      '',
      '    Scenario Outline: 例の名前',
      '      Given <値> がある',
      '',
      `      Examples: ${sentence}`,
      '        | 値 |',
      '        | 1 |',
      '',
    ].join('\n'))
    const actual = await whenStep('.feature を規則にかける', () => lint(source, '.feature'))
    thenStepSync('指摘の位置が期待どおりになる', () => {
      expect(actual).toEqual([at(3, 3), at(5, 9), at(8, 9), at(13, 17)])
    })
  })

  it('# だけの行と名前の無い Background は、段落として取り出さない', async () => {
    await explains('`.feature` のファイルから文を取り出す strings plugin のテストです。本文の無いコメントの行と、名前の無い Background を渡した場合に、指摘が 1 つも返らないことを確認します。')
    const source = givenStepSync('本文の無いコメントと名前の無い Background がある', () => '#\nFeature: 名前\n\n  Background:\n    Given 前提がある\n')
    const actual = await whenStep('.feature を規則にかける', () => lint(source, '.feature'))
    thenStepSync('空になる', () => {
      expect(actual).toEqual([])
    })
  })
})
