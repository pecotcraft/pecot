// c-approval が、計画の承認を、計画のコメントの URL を持つ定型の投稿で頼む決まりを持つかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const SKILL = 'skills/c-approval/SKILL.md'

describe('計画の承認', () => {
  it('c-approval は、冒頭の 1 行に流れを持ち、手順の段を同じ順で並べる', async () => {
    await explains('`c-approval` の冒頭と「手順」の節のテストです。冒頭の 1 行の流れと Step 1〜4 の見出しが同じ順で並び、`pecot-c:c-start` の後に行うことを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('冒頭の流れと、段の見出しの順を確かめる', () => {
      expect(text).toContain('**承認を待つ Issue を集める→チャットを読む→計画の承認を頼む→答えをスレッドに送る。**')
      const heads = text.split('\n').filter(line => line.startsWith('### Step '))
      expect(heads).toEqual([
        '### Step 1: 承認を待つ Issue を集める',
        '### Step 2: チャットを読む',
        '### Step 3: 計画の承認を頼む',
        '### Step 4: 答えをスレッドに送る',
      ])
      expect(text).toContain('`pecot-c:c-start` の手順の後に行う')
    })
  })

  it('c-approval は、Active で Needs Attention の Issue を承認待ちとし、Plan と PECOT-Workflow を持つコメントを計画とする', async () => {
    await explains('`c-approval` の Step 1 のテストです。`Active` で `Needs Attention` の Issue を承認待ちとし、`## Plan` と `## PECOT-Workflow` を持つ新しい方のコメントを計画として扱うことを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('承認待ちの見分け方と、計画のコメントの決め方があることを確かめる', () => {
      expect(text).toContain('`Active` で `Needs Attention` の Issue を集める。この Issue は、スレッドが計画の承認を待っている')
      expect(text).toContain('`## Plan` と `## PECOT-Workflow` の 2 つの見出しを持つコメントを探す。複数あれば新しい方を使う')
    })
  })

  it('c-approval は、計画の承認を頼む投稿を、見出し・題・Issue と計画のリンク・依頼の 1 文の定型で 1 件ずつ出す', async () => {
    await explains('`c-approval` の Step 3 のテストです。計画の承認を頼む投稿の定型を確かめます。見出し・Issue の題・2 つのリンク・依頼の 1 文で書かれ、1 件の Issue につき 1 つの投稿とその下のカードにすることを確認します。')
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
      expect(text).toContain('次の定型のとおり 1 件の Issue につき 1 つ投稿し、その下に承認のカードを出す')
    })
  })

  it('c-approval は、チャットに同じ計画の投稿が無いか、計画が直された後だけ、計画の承認を出す', async () => {
    await explains('`c-approval` の Step 3 のテストです。チャットに同じ計画のコメントの URL の投稿が無いときと、その投稿が計画のコメントの `updated_at` より前のときに出すことを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('出す条件があることを確かめる', () => {
      expect(text).toContain('チャットに同じ計画のコメントの URL を持つ投稿が無いか、あってもコメントの `updated_at` より前なら、投稿する')
    })
  })

  it('c-approval は、承認への利用者の答えを、計画を待つスレッドに送る', async () => {
    await explains('`c-approval` の Step 4 のテストです。利用者が承認のカードに答えたときと、計画への答えを coordinator へ書いたときの扱いを確認します。答えは、計画を待つスレッドへ送ります。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('答えを送る決まりがあることを確かめる', () => {
      expect(text).toContain('その答えを添えて、計画を待つスレッドに送る')
      expect(text).toContain('承認として扱うのは、利用者本人の言葉と選択だけ')
    })
  })
})
