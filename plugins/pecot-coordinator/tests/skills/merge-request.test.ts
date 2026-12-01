// c-coordinate が、マージを頼む投稿をせず、マージのたびに開いている PR を読み直す決まりを持つかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const SKILL = 'skills/c-coordinate/SKILL.md'

describe('マージの依頼', () => {
  it('c-coordinate は、PR の作成・CI・マージできる状態を報告せず、マージを頼む投稿もしない', async () => {
    await explains('`c-coordinate` の SKILL.md のテストです。PR は claude.ai の PR タブに載るため、マージを頼む投稿の定型が存在せず、PR の作成・CI の結果・マージできる状態を報告しないことが書かれていることを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('マージを頼む投稿をしない決まりがあり、定型が無いことを確かめる', () => {
      expect(text).toContain('PR は claude.ai のプロジェクトの PR タブに載る。coordinator は、マージを頼む投稿をしない')
      expect(text).toContain('PR ができたこと、CI の結果、マージできる状態になったことも、利用者に報告しない')
      expect(text).toContain('ほかの値: 何もしない。マージを頼む投稿は出さない')
      expect(text).not.toContain('PRが提出されています')
      expect(text).not.toContain('マージの依頼の投稿')
    })
  })

  it('c-coordinate は、PR がマージされるたびに開いている PR を読み直し、コンフリクトした PR を担当のスレッドに直させる', async () => {
    await explains('`c-coordinate` の SKILL.md のテストです。PR のマージのたびに開いている PR の `mergeable_state` を読み直し、`dirty` の PR を担当のスレッドにすぐ直させることが書かれていることを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('マージの後に開いている PR を読み直す決まりがあることを確かめる', () => {
      expect(text).toContain('PR がマージされるたびに、開いている PR をすべて `list_pull_requests` で集め、`pull_request_read`（`get`）で `mergeable_state` を読み直す。`dirty` の PR は、担当のスレッドにすぐ直させる')
    })
  })
})
