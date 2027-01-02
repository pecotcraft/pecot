/**
@module-tag component
*/
// payload.ts のテスト。Python の dict.get・as_dict・真偽値の読み方と同じになることを確かめる。
import { describe, expect, it } from 'vitest'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

import { JSON_NULL } from '../../../domain/json-null.js'
import type { JsonValue } from '../../../domain/python-format.js'
import { GitHubAPIError } from '../errors.js'
import {
  asArray,
  asObject,
  isTruthy,
  numberOrNull,
  requireNumber,
  requireString,
  requireValue,
  stringOrNull,
  subIssuesTotal,
  throwMalformed,
  truthyNodes,
} from '../payload.js'

testFeature('WORKFLOW_CORE-LIBRARY-GITHUB_CLIENT')

describe('asObject / asArray', () => {
  it('オブジェクトはそのまま、それ以外は空のオブジェクト（as_dict）', async () => {
    await explains('`asObject` のテストです。オブジェクトはそのまま返し、`null` や配列、文字列などオブジェクト以外は空のオブジェクトを返す（Python の `as_dict` と同じ）ことを確認します。')
    const object = givenStepSync('オブジェクトと、オブジェクト以外の値がある', () => ({ a: 1 }))
    const results = whenStepSync('それぞれの値をオブジェクトとして読む', () => ({ same: asObject(object), others: [JSON_NULL, undefined, [1], 'text', 5, true].map(value => asObject(value)) }))
    thenStepSync('オブジェクトはそのまま、それ以外は空のオブジェクトを返す', () => {
      expect(results.same).toBe(object)
      for (const other of results.others) expect(other).toEqual({})
    })
  })

  it('配列はそのまま、それ以外は空の配列', async () => {
    await explains('`asArray` のテストです。配列はそのまま返し、配列以外は空の配列を返すことを確認します。')
    const array = givenStepSync('配列と、配列以外の値がある', () => [1])
    const results = whenStepSync('それぞれの値を配列として読む', () => ({ same: asArray(array), others: [JSON_NULL, undefined, { a: 1 }, 'text', 5].map(value => asArray(value)) }))
    thenStepSync('配列はそのまま、それ以外は空の配列を返す', () => {
      expect(results.same).toBe(array)
      for (const other of results.others) expect(other).toEqual([])
    })
  })
})

describe('isTruthy', () => {
  it.each<[JsonValue | undefined, boolean]>([
    [undefined, false],
    [JSON_NULL, false],
    [false, false],
    [0, false],
    ['', false],
    [[], false],
    [{}, false],
    [true, true],
    [1, true],
    [-1, true],
    ['0', true],
    [[0], true],
    [{ a: JSON_NULL }, true],
  ])('%j は %s（Python の bool と同じ）', async (input, expected) => {
    await explains('`isTruthy` のテストです。`undefined`・`null`・`0`・空文字・空の配列や辞書を偽、それ以外を真とする、Python の `bool` と同じ判定になることを確認します。')
    const value = givenStepSync(`値 ${JSON.stringify(input)} がある`, () => input)
    const isTruthyValue = whenStepSync('値が真かを判定する', () => isTruthy(value))
    thenStepSync(`${String(expected)} を返す`, () => {
      expect(isTruthyValue).toBe(expected)
    })
  })
})

describe('truthyNodes', () => {
  it('nodes のうち真偽値が偽の要素（None・空の辞書）を落とす', async () => {
    await explains('`truthyNodes` のテストです。`nodes` のうち、真偽値が偽になる要素（`null` や空の辞書など）を除いて返すことを確認します。')
    const parent = givenStepSync('偽の要素を含む nodes がある', () => ({ nodes: [{ a: 1 }, JSON_NULL, {}, 0, 'x'] }))
    const nodes = whenStepSync('真の要素だけを取り出す', () => truthyNodes(parent))
    thenStepSync('偽の要素を落として返す', () => {
      expect(nodes).toEqual([{ a: 1 }, 'x'])
    })
  })

  it('nodes が存在しない、配列でない、または親がオブジェクトでない場合は、空の配列を返す', async () => {
    await explains('`truthyNodes` のテストです。`nodes` が存在しない場合、配列でない場合、親がオブジェクトでない場合に、空の配列を返すことを確認します。')
    const parents = givenStepSync('nodes が存在しない値、nodes が配列でない値、オブジェクトでない値がある', () => [{}, { nodes: 'x' }, JSON_NULL, undefined, [1]])
    const results = whenStepSync('それぞれの値から真の要素を取り出す', () => parents.map(value => truthyNodes(value)))
    thenStepSync('どれも空の配列を返す', () => {
      for (const nodes of results) expect(nodes).toEqual([])
    })
  })
})

