/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { extractSkeleton, isFrontmatterBlock } from '../skeleton.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_PAGE')

describe('extractSkeleton', () => {
  it('ブロック内の空行は残し、末尾の空行は取り除く', async () => {
    await explains('参照から雛形を取り出す `extractSkeleton` のテストです。`frontmatter` のブロックの途中に空行がある場合に、その空行を残し、ブロックの後ろの空行を含めずに取り出すことを確認します。')
    const reference = [
      'examples:',
      '  - name: 空行入り',
      '    frontmatter: |',
      '      ---',
      '      layout: sample',
      '',
      '      title: あとがき',
      '      ---',
      '',
      'text_constraints:',
      '  title: 10',
      '',
    ].join('\n')

    const input = givenStepSync('frontmatter のブロックの途中に空行を含む参照がある', () => reference)
    const actual = whenStepSync('参照から雛形を取り出す', () => extractSkeleton(input))
    thenStepSync('途中の空行は残り、末尾の空行は含まない雛形が返る', () => {
      expect(actual).toBe('---\nlayout: sample\n\ntitle: あとがき\n---\n')
    })
  })

  it('frontmatter ブロックを持たない参照は undefined を返す', async () => {
    await explains('参照から雛形を取り出す `extractSkeleton` のテストです。`examples` に `frontmatter` のブロックが存在しない場合に、`undefined` を返すことを確認します。')
    const input = givenStepSync('frontmatter のブロックが無い examples を持つ参照がある', () => 'examples:\n  - name: 雛形なし\n    note: 説明だけ\n')
    const actual = whenStepSync('参照から雛形を取り出す', () => extractSkeleton(input))
    thenStepSync('雛形が undefined になる', () => {
      expect(actual).toBeUndefined()
    })
  })

  it('frontmatter の記号の直後に本文が存在しない参照は、undefined を返す', async () => {
    await explains('参照から雛形を取り出す `extractSkeleton` のテストです。`frontmatter: |` の直後に本文の行が存在しない場合に、`undefined` を返すことを確認します。')
    const input = givenStepSync('frontmatter: | の直後に本文を持たない参照がある', () => 'examples:\n  - name: 空\n    frontmatter: |\ntext_constraints:\n')
    const actual = whenStepSync('参照から雛形を取り出す', () => extractSkeleton(input))
    thenStepSync('雛形が undefined になる', () => {
      expect(actual).toBeUndefined()
    })
  })

  it('examples を持たない参照は undefined を返す', async () => {
    await explains('参照から雛形を取り出す `extractSkeleton` のテストです。`examples` が存在せず、ほかの場所に `frontmatter` のブロックがある場合に、`undefined` を返すことを確認します。')
    const reference = givenStepSync('examples を持たず、ほかの場所に frontmatter のブロックを含む参照がある', () => 'props:\n  title:\n    frontmatter: |\n      ---\n      layout: sample\n      ---\n')

    const actual = whenStepSync('参照から雛形を取り出す', () => extractSkeleton(reference))
    thenStepSync('雛形が undefined になる', () => {
      expect(actual).toBeUndefined()
    })
  })

  it.each([
    { form: 'frontmatter: |- で記述した', reference: 'examples:\n  - name: 基本\n    frontmatter: |-\n      ---\n      layout: sample\n      ---\n' },
    { form: '改行が CRLF の', reference: 'examples:\r\n  - name: 基本\r\n    frontmatter: |\r\n      ---\r\n      layout: sample\r\n      ---\r\n' },
    { form: '1 件目の例に frontmatter が無い', reference: 'examples:\n  - name: 説明だけ\n  - name: 基本\n    frontmatter: |\n      ---\n      layout: sample\n      ---\n' },
  ])('$form 参照からも、雛形を取り出す', async ({ reference }) => {
    await explains('参照から雛形を取り出す `extractSkeleton` のテストです。`examples` の YAML の書き方が異なる場合にも、同じ雛形を取り出すことを確認します。')
    const input = givenStepSync('書き方の異なる examples を持つ参照がある', () => reference)
    const actual = whenStepSync('参照から雛形を取り出す', () => extractSkeleton(input))
    thenStepSync('改行を LF にそろえた雛形が返る', () => {
      expect(actual).toBe('---\nlayout: sample\n---\n')
    })
  })

  it('雛形のコメントと引用符を、変更せずに残す', async () => {
    await explains('参照から雛形を取り出す `extractSkeleton` のテストです。雛形の中のコメントと引用符が、変わらずに残ることを確認します。')
    const input = givenStepSync('コメントと引用符を含む雛形を持つ参照がある', () => 'examples:\n  - name: 基本\n    frontmatter: |\n      ---\n      layout: \'sample\' # 表紙\n      ---\n')
    const actual = whenStepSync('参照から雛形を取り出す', () => extractSkeleton(input))
    thenStepSync('コメントと引用符がそのまま残る', () => {
      expect(actual).toBe('---\nlayout: \'sample\' # 表紙\n---\n')
    })
  })
})

describe('isFrontmatterBlock', () => {
  it('--- で囲まれた雛形は、frontmatter として有効と判定する', async () => {
    await explains('雛形の形を判定する `isFrontmatterBlock` のテストです。先頭と末尾が `---` の行で囲まれている場合に、`true` を返すことを確認します。')
    const block = givenStepSync('--- で囲まれた雛形がある', () => '---\nlayout: sample\n---\n')
    const isActual = whenStepSync('雛形の形を判定する', () => isFrontmatterBlock(block))
    thenStepSync('有効と判定される', () => {
      expect(isActual).toBe(true)
    })
  })

  it('--- で囲まれていない雛形は、frontmatter として無効と判定する', async () => {
    await explains('雛形の形を判定する `isFrontmatterBlock` のテストです。`---` の行が存在しない場合に、`false` を返すことを確認します。')
    const block = givenStepSync('--- で囲まれていない雛形がある', () => 'layout: sample\n')
    const isActual = whenStepSync('雛形の形を判定する', () => isFrontmatterBlock(block))
    thenStepSync('無効と判定される', () => {
      expect(isActual).toBe(false)
    })
  })

  it('末尾の --- が存在しない雛形は、frontmatter として無効と判定する', async () => {
    await explains('雛形の形を判定する `isFrontmatterBlock` のテストです。先頭の `---` だけがあり、閉じる `---` が存在しない場合に、`false` を返すことを確認します。')
    const block = givenStepSync('閉じる --- の無い雛形がある', () => '---\nlayout: sample\n')
    const isActual = whenStepSync('雛形の形を判定する', () => isFrontmatterBlock(block))
    thenStepSync('無効と判定される', () => {
      expect(isActual).toBe(false)
    })
  })

  it('--- が 1 行だけの雛形は、frontmatter として無効と判定する', async () => {
    await explains('雛形の形を判定する `isFrontmatterBlock` のテストです。`---` の行しか存在しない場合に、`false` を返すことを確認します。')
    const block = givenStepSync('--- が 1 行だけの雛形がある', () => '---\n')
    const isActual = whenStepSync('雛形の形を判定する', () => isFrontmatterBlock(block))
    thenStepSync('無効と判定される', () => {
      expect(isActual).toBe(false)
    })
  })
})
