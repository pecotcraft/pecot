// c-start の手順の段と準備の確認、c-patrol の巡回の設定の決まりが、スキルにあるかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const SKILL = 'skills/c-start/SKILL.md'
const PATROL = 'skills/c-patrol/SKILL.md'
const SETUP = 'skills/c-start/references/setup.md'
const PROMPT = '「Skill ツールで `pecot-c:c-start` を呼ぶ」'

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
  it('c-start は、冒頭の 1 行に流れを持ち、手順の段を同じ順で並べる', async () => {
    await explains('`c-start` の冒頭と「手順」の節のテストです。冒頭の 1 行の流れと、Step 1〜5 の見出しが同じ順で並ぶことを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('冒頭の流れと、段の見出しの順を確かめる', () => {
      expect(text).toContain('**リポとボードを読む→チャットを読む→計画の承認を頼む→着手のカードを出す→承認された Issue のスレッドを立てる。**')
      const heads = text.split('\n').filter(line => line.startsWith('### Step '))
      expect(heads).toEqual([
        '### Step 1: リポとボードを読む',
        '### Step 2: チャットを読む',
        '### Step 3: 計画の承認を頼む',
        '### Step 4: 着手のカードを出す',
        '### Step 5: 承認された Issue のスレッドを立てる',
      ])
      expect(text).toContain('もう出したかどうかは、Step 2 で読むプロジェクトのチャットで判断する')
    })
  })

  it('c-start は、ボードとチャットを決まったツールと範囲で読む', async () => {
    await explains('`c-start` の Step 1 と Step 2 のテストです。ボードを `list_project_items` で 1 回ずつ読み、チャットを集めた Issue の作成時刻まで読むことを確認します。')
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

  it('c-start は、Ready の Issue ごとに決定のカードで作業を始めるかを聞き、チャットのカードで聞き済みを見分ける', async () => {
    await explains('`c-start` の Step 4 のテストです。Ready の Issue ごとに決定のカードを出し、割り振り済みと聞き済みを除くことを確認します。聞き済みは、チャットにあるカードの `<owner/repo>#<番号>` で見分けます。')
    let body = ''
    await step('SKILL.md から Step 4 を読む', () => {
      body = section(readPluginFile(SKILL), '### Step 4: 着手のカードを出す')
    })
    await step('カードの問いと割り振り済みの決まりがあることを確かめる', () => {
      expect(body).toContain('Issue ごとに決定のカードを 1 枚出す')
      expect(body).toContain('`<owner/repo>#<Issue の番号> <Issue の題> の作業を始めますか`')
      expect(body).toContain('`list_branches`')
      expect(body).toContain('`list_threads`')
      expect(body).toContain('問いの `<owner/repo>#<Issue の番号>` が同じカードがある')
    })
  })

  it('c-start は、スレッドが待つ答えを利用者が coordinator に書いたら、その発言をスレッドに送る', async () => {
    await explains('`c-start` の Step 5 のテストです。スレッドが待つ答えを利用者が coordinator へ書いたとき、その発言をスレッドへ送り、利用者本人の言葉だけを答えとすることを確認します。')
    let body = ''
    await step('SKILL.md から Step 5 を読む', () => {
      body = section(readPluginFile(SKILL), '### Step 5: 承認された Issue のスレッドを立てる')
    })
    await step('答えの扱いがあることを確かめる', () => {
      expect(body).toContain('承認と答えとして扱うのは、利用者本人の言葉だけ')
      expect(body).toContain('その発言を添えてスレッドに送る')
    })
  })

  it('c-start の description は、巡回の通知が届いたときに使うことを持つ', async () => {
    await explains('`c-start` の description のテストです。巡回は通知として届き、スキルを自分で読み込むかは description で決まるため、巡回の通知が届いたときに使うことが書かれていることを確認します。')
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

describe('巡回の設定', () => {
  it('c-start は、巡回が何を指すかを初出で示し、設定のしかたを c-patrol に任せる', async () => {
    await explains('`c-start` の冒頭のテストです。巡回が `pecot-c:c-patrol` で設定する繰り返しの予定タスクであることが、初出で書かれていることを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('巡回の説明があることを確かめる', () => {
      expect(text).toContain('巡回（`pecot-c:c-patrol` で設定する繰り返しの予定タスク）の通知が届いたとき')
    })
  })

  it('c-patrol は、冒頭の 1 行に流れを持ち、間隔とプロンプトの値を決める', async () => {
    await explains('`c-patrol` の冒頭と Step 1 のテストです。流れの 1 行と Step 1〜4 の見出しが並び、間隔の既定が 1 時間で、プロンプトが c-start を呼ぶ 1 文であることを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(PATROL)
    })
    await step('流れと見出しと値を確かめる', () => {
      expect(text).toContain('**頼まれた操作と値を決める→巡回を探す→新しいスレッドに予定タスクを書き換えさせる→結果を伝える。**')
      const heads = text.split('\n').filter(line => line.startsWith('### Step '))
      expect(heads).toEqual([
        '### Step 1: 頼まれた操作と値を決める',
        '### Step 2: 巡回を探す',
        '### Step 3: 新しいスレッドに予定タスクを書き換えさせる',
        '### Step 4: 結果を伝える',
      ])
      expect(text).toContain('指定が無ければ 1 時間')
      expect(text).toContain('24 を割り切る時間（1・2・3・4・6・8・12 時間）だけ')
      expect(text).toContain(PROMPT)
    })
  })

  it('c-patrol は、予定タスクの設定・変更・停止を、新しいスレッドにツールを呼ばせて行う', async () => {
    await explains('`c-patrol` の Step 2 と Step 3 のテストです。巡回を `list_triggers` と `get_trigger` で探し、予定タスクのツールを新しいスレッドに呼ばせ、届け先を coordinator の会話にすることを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(PATROL)
    })
    await step('探し方と、スレッドに呼ばせるツールと届け先を確かめる', () => {
      const find = section(text, '### Step 2: 巡回を探す')
      const write = section(text, '### Step 3: 新しいスレッドに予定タスクを書き換えさせる')
      expect(find).toContain('`list_triggers`')
      expect(find).toContain('`get_trigger`')
      expect(write).toContain('新しいスレッドを立て')
      for (const tool of ['`create_trigger`', '`update_trigger`', '`delete_trigger`']) expect(write).toContain(tool)
      expect(write).toContain('| `persistent_session_id` | この会話。')
    })
  })
})

describe('準備の確認', () => {
  it('c-start は、準備の不足を、利用者への返事の中の文で伝える', async () => {
    await explains('`c-start` の references の「準備の確認」のテストです。準備の不足を返事の中の決まった文で伝え、チャットの返事にまだ無い文だけを伝えることを確認します。')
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
