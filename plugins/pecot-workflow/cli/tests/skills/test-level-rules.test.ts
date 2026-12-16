// テストレベルごとの決まりが、配布する plan-clarify.md の表と、w-plan-reviewer の点検の項目にあることを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { readPluginFile } from './_helpers/documents.js'

/**
見出しの行から、同じ深さか浅い見出しの手前までの本文
*/
function section(text: string, heading: string): string {
  const lines = text.split('\n')
  const start = lines.indexOf(heading)
  expect(start, `「${heading}」の節が無い`).toBeGreaterThanOrEqual(0)
  const depth = heading.indexOf(' ')
  const next = lines.findIndex((line, index) => index > start && /^#{1,6} /u.test(line) && line.indexOf(' ') <= depth)
  return lines.slice(start, next === -1 ? lines.length : next).join('\n')
}

/**
Markdown の表の、見出しの行と区切りの行を除いた各行のセル
*/
function tableRows(body: string): readonly (readonly string[])[] {
  return body
    .split('\n')
    .filter(line => line.startsWith('|'))
    .slice(2)
    .map(line => line.split('|').slice(1, -1).map(cell => cell.trim()))
}

describe('テストレベルごとの決まり', () => {
  it('plan-clarify.md の表で、システムテストとシステム統合テストだけを Rule のシナリオとしてだけ作成する', async () => {
    await explains('w-help の参照 `plan-clarify.md` の「テストレベルごとの決まり」の表のテストです。4 つのテストレベルの行が段の順に並ぶことを確認します。Rule のシナリオとしてだけ作成するテストレベルが、システムテストとシステム統合テストの 2 つであることも確認します。')
    const heading = givenStepSync('plan-clarify.md に「テストレベルごとの決まり」の節がある', () => '### テストレベルごとの決まり')
    const rows = whenStepSync('節の表の行を読む', () => tableRows(section(readPluginFile('skills/w-help/references/plan-clarify.md'), heading)))
    thenStepSync('4 行の扱いが決まりのとおりになっている', () => {
      expect(rows).toEqual([
        ['コンポーネントテスト', 'いいえ。Rule のシナリオとしても、Rule のシナリオ以外のテストとしても作成する'],
        ['コンポーネント統合テスト', 'いいえ。Rule のシナリオとしても、Rule のシナリオ以外のテストとしても作成する'],
        ['システムテスト', 'はい'],
        ['システム統合テスト', 'はい'],
      ])
    })
  })

  it('plan-clarify.md に、計画の承認の後に足すシステムテストの Rule とシナリオを、利用者と合意してから作成する手順がある', async () => {
    await explains('w-help の参照 `plan-clarify.md` の、計画の承認の後に Rule とシナリオを足す節のテストです。合意を聞く・書き直す・計画のコメントに足す・Red から扱う、の 4 つの手順が順に並ぶことを確認します。')
    const heading = givenStepSync('plan-clarify.md に、承認の後に Rule を足すときの節がある', () => '#### 計画の承認の後に Rule とシナリオを足す')
    const body = whenStepSync('節を読む', () => section(readPluginFile('skills/w-help/references/plan-clarify.md'), heading))
    thenStepSync('4 つの手順が順に並んでいる', () => {
      expect(body.split('\n').filter(line => /^\d+\. /u.test(line)).map(line => line.slice(0, line.indexOf('。')))).toEqual([
        '1. 追加する Rule とシナリオを、計画の Rules と同じ形で返信に書き、決定のカードで合意を聞く',
        '2. 利用者が Rule とシナリオの直し方を伝えたら、その振る舞いで Rule とシナリオを書き直し、1 からやり直す',
        '3. 合意したら、計画のファイルと計画のコメントの Rules に、Rule とシナリオを足す',
        '4. 足したシナリオは、計画のほかのシナリオと同じに、実装の Step の Red から扱う',
      ])
      expect(body).toContain('案は「合意する」と「直し方を伝える」にする')
      expect(body).toContain('カードを出したところで手番を終える')
      expect(body).toContain('合意を得るまで、計画のコメントと `.feature` を変えず、その振る舞いを実装しない')
      expect(body).toContain('この合意を足した分の承認とし、計画の承認をもう一度頼まない')
      expect(body).toContain('シナリオのテストを作成するときは、`.feature` にも同じ Rule とシナリオを足す')
    })
  })

  it.each(['skills/w-active/SKILL.md', 'skills/w-quick/SKILL.md'])('%s の実装の Step が、承認の後に Rule を足す手順へ案内する', async (file) => {
    await explains('w-active と w-quick の SKILL.md の「実装」の Step のテストです。Rules に無いシステムテストが要るときに、`plan-clarify.md` の手順へ案内する文があることを確認します。')
    const heading = givenStepSync(`${file} に「実装」の Step がある`, () => readPluginFile(file).split('\n').find(line => /^### Step \d+: 実装$/u.test(line)) ?? '### Step N: 実装')
    const body = whenStepSync('Step を読む', () => section(readPluginFile(file), heading))
    thenStepSync('plan-clarify.md の手順へのリンクがある', () => {
      expect(body).toContain('Rules に無い振る舞いのシステムテストかシステム統合テストが要るときは、その振る舞いの実装とテストの作成の前に利用者の合意を得る。')
      expect(body).toContain('手順は [clarify と計画のシナリオ](../w-help/references/plan-clarify.md) の「計画の承認の後に Rule とシナリオを足す」にある。')
    })
  })

  it('w-plan-reviewer は、Rule の見出しの下に無いシステムテストとシステム統合テストのシナリオを差し戻す', async () => {
    await explains('エージェントの定義 `w-plan-reviewer.md` の「CUJ とテストの品質」の節のテストです。テストレベルがシステムテストかシステム統合テストのシナリオが `Rule N.` の見出しの下にあるかを確かめ、外にあれば Rule の下に記載し直すよう指摘する項目があることを確認します。')
    const heading = givenStepSync('w-plan-reviewer.md に「CUJ とテストの品質」の節がある', () => '## [cuj] CUJ とテストの品質')
    const body = whenStepSync('節を読む', () => section(readPluginFile('agents/w-plan-reviewer.md'), heading))
    thenStepSync('Rule の見出しの下にあるかの点検の項目がある', () => {
      expect(body).toContain('テストレベルがシステムテストかシステム統合テストのシナリオが、`Rule N.` の h3 の下にあるかを確認する。見出しの外にあるシナリオは、そのシナリオを挙げて、合意した Rule の下に記載し直すよう指摘する')
    })
  })
})
