// c-coordinate の、定期の巡回と起動の承認の決まりが、スキルにあるかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const SKILL = 'skills/c-coordinate/SKILL.md'

// 見出しから次の同じ深さの見出しまでの本文を返す。見出しの番号は無視する。見出しが無ければ空文字
function section(text: string, heading: string): string {
  const lines = text.split('\n')
  const start = lines.findIndex(line => line.startsWith('## ') && line.endsWith(` ${heading}`))
  if (start === -1) return ''
  const end = lines.findIndex((line, index) => index > start && line.startsWith('## '))
  return lines.slice(start + 1, end === -1 ? undefined : end).join('\n')
}

describe('定期の巡回', () => {
  it('c-coordinate の定期の巡回の節は、置く条件・間隔の既定・1 文のプロンプト・止め方を持つ', async () => {
    await explains('`c-coordinate` の「定期の巡回」の節のテストです。利用者が頼んだときに予定タスクを 1 つ置くこと、間隔の既定が 1 時間であること、止めるよう言われたら消すことが書かれていることを確認します。')
    let body = ''
    await step('SKILL.md から定期の巡回の節を読む', () => {
      body = section(readPluginFile(SKILL), '定期の巡回')
    })
    await step('節に、置く条件・間隔・プロンプト・止め方があることを確かめる', () => {
      expect(body).toContain('頼まれる前に置かない')
      expect(body).toContain('言わなければ 1 時間にする')
      expect(body).toContain('24 を割り切る時間（1・2・3・4・6・8・12 時間）だけにする')
      expect(body).toContain('`/pecot-c:c-coordinate` で巡回する')
      expect(body).toContain('巡回があり、有効なら、足さない')
      expect(body).toContain('`delete_trigger` で消させる')
      expect(body).toContain('巡回を置いたときの履歴が無ければ')
      expect(body).toContain('カードを出さない')
    })
  })

  it('c-coordinate の定期の巡回の節は、予定タスクを作る・直す・消すのをスレッドに任せ、coordinator の会話に届けさせる', async () => {
    await explains('`c-coordinate` の「定期の巡回」の節のテストです。予定タスクを作る・直す・消すツールを起こしたスレッドに呼ばせ、届け先を coordinator の会話にすることを確認します。')
    let body = ''
    await step('SKILL.md から定期の巡回の節を読む', () => {
      body = section(readPluginFile(SKILL), '定期の巡回')
    })
    await step('予定タスクを作る・直す・消す行が、すべてスレッドに行わせる文であることを確かめる', () => {
      const lines = body.split('\n').filter(line => /`(?:create|update|delete)_trigger`/.test(line))
      expect(lines.length).toBeGreaterThan(0)
      for (const line of lines) expect(line).toContain('スレッド')
    })
    await step('巡回の見つけ方・届け先・止めた後の会話があることを確かめる', () => {
      expect(body).toContain('`list_triggers`')
      expect(body).toContain('`get_trigger`')
      expect(body).toContain('`persistent_session_id`')
      expect(body).toContain('届け先の coordinator の会話は残る')
    })
  })

  it('c-coordinate の割り振りの節は、Issue ごとに決定のカードで起動を聞き、承認された Issue だけを割り振る', async () => {
    await explains('`c-coordinate` の「割り振ってスレッドを起こす」の節のテストです。起動を決定のカードで聞くこと、開いたカードに重ねないこと、名指しの発言を承認とすることが書かれていることを確認します。')
    let body = ''
    await step('SKILL.md から割り振りの節を読む', () => {
      body = section(readPluginFile(SKILL), '割り振ってスレッドを起こす')
    })
    await step('節に、カードで聞く決まりと承認の決まりがあることを確かめる', () => {
      expect(body).toContain('起動するかを決定のカードで利用者に聞く')
      expect(body).toContain('重ねて出さない')
      expect(body).toContain('聞き直さない')
      expect(body).toContain('この会話の履歴から読む')
      expect(body).toContain('その発言を承認とし、カードを出さない')
      expect(body).toContain('承認された Issue ごとに、新しいスレッドを起こす')
    })
  })
})

describe('利用者に上げる判断', () => {
  it('c-coordinate は、開いたままの決定のカードで待つスレッドを推奨どおりに再開させない', async () => {
    await explains('`c-coordinate` の「利用者に上げる判断」の節のテストです。スキルが決定のカードを出して待つスレッドを、推奨どおりに再開させないことを確認します。答えは利用者のものだけを受け、利用者の答えの発言をスレッドに送ることも確認します。')
    let body = ''
    await step('SKILL.md から利用者に上げる判断の節を読む', () => {
      body = section(readPluginFile(SKILL), '利用者に上げる判断')
    })
    await step('節に、カードで待つスレッドの扱いがあることを確かめる', () => {
      expect(body).toContain('スキルが決定のカードで利用者に聞く問い')
      expect(body).toContain('カードで待つスレッドを、推奨どおりに再開させない')
      expect(body).toContain('coordinator の言葉は答えにならない')
      expect(body).toContain('その発言を付けてスレッドに送る')
      expect(body).toContain('計画の承認と、開いたままの決定のカードで待つスレッド')
      expect(body).not.toContain('clarify の質問で待つスレッドは除く')
    })
  })

  it('c-coordinate は、カードで文を受ける選択肢が選ばれて利用者の文を待つスレッドを再開させず、待たれた文を送る', async () => {
    await explains('`c-coordinate` の「利用者に上げる判断」の節のテストです。カードで文を受ける選択肢が選ばれた後に利用者の文を待つスレッドを、再開の対象から除くことを確認します。利用者が coordinator 宛てに書いた待たれている文を、スレッドへ送ることも確認します。')
    let body = ''
    await step('SKILL.md から利用者に上げる判断の節を読む', () => {
      body = section(readPluginFile(SKILL), '利用者に上げる判断')
    })
    await step('節に、文を待つスレッドの扱いがあることを確かめる', () => {
      expect(body).toContain('カードで文を受ける選択肢が選ばれて利用者の文を待つスレッドは除く')
      expect(body).toContain('カードへの答えや待たれている文を coordinator に書いたときは、その発言を付けてスレッドに送る')
      expect(body).toContain('決定のカードへの答えと、スレッドが待つ文は除く')
    })
  })
})
