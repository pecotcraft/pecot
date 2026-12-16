import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { maskCodeAndComments } from '../sections.js'

describe('maskCodeAndComments', () => {
  it('フェンスのコードブロック・インラインコード・HTML コメントの中身を消し、ほかの行は残す', async () => {
    await explains('`maskCodeAndComments` のテストです。コードブロック・インラインコード・HTML コメントの中にある `Closes #1` を消し、外にある `Closes #2` の行を残すことを確認します。')
    const body = givenStepSync('Closes の行をコードと HTML コメントの中と外に持つ本文がある', () => '```\nCloses #1\n```\n`Closes #1`\n<!-- Closes #1 -->\nCloses #2\n')
    const masked = whenStepSync('コードと HTML コメントの中身を消す', () => maskCodeAndComments(body))
    thenStepSync('中の Closes #1 は消え、外の Closes #2 は残る', () => {
      expect(masked).not.toContain('Closes #1')
      expect(masked).toContain('Closes #2')
    })
  })

  it('先頭と末尾が改行のコードスパンを消しても、行の数は変えない（#981）', async () => {
    await explains('`maskCodeAndComments` のテストです。端に改行のあるコードスパンの中身を消した場合に、行の数を保ち、中のプレースホルダを残さないことを確認します。')
    const body = givenStepSync('本文がある', () => 'a `\nb <c>\n` d\nCloses #1\n')
    const masked = whenStepSync('コードスパンの中身を消す', () => maskCodeAndComments(body))
    thenStepSync('本文の行の数を保ち、中のプレースホルダを含まず、後ろの行を残した文字列を返す', () => {
      expect(masked.split('\n')).toHaveLength(body.split('\n').length)
      expect(masked).not.toContain('<c>')
      expect(masked.split('\n', 4)[3]).toBe('Closes #1')
    })
  })
})
