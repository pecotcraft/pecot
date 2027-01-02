/**
@module-tag component
*/
// queries.ts の 21 個が、Python の queries.py を記録した queries.json と逐語で一致することを固定する。
// サーバのテストダブルの operation 対応表と矛盾しないことも固定する。
import { parse, print } from 'graphql'
import { describe, expect, it } from 'vitest'

import { OPERATION_NAMES, operationNameOf } from '../../../../tests/_helpers/fake-github/operations.js'
import { queriesOutput } from '../../../../tests/_helpers/python-output.js'
import * as queries from '../queries.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PA-ACTION-BOARD_SYNC')

function pascalCase(constantName: string): string {
  return constantName
    .replace(/^(?:QUERY|MUTATION)_/u, '')
    .split('_')
    .map(word => word.charAt(0) + word.slice(1).toLowerCase())
    .join('')
}

const exported = new Map(Object.entries(queries))

describe('export', () => {
  it('export する GraphQL の文の定数は 35 個になる', async () => {
    await explains('`queries.ts` が export する GraphQL の文の定数の数のテストです。定数を追加した場合は、operation の対応表とこの個数を同時に更新する必要があるため、35 個になることを確認します。')
    const constants = givenStepSync('queries.ts が export する定数がある', () => exported)
    const size = whenStepSync('定数の数を数える', () => constants.size)
    thenStepSync('定数は 35 個ある', () => {
      expect(size).toBe(35)
    })
  })
})

describe('queries.json との一致', () => {
  const recorded = queriesOutput()

  it('Python から記録した 21 個の定数が、すべて export されている', async () => {
    await explains('Python 版の `queries.py` を記録した `queries.json` のテストです。記録した 21 個の定数が、`queries.ts` からすべて export されていることを確認します。')
    const names = givenStepSync('queries.json に記録した 21 個の定数の名前がある', () => Object.keys(recorded))
    const missing = whenStepSync('記録した定数のうち、export されていない定数を探す', () => names.filter(name => !exported.has(name)))
    thenStepSync('記録した定数は 21 個で、export されていない定数は無い', () => {
      expect(names).toHaveLength(21)
      expect(missing).toEqual([])
    })
  })

  it.each(Object.entries(recorded))('%s の GraphQL の文が、記録した文と一致する', async (name, recordedText) => {
    await explains(`記録した定数 ${name} のテストです。\`queries.ts\` の同名の定数が、\`queries.json\` に記録した文と一致することを確認します。`)
    const text = givenStepSync(`queries.json に定数 ${name} の文が記録されている`, () => recordedText)
    const actual = whenStepSync('queries.ts の同名の定数の文を取り出す', () => exported.get(name))
    thenStepSync('記録した文と一致する', () => {
      expect(actual).toBe(text)
    })
  })

  it.each([...exported])('%s の文は、パースして整形し直しても変化しない', async (_name, constantText) => {
    await explains(`定数 ${_name} の GraphQL の文のテストです。\`graphql\` でパースして整形し直した結果が、元の文と一致することを確認します。`)
    const text = givenStepSync(`定数 ${_name} の文がある`, () => constantText)
    const printed = whenStepSync('文をパースして整形し直す', () => print(parse(text)))
    thenStepSync('元の文と一致する', () => {
      expect(printed).toBe(text)
    })
  })
})

function namesOf(text: string, pattern: Readonly<RegExp>): ReadonlySet<string> {
  return new Set(Array.from(text.matchAll(pattern), match => match[1] ?? ''))
}

describe('fragment', () => {
  it.each([...exported].filter(([, text]) => text.includes('fragment ')))('%s は、参照する fragment をすべて定義し、使わない定義を持たない', async (_name, constantText) => {
    await explains(`fragment を含む定数 ${_name} のテストです。文の中で参照している fragment がすべて定義されており、未使用の fragment 定義が存在しないことを確認します。`)
    const text = givenStepSync(`fragment を含む定数 ${_name} の文がある`, () => constantText)
    const names = whenStepSync('参照と定義の fragment 名を集める', () => ({ referenced: namesOf(text, /\.\.\.(?!\s*on\b)(\w+)/gu), defined: namesOf(text, /^fragment (\w+) on /gmu) }))
    thenStepSync('参照する fragment と定義する fragment が一致する', () => {
      expect(names.referenced).toEqual(names.defined)
    })
  })
})

describe('サーバのテストダブルの operation 対応表', () => {
  it.each([...exported])('%s の operation 名が、サーバのテストダブルの対応表に存在する', async (name, constantQuery) => {
    await explains(`定数 ${name} と、サーバのテストダブルの operation 対応表のテストです。文から取り出した operation 名が表に存在し、定数名を PascalCase にした名前と一致することを確認します。`)
    const query = givenStepSync(`定数 ${name} の文がある`, () => constantQuery)
    const operation = whenStepSync('文から operation 名を取り出す', () => operationNameOf(query))
    thenStepSync('operation 名は対応表に存在し、定数名から決まる名前と一致する', () => {
      expect(operation).toBeDefined()
      expect(OPERATION_NAMES.has(operation ?? '')).toBe(true)
      // 名前を持つ operation（CreateLinkedBranch）は query に書かれた名前で、他は定数名を PascalCase にした名前
      expect(operation).toBe(pascalCase(name))
    })
  })

  it('すべての定数が、互いに異なる operation 名を持つ', async () => {
    await explains('operation 名の重複のテストです。すべての定数の operation 名に重複がなく、定数の数と同じ個数になることを確認します。')
    const constants = givenStepSync('queries.ts が export する定数がある', () => exported)
    const operations = whenStepSync('すべての定数の operation 名を集める', () => new Set(Array.from(constants.values(), query => operationNameOf(query))))
    thenStepSync('operation 名の数は定数の数と同じになる', () => {
      expect(operations.size).toBe(constants.size)
    })
  })
})
