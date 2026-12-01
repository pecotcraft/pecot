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

  it('c-coordinate は、計画の承認を頼む投稿を、見出し・題・Issue と計画のリンク・依頼の 1 文の定型で 1 件ずつ出す', async () => {
    await explains('`c-coordinate` の SKILL.md のテストです。計画の承認を頼む投稿の定型が、見出し・Issue の題・Issue と計画のコメントへのリンク・依頼の 1 文で書かれ、1 件の Issue につき 1 つの投稿にすることを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('定型と、投稿の数と見出しの使い道の決まりがあることを確かめる', () => {
      expect(text).toContain([
        '    ### #<Issue の番号>の実装計画が届いています',
        '    **<Issue の題をそのまま>**',
        '',
        '    - Issue: [#<Issue の番号> を開く](<Issue の URL>)',
        '    - 計画: [計画のコメントを開く](<計画のコメントの URL>)',
        '',
        '    計画をご確認のうえ、承認をお願いいたします。',
      ].join('\n'))
      expect(text).toContain('1 件の Issue につき 1 つにし、次の定型で書く。要点・補足などの文を足さない')
      expect(text).toContain('計画の承認の投稿だけに使う')
    })
  })
})
