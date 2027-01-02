/**
@module-tag component
*/
// スキルとエージェントの本文が、Node だけで動く手順であることを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { readDocuments } from './_helpers/documents.js'

testFeature('PW-SKILL-COMMON')

const PYTHON = /\bpython[23]?\b/iu

describe('本文が呼ぶ実行環境', () => {
  it('スキルとエージェントの本文に python の語が含まれない', async () => {
    await explains('スキルとエージェントの本文のテストです。どの文書にも `python`・`python2`・`python3` の語が含まれず、Node だけで動く手順であることを確認します。')
    const pattern = givenStepSync('python の語を表す正規表現がある', () => PYTHON)
    const offenders = whenStepSync('本文を読み、python の語を含む行を集める', () => {
      const found: string[] = []
      for (const { file, text } of readDocuments()) {
        for (const [index, line] of text.split('\n').entries()) {
          if (pattern.test(line)) found.push(`${file}:${String(index + 1)}`)
        }
      }
      return found
    })
    thenStepSync('python の語を含む行が無い', () => {
      expect(offenders).toEqual([])
    })
  })
})
