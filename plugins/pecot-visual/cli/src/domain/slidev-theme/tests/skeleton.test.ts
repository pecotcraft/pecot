import { describe, expect, it } from 'vitest'

import { extractSkeleton, isFrontmatterBlock } from '../skeleton.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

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

  it('examples より前にある frontmatter のブロックは、雛形として取り出さない', async () => {
    await explains('参照から雛形を取り出す `extractSkeleton` のテストです。`props` の説明の中に `frontmatter` の例がある場合に、`examples` の中の雛形だけを取り出すことを確認します。')
    // props の説明などに書かれた例を雛形として書き出すと、examples の内容と食い違う。
    const reference = [
      'props:',
      '  title:',
      '    note: |',
      '      frontmatter: |',
      '      ---',
      '      layout: 説明の中の例',
      '      ---',
      'examples:',
      '  - name: 基本',
      '    frontmatter: |',
      '      ---',
      '      layout: sample',
      '      ---',
    ].join('\n')

    const input = givenStepSync('props の説明の中に frontmatter の例を含む参照がある', () => reference)
    const actual = whenStepSync('参照から雛形を取り出す', () => extractSkeleton(input))
    thenStepSync('examples の中の雛形だけが返る', () => {
      expect(actual).toBe('---\nlayout: sample\n---\n')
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

  it('値の途中にある frontmatter の文字列には反応せず、行頭の frontmatter だけを雛形にする', async () => {
    await explains('参照から雛形を取り出す `extractSkeleton` のテストです。`codeSrc` の値に `sample-frontmatter.yaml` のように `frontmatter` を含む場合に、行頭の `frontmatter:` のブロックだけを取り出すことを確認します。')
    // media-right-code.yaml の codeSrc: .../sample-frontmatter.yaml と同じ形。
    const reference = [
      'examples:',
      '  - name: コード',
      '    codeSrc: /slides/code/sample-frontmatter.yaml',
      '    frontmatter: |',
      '      ---',
      '      layout: media-right-code',
      '      ---',
    ].join('\n')

    const input = givenStepSync('値の途中の行に frontmatter を含む参照がある', () => reference)
    const actual = whenStepSync('参照から雛形を取り出す', () => extractSkeleton(input))
    thenStepSync('行頭の frontmatter のブロックだけが雛形になる', () => {
      expect(actual).toBe('---\nlayout: media-right-code\n---\n')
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
