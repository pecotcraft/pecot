import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { JSON_NULL } from '../json-null.js'
import { summarizeLanes } from '../lanes.js'

const issue = (lane: string | null, isStartable = false): { lane: string | null, isStartable: boolean } => ({ lane, isStartable })

describe('summarizeLanes', () => {
  it('選択肢の順に並べ、レーンごとの Issue の件数と着手できる件数を集計する', async () => {
    await explains('レーンごとの Issue の件数を集計する、`summarizeLanes` のテストです。選択肢の並びの順に、Issue の件数（`count`）と着手できる Issue の件数（`startable`）を集計することを確認します。')
    const issues = givenStepSync('選択肢が beta・alpha の順で、alpha に 2 件（着手できる 1 件を含む）と beta に 1 件の Issue がある', () => [issue('alpha', true), issue('beta'), issue('alpha')])
    const summary = whenStepSync('レーンごとに集計する', () => summarizeLanes(['beta', 'alpha'], issues))
    thenStepSync('選択肢の順に、Issue の件数と着手できる件数を返す', () => {
      expect(summary).toEqual([
        { name: 'beta', count: 1, startable: 0 },
        { name: 'alpha', count: 2, startable: 1 },
      ])
    })
  })

  it('Issue が存在しない選択肢も、0 件として表示する', async () => {
    await explains('レーンごとの Issue の件数を集計する、`summarizeLanes` のテストです。Issue が 1 件もない選択肢についても、件数が 0 の行として結果に含まれることを確認します。')
    const issues = givenStepSync('選択肢が alpha・beta で、alpha だけに Issue が 1 件ある', () => [issue('alpha')])
    const summary = whenStepSync('レーンごとに集計する', () => summarizeLanes(['alpha', 'beta'], issues))
    thenStepSync('Issue が無い beta も、件数 0 の行として返す', () => {
      expect(summary).toEqual([
        { name: 'alpha', count: 1, startable: 0 },
        { name: 'beta', count: 0, startable: 0 },
      ])
    })
  })

  it('レーンが未設定の Issue がある場合は、name が null の行を末尾に追加する', async () => {
    await explains('レーンごとの Issue の件数を集計する、`summarizeLanes` のテストです。レーンが未設定の Issue がある場合に、`name` が `null` の行が末尾に追加され、その件数が集計されることを確認します。')
    const issues = givenStepSync('選択肢が alpha で、レーンが未設定の Issue が 2 件と alpha の Issue が 1 件ある', () => [issue(JSON_NULL, true), issue('alpha'), issue(JSON_NULL)])
    const summary = whenStepSync('レーンごとに集計する', () => summarizeLanes(['alpha'], issues))
    thenStepSync('name が null の行を末尾に追加して返す', () => {
      expect(summary).toEqual([
        { name: 'alpha', count: 1, startable: 0 },
        { name: JSON_NULL, count: 2, startable: 1 },
      ])
    })
  })

  it('レーンが未設定の Issue が存在しない場合は、name が null の行を表示しない', async () => {
    await explains('レーンごとの Issue の件数を集計する、`summarizeLanes` のテストです。レーンが未設定の Issue が存在しない場合に、`name` が `null` の行が結果に含まれないことを確認します。')
    const issues = givenStepSync('選択肢が alpha で、Issue が 1 件も無い', () => new Array<ReturnType<typeof issue>>())
    const summary = whenStepSync('レーンごとに集計する', () => summarizeLanes(['alpha'], issues))
    thenStepSync('name が null の行を返さない', () => {
      expect(summary).toEqual([{ name: 'alpha', count: 0, startable: 0 }])
    })
  })

  it('選択肢に存在しない値は、選択肢の後ろ、name が null の行の前に出現順で追加する', async () => {
    await explains('レーンごとの Issue の件数を集計する、`summarizeLanes` のテストです。選択肢に存在しない値のレーンを持つ Issue がある場合に、選択肢の行の後ろ、`name` が `null` の行の前に、出現した順で行が追加されることを確認します。')
    const issues = givenStepSync('選択肢が alpha で、選択肢に無いレーンの Issue と、レーンが未設定の Issue がある', () => [issue(JSON_NULL), issue('gone'), issue('old', true), issue('gone')])
    const summary = whenStepSync('レーンごとに集計する', () => summarizeLanes(['alpha'], issues))
    thenStepSync('選択肢に無い値を、選択肢の後ろ、name が null の行の前に、出現順で追加して返す', () => {
      expect(summary).toEqual([
        { name: 'alpha', count: 0, startable: 0 },
        { name: 'gone', count: 2, startable: 0 },
        { name: 'old', count: 1, startable: 1 },
        { name: JSON_NULL, count: 1, startable: 0 },
      ])
    })
  })

  it('選択肢が undefined の場合は、Issue があっても空の配列を返す', async () => {
    await explains('レーンごとの Issue の件数を集計する、`summarizeLanes` のテストです。選択肢の一覧が `undefined`（フィールドが存在しない場合）のときに、Issue があっても空の配列を返すことを確認します。')
    const issues = givenStepSync('選択肢の一覧が無く、Issue が 2 件ある', () => [issue('alpha'), issue(JSON_NULL)])
    const summary = whenStepSync('レーンごとに集計する', () => summarizeLanes(undefined, issues))
    thenStepSync('空の配列を返す', () => {
      expect(summary).toEqual([])
    })
  })

  it('レーンの名前は、大文字と小文字を区別して集計する', async () => {
    await explains('レーンごとの Issue の件数を集計する、`summarizeLanes` のテストです。選択肢が `Alpha` で Issue のレーンが `alpha` の場合に、別のレーンとして集計されることを確認します。')
    const issues = givenStepSync('選択肢が Alpha で、レーンが alpha の Issue がある', () => [issue('alpha')])
    const summary = whenStepSync('レーンごとに集計する', () => summarizeLanes(['Alpha'], issues))
    thenStepSync('Alpha と alpha を別のレーンとして集計する', () => {
      expect(summary).toEqual([
        { name: 'Alpha', count: 0, startable: 0 },
        { name: 'alpha', count: 1, startable: 0 },
      ])
    })
  })
})
