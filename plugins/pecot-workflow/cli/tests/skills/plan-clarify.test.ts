// w-help の参照 plan-clarify.md が、発見の節と、Spec Kit の clarify と同じ進め方（洗い出す・選ぶ・聞く・書く）を持つことを確かめる。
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
  it('発見と clarify の節があり、clarify は抽出する・質問を選ぶ・質問する・計画に書くの順に並ぶ', async () => {
    await explains('w-help の参照 `plan-clarify.md` の構成のテストです。`##` の見出しが発見と clarify の順に並んでいることを確認します。clarify の下の `###` の見出しは、抽出する・質問を選ぶ・質問する・計画に書くの順に並んでいることを確認します。')
    const file = givenStepSync('文書が w-help の plan-clarify.md になっている', () => 'skills/w-help/references/plan-clarify.md')
    const { top, steps } = whenStepSync('文書を読み、節の見出しを集める', () => {
      const lines = readPluginFile(file).split('\n')
      return {
        top: lines.filter(line => line.startsWith('## ')),
        steps: section('## clarify').split('\n').filter(line => line.startsWith('### ')),
      }
    })
    thenStepSync('見出しが発見・clarify の順で、clarify の下が 4 つの順に並ぶ', () => {
      expect(top).toEqual(['## 発見', '## clarify'])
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
      expect(body).toContain('答えの出ていない質問が無くなったとき、利用者が質問を切り上げたときに終える')
      expect(body).toContain('利用者が切り上げたときは、残りの質問ごとに仮定を決め、Questions に `- 前提:` の項目で書く')
    })
  })

  it('答えを受けるたびに、答えを計画の Rules・Approach・Verification に反映し、Questions に Q と A の組で書く', async () => {
    await explains('「計画に書く」の節の記述のテストです。答えを 1 つ受けるたびに計画の対応する見出しへ反映し、Questions に質問と答えの組を書き、すべての質問に答えが出てから投稿することが書かれていることを確認します。')
    const title = givenStepSync('確かめる節が「4. 計画に書く」となっている', () => '### 4. 計画に書く')
    const body = whenStepSync('「計画に書く」の節を読む', () => section(title))
    thenStepSync('書くタイミングと反映先の記述がある', () => {
      expect(body).toContain('答えを 1 つ受けるたびに、計画のファイルに書く')
      expect(body).toContain('答えを、対応する見出し（Rules・Approach・Verification）に反映する')
      expect(body).toContain('質問と答えを、Spec Kit の clarify と同じ `- Q: <質問> → A: <答え>` の 1 行で Questions に書く')
      expect(body).toContain('計画は、すべての質問に答えが出てから投稿する')
    })
  })

  it('合意の決定のカードの問いを、Issue の番号を含む決まった文にする', async () => {
    await explains('「合意の決定のカード」の節の記述のテストです。coordinator がチャットで合意のカードを見分けられるように、問いが Issue の番号を含む決まった文で書かれていることを確認します。')
    const heading = givenStepSync('plan-clarify.md に合意の決定のカードの節がある', () => '### 合意の決定のカード')
    const body = whenStepSync('合意の決定のカードの節を読む', () => section(heading))
    thenStepSync('カードの問いの決まった文がある', () => {
      expect(body).toContain('問いは `#<Issue の番号> をこのシナリオの案で計画してよいですか` にする')
    })
  })
})
