// c-start が、計画の承認を、計画のコメントの URL を持つ定型の投稿で頼む決まりを持つかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { givenStep, thenStep, whenStep } from '../_helpers/step.js'

const SKILL = 'skills/c-start/SKILL.md'

describe('計画の承認', () => {
  it('c-start は、Plan と PECOT-Workflow を持つコメントを計画とし、承認を待つ Issue をボードの欄で見分ける', async () => {
    await explains('`c-start` の「計画の承認を頼む」の段のテストです。`Active` で `Needs Attention` の Issue を承認待ちとし、`## Plan` と `## PECOT-Workflow` を持つ新しい方のコメントを計画として扱うことを確認します。')
    const file = await givenStep('c-start の SKILL.md がある', () => SKILL)
    const text = await whenStep('SKILL.md を読む', () => readPluginFile(file))
    await thenStep('承認待ちの見分け方と、計画のコメントの決め方がある', () => {
      expect(text).toContain('`Active` で `Needs Attention` の Issue は、スレッドが計画の承認を待っている')
      expect(text).toContain('`## Plan` と `## PECOT-Workflow` の 2 つの見出しを持つコメントを探す。複数あれば新しい方を使う')
    })
  })

  it('c-start は、計画の承認を頼む投稿を、計画へのリンクを持つ見出しの 1 行で 1 件ずつ出し、その下にスレッドのカードを出す', async () => {
    await explains('`c-start` の「計画の承認を頼む」の段のテストです。投稿は「プランが届いています」の見出しの 1 行だけで、`#` と番号の間に U+2060 を入れた番号が計画のコメントへのリンクになることを確認します。その下に、スレッドが出したカードを `decision_ids` で出すことも確認します。')
    const file = await givenStep('c-start の SKILL.md がある', () => SKILL)
    const text = await whenStep('SKILL.md を読む', () => readPluginFile(file))
    await thenStep('計画の承認の定型と、カードの出し方がある', () => {
      expect(text).toContain('### プランが届いています [#\u{2060}<Issue の番号>](<計画のコメントの URL>)\n```')
      expect(text).toContain('1 件の Issue につき次の 1 行だけを投稿し、その下に、スレッドが出した計画の承認のカードを `decision_ids` で出す')
      expect(text).toContain('`#` と番号の間に U+2060（word joiner）を入れた')
    })
  })

  it('c-start は、チャットに同じ計画の投稿が無いか、計画が直された後だけ、計画の承認を出す', async () => {
    await explains('`c-start` の「計画の承認を頼む」の段のテストです。チャットに同じ計画のコメントの URL の投稿が無いときと、その投稿が計画のコメントの `updated_at` より前のときに出すことを確認します。')
    const file = await givenStep('c-start の SKILL.md がある', () => SKILL)
    const text = await whenStep('SKILL.md を読む', () => readPluginFile(file))
    await thenStep('計画の承認を出す条件がある', () => {
      expect(text).toContain('チャットに同じ計画のコメントの URL を持つ投稿が無いか、あってもコメントの `updated_at` より前なら、投稿する')
    })
  })
})
