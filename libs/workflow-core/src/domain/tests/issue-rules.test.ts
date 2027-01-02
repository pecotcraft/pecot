/**
@module-tag component
*/
// 起票の決まり（題の接頭辞と番号・起票時の status・Epic の起票先）のテスト
import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { buildIssueTitle, epicTargetRepository, splitIssueTitle } from '../issue-rules.js'

testFeature('PW-MCP-ISSUE_CHECK')

const prefixRows: readonly (readonly [string, string, string])[] = [
  ['task', 'タイトル', '[Task] タイトル'],
  ['task', '[Task] タイトル', '[Task] タイトル'],
  ['bug', 'x', '[Bug] x'],
  ['unknown', 'x', 'x'],
]

describe('buildIssueTitle', () => {
  it.for(prefixRows)('Issue の種類 $0 とタイトル $1 に接頭辞を付けると、$2 になる', async ([issueType, title, expected]) => {
    await explains(`Issue のタイトルに、種類ごとの接頭辞を付ける関数（\`buildIssueTitle\`）のテストです。種類 \`${issueType}\` とタイトル \`${title}\` の場合に、\`${expected}\` になることを確認します。`)
    const input = givenStepSync(`Issue の種類 ${issueType} とタイトル ${title} がある`, () => ({ issueType, title }))
    const built = whenStepSync('タイトルに接頭辞を付ける', () => buildIssueTitle(input.issueType, input.title))
    thenStepSync(`タイトルは ${expected} になる`, () => {
      expect(built).toBe(expected)
    })
  })

  it('親 Epic の番号と order を指定した場合は、タイトルに Epic の番号と order を付ける', async () => {
    await explains('親 Epic の番号と order を指定した場合のテストです。接頭辞の後ろに `#353-01:` のような番号が付き、タイトルがすでに接頭辞で始まっていても重複しないことを確認します。')
    const inputs = givenStepSync('親 Epic の番号と order を指定した、接頭辞の無いタイトルと接頭辞のあるタイトルがある', () => [
      { title: 'タイトル', order: 1 },
      { title: '[Task] タイトル', order: 12 },
    ])
    const built = whenStepSync('タイトルに接頭辞と番号を付ける', () => inputs.map(input => buildIssueTitle('task', input.title, { parentEpic: 353, order: input.order })))
    thenStepSync('接頭辞を重複させず、Epic の番号と order を付けたタイトルを返す', () => {
      expect(built[0]).toBe('[Task] #353-01: タイトル')
      expect(built[1]).toBe('[Task] #353-12: タイトル')
    })
  })

  it('接頭辞を持たない種類の場合は、番号だけをタイトルに付ける', async () => {
    await explains('接頭辞を持たない種類（`unknown`）に、親 Epic の番号と order を指定した場合のテストです。接頭辞は付けず、`#50-01:` の番号だけが付くことを確認します。')
    const title = givenStepSync('接頭辞を持たない種類 unknown と、タイトルがある', () => 'タイトル')
    const built = whenStepSync('親 Epic 50 と order 1 を指定して、タイトルを作る', () => buildIssueTitle('unknown', title, { parentEpic: 50, order: 1 }))
    thenStepSync('番号だけを付けたタイトルを返す', () => {
      expect(built).toBe('#50-01: タイトル')
    })
  })

  it('order は 2 桁に揃えて、タイトルに付ける', async () => {
    await explains('order が 1 桁の場合のテストです。`04` のように 0 で埋めた 2 桁になり、2 桁の `10` はそのまま付くことを確認します。')
    const orders = givenStepSync('1 桁の order 4 と、2 桁の order 10 がある', () => [4, 10])
    const built = whenStepSync('それぞれの order を指定して、タイトルを作る', () => orders.map(order => buildIssueTitle('task', 'タイトル', { parentEpic: 189, order })))
    thenStepSync('1 桁は 0 で埋めた 2 桁にし、2 桁はそのまま付ける', () => {
      expect(built[0]).toBe('[Task] #189-04: タイトル')
      expect(built[1]).toBe('[Task] #189-10: タイトル')
    })
  })
})

