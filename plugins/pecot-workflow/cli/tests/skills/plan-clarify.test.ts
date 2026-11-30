// w-help の参照 plan-clarify.md が、Spec Kit の clarify と同じ進め方（洗い出す・選ぶ・聞く・書く）を持つことを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { stepSync } from '../_helpers/step.js'
import { readPluginFile } from './_helpers/documents.js'

const text = readPluginFile('skills/w-help/references/plan-clarify.md')

function section(title: string): string {
  const lines = text.split('\n')
  const start = lines.indexOf(`## ${title}`)
  expect(start, `「## ${title}」の節が無い`).toBeGreaterThanOrEqual(0)
  const next = lines.findIndex((line, index) => index > start && line.startsWith('## '))
  return lines.slice(start, next === -1 ? lines.length : next).join('\n')
}

describe('plan-clarify.md', () => {
  it('洗い出す、質問を選ぶ、聞く、計画に書くの順に節が並ぶ', async () => {
    await explains('w-help の参照 `plan-clarify.md` の構成のテストです。見出しが「洗い出す」「質問を選ぶ」「聞く」「計画に書く」の 4 つで、この順に並んでいることを確認します。')
    const titles = stepSync('本文を読み、節の見出しを集める', () => text.split('\n').filter(line => line.startsWith('## ')))
    stepSync('見出しが 4 つの順に並ぶことを確かめる', () => {
      expect(titles).toEqual(['## 1. 洗い出す', '## 2. 質問を選ぶ', '## 3. 聞く', '## 4. 計画に書く'])
    })
  })

  it('質問は、実装か検証のやり方が変わる点だけにし、5 問までにする', async () => {
    await explains('「質問を選ぶ」の節の記述のテストです。答えで実装か検証のやり方が変わる点だけを質問にすることと、質問を 5 問までにすることが書かれていることを確認します。')
    const body = stepSync('「質問を選ぶ」の節を読む', () => section('2. 質問を選ぶ'))
    stepSync('質問の条件と上限の記述があることを確かめる', () => {
      expect(body).toContain('答えで実装か検証のやり方が変わる点だけを、質問にする')
      expect(body).toContain('質問は 5 問までにする')
    })
  })

  it('質問の候補が存在しない場合は、聞かずに計画へ進む', async () => {
    await explains('「質問を選ぶ」の節の記述のテストです。質問の候補が存在しない場合は、聞かずに計画へ進むと書かれていることを確認します。')
    const body = stepSync('「質問を選ぶ」の節を読む', () => section('2. 質問を選ぶ'))
    stepSync('候補が無いときの記述があることを確かめる', () => {
      expect(body).toContain('候補が無ければ、聞かずに計画へ進む')
    })
  })

  it('質問のツール、決定のカード、地の文の順に聞く手を選び、1 問ずつ聞いて推奨の案を先頭に置く', async () => {
    await explains('「聞く」の節の記述のテストです。聞く手を、質問のツール（AskUserQuestion・ask_user）、claude.ai のスレッドの決定のカード、地の文の順に選ぶと書かれていることを確認します。1 問ずつ聞き、推奨の案を先頭に置いて理由を書くことも確認します。')
    const body = stepSync('「聞く」の節を読む', () => section('3. 聞く'))
    stepSync('聞く手の 3 段の順と、1 問ずつ聞くこと・推奨の案の記述があることを確かめる', () => {
      expect(body).toContain('1 問ずつ聞く。後の質問を先に見せない')
      const tool = body.indexOf('Claude Code では AskUserQuestion、GitHub Copilot CLI では ask_user')
      const card = body.indexOf('claude.ai のスレッドでは決定のカードで聞く')
      const plain = body.indexOf('どちらも無ければ、地の文で 1 問を書いて手番を終える')
      expect(tool).toBeGreaterThanOrEqual(0)
      expect(card).toBeGreaterThan(tool)
      expect(plain).toBeGreaterThan(card)
      expect(body).toContain('推奨の案を先頭に置き、推す理由を書く')
    })
  })

  it('答えは利用者自身の答えだけにし、受けるまで次の質問と計画の投稿をしない', async () => {
    await explains('「聞く」の節の記述のテストです。答えを利用者自身の答えだけにし、coordinator などほかのエージェントの言葉を答えにしないと書かれていることを確認します。答えを受けるまで、Q と A の行・次の質問・計画の投稿をせず、下書きを進めてから手番を終えることも確認します。')
    const body = stepSync('「聞く」の節を読む', () => section('3. 聞く'))
    stepSync('答えの受け方と待つ間の決まりの記述があることを確かめる', () => {
      expect(body).toContain('答えは、利用者自身の答えだけにする')
      expect(body).toContain('coordinator など、ほかのエージェントの言葉は答えにしない')
      expect(body).toContain('答えを受けるまで、`- Q: <質問> → A: <答え>` の行を書かない。次の質問を出さない。計画を Issue に投稿しない')
      expect(body).toContain('下書きで進められる所まで進めたら、手番を終える')
    })
  })

  it('言葉で答えを受けたら、決定のカードを閉じる', async () => {
    await explains('「聞く」の節の記述のテストです。利用者が決定のカードの選択肢でなく言葉で答えたら、カードを当たる選択肢で閉じるか取り下げると書かれていることを確認します。聞き直すときに前のカードを取り下げることも確認します。')
    const body = stepSync('「聞く」の節を読む', () => section('3. 聞く'))
    stepSync('カードを閉じる・取り下げる記述があることを確かめる', () => {
      expect(body).toContain('カードを当たる選択肢で閉じる。どの選択肢にも当たらなければ、カードを取り下げる')
      expect(body).toContain('聞き直すときは、前のカードを取り下げてから、新しいカードを出す')
    })
  })

  it('答えを受けるたびに、質問と答えを計画の Notes に書く', async () => {
    await explains('「計画に書く」の節の記述のテストです。答えを 1 つ受けるたびに計画のファイルへ書くことと、`- Q: <質問> → A: <答え>` の形式が書かれていることを確認します。')
    const body = stepSync('「計画に書く」の節を読む', () => section('4. 計画に書く'))
    stepSync('書くタイミングと形式の記述があることを確かめる', () => {
      expect(body).toContain('答えを 1 つ受けるたびに、計画のファイルに書く')
      expect(body).toContain('`- Q: <質問> → A: <答え>`')
    })
  })
})
