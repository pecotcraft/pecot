/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { InvalidValueError } from '../errors.js'
import { JSON_NULL } from '../json-null.js'
import { isJsonObject, jsonField, parseJsonText, tryParseJsonText } from '../json.js'

testFeature('PW-MCP-COMMON')

describe('isJsonObject', () => {
  it('配列・null・文字列などを渡すと false、プレーンなオブジェクトを渡すと true を返す', async () => {
    await explains('値が JSON のオブジェクトかどうかを判定する、`isJsonObject` のテストです。プレーンなオブジェクトの場合は `true`、配列・`null`・文字列・数値・真偽値などの場合は `false` を返すことを確認します。')
    const values = givenStepSync('プレーンなオブジェクト 2 つと、配列・null・文字列などの値がある', () => ({
      objects: [{ a: 1 }, {}],
      others: [JSON_NULL, undefined, [1], 'text', 5, true],
    }))
    const judged = whenStepSync('それぞれの値が JSON のオブジェクトかを判定する', () => ({
      objects: values.objects.map(value => isJsonObject(value)),
      others: values.others.map(value => isJsonObject(value)),
    }))
    thenStepSync('プレーンなオブジェクトだけを true と判定する', () => {
      for (const isObject of judged.objects) expect(isObject).toBe(true)
      for (const isObject of judged.others) expect(isObject).toBe(false)
    })
  })
})

describe('jsonField', () => {
  it('自身のキーの値を返し、キーが存在しない場合やオブジェクトでない場合は undefined を返す', async () => {
    await explains('JSON のオブジェクトからキーの値を取り出す、`jsonField` のテストです。存在するキーは値（`null` を含む）を返し、存在しないキーや、オブジェクトでない値を渡した場合は `undefined` を返すことを確認します。')
    const object = givenStepSync('キー a に 1、キー b に null を持つオブジェクトがある', () => ({ a: 1, b: JSON_NULL }))
    const fields = whenStepSync('存在するキー・存在しないキーと、オブジェクトでない値のキーを読む', () => ({
      a: jsonField(object, 'a'),
      b: jsonField(object, 'b'),
      missing: jsonField({ a: 1 }, 'missing'),
      others: [JSON_NULL, undefined, [1], 'text'].map(value => jsonField(value, 'a')),
    }))
    thenStepSync('存在するキーは値を返し、ほかは undefined を返す', () => {
      expect(fields.a).toBe(1)
      expect(fields.b).toBe(JSON_NULL)
      expect(fields.missing).toBeUndefined()
      for (const result of fields.others) expect(result).toBeUndefined()
    })
  })

  it('継承されたキー（toString など）は読まない', async () => {
    await explains('JSON のオブジェクトからキーの値を取り出す、`jsonField` のテストです。`toString` や `__proto__` のような継承されたキーを指定した場合に、`undefined` を返すことを確認します。')
    const keys = givenStepSync('継承されたキー toString と __proto__ がある', () => ['toString', '__proto__'])
    const fields = whenStepSync('空のオブジェクトから、それぞれのキーを読む', () => keys.map(key => jsonField({}, key)))
    thenStepSync('どちらも undefined を返す', () => {
      for (const result of fields) expect(result).toBeUndefined()
    })
  })
})

describe('parseJsonText / tryParseJsonText', () => {
  it('JSON 文字列を渡すと、パースした値を返す', async () => {
    await explains('JSON 文字列をパースする、`parseJsonText` と `tryParseJsonText` のテストです。正しい JSON 文字列を渡した場合に、どちらも JSON の `null` を `JSON_NULL` に変換した値を返すことを確認します。')
    const texts = givenStepSync('null を含む JSON の文字列と、配列の JSON の文字列がある', () => ({ object: '{"a": [1, null]}', array: '[1]' }))
    const parsed = whenStepSync('2 つの関数で、それぞれの文字列をパースする', () => ({
      object: parseJsonText(texts.object),
      array: tryParseJsonText(texts.array),
    }))
    thenStepSync('null を JSON_NULL に変換した値を返す', () => {
      expect(parsed.object).toEqual({ a: [1, JSON_NULL] })
      expect(parsed.array).toEqual([1])
    })
  })

  it('構文が不正な場合は、parseJsonText が InvalidValueError を投げ、tryParseJsonText が undefined を返す', async () => {
    await explains('JSON 文字列をパースする、`parseJsonText` と `tryParseJsonText` のテストです。構文が不正な文字列を渡した場合に、前者は `InvalidValueError` の例外が発生し、後者は `undefined` を返すことを確認します。')
    const text = givenStepSync('構文の誤った文字列 not json がある', () => 'not json')
    const parsed = whenStepSync('2 つの関数で、文字列をパースする', () => ({
      strict: outcomeOf(() => parseJsonText(text)),
      tried: tryParseJsonText(text),
    }))
    thenStepSync('parseJsonText は InvalidValueError の例外を発生させ、tryParseJsonText は undefined を返す', () => {
      expect(() => replay(parsed.strict)).toThrow(InvalidValueError)
      expect(parsed.tried).toBeUndefined()
    })
  })
})
