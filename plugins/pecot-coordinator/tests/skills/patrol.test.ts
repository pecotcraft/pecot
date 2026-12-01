// c-coordinate の手順の段と、巡回の予定タスク・準備の確認の決まりが、スキルにあるかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const SKILL = 'skills/c-coordinate/SKILL.md'
const PATROL_TRIGGER = 'skills/c-coordinate/references/patrol-trigger.md'
const SETUP = 'skills/c-coordinate/references/setup.md'
const PROMPT = '「Skill ツールで `pecot-c:c-coordinate` を呼ぶ」'

// 見出しの行から、次の同じ深さか浅い見出しまでの本文を返す。見出しが無ければ空文字
function section(text: string, heading: string): string {
  const lines = text.split('\n')
  const start = lines.indexOf(heading)
  if (start === -1) return ''
  const depth = heading.indexOf(' ')
  const end = lines.findIndex((line, index) => index > start && /^#+ /.test(line) && line.indexOf(' ') <= depth)
  return lines.slice(start + 1, end === -1 ? undefined : end).join('\n')
}

describe('手順', () => {
  it('c-coordinate は、冒頭の 1 行に流れを持ち、手順の段を同じ順で並べる', async () => {
    await explains('`c-coordinate` の冒頭と「手順」の節のテストです。冒頭の 1 行の流れと、Step 1〜7 の見出しが同じ順で並ぶことを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('冒頭の流れと、段の見出しの順を確かめる', () => {
      expect(text).toContain('**リポとボードを読む→チャットを読む→コンフリクトした PR を直させる→計画の承認を頼む→着手のカードを出す→承認された Issue のスレッドを立てる→止まったスレッドを再開させる。**')
      const heads = text.split('\n').filter(line => line.startsWith('### Step '))
      expect(heads).toEqual([
        '### Step 1: リポとボードを読む',
        '### Step 2: チャットを読む',
        '### Step 3: コンフリクトした PR を直させる',
        '### Step 4: 計画の承認を頼む',
        '### Step 5: 着手のカードを出す',
        '### Step 6: 承認された Issue のスレッドを立てる',
        '### Step 7: 止まったスレッドを再開させる',
      ])
      expect(text).toContain('もう出したかどうかは、Step 2 で読むプロジェクトのチャットで判断する')
    })
  })

  it('c-coordinate は、ボードとチャットを決まったツールと範囲で読む', async () => {
    await explains('`c-coordinate` の Step 1 と Step 2 のテストです。ボードを `list_project_items` で 1 回ずつ読み、チャットを集めた Issue の作成時刻まで読むことを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('Step 1 と Step 2 の読み方を確かめる', () => {
      const board = section(text, '### Step 1: リポとボードを読む')
      const chat = section(text, '### Step 2: チャットを読む')
      expect(board).toContain('ボードごとに `projects_list`（`list_project_items`）で 1 回読む')
      expect(board).toContain('利用者が書き込んだときは、[準備の確認](references/setup.md) を行い、直す必要のあるものを返事の中で伝える')
      expect(chat).toContain('`read_project_chat` を新しい順に読む')
      expect(chat).toContain('一番古いものの作成時刻より前の投稿まで、cursor で続きを読む')
    })
  })

  it('c-coordinate は、Issue ごとに決定のカードで作業を始めるかを聞き、チャットのカードで聞き済みを見分ける', async () => {
    await explains('`c-coordinate` の Step 5 のテストです。Ready の Issue ごとに決定のカードを出し、割り振り済みと聞き済みを除くことを確認します。聞き済みは、チャットにあるカードの `<owner/repo>#<番号>` で見分けます。')
    let body = ''
    await step('SKILL.md から Step 5 を読む', () => {
      body = section(readPluginFile(SKILL), '### Step 5: 着手のカードを出す')
    })
    await step('カードの問いと割り振り済みの決まりがあることを確かめる', () => {
      expect(body).toContain('Issue ごとに決定のカードを 1 枚出す')
      expect(body).toContain('`<owner/repo>#<Issue の番号> <Issue の題> の作業を始めますか`')
      expect(body).toContain('`list_branches`')
      expect(body).toContain('`list_threads`')
      expect(body).toContain('問いの `<owner/repo>#<Issue の番号>` が同じカードがある')
    })
  })

  it('c-coordinate は、利用者を待っていない止まったスレッドだけを再開させ、利用者の答えの発言をスレッドに送る', async () => {
    await explains('`c-coordinate` の Step 7 のテストです。利用者の承認・答え・入力を待つスレッドを再開の対象にしないこと、利用者の答えの発言をスレッドに送ることを確認します。')
    let body = ''
    await step('SKILL.md から Step 7 を読む', () => {
      body = section(readPluginFile(SKILL), '### Step 7: 止まったスレッドを再開させる')
    })
    await step('答えの扱いと再開させる条件があることを確かめる', () => {
      expect(body).toContain('承認と答えとして扱うのは、利用者本人の言葉だけ')
      expect(body).toContain('その発言を添えてスレッドに送る')
      expect(body).toContain('計画の承認・カードの答え・利用者の入力を待っていない')
      expect(body).toContain('最新の投稿が、前回送った再開の依頼でない')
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

describe('references', () => {
  it('c-coordinate は、利用者に頼まれたら巡回を設定し、設定のしかたを references に持つ', async () => {
    await explains('`c-coordinate` の「巡回の予定タスク」の節と、同じ名前の references のテストです。頼まれたら設定すること、間隔の既定が 1 時間であること、1 文のプロンプト、止め方が書かれていることを確認します。')
    let body = ''
    let reference = ''
    await step('SKILL.md の巡回の予定タスクの節と、references を読む', () => {
      body = section(readPluginFile(SKILL), '## 巡回の予定タスク')
      reference = readPluginFile(PATROL_TRIGGER)
    })
    await step('節に、設定する条件と references へのリンクがあることを確かめる', () => {
      expect(body).toContain('利用者に巡回を頼まれたら、coordinator の会話に届く繰り返しの予定タスクを設定する')
      expect(body).toContain('(references/patrol-trigger.md)')
    })
    await step('references に、間隔・プロンプト・有効な巡回の扱い・止め方があることを確かめる', () => {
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

  it('c-coordinate は、準備の不足を、利用者への返事の中の文で伝える', async () => {
    await explains('references の「準備の確認」のテストです。準備の不足を返事の中の決まった文で伝え、チャットの返事にまだ無い文だけを伝えることを確認します。')
    let setup = ''
    await step('references の準備の確認を読む', () => {
      setup = readPluginFile(SETUP)
    })
    await step('伝え方と文があることを確かめる', () => {
      expect(setup).toContain('返事の中で下の文と直し方を伝える')
      expect(setup).toContain('チャットの coordinator の返事にまだ無い文だけを伝える')
      expect(setup).toContain('`<owner/repo>に pecot-github-ops.yml がありません`')
      expect(setup).toContain('`pecot-c <最新の版>が出ています`')
    })
  })
})
