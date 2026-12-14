import { describe, expect, it } from 'vitest'

import { parseHistory } from '../../src/domain/eval-history.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

describe('parseHistory', () => {
  it('「利用者:」「Claude:」の行で区切った文を、発言の並びにする', async () => {
    await explains('前のやりとりの読み取りのテストです。利用者と Claude の発言が交互に並ぶ場合、発言ごとの本文を前後の空行を除いて返すことを確認します。')
    const text = givenStepSync('利用者と Claude の発言が交互に並ぶ', () => '利用者:\n#13 を直してください\n\nClaude:\n計画を投稿しました。\n承認をお願いします。\n\n利用者:\n見ました\n')
    const turns = whenStepSync('やりとりを読む', () => parseHistory(text))
    thenStepSync('3 つの発言を順に返す', () => {
      expect(turns).toEqual([
        { role: 'user', text: '#13 を直してください' },
        { role: 'assistant', text: '計画を投稿しました。\n承認をお願いします。' },
        { role: 'user', text: '見ました' },
      ])
    })
  })

  it('Claude の発言から始まるやりとりは、交互でないとしてエラーにする', async () => {
    await explains('前のやりとりの読み取りのテストです。最初の発言が Claude の場合、交互の並びを求めるエラーになることを確認します。')
    const text = givenStepSync('Claude の発言から始まる', () => 'Claude:\n起票してよいですか\n')
    const message = whenStepSync('やりとりを読む', () => thrownMessage(() => parseHistory(text)))
    thenStepSync('交互の並びを求めるエラーになる', () => {
      expect(message).toContain('交互に並べてください')
    })
  })
})
