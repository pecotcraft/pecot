// c-start が、チャットに投稿するものを限り、マージを頼む定型を持たないかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { givenStep, thenStep, whenStep } from '../_helpers/step.js'

const SKILL = 'skills/c-start/SKILL.md'

describe('マージ', () => {
  it('c-start は、チャットに返事・着手のカード・シナリオの合意・計画の承認・マージの後の作業の案内だけを投稿し、マージを頼む定型を持たない', async () => {
    await explains('`c-start` の SKILL.md のテストです。チャットに投稿するものが返事・着手のカード・シナリオの合意・計画の承認・マージの後の作業の案内に限られ、マージを頼む投稿の定型が存在しないことを確認します。')
    const file = await givenStep('c-start の SKILL.md がある', () => SKILL)
    const text = await whenStep('SKILL.md を読む', () => readPluginFile(file))
    await thenStep('チャットに投稿するものの決まりがあり、マージを頼む定型が無い', () => {
      expect(text).toContain('チャットには利用者への返事・着手のカード・シナリオの合意・計画の承認・マージの後に利用者が行う作業の案内を投稿する')
      expect(text).not.toContain('PRが提出されています')
      expect(text).not.toContain('マージの依頼の投稿')
    })
  })
})
