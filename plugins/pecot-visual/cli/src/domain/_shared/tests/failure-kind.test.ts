/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { failureKindOf } from '../failure-kind.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-COMMON')

describe('failureKindOf', () => {
  it('失敗の種類の一覧に存在する名前は、そのまま返す', async () => {
    await explains('失敗の名前を、記録する失敗の種類へ変換する `failureKindOf` のテストです。一覧に存在する名前（`theme-tag-required`）を渡した場合に、同じ名前を返すことを確認します。')
    const name = givenStepSync<Parameters<typeof failureKindOf>[0]>('失敗の種類の一覧に存在する名前がある', () => 'theme-tag-required')
    const kind = whenStepSync('その名前を失敗の種類に変換する', () => failureKindOf(name))
    thenStepSync('同じ名前を返す', () => {
      expect(kind).toBe('theme-tag-required')
    })
  })

  it('CLI だけが使う名前は、unknown に変換する', async () => {
    await explains('失敗の名前を、記録する失敗の種類へ変換する `failureKindOf` のテストです。一覧に存在しない、CLI だけが使う名前（`missing-option`）を渡した場合に、`unknown` を返すことを確認します。')
    const name = givenStepSync<Parameters<typeof failureKindOf>[0]>('失敗の種類の一覧に存在しない、CLI だけが使う名前がある', () => 'missing-option')
    const kind = whenStepSync('その名前を失敗の種類に変換する', () => failureKindOf(name))
    thenStepSync('unknown を返す', () => {
      expect(kind).toBe('unknown')
    })
  })
})
