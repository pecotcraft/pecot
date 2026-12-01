// c-coordinate が、計画の承認を、計画のコメントの URL を持つ定型の投稿で頼む決まりを持つかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const SKILL = 'skills/c-coordinate/SKILL.md'

describe('計画の承認', () => {
  it('c-coordinate は、Plan と PECOT-Workflow を持つコメントを計画とし、承認を待つ Issue をボードの欄で見分ける', async () => {
    await explains('`c-coordinate` の「計画の承認を頼む」の節のテストです。`Active` で `Needs Attention` の Issue を承認待ちとし、`## Plan` と `## PECOT-Workflow` を持つ新しい方のコメントを計画として扱うことを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('承認待ちの見分け方と、計画のコメントの決め方があることを確かめる', () => {
      expect(text).toContain('`pecot-status` が `Active` で、`Status` が `Needs Attention` の Issue は、スレッドが計画の承認を待っている')
      expect(text).toContain('`## Plan` と `## PECOT-Workflow` の 2 つの見出しを持つコメントを探す。複数あれば新しい方を使う')
    })
  })

  it('c-coordinate は、計画の承認を頼む投稿を、見出し・題・Issue と計画のリンク・依頼の 1 文の定型で 1 件ずつ出す', async () => {
    await explains('`c-coordinate` の SKILL.md のテストです。計画の承認を頼む投稿の定型を確かめます。見出し・Issue の題・2 つのリンク・依頼の 1 文で書かれ、1 件の Issue につき 1 つの投稿とその下のカードにすることを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('定型と、投稿の数の決まりがあることを確かめる', () => {
      expect(text).toContain([
        '### #<Issue の番号>のプランが届いています',
        '**<Issue の題をそのまま>**',
        '',
        '- Issue: [#<Issue の番号> を開く](<Issue の URL>)',
        '- Plan: [Plan を開く](<計画のコメントの URL>)',
        '',
        'ご確認のうえ、承認をお願いいたします。',
      ].join('\n'))
      expect(text).toContain('次の定型で 1 件の Issue につき 1 つ投稿し、その下に承認のカードを出す。要点・補足の文を足さない')
    })
  })

  it('c-coordinate は、チャットに同じ計画の投稿が無いか、計画が直された後だけ、計画の承認を出す', async () => {
    await explains('`c-coordinate` の「計画の承認を頼む」の節のテストです。初めて頼むときと、計画のコメントの `updated_at` より前の投稿しかないときに出し、ほかは出さないことを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('出す条件があることを確かめる', () => {
      expect(text).toContain('チャットに、同じ見出しで同じ計画のコメントの URL の投稿が無いか、あってもコメントの `updated_at` より前なら、出す。ほかは出さない')
    })
  })
})
