// c-start が、スレッドのシナリオの合意のカードをチャットに出す決まりを持つかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { givenStep, thenStep, whenStep } from '../_helpers/step.js'

const SKILL = 'skills/c-start/SKILL.md'
const HEADING = '### Step 3: シナリオの合意を頼む'

// 合意の段の見出しの行から、次の同じ深さか浅い見出しまでの本文を返す。コードブロックの中の行は見出しとしない。見出しが無ければ空文字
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

describe('シナリオの合意', () => {
  it('発見の Step で待つスレッドの合意のカードを、チャットに出す', async () => {
    await explains('`c-start` の「シナリオの合意を頼む」の段のテストです。対応待ちのスレッドから問いの定型に合うカードを探し、定型の 1 行とカードをチャットに出す手順を確認します。')
    const file = await givenStep('c-start の SKILL.md がある', () => SKILL)
    const body = await whenStep('SKILL.md からシナリオの合意を頼む段を読む', () => section(readPluginFile(file)))
    await thenStep('対応待ちのスレッドを読み、定型の 1 行とカードを出す手順がある', () => {
      expect(body).toContain('`list_threads` を `state: blocked` で呼び、`next_cursor` が無くなるまで読む')
      expect(body).toContain('`read_thread` で読み')
      expect(body).toContain('問いが `#<Issue の番号> をこのシナリオの案で計画してよいですか` と一致する')
      expect(body).toContain('### シナリオが届いています [#\u{2060}<Issue の番号>](#<スレッドの id>)\n```')
      expect(body).toContain('その下に、そのカードを `decision_ids` で出す')
    })
  })

  it('チャットに出した合意のカードは、もう一度出さない', async () => {
    await explains('`c-start` の「シナリオの合意を頼む」の段のテストです。同じスレッドへのリンクの投稿がカードより後にあれば投稿しないことと、カードの作成時刻までチャットを読むことを確認します。')
    const file = await givenStep('c-start の SKILL.md がある', () => SKILL)
    const body = await whenStep('SKILL.md からシナリオの合意を頼む段を読む', () => section(readPluginFile(file)))
    await thenStep('投稿する条件と、チャットを読む範囲の決まりがある', () => {
      expect(body).toContain('同じスレッドへのリンクを持つ「シナリオが届いています」の投稿が無いか、あってもカードの作成時刻より前なら、投稿する')
      expect(body).toContain('Step 2 で読んだチャットが、集めたカードのうち一番古いものの作成時刻に届いていなければ、cursor で続きを読む')
    })
  })

  it('答えた合意のカードは出さない', async () => {
    await explains('`c-start` の「シナリオの合意を頼む」の段のテストです。選択か取り下げの記録が後にあるカードを除き、答えの無いカードだけを集めることを確認します。')
    const file = await givenStep('c-start の SKILL.md がある', () => SKILL)
    const body = await whenStep('SKILL.md からシナリオの合意を頼む段を読む', () => section(readPluginFile(file)))
    await thenStep('答えの無いカードだけを集める決まりがある', () => {
      expect(body).toContain('`decision_id` がそのカードの id である記録が後に無いカードを集める')
    })
  })

  it('計画の承認の投稿は今の定型のまま出す', async () => {
    await explains('`c-start` の「シナリオの合意を頼む」の段のテストです。問いが定型と一致するカードだけを合意のカードとして扱い、計画の承認のカードを取り違えないことを確認します。')
    const file = await givenStep('c-start の SKILL.md がある', () => SKILL)
    const body = await whenStep('SKILL.md からシナリオの合意を頼む段を読む', () => section(readPluginFile(file)))
    await thenStep('合意のカードを問いの定型だけで見分ける決まりがある', () => {
      expect(body).toContain('合意のカードとして扱うのは、問いが定型と一致するカードだけにする')
    })
  })
})
