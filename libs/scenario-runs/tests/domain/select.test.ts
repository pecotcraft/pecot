/* eslint-disable unicorn/no-null -- 記録の JSON の eval の null */
import { describe, expect, it } from 'vitest'

import type { ScenarioRecord } from '../../src/domain/record.js'
import { location, selectScenarios } from '../../src/domain/select.js'
import type { ScenarioEntry, SelectInput } from '../../src/domain/select.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

const FEATURE = 'plugins/pecot-workflow/cli/tests/features/w-help.feature'
const SKILL = 'plugins/pecot-workflow/skills/w-help/SKILL.md'

function entry(name: string, line: number, kind: ScenarioEntry['kind'] = 'assert'): ScenarioEntry {
  return { feature: FEATURE, name, line, kind }
}

function assertRecord(files: ScenarioRecord['read_files']): ScenarioRecord {
  return { kind: 'assert', result: 'passed', commit: 'c0ffee', executed_at: '2026-12-08T00:00:00.000Z', read_files: files, eval: null }
}

const KNOWN = assertRecord({ known: true, files: [{ path: FEATURE, blob: 'aaa' }, { path: SKILL, blob: 'bbb' }] })

function input(scenarios: readonly ScenarioEntry[], records: Readonly<Record<string, ScenarioRecord>>, blobs: ReadonlyMap<string, string>, isRelease = false): SelectInput {
  const byName = new Map(Object.entries(records))
  return { scenarios, recordOf: (_feature, name) => byName.get(name), currentBlobs: blobs, release: isRelease }
}

describe('location', () => {
  it('Scenario を cucumber-js に渡す <feature>:<line> の形にする', async () => {
    await explains('Scenario の指定の形のテストです。`.feature` のパスと Scenario の行から、Cucumber の標準の `<ファイル>:<行>` の形の文字列を返すことを確認します。')
    const scenario = givenStepSync('12 行目の Scenario がある', () => entry('a', 12))
    const text = whenStepSync('指定の形にする', () => location(scenario))
    thenStepSync('パスと行を : でつなぐ', () => {
      expect(text).toBe(`${FEATURE}:12`)
    })
  })
})

describe('selectScenarios', () => {
  it('記録の無い Scenario を no-record で選ぶ', async () => {
    await explains('再実行の対象の選択のテストです。記録の無い Scenario の場合に、理由を `no-record` として選ぶことを確認します。')
    const given = givenStepSync('記録の無い Scenario が 1 つある', () => input([entry('a', 3)], {}, new Map()))
    const selected = whenStepSync('再実行の対象を選ぶ', () => selectScenarios(given))
    thenStepSync('記録が無いことを理由に選ぶ', () => {
      expect(selected).toEqual([{ ...entry('a', 3), reason: 'no-record' }])
    })
  })

  it('読み込まれたファイルを決められなかった記録の Scenario を unknown-files で選ぶ', async () => {
    await explains('再実行の対象の選択のテストです。記録の `read_files.known` が `false` の場合に、ファイルの比較をせずに理由を `unknown-files` として選ぶことを確認します。')
    const given = givenStepSync('読み込まれたファイルを決められなかった記録がある', () => input([entry('a', 3)], { a: assertRecord({ known: false, files: [] }) }, new Map()))
    const selected = whenStepSync('再実行の対象を選ぶ', () => selectScenarios(given))
    thenStepSync('読み込まれたファイルが不明なことを理由に選ぶ', () => {
      expect(selected).toEqual([{ ...entry('a', 3), reason: 'unknown-files' }])
    })
  })

  it.each([
    { case: 'blob の SHA が変わった', blobs: new Map([[FEATURE, 'aaa'], [SKILL, 'ccc']]) },
    { case: 'ファイルが無くなった', blobs: new Map([[FEATURE, 'aaa']]) },
  ])('読み込まれたファイルの $case とき changed で選ぶ', async ({ blobs }) => {
    await explains('再実行の対象の選択のテストです。記録の読み込まれたファイルの blob の SHA が作業ツリーと違う場合と、ファイルが無い場合に、理由を `changed` として選ぶことを確認します。')
    const given = givenStepSync('記録のファイルの 1 つが作業ツリーで変わっている', () => input([entry('a', 3)], { a: KNOWN }, blobs))
    const selected = whenStepSync('再実行の対象を選ぶ', () => selectScenarios(given))
    thenStepSync('ファイルが変わったことを理由に選ぶ', () => {
      expect(selected).toEqual([{ ...entry('a', 3), reason: 'changed' }])
    })
  })

  it('記録の後に変えて元に戻したファイルは、変わっていないとして選ばない', async () => {
    await explains('再実行の対象の選択のテストです。記録の後でファイルを変えて元の内容へ戻した場合に、blob の SHA が記録と同じなので選ばないことを確認します。')
    const given = givenStepSync('SKILL.md を変えてから元に戻し、blob の SHA が記録と同じになっている', () => input([entry('a', 3)], { a: KNOWN }, new Map([[FEATURE, 'aaa'], [SKILL, 'bbb']])))
    const selected = whenStepSync('再実行の対象を選ぶ', () => selectScenarios(given))
    thenStepSync('どの Scenario も選ばない', () => {
      expect(selected).toEqual([])
    })
  })

  it('理由は Scenario ごとに決め、@eval の Scenario を除いて入力の順に並べる', async () => {
    await explains('再実行の対象の選択のテストです。同じ `.feature` に複数の Scenario がある場合に、Scenario の名前ごとの記録から理由を決め、`@eval` の Scenario を選ばずに入力の順に返すことを確認します。')
    const given = givenStepSync('記録の無いもの・不明なもの・変わったもの・変わっていないもの・@eval のものが 1 つずつある', () => input(
      [entry('d', 20), entry('c', 15), entry('e', 25, 'eval'), entry('b', 10), entry('a', 5)],
      {
        c: assertRecord({ known: false, files: [] }),
        b: assertRecord({ known: true, files: [{ path: SKILL, blob: 'old' }] }),
        a: assertRecord({ known: true, files: [{ path: SKILL, blob: 'bbb' }] }),
      },
      new Map([[SKILL, 'bbb']]),
    ))
    const selected = whenStepSync('再実行の対象を選ぶ', () => selectScenarios(given))
    thenStepSync('変わっていないものと @eval のものを除いて、入力の順に理由を付けて返す', () => {
      expect(selected).toEqual([
        { ...entry('d', 20), reason: 'no-record' },
        { ...entry('c', 15), reason: 'unknown-files' },
        { ...entry('b', 10), reason: 'changed' },
      ])
    })
  })

  it('リリースの前の選択では、記録とファイルに関わらず @eval も含めて全件を release で選ぶ', async () => {
    await explains('再実行の対象の選択のテストです。リリースの前の選択の場合に、ファイルが変わっていない Scenario と `@eval` の Scenario も含めて、すべてを理由 `release` で選ぶことを確認します。')
    const given = givenStepSync('変わっていない記録を持つ Scenario と @eval の Scenario がある', () => input([entry('a', 3), entry('b', 9, 'eval')], { a: KNOWN }, new Map([[FEATURE, 'aaa'], [SKILL, 'bbb']]), true))
    const selected = whenStepSync('リリースの前の対象を選ぶ', () => selectScenarios(given))
    thenStepSync('すべての Scenario を release で選ぶ', () => {
      expect(selected).toEqual([{ ...entry('a', 3), reason: 'release' }, { ...entry('b', 9, 'eval'), reason: 'release' }])
    })
  })
})
