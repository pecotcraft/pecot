/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { EXCLUDED_RULE_IDS, PRESET_NAMES } from '../index.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tools/living-docs/src/vitest/step.js'
import { explains } from './helpers/explains.js'
import { testFeature } from './helpers/test-feature.js'

testFeature('TEXT_RULES-LIBRARY-LINT_TEXT')

describe('公開 API の定数', () => {
  it('公開 API の PRESET_NAMES は、契約で決めた 2 つの preset を、決めた順で含む', async () => {
    await explains('公開 API の定数 `PRESET_NAMES` のテストです。契約で決めた 2 つの textlint の preset 名が、決めた順で含まれることを確認します。')
    const names = givenStepSync('公開 API が preset 名の一覧を公開している', () => PRESET_NAMES)
    const actual = whenStepSync('preset 名の一覧を配列として取得する', () => [...names])
    thenStepSync('契約で決めた 2 つの preset 名が、決めた順で並んでいる', () => {
      expect(actual).toEqual([
        '@textlint-ja/textlint-rule-preset-ai-writing',
        'textlint-rule-preset-ja-technical-writing',
      ])
    })
  })

  it('公開 API の EXCLUDED_RULE_IDS は、ja-no-mixed-period だけを含む', async () => {
    await explains('公開 API の定数 `EXCLUDED_RULE_IDS` のテストです。除外する規則の ID が `ja-no-mixed-period` だけであることを確認します。')
    const excluded = givenStepSync('公開 API が除外する規則の ID の集合を公開している', () => EXCLUDED_RULE_IDS)
    const ids = whenStepSync('除外する規則の ID を配列として取得する', () => [...excluded])
    thenStepSync('除外する規則の ID は ja-no-mixed-period だけになっている', () => {
      expect(ids).toEqual(['ja-no-mixed-period'])
    })
  })
})
