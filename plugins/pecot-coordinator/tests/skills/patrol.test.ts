// c-coordinate の、着手のカード・止まったスレッド・巡回の手順と、巡回の予定タスクの決まりが、スキルにあるかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const SKILL = 'skills/c-coordinate/SKILL.md'
const PATROL_TRIGGER = 'skills/c-coordinate/references/patrol-trigger.md'
const SETUP = 'skills/c-coordinate/references/setup.md'
const START_CARD = 'skills/c-coordinate/references/start-card.md'
const STALLED = 'skills/c-coordinate/references/stalled.md'
const WAKE = 'skills/c-coordinate/references/wake.md'
const PROMPT = '「Skill ツールで `pecot-c:c-coordinate` を呼ぶ」'

// 見出しから次の同じ深さの見出しまでの本文を返す。見出しの番号は無視する。見出しが無ければ空文字
function section(text: string, heading: string): string {
  const lines = text.split('\n')
  const start = lines.findIndex(line => line.startsWith('## ') && line.endsWith(` ${heading}`))
  if (start === -1) return ''
  const end = lines.findIndex((line, index) => index > start && line.startsWith('## '))
  return lines.slice(start + 1, end === -1 ? undefined : end).join('\n')
}

// 番号の付いた段（`1. ` で始まる行）を、番号の順に返す
function steps(body: string): readonly string[] {
  return body.split('\n').filter(line => /^\d+\. /.test(line))
}

describe('巡回の予定タスク', () => {
  it('c-coordinate は、利用者に頼まれたら巡回を設定し、設定のしかたを references に持つ', async () => {
    await explains('`c-coordinate` の「動くとき」の節と、references の「巡回の予定タスク」のテストです。頼まれたら設定すること、間隔の既定が 1 時間であること、1 文のプロンプト、止め方が書かれていることを確認します。')
    let body = ''
    let reference = ''
    await step('SKILL.md の動くときの節と、references を読む', () => {
      body = section(readPluginFile(SKILL), '動くとき')
      reference = readPluginFile(PATROL_TRIGGER)
    })
    await step('節に、巡回の予定タスクへのリンクがあることを確かめる', () => {
      expect(body).toContain('(references/patrol-trigger.md)')
    })
    await step('references に、設定する条件・間隔・プロンプト・止め方があることを確かめる', () => {
      expect(reference).toContain('利用者に巡回を頼まれたら、coordinator の会話に届く繰り返しの予定タスクとして設定する')
      expect(reference).toContain('指定が無ければ 1 時間')
      expect(reference).toContain('24 を割り切る時間（1・2・3・4・6・8・12 時間）だけ')
      expect(reference).toContain(PROMPT)
      expect(reference).toContain('巡回があり、有効なら、そのことを利用者に伝える')
      expect(reference).toContain('`delete_trigger` で消させる')
    })
  })

  it('c-coordinate は、予定タスクの設定・変更・停止を、新しいスレッドにツールを呼ばせて行う', async () => {
    await explains('references の「巡回の予定タスク」のテストです。予定タスクのツールを新しいスレッドに呼ばせること、届け先を coordinator の会話にすることを確認します。')
    let reference = ''
    await step('references の巡回の予定タスクを読む', () => {
      reference = readPluginFile(PATROL_TRIGGER)
    })
    await step('予定タスクのツールを呼ぶ行が、すべてスレッドに呼ばせる文であることを確かめる', () => {
      const lines = reference.split('\n').filter(line => /`(?:create|update|delete)_trigger`/.test(line))
      expect(lines.length).toBeGreaterThan(0)
      for (const line of lines) expect(line).toContain('スレッド')
    })
    await step('巡回の見つけ方と届け先があることを確かめる', () => {
      expect(reference).toContain('`list_triggers`')
      expect(reference).toContain('`get_trigger`')
      expect(reference).toContain('`persistent_session_id`: この会話')
    })
  })
})

describe('着手のカード', () => {
  it('c-coordinate は、Issue ごとに決定のカードで作業を始めるかを聞き、チャットのカードで聞き済みを見分ける', async () => {
    await explains('`c-coordinate` の references の「着手のカード」のテストです。Ready の Issue ごとに決定のカードを出し、割り振り済みと聞き済みを除くことを確認します。聞き済みは、チャットにあるカードの `<owner/repo>#<番号>` で見分けます。')
    let body = ''
    await step('references の着手のカードを読む', () => {
      body = readPluginFile(START_CARD)
    })
    await step('節に、カードの問いと割り振り済みの決まりがあることを確かめる', () => {
      expect(body).toContain('Issue ごとに決定のカードを 1 枚出す')
      expect(body).toContain('`<owner/repo>#<Issue の番号> <Issue の題> の作業を始めますか`')
      expect(body).toContain('`list_branches`')
      expect(body).toContain('`list_threads`')
      expect(body).toContain('問いの `<owner/repo>#<Issue の番号>` が同じカードがある')
      expect(body).toContain('その発言を承認とし、[スレッドを立てる](thread.md)')
    })
  })
})

