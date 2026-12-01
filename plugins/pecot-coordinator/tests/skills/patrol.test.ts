// c-coordinate の、着手のカード・スレッドの再開・巡回の手順と、巡回の予定タスクの決まりが、スキルにあるかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const SKILL = 'skills/c-coordinate/SKILL.md'
const PATROL_TRIGGER = 'skills/c-coordinate/references/patrol-trigger.md'
const SETUP = 'skills/c-coordinate/references/setup.md'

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
  it('c-coordinate は、利用者が頼んだときだけ巡回を置き、置き方を references に持つ', async () => {
    await explains('`c-coordinate` の「巡回の予定タスク」の節と、references の「巡回の予定タスク」のテストです。頼まれる前に置かないこと、間隔の既定が 1 時間であること、1 文のプロンプト、止め方が書かれていることを確認します。')
    let body = ''
    let reference = ''
    await step('SKILL.md の巡回の予定タスクの節と、references の巡回の予定タスクを読む', () => {
      body = section(readPluginFile(SKILL), '巡回の予定タスク')
      reference = readPluginFile(PATROL_TRIGGER)
    })
    await step('節に、置く条件と references へのリンクがあることを確かめる', () => {
      expect(body).toContain('頼まれる前に置かない')
      expect(body).toContain('(references/patrol-trigger.md)')
    })
    await step('references に、間隔・プロンプト・重ねない決まり・止め方があることを確かめる', () => {
      expect(reference).toContain('言わなければ 1 時間')
      expect(reference).toContain('24 を割り切る時間（1・2・3・4・6・8・12 時間）だけ')
      expect(reference).toContain('Skill ツールで `pecot-c:c-coordinate` を呼び、巡回の手順で巡回する')
      expect(reference).toContain('巡回があり、有効なら、足さない')
      expect(reference).toContain('`delete_trigger` で消させる')
      expect(reference).not.toContain('`/pecot-c:c-coordinate` で巡回する')
    })
  })

  it('c-coordinate は、予定タスクを作る・直す・消すのをスレッドに任せ、coordinator の会話に届けさせる', async () => {
    await explains('references の「巡回の予定タスク」のテストです。予定タスクを作る・直す・消すツールを、起こしたスレッドに呼ばせること、届け先を coordinator の会話にすることを確認します。')
    let reference = ''
    await step('references の巡回の予定タスクを読む', () => {
      reference = readPluginFile(PATROL_TRIGGER)
    })
    await step('予定タスクを作る・直す・消す手順の行が、すべてスレッドに行わせる文であることを確かめる', () => {
      const lines = reference
        .split('\n')
        .filter(line => /`(?:create|update|delete)_trigger`/.test(line) && !line.startsWith('coordinator の会話には'))
      expect(lines.length).toBeGreaterThan(0)
      for (const line of lines) expect(line).toContain('スレッド')
    })
    await step('巡回の見つけ方・届け先・止めた後の会話があることを確かめる', () => {
      expect(reference).toContain('`list_triggers`')
      expect(reference).toContain('`get_trigger`')
      expect(reference).toContain('`persistent_session_id`')
      expect(reference).toContain('届け先の coordinator の会話は残る')
    })
  })
})

describe('着手のカード', () => {
  it('c-coordinate は、Issue ごとに決定のカードで着手を聞き、チャットで聞き済みを見分ける', async () => {
    await explains('`c-coordinate` の「着手のカード」の節のテストです。Ready の Issue ごとに決定のカードを出し、割り振り済みと聞き済みを除くことを確認します。聞き済みは、チャットにあるカードの `<owner/repo>#<番号>` で見分けます。')
    let body = ''
    await step('SKILL.md から着手のカードの節を読む', () => {
      body = section(readPluginFile(SKILL), '着手のカード')
    })
    await step('節に、カードの問い・割り振り済み・聞き済みの決まりがあることを確かめる', () => {
      expect(body).toContain('Issue ごとに決定のカードを 1 枚出す')
      expect(body).toContain('`<owner/repo>#<Issue の番号> <Issue の題> に着手しますか`')
      expect(body).toContain('`list_branches`')
      expect(body).toContain('`list_threads`')
      expect(body).toContain('問いの `<owner/repo>#<Issue の番号>` が同じカードがあれば、出さない')
      expect(body).toContain('開いたままのカードも、断られたカードも聞き直さない')
      expect(body).toContain('その発言を承認とし、カードを出さない')
    })
  })
})

