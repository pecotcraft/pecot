// w-help の参照 plan-clarify.md が、Spec Kit の clarify と同じ進め方（洗い出す・選ぶ・聞く・書く）と、計画のシナリオの節を持つことを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { readPluginFile } from './_helpers/documents.js'

const text = readPluginFile('skills/w-help/references/plan-clarify.md')

/**
見出しの行から、同じ深さか浅い見出しの手前までの本文
*/
function section(heading: string): string {
  const lines = text.split('\n')
  const start = lines.indexOf(heading)
  expect(start, `「${heading}」の節が無い`).toBeGreaterThanOrEqual(0)
  const depth = heading.indexOf(' ')
  const next = lines.findIndex((line, index) => index > start && /^#{2,3} /u.test(line) && line.indexOf(' ') <= depth)
  return lines.slice(start, next === -1 ? lines.length : next).join('\n')
}

describe('plan-clarify.md', () => {
  it('clarify とシナリオの節があり、clarify は抽出する・質問を選ぶ・質問する・計画に書くの順に並ぶ', async () => {
    await explains('w-help の参照 `plan-clarify.md` の構成のテストです。`##` の見出しが clarify とシナリオの順に並んでいることを確認します。clarify の下の `###` の見出しは、抽出する・質問を選ぶ・質問する・計画に書くの順に並んでいることを確認します。')
    const file = givenStepSync('文書が w-help の plan-clarify.md になっている', () => 'skills/w-help/references/plan-clarify.md')
    const { top, steps } = whenStepSync('文書を読み、節の見出しを集める', () => {
      const lines = readPluginFile(file).split('\n')
      return {
        top: lines.filter(line => line.startsWith('## ')),
        steps: section('## clarify').split('\n').filter(line => line.startsWith('### ')),
      }
    })
    thenStepSync('見出しが clarify・シナリオの順で、clarify の下が 4 つの順に並ぶ', () => {
      expect(top).toEqual(['## clarify', '## シナリオ'])
      expect(steps).toEqual(['### 1. 抽出する', '### 2. 質問を選ぶ', '### 3. 質問する', '### 4. 計画に書く'])
    })
  })

  it('質問は、実装か検証のやり方が変わる点だけにし、影響と不確かさの大きい順に聞く', async () => {
    await explains('「質問を選ぶ」の節の記述のテストです。答えで実装か検証のやり方が変わる点だけを質問にすることと、影響と不確かさの大きい順に聞くことが書かれていることを確認します。')
    const title = givenStepSync('確かめる節が「2. 質問を選ぶ」になっている', () => '### 2. 質問を選ぶ')
    const body = whenStepSync('「質問を選ぶ」の節を読む', () => section(title))
    thenStepSync('質問の条件と上限の記述がある', () => {
      expect(body).toContain('答えで実装か検証のやり方が変わる点だけを、質問にする')
      expect(body).toContain('質問の候補は、影響と不確かさの大きい順に並べて聞く')
    })
  })

  it('質問の候補が存在しない場合は、聞かずに計画へ進む', async () => {
    await explains('「質問を選ぶ」の節の記述のテストです。質問の候補が存在しない場合は、聞かずに計画へ進むと書かれていることを確認します。')
    const title = givenStepSync('確かめる節が「2. 質問を選ぶ」になっている', () => '### 2. 質問を選ぶ')
    const body = whenStepSync('「質問を選ぶ」の節を読む', () => section(title))
    thenStepSync('候補が無いときの記述がある', () => {
      expect(body).toContain('候補が無ければ、聞かずに計画へ進む')
    })
  })

  it('決定のカードで 1 問ずつ聞き、環境ごとの聞き方の分岐を書かない', async () => {
    await explains('「質問する」の節の記述のテストです。質問を決定のカードで 1 問ずつ聞き、次の質問は前の答えを受けてから見せると書かれていることを確認します。カードの出し方は SKILL.md から指す参照「利用者に聞く」に任せ、この節から参照を指さず、環境ごとの聞き方の分岐も無いことを確認します。')
    const title = givenStepSync('確かめる節が「3. 質問する」になっている', () => '### 3. 質問する')
    const body = whenStepSync('「質問する」の節を読む', () => section(title))
    thenStepSync('聞き方の記述があり、参照と分岐が無い', () => {
      expect(body).toContain('質問は決定のカードで 1 問ずつ聞く。次の質問は前の答えを受けてから見せる')
      for (const word of ['AskUserQuestion', 'ask_user', '地の文', 'ask-user.md']) expect(body).not.toContain(word)
    })
  })

  it('答えは受けてから計画に書き、計画は質問を終えてから投稿する', async () => {
    await explains('「質問する」の節の記述のテストです。答えは受けてから計画に書き、次の質問はその後に出し、計画は質問を終えてから投稿すると書かれていることを確認します。')
    const title = givenStepSync('確かめる節が「3. 質問する」になっている', () => '### 3. 質問する')
    const body = whenStepSync('「質問する」の節を読む', () => section(title))
    thenStepSync('待つ間の決まりの記述がある', () => {
      expect(body).toContain('答えは受けてから計画に書く。次の質問は、前の答えを計画に書いてから出す。計画は質問を終えてから Issue に投稿する')
      expect(body).toContain('答えの出ていない質問が無くなったときに終える')
      expect(body).not.toContain('前提')
    })
  })

  it('答えを受けるたびに、答えを計画の Rules に反映し、Questions にカードの問いと選ばれた案をそのまま写す', async () => {
    await explains('「計画に書く」の節の記述のテストです。答えを受けるたびに Rules へ反映し、Questions にカードの問いと選ばれた案を文のまま写し、答えが出てから投稿すると書かれていることを確認します。')
    const title = givenStepSync('確かめる節が「4. 計画に書く」となっている', () => '### 4. 計画に書く')
    const body = whenStepSync('「計画に書く」の節を読む', () => section(title))
    thenStepSync('書くタイミングと反映先の記述がある', () => {
      expect(body).toContain('答えを 1 つ受けるたびに、計画のファイルに書く')
      expect(body).toContain('答えが Rules を変えるなら、Rules に反映する')
      expect(body).toContain('Questions に、質問ごとに `Q1.` の番号を付けた h3 を立て、見出しにカードの問いを写す。その下に、選ばれた案の名前と説明をカードの文のまま写す。理由や言い換えは足さない')
      expect(body).toContain('計画は、すべての質問に答えが出てから投稿する')
    })
  })

  it('シナリオは計画の Rules に書き、利用者は計画の承認でシナリオに合意する', async () => {
    await explains('「シナリオ」の節の記述のテストです。シナリオを計画の Rules に書き、合意の決定のカードを使わずに、計画の承認でシナリオに合意することを確認します。')
    const heading = givenStepSync('確かめる節が「シナリオ」になっている', () => '## シナリオ')
    const { body, whole } = whenStepSync('「シナリオ」の節と文書の全体を読む', () => ({ body: section(heading), whole: text }))
    thenStepSync('シナリオの書き先と合意の時機の記述があり、合意のカードの記述が無い', () => {
      expect(body).toContain('計画の Rules にシナリオを書く')
      expect(whole).toContain('利用者は、計画の承認でシナリオに合意する')
      expect(whole).not.toContain('合意の決定のカード')
      expect(whole).not.toContain('発見')
    })
  })
})
