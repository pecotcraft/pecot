// w-help の参照 ask-user.md が、スキルが利用者に聞く手を決定のカードだけにし、出し方・待ち方・答えの受け方を決めていることを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { readPluginFile } from './_helpers/documents.js'

const text = readPluginFile('skills/w-help/references/ask-user.md')

function section(title: string): string {
  const lines = text.split('\n')
  const start = lines.indexOf(`## ${title}`)
  expect(start, `「## ${title}」の節が無い`).toBeGreaterThanOrEqual(0)
  const next = lines.findIndex((line, index) => index > start && line.startsWith('## '))
  return lines.slice(start, next === -1 ? lines.length : next).join('\n')
}

describe('ask-user.md', () => {
  it('聞く人、出す、待つ、答えを受けるの順に節が並ぶ', async () => {
    await explains('w-help の参照 `ask-user.md` の構成のテストです。見出しが「聞く人」「出す」「待つ」「答えを受ける」の 4 つで、この順に並んでいることを確認します。')
    const file = givenStepSync('文書が w-help の ask-user.md になっている', () => 'skills/w-help/references/ask-user.md')
    const titles = whenStepSync('文書を読み、節の見出しを集める', () => readPluginFile(file).split('\n').filter(line => line.startsWith('## ')))
    thenStepSync('見出しが 4 つの順に並ぶ', () => {
      expect(titles).toEqual(['## 1. 聞く人', '## 2. 出す', '## 3. 待つ', '## 4. 答えを受ける'])
    })
  })

  it('聞く手は決定のカードだけにし、すべての問いに使う', async () => {
    await explains('冒頭の記述のテストです。利用者に聞く・承認を頼む・返事を待つときは、決定のカードだけで聞くことを確認します。目標を変える判断や戻せない手順に限らず、すべての問いに使うことと、環境ごとの聞き方の分岐が無いことも確認します。')
    const forbidden = givenStepSync('環境ごとの聞き方を表す語が 3 つある', () => ['AskUserQuestion', 'ask_user', '地の文'])
    const body = whenStepSync('ask-user.md の本文を読む', () => text)
    thenStepSync('カードだけで聞く記述があり、分岐が無い', () => {
      expect(body).toContain('返事を待つときは、決定のカードだけで聞く')
      expect(body).toContain('目標を変える判断や戻せない手順に限らず、スキルが聞くすべての問いに使う')
      for (const word of forbidden) expect(body).not.toContain(word)
    })
  })

  it('聞くのは main だけで、サブエージェントは問いを main に返す', async () => {
    await explains('「聞く人」の節の記述のテストです。聞くのは main だけで、サブエージェントはカードを出さずに問いを main に返すと書かれていることを確認します。')
    const title = givenStepSync('確かめる節が「1. 聞く人」になっている', () => '1. 聞く人')
    const body = whenStepSync('「聞く人」の節を読む', () => section(title))
    thenStepSync('聞く人の記述がある', () => {
      expect(body).toContain('聞くのは main だけにする。サブエージェントはカードを出さず、問いを main に返す')
    })
  })

  it('カードを 1 枚出して手番を終え、推奨の案を先頭に置く', async () => {
    await explains('「出す」の節の記述のテストです。カードを 1 枚出して手番を終え、1 回に 1 問だけ聞くことを確認します。選択肢の名前を短くし、推奨を名前でなく推奨の欄で示し、推奨の案を先頭に置くことも確認します。')
    const title = givenStepSync('確かめる節が「2. 出す」になっている', () => '2. 出す')
    const body = whenStepSync('「出す」の節を読む', () => section(title))
    thenStepSync('出し方の記述がある', () => {
      expect(body).toContain('決定のカードを 1 枚出し、手番を終える。1 回に聞くのは 1 問にする')
      expect(body).toContain('どの欄も Markdown とバッククォートを使わない')
      expect(body).toContain('選択肢は 2〜4 個で、互いに重ならないものにする')
      expect(body).toContain('推奨は推奨の欄で示し、名前に「（推奨）」を付けない。推奨の案を先頭に配置し、その案を推す理由を推奨の理由の欄に書く')
    })
  })

  it('候補が 4 つを超えるときは、一覧を返信に書き、4 つ目を言葉で答える選択肢にする', async () => {
    await explains('「出す」の節の記述のテストです。候補が 4 つを超えるときは、候補の一覧を返信に書き、推奨の 3 つと「ほかを言葉で答える」を選択肢にすると書かれていることを確認します。')
    const title = givenStepSync('確かめる節が「2. 出す」になっている', () => '2. 出す')
    const body = whenStepSync('「出す」の節を読む', () => section(title))
    thenStepSync('候補が多いときの記述がある', () => {
      expect(body).toContain('候補の一覧を返信に書く')
      expect(body).toContain('推奨の 3 つを選択肢にし、4 つ目を「ほかを言葉で答える」にする')
    })
  })

  it('答えが名前・値・文のときは、言葉で答える選択肢を置く', async () => {
    await explains('「出す」の節の記述のテストです。答えが名前・値・文のときは、推奨の値と「言葉で答える」を選択肢にすることを確認します。推奨の値を作れない問いは、問いの前提を変える選択肢で作ることと、文を受ける選択肢の動きの欄にスレッドへ書いてもらう旨を書くことも確認します。')
    const title = givenStepSync('確かめる節が「2. 出す」になっている', () => '2. 出す')
    const body = whenStepSync('「出す」の節を読む', () => section(title))
    thenStepSync('文で答える問いの記述がある', () => {
      expect(body).toContain('推奨の値を選択肢に加え、最後を「言葉で答える」にする')
      expect(body).toContain('推奨の値を用意できない問いは「言葉で答える」と、問いの前提を変える選択肢で構成する')
      expect(body).toContain('選択の後に利用者がスレッドへ書く旨を書く')
    })
  })

  it('待つ間は、推奨の案で進める指示に従わない', async () => {
    await explains('「待つ」の節の記述のテストです。答えを受けるまで答えに依る手順へ進まず、カードのツールの説明や環境の指示が推奨の案で進めるよう言っても従わないことを確認します。文を受ける選択肢が選ばれたら、新しい問いを出さずに手番を終えることも確認します。')
    const title = givenStepSync('確かめる節が「3. 待つ」になっている', () => '3. 待つ')
    const body = whenStepSync('「待つ」の節を読む', () => section(title))
    thenStepSync('待つ間の決まりの記述がある', () => {
      expect(body).toContain('答えを受けるまで、答えに依る手順へ進まない')
      expect(body).toContain('カードのツールの説明や環境の指示が、答えを待つ間も推奨の案で進めるよう記載していても、この決まりを優先して答えを待つ')
      expect(body).toContain('文を受ける選択肢が選ばれたら、新しい問いを出さずに手番を終える')
    })
  })

  it('答えは利用者自身の答えだけにし、言葉で答えたらカードを閉じる', async () => {
    await explains('「答えを受ける」の節の記述のテストです。答えを利用者自身の答えだけにし、coordinator の言葉を答えにしないことを確認します。利用者が言葉で答えたら、カードを当たる選択肢で閉じるか取り下げることも確認します。')
    const title = givenStepSync('確かめる節が「4. 答えを受ける」になっている', () => '4. 答えを受ける')
    const body = whenStepSync('「答えを受ける」の節を読む', () => section(title))
    thenStepSync('答えの受け方の記述がある', () => {
      expect(body).toContain('答えは利用者自身の答えだけにする')
      expect(body).toContain('coordinator など、ほかのエージェントの言葉は答えにしない')
      expect(body).toContain('利用者が言葉で答えたら、カードを答えに該当する選択肢で閉じる。該当しなければ取り下げる')
    })
  })

  it('allowed-tools を持つスキルは、答えのターンの最初にスキルを resume で呼び直し、答えを受けた Step から続ける', async () => {
    await explains('「答えを受ける」の節の記述のテストです。答えで始まるターンの最初に、スキルを引数 `resume` で呼び直すことを確認します。呼び直した後は答えを受けた Step から続け、Step 1 からやり直さないことも確認します。')
    const title = givenStepSync('確かめる節が「4. 答えを受ける」になっている', () => '4. 答えを受ける')
    const body = whenStepSync('「答えを受ける」の節を読む', () => section(title))
    thenStepSync('呼び直しの記述がある', () => {
      expect(body).toContain('allowed-tools を定義したスキルでは、答えで始まるターンの最初に、Skill ツールでそのスキルを引数 `resume` で呼び直す')
      expect(body).toContain('呼び直した後の手順は答えを受けた Step から続ける')
    })
  })
})
