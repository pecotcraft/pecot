// c-coordinate が、チャットに投稿するものを限り、マージを頼む定型を持たないかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const SKILL = 'skills/c-coordinate/SKILL.md'

describe('マージ', () => {
  it('c-coordinate は、チャットに返事・着手のカード・計画の承認だけを投稿し、マージを頼む定型を持たない', async () => {
    await explains('`c-coordinate` の SKILL.md のテストです。チャットに投稿するものが返事・着手のカード・計画の承認に限られ、マージを頼む投稿の定型が存在しないことを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('投稿するものの決まりがあり、マージを頼む定型が無いことを確かめる', () => {
      expect(text).toContain('チャットに投稿するのは、利用者への返事・着手のカード・計画の承認だけ')
      expect(text).not.toContain('PRが提出されています')
      expect(text).not.toContain('マージの依頼の投稿')
    })
  })
})