describe('止まったスレッドと PR', () => {
  it('c-coordinate は、利用者を待っていない止まったスレッドだけを再開させ、利用者の答えの発言をスレッドに送る', async () => {
    await explains('`c-coordinate` の references の「止まったスレッドと PR」のテストです。利用者の承認・答え・入力を待つスレッドを再開の対象にしないこと、利用者の答えの発言をスレッドに送ることを確認します。')
    let body = ''
    await step('references の止まったスレッドと PR を読む', () => {
      body = readPluginFile(STALLED)
    })
    await step('節に、答えの扱いと再開させる条件があることを確かめる', () => {
      expect(body).toContain('承認と答えとして扱うのは、利用者本人の言葉だけ')
      expect(body).toContain('その発言を添えてスレッドに送る')
      expect(body).toContain('計画の承認・カードの答え・利用者の入力を待っていない')
      expect(body).toContain('最新の投稿が、前回送った再開の依頼でない')
    })
  })
})

describe('起きたときの手順', () => {
  it('c-coordinate は、着手のカードからマージまでの流れを、段ごとの references へのリンクと持つ', async () => {
    await explains('`c-coordinate` の「流れ」の節のテストです。着手のカードからマージまでの 5 段が書かれ、coordinator が行う段から references へリンクしていることを確認します。')
    let body = ''
    await step('SKILL.md から流れの節を読む', () => {
      body = section(readPluginFile(SKILL), '流れ')
    })
    await step('流れの段と、references へのリンクがあることを確かめる', () => {
      expect(steps(body)).toHaveLength(5)
      expect(body).toContain('(references/start-card.md)')
      expect(body).toContain('(references/thread.md)')
      expect(body).toContain('(references/plan-approval.md)')
      expect(body).toContain('(references/stalled.md)')
      expect(body).toContain('利用者が GitHub の画面で PR をマージする')
    })
  })

  it('c-coordinate は、起きたときの手順の 6 つの段を決まった順に持ち、チャットでもう出したかを判断する', async () => {
    await explains('`c-coordinate` の references の「起きたときの手順」のテストです。ボード・チャット・PR・計画の承認・着手のカード・止まったスレッドの 6 段がこの順で書かれ、もう出したかをチャットで判断することを確認します。')
    let body = ''
    await step('references の起きたときの手順を読む', () => {
      body = readPluginFile(WAKE)
    })
    await step('段が 6 つあり、決まった順に並ぶことを確かめる', () => {
      const lines = steps(body)
      expect(lines).toHaveLength(6)
      expect(lines[0]).toContain('`projects_list`（`list_project_items`）')
      expect(lines[1]).toContain('`read_project_chat`')
      expect(lines[2]).toContain('`list_pull_requests`（`state: open`）')
      expect(lines[3]).toContain('[計画の承認](plan-approval.md) を投稿する')
      expect(lines[4]).toContain('[着手のカード](start-card.md) を出す')
      expect(lines[5]).toContain('止まったスレッドを再開させる')
    })
    await step('もう出したかをチャットで判断することを確かめる', () => {
      expect(body).toContain('もう出したかどうかは、プロジェクトのチャットで判断する')
    })
  })

  it('c-coordinate は、利用者が書き込んだとき、準備を確認して返事の中で伝え、返事の後に巡回の段を行う', async () => {
    await explains('`c-coordinate` の references の「起きたときの手順」と「準備の確認」のテストです。利用者が書き込んだときに準備を確認して返事の中で伝え、返事の後に 2〜6 段を行うことを確認します。')
    let body = ''
    let setup = ''
    await step('references の起きたときの手順と準備の確認を読む', () => {
      body = readPluginFile(WAKE)
      setup = readPluginFile(SETUP)
    })
    await step('利用者が書き込んだときの決まりがあることを確かめる', () => {
      expect(body).toContain('利用者が書き込んだときは、1 の後に [準備の確認](setup.md) を行い、直す必要のあるものを返事の中で伝えてから、2〜6 を行う')
    })
    await step('準備の確認を、返事の中の文で伝えることを確かめる', () => {
      expect(setup).toContain('返事の中で下の文と直し方を伝える')
      expect(setup).toContain('チャットの coordinator の返事にまだ無い文だけを伝える')
      expect(setup).toContain('`<owner/repo>に pecot-github-ops.yml がありません`')
      expect(setup).toContain('`pecot-c <最新の版>が出ています`')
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
