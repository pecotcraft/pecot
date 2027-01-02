/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { JSON_NULL } from '../json-null.js'

testFeature('PW-MCP-COMMON')

describe('JSON_NULL', () => {
  it('JSON に変換すると、undefined のように落ちず null になる', async () => {
    await explains('JSON の `null` を表す定数 `JSON_NULL` のテストです。`JSON.stringify` で変換した場合に、`undefined` の値はキーごと省かれる一方、`JSON_NULL` は `null` として出力されることを確認します。')
    const value = givenStepSync('JSON_NULL の値と undefined の値を持つオブジェクトがある', () => ({ a: JSON_NULL, b: undefined }))
    const text = whenStepSync('オブジェクトを JSON の文字列に変換する', () => JSON.stringify(value))
    thenStepSync('undefined の値はキーごと省かれ、JSON_NULL は null として出力される', () => {
      expect(text).toBe('{"a":null}')
    })
  })
})