describe('必須の値', () => {
  it('requireString・requireNumber は型が合えば返す', async () => {
    await explains('必須の値を読み取る関数のテストです。`requireString` と `requireNumber` が、型が合う値（空文字や 0 を含む）をそのまま返すことを確認します。')
    const values = givenStepSync('空文字と 0 がある', () => ({ text: '', count: 0 }))
    const results = whenStepSync('文字列と数として必須の値を読む', () => ({ text: requireString(values.text, 'p'), count: requireNumber(values.count, 'p') }))
    thenStepSync('型が合う値をそのまま返す', () => {
      expect(results.text).toBe('')
      expect(results.count).toBe(0)
    })
  })

  it.each<[string, (value: JsonValue | undefined) => unknown, JsonValue | undefined]>([
    ['requireString（数）', value => requireString(value, 'a.b'), 1],
    ['requireString（無い）', value => requireString(value, 'a.b'), undefined],
    ['requireNumber（文字列）', value => requireNumber(value, 'a.b'), '1'],
    ['requireValue（無い）', value => requireValue(value, 'a.b'), undefined],
  ])('%s の場合は、場所を示すメッセージの GitHubAPIError が発生する', async (label, call, input) => {
    await explains('必須の値を読み取る関数のテストです。型が合わない値や存在しない値を渡した場合に、場所を示すメッセージの `GitHubAPIError` が発生することを確認します。')
    const value = givenStepSync(`${label}の値がある`, () => input)
    const outcome = whenStepSync('必須の値として読む', () => outcomeOf(() => call(value)))
    thenStepSync('場所を示すメッセージの GitHubAPIError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(new GitHubAPIError('malformed GitHub response: a.b'))
    })
  })

  it('requireValue は null も返す', async () => {
    await explains('`requireValue` のテストです。`null` を値として受け入れ、そのまま返すことを確認します。')
    const input = givenStepSync('null がある', () => JSON_NULL)
    const value = whenStepSync('必須の値として読む', () => requireValue(input, 'p'))
    thenStepSync('null をそのまま返す', () => {
      expect(value).toBe(JSON_NULL)
    })
  })

  it('throwMalformed を呼ぶと、GitHubAPIError が発生する', async () => {
    await explains('`throwMalformed` のテストです。呼び出すと `GitHubAPIError` が発生することを確認します。')
    const path = givenStepSync('場所 x がある', () => 'x')
    const outcome = whenStepSync('不正な応答として報告する', () => outcomeOf(() => throwMalformed(path)))
    thenStepSync('GitHubAPIError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(GitHubAPIError)
    })
  })
})

describe('stringOrNull / numberOrNull', () => {
  it('型が合えばそのまま、合わなければ null', async () => {
    await explains('`stringOrNull` と `numberOrNull` のテストです。型が合う値はそのまま返し、合わない値は `null` を返すことを確認します。')
    const inputs = givenStepSync('型が合う値と、合わない値がある', () => ({ strings: ['', 1, undefined], numbers: [0, '1', undefined] }))
    const results = whenStepSync('文字列または null、数または null として読む', () => [...inputs.strings.map(value => stringOrNull(value)), ...inputs.numbers.map(value => numberOrNull(value))])
    thenStepSync('型が合う値はそのまま、合わない値は null を返す', () => {
      expect(results).toEqual(['', JSON_NULL, JSON_NULL, 0, JSON_NULL, JSON_NULL])
    })
  })
})

describe('subIssuesTotal', () => {
  it.each<[JsonValue, number]>([
    [{ subIssues: { totalCount: 3 } }, 3],
    [{ subIssues: { totalCount: 'x' } }, 0],
    [{ subIssues: JSON_NULL }, 0],
    [{}, 0],
  ])('Issue が %j の場合は、子 Issue の件数は %d になる', async (input, expected) => {
    await explains('`subIssuesTotal` のテストです。`subIssues.totalCount` が数値の場合はその値を返し、数値でない場合や存在しない場合は 0 を返すことを確認します。')
    const issue = givenStepSync(`Issue ${JSON.stringify(input)} がある`, () => input)
    const total = whenStepSync('子 Issue の件数を求める', () => subIssuesTotal(issue))
    thenStepSync(`件数 ${String(expected)} を返す`, () => {
      expect(total).toBe(expected)
    })
  })
})
