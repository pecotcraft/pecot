// c-start が、計画の承認を、計画を返信に書いたスレッドへのリンクを持つ定型の投稿で頼む決まりを持つかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { givenStep, thenStep, whenStep } from '../_helpers/step.js'

const SKILL = 'skills/c-start/SKILL.md'
const HEADING = '### Step 3: 計画の承認を頼む'

// 計画の承認の段の見出しの行から、次の同じ深さか浅い見出しまでの本文を返す。コードブロックの中の行は見出しとしない。見出しが無ければ空文字
function section(text: string): string {
  const lines = text.split('\n')
  const start = lines.indexOf(HEADING)
  if (start === -1) return ''
  const depth = HEADING.indexOf(' ')
  const body: string[] = []
  const rest = lines.slice(start + 1)
  let isFenced = false
  for (const line of rest) {
    if (!isFenced && /^#+ /.test(line) && line.indexOf(' ') <= depth) break
    if (line.startsWith('```')) isFenced = !isFenced
    body.push(line)
  }
  return body.join('\n')
}

describe('計画の承認', () => {
  it('c-start は、承認を待つ Issue をボードの欄で見分け、対応待ちのスレッドから Issue の題と同じ問いのカードを探す', async () => {
    await explains('`c-start` の「計画の承認を頼む」の段のテストです。`Active` で `Needs Attention` の Issue を承認待ちとし、対応待ちのスレッドから、Issue の題から種別の接頭辞を外した問いのカードを探すことを確認します。')
    const file = await givenStep('c-start の SKILL.md がある', () => SKILL)
    const body = await whenStep('SKILL.md から計画の承認を頼む段を読む', () => section(readPluginFile(file)))
    await thenStep('承認待ちの見分け方と、カードの探し方がある', () => {
      expect(body).toContain('`Active` で `Needs Attention` の Issue は、スレッドが計画の承認を待っている')
      expect(body).toContain('`list_threads` を `state: blocked` で呼び、`next_cursor` が無くなるまで読む')
      expect(body).toContain('問いが、承認を待つ Issue の題から `[Task]` などの種別の接頭辞を外した文と一致するカードにする')
      expect(body).toContain('`decision_id` がそのカードの id である記録が後に無いカードを集める')
    })
  })

  it('c-start は、計画の承認を頼む投稿を、スレッドへのリンクを持つ見出しの 1 行で 1 件ずつ出し、その下にスレッドのカードを出す', async () => {
    await explains('`c-start` の「計画の承認を頼む」の段のテストです。投稿は「プランが届いています」の見出しの 1 行だけで、U+2060 を入れた番号が、計画を返信に書いたスレッドへのリンクになることを確認します。')
    const file = await givenStep('c-start の SKILL.md がある', () => SKILL)
    const body = await whenStep('SKILL.md から計画の承認を頼む段を読む', () => section(readPluginFile(file)))
    await thenStep('計画の承認の定型と、カードの出し方がある', () => {
      expect(body).toContain('### プランが届いています [#\u{2060}<Issue の番号>](#<スレッドの id>)\n```')
      expect(body).toContain('投稿は 1 件の Issue ごとに次の 1 行だけとし、その行の下で、そのカードを `decision_ids` で出す')
      expect(body).toContain('リンク先は、計画の全文を返信で示したスレッドとする')
      expect(body).toContain('`#` と番号の間に U+2060（word joiner）を入れた')
      expect(body).not.toContain('計画のコメントの URL')
    })
  })

  it('c-start は、チャットに同じスレッドの投稿が無いか、カードが出し直された後だけ、計画の承認を出す', async () => {
    await explains('`c-start` の「計画の承認を頼む」の段のテストです。チャットに同じスレッドへのリンクの投稿が無いときと、その投稿がカードの作成時刻より前のときに出すことを確認します。')
    const file = await givenStep('c-start の SKILL.md がある', () => SKILL)
    const body = await whenStep('SKILL.md から計画の承認を頼む段を読む', () => section(readPluginFile(file)))
    await thenStep('計画の承認を出す条件がある', () => {
      expect(body).toContain('チャットに同じスレッドへのリンクを持つ「プランが届いています」の投稿が無いか、あってもカードの作成時刻より前なら、投稿する')
    })
  })

  it('c-start は、シナリオの合意を頼む投稿を持たない', async () => {
    await explains('`c-start` の SKILL.md のテストです。シナリオの合意の段と「シナリオが届いています」の投稿の定型が存在しないことを確認します。')
    const file = await givenStep('c-start の SKILL.md がある', () => SKILL)
    const text = await whenStep('SKILL.md を読む', () => readPluginFile(file))
    await thenStep('シナリオの合意の段と定型が無い', () => {
      expect(text).not.toContain('シナリオの合意')
      expect(text).not.toContain('シナリオが届いています')
    })
  })
})