describe('splitIssueTitle', () => {
  it('接頭辞と番号を持つ題は、親 Epic の番号・order・残りに分ける', async () => {
    await explains('題を接頭辞・番号・残りに分ける関数（`splitIssueTitle`）のテストです。`[Task] #353-04a: 題` を、接頭辞あり・親 Epic 353・order 4・残り `題` に分けることを確認します。')
    const title = givenStepSync('接頭辞と番号を持つ題がある', () => '[Task] #353-04a: 題')
    const split = whenStepSync('題を分ける', () => splitIssueTitle('task', title))
    thenStepSync('接頭辞あり・親 Epic の番号・order・残りに分けて返す', () => {
      expect(split).toEqual({ hasPrefix: true, parentEpic: 353, order: 4, orderText: '#353-04a: ', rest: '題' })
    })
  })

  it('接頭辞の無い題も番号を読み、番号が無ければ残りを題全体にする', async () => {
    await explains('接頭辞の無い題のテストです。`#12-01: 題` は接頭辞なしで番号を読み、`[Task] 題` は番号なしで残りが `題` になることを確認します。')
    const titles = givenStepSync('接頭辞の無い番号つきの題と、番号の無い題がある', () => ['#12-01: 題', '[Task] 題'])
    const splits = whenStepSync('それぞれの題を分ける', () => titles.map(title => splitIssueTitle('task', title)))
    thenStepSync('番号を読み、番号が無ければ残りを題全体にする', () => {
      expect(splits[0]).toEqual({ hasPrefix: false, parentEpic: 12, order: 1, orderText: '#12-01: ', rest: '題' })
      expect(splits[1]).toEqual({ hasPrefix: true, parentEpic: undefined, order: undefined, orderText: '', rest: '題' })
    })
  })
})

describe('epicTargetRepository', () => {
  it('リポジトリを指定せず aggregation_repo も無い場合は、作成先を決められない', async () => {
    await explains('Epic の作成先のリポジトリを決める関数（`epicTargetRepository`）のテストです。`repo` が空白だけで `aggregation_repo` も無い場合は、決められない（`undecidable`）ことを確認します。')
    const repository = givenStepSync('空白だけのリポジトリの指定を用意し、集約先は設定しない', () => ' ')
    const target = whenStepSync('Epic の作成先を決める', () => epicTargetRepository(repository, undefined))
    thenStepSync('作成先を決められないことを返す', () => {
      expect(target).toEqual({ kind: 'undecidable' })
    })
  })

  it('リポジトリを指定しない場合は、aggregation_repo を作成先にする', async () => {
    await explains('`repo` を指定しない場合のテストです。`aggregation_repo` のリポジトリが作成先になり、例外ではないことを確認します。')
    const aggregation = givenStepSync('リポジトリの指定は無く、集約先を o/agg にした設定がある', () => 'o/agg')
    const target = whenStepSync('Epic の作成先を決める', () => epicTargetRepository(undefined, aggregation))
    thenStepSync('集約先を作成先にし、例外にしない', () => {
      expect(target).toEqual({ kind: 'resolved', repository: 'o/agg', isException: false })
    })
  })

  it('指定したリポジトリが aggregation_repo と異なる場合だけ、例外とする', async () => {
    await explains('`repo` を指定した場合のテストです。`aggregation_repo` が無い場合や、大文字と小文字の違いを除いて同じ場合は例外にせず、異なる場合だけ例外（`isException` が `true`）になることを確認します。')
    const cases = givenStepSync('集約先が無い場合、集約先と同じ場合、集約先と異なる場合、大文字と小文字だけが異なる場合の、リポジトリの指定がある', () => [
      { repo: 'o/impl', aggregation: undefined },
      { repo: 'o/agg', aggregation: 'o/agg' },
      { repo: 'o/impl', aggregation: 'o/agg' },
      { repo: 'O/Agg', aggregation: 'o/agg' },
    ])
    const targets = whenStepSync('それぞれの Epic の作成先を決める', () => cases.map(item => epicTargetRepository(item.repo, item.aggregation)))
    thenStepSync('異なる場合だけ例外にする', () => {
      expect(targets[0]).toEqual({ kind: 'resolved', repository: 'o/impl', isException: false })
      expect(targets[1]).toEqual({ kind: 'resolved', repository: 'o/agg', isException: false })
      expect(targets[2]).toEqual({ kind: 'resolved', repository: 'o/impl', isException: true })
      expect(targets[3]).toEqual({ kind: 'resolved', repository: 'O/Agg', isException: false })
    })
  })
})
