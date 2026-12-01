// c-coordinate が、チャットに投稿するものを限り、コンフリクトした PR を担当のスレッドに直させる決まりを持つかを確かめる。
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

  it('c-coordinate は、開いた PR の mergeable_state を読み、dirty の PR を担当のスレッドに直させる', async () => {
    await explains('`c-coordinate` の「コンフリクトした PR を直させる」の段のテストです。開いた PR の `mergeable_state` を読み、`dirty` の PR を担当のスレッドに直させ、PR がマージされるたびにも読み直すことを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('PR を読み直して直させる決まりがあることを確かめる', () => {
      expect(text).toContain('`pull_request_read`（`get`）で `mergeable_state` を読む。`dirty` の PR は、担当のスレッドに `message_thread` で直させる。`unknown` なら 1 回だけ読み直す。')
      expect(text).toContain('PR がマージされるたびにも、開いた PR を読み直す')
    })
  })
})
