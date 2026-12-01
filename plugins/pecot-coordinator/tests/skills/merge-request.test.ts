// c-coordinate が、マージを頼む投稿をせず、コンフリクトした PR を担当のスレッドに直させる決まりを持つかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const SKILL = 'skills/c-coordinate/SKILL.md'

describe('マージ', () => {
  it('c-coordinate は、PR の作成・CI・マージを報告せず、マージを頼む投稿もしない', async () => {
    await explains('`c-coordinate` の SKILL.md のテストです。PR は PR タブに載るため、マージを頼む投稿の定型が存在せず、PR の作成・CI・マージを報告しないことを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('マージを頼む投稿をしない決まりがあり、定型が無いことを確かめる', () => {
      expect(text).toContain('スレッドの完了・PR の作成と CI・マージ・ボードの変化は報告せず、マージを頼む投稿もしない')
      expect(text).toContain('マージは利用者が GitHub の画面で行う')
      expect(text).not.toContain('PRが提出されています')
      expect(text).not.toContain('マージの依頼の投稿')
    })
  })

  it('c-coordinate は、開いた PR の mergeable_state を読み、dirty の PR を担当のスレッドに直させる', async () => {
    await explains('`c-coordinate` の SKILL.md のテストです。開いた PR の `mergeable_state` を読み、`dirty` の PR を担当のスレッドに直させ、PR がマージされるたびにも読み直すことを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('PR を読み直して直させる決まりがあることを確かめる', () => {
      expect(text).toContain('開いた PR の `mergeable_state` を `pull_request_read`（`get`）で読み、`dirty` の PR は担当のスレッドに直させる。`unknown` は 1 回だけ読み直す。PR がマージされるたびにも読み直す')
    })
  })
})
