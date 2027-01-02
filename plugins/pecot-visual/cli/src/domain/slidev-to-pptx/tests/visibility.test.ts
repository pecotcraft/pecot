/**
@module-tag component
*/
/* eslint-disable unicorn/name-replacements -- 対象実体名の踏襲 */
import { describe, expect, it } from 'vitest'

import { slideVisibleFunctionSource, slidevReadyFunctionSource, readSlidevHasNextFn } from '../visibility.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_CONVERT')

describe('slideVisibleFunctionSource', () => {
  it('定数の値は、引数 el を取るアロー関数の文字列で、getComputedStyle を含む', async () => {
    await explains('ブラウザで実行する関数の文字列 `slideVisibleFunctionSource` のテストです。値が文字列で、`(el) => {` で始まり、`getComputedStyle` を含むことを確認します。')
    const source = givenStepSync('ブラウザで実行する関数の文字列が定義されている', () => slideVisibleFunctionSource)
    const kind = whenStepSync('文字列の型を調べる', () => typeof source)
    thenStepSync('文字列であり、関数の形で始まり、期待する語を含む', () => {
      expect(kind).toBe('string')
      expect(source.startsWith('(el) => {')).toBe(true)
      expect(source).toContain('getComputedStyle')
    })
  })
})

describe('slidevReadyFunctionSource', () => {
  it('定数の値は、引数の無いアロー関数の文字列で、.slidev-page を含む', async () => {
    await explains('ブラウザで実行する関数の文字列 `slidevReadyFunctionSource` のテストです。値が文字列で、`() => {` で始まり、`.slidev-page` を含むことを確認します。')
    const source = givenStepSync('ブラウザで実行する関数の文字列が定義されている', () => slidevReadyFunctionSource)
    const kind = whenStepSync('文字列の型を調べる', () => typeof source)
    thenStepSync('文字列であり、関数の形で始まり、期待する語を含む', () => {
      expect(kind).toBe('string')
      expect(source.startsWith('() => {')).toBe(true)
      expect(source).toContain('.slidev-page')
    })
  })
})

describe('readSlidevHasNextFn', () => {
  it('定数の値は、引数の無いアロー関数の文字列で、$$slidev-context を含む', async () => {
    await explains('ブラウザで実行する関数の文字列 `readSlidevHasNextFn` のテストです。値が文字列で、`() => {` で始まり、`$$slidev-context` を含むことを確認します。')
    const source = givenStepSync('ブラウザで実行する関数の文字列が定義されている', () => readSlidevHasNextFn)
    const kind = whenStepSync('文字列の型を調べる', () => typeof source)
    thenStepSync('文字列であり、関数の形で始まり、期待する語を含む', () => {
      expect(kind).toBe('string')
      expect(source.startsWith('() => {')).toBe(true)
      expect(source).toContain('$$slidev-context')
    })
  })
})
/* eslint-enable unicorn/name-replacements */
