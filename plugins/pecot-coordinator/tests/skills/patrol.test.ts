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
      expect(body).toContain('Skill ツールで `pecot-c:c-coordinate` を呼び、巡回の手順で巡回する')
      expect(body).toContain('巡回があり、有効なら、足さない')
      expect(body).toContain('`delete_trigger` で消させる')
      expect(body).not.toContain('`/pecot-c:c-coordinate` で巡回する')
      expect(body).not.toContain('巡回を置いたときの履歴が無ければ')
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
      expect(body).toContain('プロジェクトのチャットに起動のカードがある Issue として見分ける')
      expect(body).toContain('`<owner/repo>#<Issue の番号> <Issue の題> を始めますか`')
      expect(body).toContain('起動のカードは、問いの `<owner/repo>#<Issue の番号>` で見分ける')
      expect(body).not.toContain('この会話の履歴から読む')
      expect(body).toContain('その発言を承認とし、カードを出さない')
      expect(body).toContain('承認された Issue ごとに、新しいスレッドを起こす')
    })
  })
})

// 節の中の小見出しから、次の同じ深さか浅い見出しまでの本文を返す。見出しが無ければ空文字
function subsection(text: string, heading: string): string {
  const lines = text.split('\n')
  const start = lines.findIndex(line => line === `### ${heading}`)
  if (start === -1) return ''
  const end = lines.findIndex((line, index) => index > start && /^#{2,3} /.test(line))
  return lines.slice(start + 1, end === -1 ? undefined : end).join('\n')
}

// 番号の付いた段（`1. ` で始まる行）の先頭の文を、番号の順に返す
function steps(body: string): readonly string[] {
  return body.split('\n').filter(line => /^\d+\. /.test(line))
}

describe('巡回で起きたら', () => {
  it('c-coordinate の巡回の手順は、8 つの段を決まった順に持ち、段ごとに読むツールを名指す', async () => {
    await explains('`c-coordinate` の「巡回で起きたら」の小見出しのテストです。巡回 1 回の手順が、リポとボード・準備・チャット・PR・計画の承認・起動・止まったスレッド・投稿しない終わり方の 8 段の順で書かれ、段ごとに読むツールが名指されていることを確認します。')
    let body = ''
    await step('SKILL.md から巡回で起きたらの小見出しを読む', () => {
      body = subsection(readPluginFile(SKILL), '巡回で起きたら')
    })
    await step('段が 8 つあり、決まった順に並ぶことを確かめる', () => {
      const heads = steps(body).map(line => line.replace(/^\d+\. /, '').split('。')[0])
      expect(heads).toEqual([
        'リポとボードを決める',
        '準備を確かめる',
        'チャットを読む',
        'PR を読む',
        '計画の承認を読む',
        '起動を聞く',
        '止まったスレッドを再開させる',
        '1〜7 段で新しく出したものが無ければ、何も投稿しない',
      ])
    })
    await step('段ごとに、読むツールと読む範囲が書かれていることを確かめる', () => {
      const lines = steps(body)
      expect(lines[0]).toContain('当たるボードをすべて読む。ボード 1 つで済ませない')
      expect(lines[2]).toContain('`read_project_chat`')
      expect(lines[3]).toContain('`list_pull_requests`（`state: open`）')
      expect(lines[3]).toContain('`pull_request_read`（`get`）')
      expect(body).toContain('ボードごとに `projects_list`（`list_project_items`）で 1 回読み、開いた Issue のうち次の 2 つを集める')
      expect(body).toContain('1 段で集めた Issue のうち、一番古いものの作成時刻より前の投稿に届くまで')
      expect(lines[4]).toContain('1 段で集めた、`Active` で `Needs Attention` の Issue')
      expect(lines[5]).toContain('3 節の 3 つで割り振り済みを除く')
      expect(lines[6]).toContain('`list_threads`')
      expect(lines[6]).toContain('`message_thread`')
    })
  })

  it('c-coordinate の巡回の手順は、チャットで依頼済みを見分け、出した依頼を重ねて出さない', async () => {
    await explains('`c-coordinate` の「巡回で起きたら」の小見出しのテストです。計画の承認・起動のカード・準備の投稿を、プロジェクトのチャットにある投稿で依頼済みと見分けて重ねないこと、計画が直されたときだけ頼み直すことを確認します。')
    let body = ''
    await step('SKILL.md から巡回で起きたらの小見出しを読む', () => {
      body = subsection(readPluginFile(SKILL), '巡回で起きたら')
    })
    await step('依頼ごとに、チャットで見分けて出さない条件があることを確かめる', () => {
      expect(body).toContain('依頼済みかは、会話の履歴ではなく、プロジェクトのチャットで見分ける')
      expect(body).toContain('雛形の不足と版のずれは、巡回では投稿しない。利用者の発言で起きたときに、返事の中で伝える')
      expect(body).toContain('その投稿がコメントの `updated_at` より後なら、出さない')
      expect(body).toContain('計画が直されて頼み直されたときだけ、もう一度出す')
      expect(body).toContain('チャットに、その Issue の起動のカードがあれば、出さない')
    })
    await step('PR の状態ごとの扱いと、止まったスレッドに送り直さない条件があることを確かめる', () => {
      expect(body).toContain('`dirty`: 担当のスレッドに `message_thread` で直させる。利用者には出さない')
      expect(body).toContain('`unknown`: 1 回だけ読み直す。まだ `unknown` なら、次の巡回に回す')
      expect(body).toContain('前の巡回で送った再開の依頼なら、送り直さない')
      expect(body).toContain('`blocked` のスレッドは、利用者を待っているので触らない')
    })
  })

  it('c-coordinate は、利用者の発言で起きたときも、答えた後に依頼の段を行う', async () => {
    await explains('`c-coordinate` の「利用者の発言で起きたら」の小見出しのテストです。利用者の発言に答えた後、巡回のリポとボード・準備・チャット・PR・計画の承認・起動の段を行い、巡回で出していない依頼とカードを出すことを確認します。')
    let body = ''
    await step('SKILL.md から利用者の発言で起きたらの小見出しを読む', () => {
      body = subsection(readPluginFile(SKILL), '利用者の発言で起きたら')
    })
    await step('答えた後に段を行い、出していない依頼だけを出すことを確かめる', () => {
      expect(body).toContain('発言への返事の後に、巡回で起きたときの 1〜6 段を行う')
      expect(body).toContain('巡回で出していない依頼とカードだけが出る')
      expect(body).toContain('2 段で雛形の不足か版のずれが分かったら、返事の中で 2 節の文で伝える')
      expect(body).toContain('チャットの coordinator の返事に同じ文があれば、繰り返さない')
    })
  })

  it('c-coordinate の description は、巡回の通知が届いたときに使うことを持つ', async () => {
    await explains('`c-coordinate` の description のテストです。巡回は通知として届き、スキルを自分で読み込むかは description で決まるため、巡回の通知が届いたときに使うことが書かれていることを確認します。')
    let description = ''
    await step('SKILL.md の frontmatter から description を読む', () => {
      const text = readPluginFile(SKILL)
      description = text.slice(0, text.indexOf('\n---', 4))
    })
    await step('description に巡回の通知があることを確かめる', () => {
      expect(description).toContain('when the scheduled patrol notification arrives')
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

  it('c-coordinate は、チャットに返事・起動のカード・計画の承認だけを出し、完了とマージと準備の知らせを投稿しない', async () => {
    await explains('`c-coordinate` の「利用者に上げる判断」の節と準備の節のテストです。チャットに出すものを返事・起動のカード・計画の承認の 3 つに限り、完了・マージ・ボードの変化を報告せず、準備の知らせを見出しの投稿にしないことを確認します。')
    let text = ''
    let body = ''
    await step('SKILL.md と利用者に上げる判断の節を読む', () => {
      text = readPluginFile(SKILL)
      body = section(text, '利用者に上げる判断')
    })
    await step('チャットに出すものと、報告しないものの決まりがあることを確かめる', () => {
      expect(body).toContain('プロジェクトのチャットに出すのは、次の 3 つだけにする')
      expect(body).toContain('計画の承認の投稿とその下のカード（下の「計画の承認の投稿」）')
      expect(body).toContain('スレッドの完了・PR のマージ・ボードの変化は、利用者に報告しない')
      expect(body).toContain('### #<Issue の番号>のプランが届いています')
    })
    await step('準備の知らせが見出しの投稿でなく返事の中の文になっていることを確かめる', () => {
      expect(text).toContain('返事の中で `<owner/repo>に pecot-github-ops.yml がありません` と伝え、上の案内を添える')
      expect(text).toContain('返事の中で `pecot-c <最新の版>が出ています` と伝え、次の行の頼みを添える')
      expect(text).not.toContain('### <owner/repo>に pecot-github-ops.yml がありません')
      expect(text).not.toContain('### pecot-c <最新の版>が出ています')
      expect(text).toContain('巡回は、起動のカードと計画の承認の投稿のほかに何も投稿しない')
    })
  })
})
