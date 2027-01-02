/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { z } from 'zod'

import { normalizeInput } from '../input-schema.js'
import { ATTRIBUTES_INPUT } from './support.js'

testFeature('PW-MCP-COMMON')

const NOT_OWNED = { hasOwnRepo: false, hasOwnDirectory: false }

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- zod の型は変えられない
function normalized(shape: Readonly<Record<string, z.ZodType>>): ReturnType<typeof normalizeInput> {
  return normalizeInput(z.toJSONSchema(z.strictObject(shape), { io: 'input' }), 'issue edit', NOT_OWNED)
}

describe('normalizeInput', () => {
  it.for([
    { label: '印なし', owned: NOT_OWNED, names: ['text'] },
    { label: 'hasOwnRepo', owned: { hasOwnRepo: true, hasOwnDirectory: false }, names: ['repo', 'text'] },
    { label: 'hasOwnDirectory', owned: { hasOwnRepo: false, hasOwnDirectory: true }, names: ['directory', 'text'] },
  ])('共通の repo と directory は外し、自分の入力として持つ項目だけを残す（$label）', async ({ owned, names }) => {
    await explains('入力の JSON Schema を正規化する `normalizeInput` のテストです。`repo` と `directory` を持つスキーマの場合に、印の無い項目を `properties` と `required` から外すことを確認します。印（`hasOwnRepo`・`hasOwnDirectory`）のある項目は残します。')
    const schema = givenStepSync('repo と directory を持つスキーマがある', () => z.toJSONSchema(z.strictObject({ text: z.string(), repo: z.string(), directory: z.string() }), { io: 'input' }))
    const result = whenStepSync('スキーマを正規化する', () => normalizeInput(schema, 'issue edit', owned))
    thenStepSync('印の無い項目が properties と required から外れている', () => {
      expect(Object.keys(result.properties)).toEqual(names)
      expect(result.required).toEqual(names)
    })
  })

  it('オブジェクトの配列は、items の中の properties・anyOf の枝まで、キーと名前の順をそろえる', async () => {
    await explains('入力の JSON Schema を正規化する `normalizeInput` のテストです。オブジェクトの配列を持つ入力の場合に、`items` の中の `properties` や `anyOf` の枝まで、キーと名前の順が決まった順に並ぶことを確認します。')
    const shape = givenStepSync('オブジェクトの配列を持つ入力の形がある', () => ({ attributes: ATTRIBUTES_INPUT }))
    const properties = whenStepSync('入力のスキーマを正規化する', () => normalized(shape).properties)
    thenStepSync('properties のキーと名前の順がそろっている', () => {
      expect(JSON.stringify(properties)).toBe(JSON.stringify({
        attributes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Attribute name' },
              source: { type: 'string', enum: ['project', 'issue_field', 'issue'], description: 'Where the attribute lives' },
              value: {
                anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'array', items: { type: 'string' } }, { type: 'null' }],
                description: 'Value to write',
              },
            },
            required: ['name', 'value'],
            additionalProperties: false,
          },
          description: 'Attributes to write',
        },
      }))
    })
  })

  it.for([
    { name: 'properties の中', schema: z.strictObject({ m: z.string().max(1) }), message: 'issue edit: n: unsupported JSON Schema key maxLength' },
    { name: 'anyOf の枝の中', schema: z.union([z.string().max(1), z.int()]), message: 'issue edit: n: unsupported JSON Schema key maxLength' },
    { name: 'additionalProperties の中', schema: z.object({}).catchall(z.string().max(1)), message: 'issue edit: n: unsupported JSON Schema key maxLength' },
  ])('$name で未対応のキーを使うと、コマンドと引数の名前を付けたエラーを送出する', async ({ schema, message }) => {
    await explains('未対応の JSON Schema のキーを検出する `normalizeInput` のテストです。`properties` や `anyOf` の中に `maxLength` がある場合に、コマンド名と引数名を含む `unsupported JSON Schema key` の例外が発生することを確認します。')
    const shape = givenStepSync('未対応のキーを含むスキーマがある', () => ({ n: schema }))
    const error = whenStepSync('スキーマを正規化する', () => {
      try {
        normalized(shape)
      }
      catch (error_: unknown) {
        return error_
      }
      return
    })
    thenStepSync('コマンドと引数の名前を付けた例外が発生する', () => {
      expect(error).toBeInstanceOf(Error)
      expect(error).toHaveProperty('message', expect.stringContaining(message))
    })
  })

  it('type が文字列でない場合は、コマンドと引数の名前を付けたエラーを送出する', async () => {
    await explains('未対応の `type` を検出する `normalizeInput` のテストです。`type` が `[\'string\', \'null\']` のように配列の場合に、コマンド名と引数名を含む `unsupported type` の例外が発生することを確認します。')
    const schema = givenStepSync('type が配列のスキーマがある', () => ({ type: 'object', properties: { n: { type: ['string', 'null'] } }, required: [] }))
    const error = whenStepSync('スキーマを正規化する', () => {
      try {
        normalizeInput(schema, 'issue edit', NOT_OWNED)
      }
      catch (error_: unknown) {
        return error_
      }
      return
    })
    thenStepSync('コマンドと引数の名前を付けた unsupported type の例外が発生する', () => {
      expect(error).toBeInstanceOf(Error)
      expect(error).toHaveProperty('message', expect.stringContaining('issue edit: n: unsupported type ["string","null"]'))
    })
  })

  it('スキーマの形が想定と違う部分は、空のオブジェクトか元の値のまま扱い、例外を送出しない', async () => {
    await explains('入力の JSON Schema を正規化する `normalizeInput` のテストです。オブジェクトでない引数・枝・`properties` や、文字列だけでない `required` を渡した場合に、空のオブジェクトに直すか元の値のまま残し、例外を送出しないことを確認します。')
    const schema = givenStepSync('形が想定と違うスキーマがある', () => ({
      type: 'object',
      properties: { z: { type: 'object', properties: { b: 1 }, anyOf: [1], required: [1, 'x'] }, a: 5 },
      required: 'bad',
    }))
    const result = whenStepSync('スキーマを正規化する', () => normalizeInput(schema, 'issue edit', NOT_OWNED))
    thenStepSync('空のオブジェクトか元の値へ直した結果が返る', () => {
      expect(result).toEqual({
        type: 'object',
        properties: { a: {}, z: { type: 'object', anyOf: [{}], properties: { b: {} }, required: [1, 'x'] } },
        required: [],
        additionalProperties: false,
      })
    })
  })

  it('properties が無いスキーマは、引数の無い入力として扱う', async () => {
    await explains('入力の JSON Schema を正規化する `normalizeInput` のテストです。`properties` を持たないスキーマの場合に、引数も必須の名前も空の入力にすることを確認します。')
    const schema = givenStepSync('properties の無いスキーマがある', () => ({ type: 'object' }))
    const result = whenStepSync('スキーマを正規化する', () => normalizeInput(schema, 'issue edit', NOT_OWNED))
    thenStepSync('引数も必須の名前も空の入力になる', () => {
      expect(result).toEqual({ type: 'object', properties: {}, required: [], additionalProperties: false })
    })
  })
})
