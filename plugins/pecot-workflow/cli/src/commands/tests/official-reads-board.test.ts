/**
@module-tag component
*/
// 公式の GitHub MCP の、ボードのアイテムの読み取りの結果を写す関数の振る舞い。
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { cardsOfItems, itemFieldValue } from '../official-reads-board.js'
import type { ProjectItem } from '../official-reads-board.js'

testFeature('PW-MCP-ISSUE_JUDGE')

describe('itemFieldValue', () => {
  it.for([
    { name: '文字列', value: 'Ready', expected: 'Ready' },
    { name: 'name を持つオブジェクト', value: { name: 'Ready' }, expected: 'Ready' },
    { name: 'title を持つオブジェクト', value: { title: 'Sprint 1' }, expected: 'Sprint 1' },
    { name: '数値', value: 3, expected: undefined },
  ])('欄の値が $name のアイテムから、値の名前を返す', async (row) => {
    await explains('ボードのアイテムの欄の値を読む `itemFieldValue` のテストです。欄の名前の大文字と小文字を区別せずに欄を探し、値の形ごとに値の名前を返すことを確認します。')
    const item = givenStepSync('Status の欄に値を持つアイテムがある', (): ProjectItem => ({ id: 1, fields: [{ name: 'Status', value: row.value }] }))
    const value = whenStepSync('小文字の欄の名前で値を読む', () => itemFieldValue(item, 'status'))
    thenStepSync('値の名前が期待どおりになっている', () => {
      expect(value).toBe(row.expected)
    })
  })

  it('欄を持たないアイテムからは、undefined を返す', async () => {
    await explains('ボードのアイテムの欄の値を読む `itemFieldValue` のテストです。アイテムが欄の配列を持たない場合に、`undefined` を返すことを確認します。')
    const item = givenStepSync('欄の配列を持たないアイテムがある', (): ProjectItem => ({ id: 1 }))
    const value = whenStepSync('欄の値を読む', () => itemFieldValue(item, 'Status'))
    thenStepSync('undefined になっている', () => {
      expect(value).toBeUndefined()
    })
  })
})

describe('cardsOfItems', () => {
  it('番号とリポを持つアイテムだけをカードにし、欄の名前を小文字にして値の名前を持たせる', async () => {
    await explains('ボードのアイテムをカードにする `cardsOfItems` のテストです。番号かリポを持たないアイテムと、リポの形が正しくないアイテムを除き、残りを Issue の参照ごとのカードにすることを確認します。')
    const items = givenStepSync('Issue のアイテムと、カードにできないアイテムがある', (): ProjectItem[] => [
      { id: 1, content: { number: 12, repository: 'acme/demo' }, fields: [{ name: 'Status', value: { name: 'Todo' } }, { name: 'Estimate', value: 3 }, { value: 'no name' }] },
      { id: 2, content: { title: 'draft' } },
      { id: 3, content: { number: 13 } },
      { id: 4, content: { number: 14, repository: 'not-a-repository' } },
      { id: 5 },
    ])
    const cards = whenStepSync('アイテムをカードにする', () => cardsOfItems(items))
    thenStepSync('Issue のアイテムだけがカードになっている', () => {
      expect(cards.size).toBe(1)
      expect([...(cards.get('acme/demo#12')?.fields ?? [])]).toEqual([['status', 'Todo']])
    })
  })
})
