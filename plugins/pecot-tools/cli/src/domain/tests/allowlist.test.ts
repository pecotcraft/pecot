/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { PROFILE_INPUT, REGION_INPUT } from '../allowlist.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

testFeature('PT-MCP-COMMON')

describe('共通入力', () => {
  it('profile の入力は、英数字と _ . - を受け付け、それ以外の文字を拒否する', async () => {
    await explains('全ツールに共通の入力 `PROFILE_INPUT` のテストです。`dev-account.1` は受け付け、空白を含む `dev account` は拒否し、フラグが `--profile` で必須でないことを確認します。')
    const profileInput = givenStepSync('共通入力の profile の宣言がある', () => PROFILE_INPUT)
    const accepted = whenStepSync('正しい profile 名を検証する', () => profileInput.pattern?.test('dev-account.1'))
    const rejected = whenStepSync('空白を含む profile 名を検証する', () => profileInput.pattern?.test('dev account'))
    thenStepSync('正しい名前は受け付け、空白を含む名前は拒否し、フラグは --profile で必須にならない', () => {
      expect(accepted).toBe(true)
      expect(rejected).toBe(false)
      expect(profileInput.awsFlag).toBe('--profile')
      expect(profileInput.required).toBe(false)
    })
  })

  it('region の入力は、AWS のリージョン表記だけを受け付ける', async () => {
    await explains('全ツールに共通の入力 `REGION_INPUT` のテストです。`ap-northeast-1` や先頭が 4 文字の `eusc-de-east-1` は受け付け、`tokyo` のような不正な表記は拒否し、フラグが `--region` であることを確認します。')
    const regionInput = givenStepSync('共通入力の region の宣言がある', () => REGION_INPUT)
    const verdicts = whenStepSync('リージョン名を検証する', () => ({
      tokyo: regionInput.pattern?.test('ap-northeast-1'),
      gov: regionInput.pattern?.test('us-gov-west-1'),
      // European Sovereign Cloud は先頭が 4 文字。2 文字固定だと入力検証エラーで弾かれる。
      sovereign: regionInput.pattern?.test('eusc-de-east-1'),
      invalid: regionInput.pattern?.test('tokyo'),
      truncated: regionInput.pattern?.test('ap-northeast-'),
    }))
    thenStepSync('正しい表記は受け付け、不正な表記は拒否し、フラグは --region になる', () => {
      expect(verdicts).toEqual({ tokyo: true, gov: true, sovereign: true, invalid: false, truncated: false })
      expect(regionInput.awsFlag).toBe('--region')
    })
  })
})
