// c-coordinate が、PR がマージできる状態になってから初めてマージを頼む決まりを持つかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const SKILL = 'skills/c-coordinate/SKILL.md'

describe('マージの依頼', () => {
  it('c-coordinate は、PR ができた時点と CI を待つ間は報告せず、マージできる状態になってからマージを頼む', async () => {
    await explains('`c-coordinate` の SKILL.md のテストです。PR の作成時と CI の待機中は報告せず、`mergeable_state` が `clean` になった時点でマージの依頼として報告することが書かれていることを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('マージを頼む時点の決まりがあることを確かめる', () => {
      expect(text).toContain('PR ができた時点と、CI を待つ間は、利用者に報告しない')
      expect(text).toContain('PR がマージできる状態になった時点で初めて、マージの依頼として報告する')
      expect(text).toContain('`mergeable_state` が `clean` であることで見る。`unknown` なら読み直す')
    })
  })
})
