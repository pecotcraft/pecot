// c-start の手順の段と準備の確認、c-patrol のヘルスチェックと巡回の設定の決まりが、スキルにあるかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const SKILL = 'skills/c-start/SKILL.md'
const PATROL = 'skills/c-patrol/SKILL.md'
const PATROL_TRIGGER = 'skills/c-patrol/references/patrol-trigger.md'
const SETUP = 'skills/c-start/references/setup.md'
const PROMPT = '「Skill ツールで `pecot-c:c-patrol` を呼ぶ」'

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
      expect(text).toContain('**リポジトリとボードを読む→チャットを読む→計画の承認を頼む→着手のカードを出す→承認された Issue のスレッドを立てる。**')
      const heads = text.split('\n').filter(line => line.startsWith('### Step '))
      expect(heads).toEqual([
        '### Step 1: リポジトリとボードを読む',
        '### Step 2: チャットを読む',
        '### Step 3: 計画の承認を頼む',
        '### Step 4: 着手のカードを出す',
        '### Step 5: 承認された Issue のスレッドを立てる',
      ])
      expect(text).toContain('もう出したかどうかは Step 2 で読むプロジェクトのチャットで判断する')
    })
  })

  it('c-start は、ボードとチャットを決まったツールと範囲で読む', async () => {
    await explains('`c-start` の Step 1 と Step 2 のテストです。ボードを `list_project_items` で 1 回ずつ読み、チャットを集めた Issue の作成時刻まで読むことを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('Step 1 と Step 2 の読み方を確かめる', () => {
      const board = section(text, '### Step 1: リポジトリとボードを読む')
      const chat = section(text, '### Step 2: チャットを読む')
      expect(board).toContain('ボードごとに `projects_list`（`list_project_items`）で 1 回読む')
      expect(board).toContain('利用者がチャットに書き込んだときは、[準備の確認](references/setup.md) を行い、不備のあるものを返事の中で伝える')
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
      expect(body).toContain('カードを出す前に、そのターンに Issue のリポごとに `list_branches` と `list_pull_requests`（`state: open`）を読む。プロジェクトの `list_threads` も読む')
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
      expect(body).toContain('承認と答えには、利用者本人の言葉を使う')
      expect(body).toContain('その発言を添えてスレッドに送る')
    })
  })

  it('c-start は、利用者が名指しした Epic の分解のスレッドを立て、マージの後に各フェーズを Issue にさせる', async () => {
    await explains('`c-start` の Step 5 の「Epic の分解」のテストです。名指しされた Epic のスレッドに w-breakdown・w-pr・w-issueize の順で作業させることを確認します。つなぐリポが `aggregation_repo` のリポであることと、同じ Epic の分解のスレッドへ発言を送ることも確認します。')
    let body = ''
    let start = ''
    await step('SKILL.md から Step 5 と「Epic の分解」の節を読む', () => {
      const text = readPluginFile(SKILL)
      start = section(text, '### Step 5: 承認された Issue のスレッドを立てる')
      body = section(text, '#### Epic の分解')
    })
    await step('名指しされた Issue が Epic なら、w-active でなく分解のスレッドを立てることを確かめる', () => {
      expect(start).toContain('利用者が名指しした Issue が Epic なら、`/pecot-w:w-active` の代わりに「Epic の分解」の節のとおりにスレッドを立てる')
      expect(start).toContain('`issue_read`（`get`）で読んだ題が `[Epic]` で始まるか、`issue_type` が `Epic` の Issue を Epic とする')
    })
    await step('分解の順と、つなぐリポと、重なりの扱いを確かめる', () => {
      expect(body).toContain('1. `/pecot-w:w-breakdown` で Epic を分解する')
      expect(body).toContain('`/pecot-w:w-pr` で分解の PR を作成する')
      expect(body).toContain('分解の PR のマージの後に、同じスレッドで `/pecot-w:w-issueize` を実行し')
      expect(body).toContain('スレッドのセッションへつなぐリポは `aggregation_repo` のリポにする。`aggregation_repo` が null なら Epic のリポにする')
      expect(body).toContain('最初の指示に `/pecot-w:w-breakdown` とその Epic があるスレッドには、新しいスレッドを立てずに、利用者の発言を添えて送る')
      expect(body).toContain('スレッドの題には Epic の `<owner/repo>#<番号>` を含める')
      expect(body).toContain('`list_threads` で状態が `done` でないスレッドのうち、題に Epic の `<owner/repo>#<番号>` を含むものを `read_thread` で読む')
    })
  })

  it('c-start は、Epic の分解のスレッドを立てる場面を description と when_to_use に持つ', async () => {
    await explains('`c-start` の frontmatter のテストです。description と when_to_use に Epic の分解があることを確認します。Epic の分解を頼まれた coordinator は c-start を使い、スレッドは w-breakdown を使います。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('description と when_to_use の語を確かめる', () => {
      expect(text).toContain('利用者が名指しした Epic の分解のスレッドも立てます')
      expect(text).toContain('a thread that breaks down an Epic the user names')
      expect(text).toContain('w-active, w-quick, w-breakdown and w-pr')
      expect(text).toContain('Epic の分解をスレッドに始めさせたい')
    })
  })

  it('c-start は、スキルを使うターンでは毎回 Step 1 から手順を行う', async () => {
    await explains('`c-start` の冒頭と description のテストです。スキルを使うターンでは、利用者の書き込みとスレッドからの依頼のどちらでも、毎回 Step 1 から読み直すことを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('手順を行うときと description を確かめる', () => {
      expect(text).toContain('このスキルを使うターンでは毎回、Step 1 から手順を行い、そのターンに読んだボード・チャット・ブランチ・PR・スレッドをもとに判断する')
      expect(text).toContain('利用者の書き込み、スレッドからの依頼、Skill ツールでの再度の呼び出しのターンも含む')
      expect(text).toContain('each time the user writes in the project or a thread asks for it')
    })
  })
})

