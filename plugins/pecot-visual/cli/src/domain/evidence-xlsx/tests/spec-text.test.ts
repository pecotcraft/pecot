/**
@module-tag component
*/
// domain/evidence-xlsx/spec-text.ts のコンポーネントテスト。エビデンス spec の文言を、文章規則に渡す形で取り出す。
import { describe, expect, it } from 'vitest'

import type { EvidenceSpec } from '../spec-schema.js'
import { specTexts } from '../spec-text.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-EVIDENCE_CREATE')

const BOX = { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }
const POINT = { x: 0.5, y: 0.5 }

function specOf(overrides: Partial<EvidenceSpec>): EvidenceSpec {
  return { title: 'タイトル', createdDate: '2026-10-28', items: [{ imagePath: 'a.png' }], ...overrides }
}

describe('specTexts', () => {
  it('title、caption、callout の text を、item と組にして返す', async () => {
    await explains('エビデンスの定義から、画面に表示する文章を取り出す `specTexts` のテストです。`title`、`caption`、`callout` の `text` を、位置を示す `item`（`items[0].caption` など）と組にして、定義の順に返すことを確認します。')
    const spec = givenStepSync('title・caption・callout の text を持つ 2 件の item の定義がある', () => specOf({
      items: [
        { imagePath: 'a.png', caption: '一枚目', annotations: [{ type: 'callout', text: '注記', anchor: POINT }] },
        { imagePath: 'b.png', caption: '二枚目' },
      ],
    }))
    const texts = whenStepSync('定義から文章を取り出す', () => specTexts(spec))
    thenStepSync('title・caption・callout の text が、位置を示す item と組で、定義の順に返る', () => {
      expect(texts).toStrictEqual([
        { item: 'title', text: 'タイトル' },
        { item: 'items[0].caption', text: '一枚目' },
        { item: 'items[0].annotations[0].text', text: '注記' },
        { item: 'items[1].caption', text: '二枚目' },
      ])
    })
  })

  it('annotations の添字は、highlight や arrow を含む元の配列の位置のまま使う', async () => {
    await explains('エビデンスの定義から、画面に表示する文章を取り出す `specTexts` のテストです。`highlight` と `arrow` に続く 3 番目の `callout` の `item` が、`annotations[2]` になることを確認します。')
    const spec = givenStepSync('highlight・arrow・callout の順に注記を持つ item の定義がある', () => specOf({
      items: [{
        imagePath: 'a.png',
        annotations: [
          { type: 'highlight', box: BOX },
          { type: 'arrow', from: POINT, to: POINT },
          { type: 'callout', text: '3 番目', anchor: POINT },
        ],
      }],
    }))
    const texts = whenStepSync('annotations を含む定義から文章を取り出す', () => specTexts(spec))
    thenStepSync('callout の item が、元の配列の位置の annotations[2] で返る', () => {
      expect(texts).toStrictEqual([
        { item: 'title', text: 'タイトル' },
        { item: 'items[0].annotations[2].text', text: '3 番目' },
      ])
    })
  })

  it('省略された caption と extraHeaders は、結果に含めない', async () => {
    await explains('エビデンスの定義から、画面に表示する文章を取り出す `specTexts` のテストです。`caption` が省略され、`extraHeaders` を持つ定義を渡した場合に、`title` だけを返すことを確認します。')
    const spec = givenStepSync('caption が省略され、extraHeaders を持つ定義がある', () => specOf({
      extraHeaders: [{ label: '環境', value: '本番' }],
      items: [{ imagePath: 'screenshot.png' }],
    }))
    const texts = whenStepSync('定義から文章を取り出す', () => specTexts(spec))
    thenStepSync('title だけが返る', () => {
      expect(texts).toStrictEqual([{ item: 'title', text: 'タイトル' }])
    })
  })

  it('空の caption は、結果に含めない', async () => {
    await explains('エビデンスの定義から、画面に表示する文章を取り出す `specTexts` のテストです。`caption` が空文字の定義を渡した場合に、`title` だけを返すことを確認します。')
    const spec = givenStepSync('caption が空文字の定義がある', () => specOf({ items: [{ imagePath: 'a.png', caption: '' }] }))
    const texts = whenStepSync('定義から item を取り出す', () => specTexts(spec).map(entry => entry.item))
    thenStepSync('title だけが返る', () => {
      expect(texts).toStrictEqual(['title'])
    })
  })

  it('空白だけの title、caption、callout の text は、結果に含めない', async () => {
    await explains('エビデンスの定義から、画面に表示する文章を取り出す `specTexts` のテストです。空白や改行だけの `title`・`caption` と、空または空白だけの `callout` の `text` を渡した場合に、文字を含む `callout` だけを返すことを確認します。')
    const spec = givenStepSync('title・caption・callout の text に空白だけのものを含む定義がある', () => specOf({
      title: '  ',
      items: [{
        imagePath: 'a.png',
        caption: '\n',
        annotations: [
          { type: 'callout', text: '', anchor: POINT },
          { type: 'callout', text: ' ', anchor: POINT },
          { type: 'callout', text: '残る', anchor: POINT },
        ],
      }],
    }))
    const texts = whenStepSync('定義から文章を取り出す', () => specTexts(spec))
    thenStepSync('文字を含む callout の text だけが返る', () => {
      expect(texts).toStrictEqual([{ item: 'items[0].annotations[2].text', text: '残る' }])
    })
  })
})
