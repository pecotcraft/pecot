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
    await explains('w-active の参照 `plan-clarify.md` の「テストレベルごとの決まり」の表のテストです。4 つのテストレベルの行が段の順に並ぶことを確認します。Rule のシナリオとしてだけ作成するテストレベルが、システムテストとシステム統合テストの 2 つであることも確認します。')
    const heading = givenStepSync('plan-clarify.md に「テストレベルごとの決まり」の節がある', () => '### テストレベルごとの決まり')
    const rows = whenStepSync('節の表の行を読む', () => tableRows(section(readPluginFile('skills/w-active/references/plan-clarify.md'), heading)))
    thenStepSync('4 行の扱いが決まりのとおりになっている', () => {
      expect(rows).toEqual([
        ['コンポーネントテスト', 'いいえ。Rule のシナリオとしても、Rule のシナリオ以外のテストとしても作成する'],
        ['コンポーネント統合テスト', 'いいえ。Rule のシナリオとしても、Rule のシナリオ以外のテストとしても作成する'],
        ['システムテスト', 'はい'],
        ['システム統合テスト', 'はい'],
      ])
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
