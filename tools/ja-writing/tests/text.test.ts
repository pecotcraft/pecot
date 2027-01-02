/**
@module-tag component
*/
import type { TxtDocumentNode, TxtParentNode } from '@textlint/ast-node-types'
import { describe, expect, it } from 'vitest'
import { givenStep, thenStepSync, whenStepSync } from '../../living-docs/src/vitest/step.ts'
import { itemNamesOf } from '../src/text/item-names.ts'
import { CODE_MASK, sentencesOf } from '../src/text/sentences.ts'
import { bunsetsuOf, tokensOf } from '../src/text/tokens.ts'
import { explains } from './helpers/explains.ts'
import { testFeature } from './helpers/test-feature.ts'
import { parseMarkdown } from './helpers/markdown.ts'

testFeature('JA_WRITING-COMMAND-LINT')

function lastCell(document: Readonly<TxtDocumentNode>): TxtParentNode {
  const cell = document.children.find(node => node.type === 'Table')
  const found = cell && 'children' in cell ? cell.children.at(-1) : undefined
  const last = found && 'children' in found ? found.children.at(-1) : undefined
  if (last === undefined || !('children' in last)) throw new Error('表のセルがありません')
  return last
}

function firstParagraph(document: Readonly<TxtDocumentNode>): TxtParentNode {
  const paragraph = document.children.find(node => node.type === 'Paragraph')
  if (paragraph === undefined || !('children' in paragraph)) throw new Error('段落がありません')
  return paragraph
}

describe('sentencesOf', () => {
  it('段落を文に分け、インラインコードを同じ長さの文字で埋め、元の位置を返す', async () => {
    await explains('文を取り出す `sentencesOf` のテストです。段落を文に分け、インラインコードを埋めた文字列と、文と各文字の段落の中での元の位置を返すことを確認します。')
    const paragraph = firstParagraph(await givenStep('インラインコードと太字を含む段落がある', async () => parseMarkdown('`pnpm` を実行する。 **太字**の文。\n')))
    const sentences = whenStepSync('段落を文に分ける', () => sentencesOf(paragraph))
    thenStepSync('文と位置が期待どおりになる', () => {
      expect(sentences).toEqual([
        { text: `${CODE_MASK.repeat(4)} を実行する。`, range: [0, 13], origins: [0, 1, 2, 3, 6, 7, 8, 9, 10, 11, 12] },
        { text: '太字の文。', range: [16, 23], origins: [16, 17, 20, 21, 22] },
      ])
    })
  })

  it('表のセルのインラインコードも、バッククォートから数えた元の位置を返す', async () => {
    await explains('文を取り出す `sentencesOf` のテストです。インラインコードを含む表のセルで、埋めた文字と文の範囲が、セルの中のバッククォートの位置から始まることを確認します。')
    const document = await givenStep('インラインコードを含む表のセルがある', async () => parseMarkdown('| a |\n|---|\n| `ls` を使う |\n'))
    const cell = whenStepSync('2 行目のセルを取り出す', () => lastCell(document))
    const sentences = whenStepSync('セルを文に分ける', () => sentencesOf(cell))
    thenStepSync('文と位置が期待どおりになる', () => {
      expect(sentences).toEqual([
        { text: `${CODE_MASK.repeat(2)} を使う`, range: [2, 10], origins: [2, 3, 6, 7, 8, 9] },
      ])
    })
  })
})

describe('itemNamesOf', () => {
  it('見出し・表の列名と行名・箇条書きの先頭の太字を、項目名として返す', async () => {
    await explains('項目名を取り出す `itemNamesOf` のテストです。見出し・表の先頭の行のセル・2 行目からの先頭のセル・箇条書きの先頭の太字を返し、表のほかのセルと空の項目名と途中の太字を含めないことを確認します。')
    const document = await givenStep('見出し・表・箇条書きを含む文書がある', () => parseMarkdown([
      '# 導入の手順',
      '',
      '| 名前 | |',
      '|:---|:---|',
      '| 行の名前 | 本文のセル |',
      '',
      '- **前提**: Node.js',
      '- 途中の**太字**',
      '- ',
      '',
    ].join('\n')))
    const names = whenStepSync('項目名を取り出す', () => itemNamesOf(document))
    thenStepSync('項目名が期待どおりになる', () => {
      expect(names.map(name => [name.kind, name.text])).toEqual([
        ['Header', '導入の手順'],
        ['TableCell', '名前'],
        ['TableCell', '行の名前'],
        ['Strong', '前提'],
      ])
    })
  })
})

describe('bunsetsuOf', () => {
  it('内容語の前で文節に分け、機能語と記号と接頭詞に続く語を前の文節に付ける', async () => {
    await explains('文節に分ける `bunsetsuOf` のテストです。kuromojin の形態素を、内容語の前で区切り、機能語・記号・接頭詞の次の語を前の文節へ付けることを確認します。')
    const tokens = await givenStep('形態素に分けた文がある', () => tokensOf('各ファイルを読んだ。'))
    const bunsetsu = whenStepSync('文節に分ける', () => bunsetsuOf(tokens))
    thenStepSync('文節と内容語と機能語が期待どおりになる', () => {
      expect(bunsetsu.map(item => item.text)).toEqual(['各ファイルを', '読んだ。'])
      expect(bunsetsu.map(item => item.content.map(token => token.basicForm))).toEqual([['各', 'ファイル'], ['読む']])
      expect(bunsetsu.map(item => item.functional.map(token => token.surface))).toEqual([['を'], ['だ']])
      expect(tokens.at(0)?.index).toBe(0)
    })
  })
})
