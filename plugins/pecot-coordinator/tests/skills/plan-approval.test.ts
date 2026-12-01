// c-coordinate が、計画の承認を頼むときに計画のコメントの URL を付ける決まりを持つかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const SKILL = 'skills/c-coordinate/SKILL.md'

describe('計画の承認', () => {
  it('c-coordinate は、計画のコメントの URL を付けて承認を頼み、Issue の URL だけで頼まない', async () => {
    await explains('`c-coordinate` の SKILL.md のテストです。計画の承認を頼むときに、`## Plan` と `## PECOT-Workflow` を持つコメントの `html_url` を付け、Issue の URL だけで頼まないことが書かれていることを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('計画のコメントの URL を付ける決まりがあることを確かめる', () => {
      expect(text).toContain('計画のコメントの URL を付けて、利用者に承認を頼む')
      expect(text).toContain('`## Plan` と `## PECOT-Workflow` の 2 つの見出しを持つコメントにする。複数あれば、新しい方を使う')
      expect(text).toContain('`#issuecomment-` で終わる URL')
      expect(text).toContain('Issue の URL だけで頼まない')
    })
  })
})