describe('止まったスレッドと PR', () => {
  it('c-coordinate は、利用者を待つスレッドを再開させず、利用者の答えの発言をスレッドに送る', async () => {
    await explains('`c-coordinate` の「止まったスレッドと PR」の節のテストです。止まったスレッドを再開させるときに、計画の承認・開いたままの決定のカード・利用者の文を待つスレッドを除くこと、利用者の答えの発言をスレッドに送ることを確認します。')
    let body = ''
    await step('SKILL.md から止まったスレッドと PR の節を読む', () => {
      body = section(readPluginFile(SKILL), '止まったスレッドと PR')
    })
    await step('節に、答えの扱いと再開から除くスレッドがあることを確かめる', () => {
      expect(body).toContain('承認と答えは、利用者自身の言葉だけにする')
      expect(body).toContain('その発言を付けてスレッドに送る。ほかの coordinator 宛ての発言は転送しない')
      expect(body).toContain('4 節の承認を待つ Issue のスレッド')
      expect(body).toContain('開いたままの決定のカードで待つスレッドと、カードで文を受ける選択肢が選ばれて利用者の文を待つスレッド')
      expect(body).toContain('状態が `blocked` のスレッドと、最新の投稿が前に送った再開の依頼のスレッド')
    })
  })
})

describe('巡回の手順', () => {
  it('c-coordinate の巡回の手順は、7 つの段を決まった順に持ち、チャットで依頼済みを見分ける', async () => {
    await explains('`c-coordinate` の「巡回の手順」の節のテストです。ボードを読む・チャットを読む・PR を直させる・計画の承認・着手のカード・止まったスレッド・何も投稿しない終わり方の 7 段が、この順で書かれていることを確認します。依頼済みをプロジェクトのチャットで見分けることも確認します。')
    let body = ''
    await step('SKILL.md から巡回の手順の節を読む', () => {
      body = section(readPluginFile(SKILL), '巡回の手順')
    })
    await step('段が 7 つあり、決まった順に並ぶことを確かめる', () => {
      const lines = steps(body)
      expect(lines).toHaveLength(7)
      expect(lines[0]).toContain('`projects_list`（`list_project_items`）')
      expect(lines[1]).toContain('`read_project_chat`')
      expect(lines[2]).toContain('`list_pull_requests`（`state: open`）')
      expect(lines[3]).toContain('4 節の計画の承認を出す')
      expect(lines[4]).toContain('2 節の着手のカードを出す')
      expect(lines[5]).toContain('止まったスレッドを再開させる')
      expect(lines[6]).toContain('何も投稿せずに手番を終える')
    })
    await step('依頼済みをチャットで見分けることを確かめる', () => {
      expect(body).toContain('依頼済みかは、会話の履歴でなく、プロジェクトのチャットで見分ける')
    })
  })

  it('c-coordinate は、利用者の発言で起きたとき、準備を確かめて返事の中で伝え、返事の後に巡回の段を行う', async () => {
    await explains('`c-coordinate` の「巡回の手順」の節と、references の「準備の確かめ」のテストです。利用者の発言で起きたときに準備を確かめて返事の中で伝え、返事の後に 2〜6 段を行うこと、準備の知らせを見出しの投稿にせず巡回で伝えないことを確認します。')
    let body = ''
    let setup = ''
    await step('SKILL.md の巡回の手順の節と、references の準備の確かめを読む', () => {
      body = section(readPluginFile(SKILL), '巡回の手順')
      setup = readPluginFile(SETUP)
    })
    await step('利用者の発言で起きたときの決まりがあることを確かめる', () => {
      expect(body).toContain('利用者の発言で起きたら、1 と [準備の確かめ](references/setup.md) を行い、直し方の要るものを返事の中で伝える。返事の後に 2〜6 を行う')
    })
    await step('準備の知らせの伝え方が、見出しの投稿でなく返事の中の文になっていることを確かめる', () => {
      expect(setup).toContain('見出しの投稿にしない')
      expect(setup).toContain('チャットの coordinator の返事に同じ文があれば、繰り返さない')
      expect(setup).toContain('巡回では伝えない')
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