describe('スレッドのヘルスチェック', () => {
  it('c-patrol は、冒頭の 1 行に流れを持ち、巡回の通知が届くたびに Step 1 から手順を行う', async () => {
    await explains('`c-patrol` の冒頭と description のテストです。流れの 1 行と Step 1〜3 の見出しが並び、巡回の通知が届くたびに Step 1 から読み直すことを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(PATROL)
    })
    await step('流れと見出しと、手順を行うときを確かめる', () => {
      expect(text).toContain('**スレッドと PR を読む→停止したスレッドを見つける→担当のスレッドに続きをさせる。**')
      const heads = text.split('\n').filter(line => line.startsWith('### Step '))
      expect(heads).toEqual([
        '### Step 1: スレッドと PR を読む',
        '### Step 2: 停止したスレッドを見つける',
        '### Step 3: 担当のスレッドに続きをさせる',
      ])
      expect(text).toContain('巡回（coordinator の会話に届く繰り返しの予定タスク）の通知が届くたびに、Step 1 から手順を行い、そのターンに読んだスレッドと PR をもとに判断する')
      expect(text).toContain('each time the scheduled patrol notification arrives')
    })
  })

  it('c-patrol は、失敗・停止したスレッドと、コンフリクトした PR の担当のスレッドに続きをさせる', async () => {
    await explains('`c-patrol` の Step 2 と Step 3 のテストです。状態が `failed`・`stopped` のスレッドと、PR が `dirty` のまま動いていないスレッドを停止したスレッドとし、それぞれに続きの作業を送ることを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(PATROL)
    })
    await step('停止したスレッドの見分け方と、送ることを確かめる', () => {
      const find = section(text, '### Step 2: 停止したスレッドを見つける')
      const send = section(text, '### Step 3: 担当のスレッドに続きをさせる')
      expect(find).toContain('状態が `failed` か `stopped`')
      expect(find).toContain('`mergeable_state` が `dirty`（base とコンフリクトしている）で、スレッドの状態が `working` でない')
      expect(send).toContain('| `failed`・`stopped` | 作業が止まったところから続ける |')
      expect(send).toContain('base の新しい先頭へ rebase して push し、`/pecot-w:w-pr` で待ち直す')
    })
  })

  it('c-patrol は、スレッドの状態にかかわらず毎回、開いた PR の mergeable_state を PR のツールで読む', async () => {
    await explains('`c-patrol` の Step 1 のテストです。スレッドがすべて作業中でも、開いた PR を `list_pull_requests` で集め、`pull_request_read` で `mergeable_state` を読むことを確認します。')
    let body = ''
    await step('SKILL.md から Step 1 を読む', () => {
      body = section(readPluginFile(PATROL), '### Step 1: スレッドと PR を読む')
    })
    await step('PR を読むツールと、毎回読む決まりを確かめる', () => {
      expect(body).toContain('開いている PR を `list_pull_requests`（`state: open`）で集める')
      expect(body).toContain('スレッドの状態にかかわらず毎回、PR ごとに `pull_request_read`（`get`）で `mergeable_state` を読む')
      expect(body).toContain('PR の一覧と `mergeable_state` は、`list_threads` の `include_pull_requests` で返る PR でなく、この 2 つのツールで読む')
    })
  })
})

describe('巡回の設定', () => {
  it('c-patrol は、巡回の設定のしかたを references に持ち、時刻とプロンプトの値を決める', async () => {
    await explains('`c-patrol` の references の「巡回の予定タスク」のテストです。SKILL.md からのリンクがあり、既定の時刻が 7:53 から 21:53 までの毎時 53 分で、プロンプトが c-patrol を呼ぶ 1 文であることを確認します。')
    let text = ''
    let reference = ''
    await step('SKILL.md と references を読む', () => {
      text = readPluginFile(PATROL)
      reference = readPluginFile(PATROL_TRIGGER)
    })
    await step('リンクと値を確かめる', () => {
      expect(text).toContain('(references/patrol-trigger.md)')
      expect(reference).toContain('利用者の時間帯で、7:53 から 21:53 までの毎時 53 分')
      expect(reference).toContain('`CRON_TZ=<利用者の IANA の時間帯> 53 7-21 * * *`')
      expect(reference).toContain(PROMPT)
    })
  })

  it('c-patrol は、予定タスクの設定・変更・停止を、新しいスレッドにツールを呼ばせて行う', async () => {
    await explains('`c-patrol` の references の「巡回の予定タスク」のテストです。巡回を `list_triggers` と `get_trigger` で探し、予定タスクのツールを新しいスレッドに呼ばせ、届け先を coordinator の会話にすることを確認します。')
    let reference = ''
    await step('references を読む', () => {
      reference = readPluginFile(PATROL_TRIGGER)
    })
    await step('探し方と、スレッドで実行するツールと届け先を確かめる', () => {
      const find = section(reference, '## 巡回の見つけ方')
      const write = section(reference, '## スレッドで実行するツール')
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
      expect(setup).toContain('伝える文はチャットの coordinator の返事にまだ無い文だけにする')
      expect(setup).toContain('`<owner/repo>に pecot-github-ops.yml がありません`')
      expect(setup).toContain('`pecot-c <最新の版>が出ています`')
    })
  })
})
