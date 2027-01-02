/**
@module-tag component
*/
/* eslint-disable unicorn/no-null -- 記録の JSON の eval の null */
import { describe, expect, it } from 'vitest'

import type { ScenarioRecord } from '../../src/domain/record.js'
import { scenarioProject } from '../../src/domain/projects.js'
import { location, selectEvalScenarios, selectScenarios } from '../../src/domain/select.js'
import type { ScenarioEntry, SelectEvalInput, SelectInput } from '../../src/domain/select.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-EVAL')

const FEATURE = 'plugins/pecot-workflow/features/w-help.feature'
const SKILL = 'plugins/pecot-workflow/skills/w-help/SKILL.md'

function entry(name: string, line: number, kind: ScenarioEntry['kind'] = 'assert'): ScenarioEntry {
  return { feature: FEATURE, name, line, kind }
}

function assertRecord(files: ScenarioRecord['read_files']): ScenarioRecord {
  return { kind: 'assert', result: 'passed', commit: 'c0ffee', executed_at: '2026-12-08T00:00:00.000Z', read_files: files, eval: null }
}

const KNOWN = assertRecord({ known: true, files: [{ path: FEATURE, blob: 'aaa' }, { path: SKILL, blob: 'bbb' }] })

function input(scenarios: readonly ScenarioEntry[], records: Readonly<Record<string, ScenarioRecord>>, blobs: ReadonlyMap<string, string>): SelectInput {
  const byName = new Map(Object.entries(records))
  return { scenarios, recordsOf: ({ name }) => [byName.get(name)].filter(record => record !== undefined), currentBlobs: blobs }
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
  it.each([
    { case: '古い記録の 1 つがすべて一致する', records: [KNOWN, { ...KNOWN, executed_at: '2026-12-09T00:00:00.000Z', read_files: { known: true, files: [{ path: SKILL, blob: 'old' }] } }], reason: [] },
    { case: 'どれも一致せず、最新が不明', records: [KNOWN, { ...KNOWN, executed_at: '2026-12-09T00:00:00.000Z', read_files: { known: false, files: [] } }], reason: ['unknown-files'] },
    { case: 'どれも一致せず、最新が変わっている', records: [{ ...KNOWN, executed_at: '2026-12-07T00:00:00.000Z', read_files: { known: false, files: [] } }, KNOWN], reason: ['changed'] },
  ])('記録が複数あり、$case ときの理由を決める', async ({ records, reason }) => {
    await explains('再実行の対象の選択のテストです。1 つの Scenario に記録が複数ある場合に、今のファイルと一致する記録が 1 つでもあれば選ばず、無ければ最新の記録から理由を決めることを確認します。')
    const blobs = givenStepSync('今のファイルの blob がある', () => new Map([[FEATURE, 'aaa'], [SKILL, reason.length === 0 ? 'bbb' : 'new']]))
    const selected = whenStepSync('再実行の対象を選ぶ', () => selectScenarios({ scenarios: [entry('a', 3)], recordsOf: () => records, currentBlobs: blobs }))
    thenStepSync('期待の理由になる', () => {
      expect(selected.map(item => item.reason)).toEqual(reason)
    })
  })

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

  it('理由は Scenario ごとに決め、@eval の Scenario も含めて入力の順に並べる', async () => {
    await explains('再実行の対象の選択のテストです。同じ `.feature` に複数の Scenario がある場合に、Scenario の名前ごとの記録から理由を決め、`@eval` の Scenario も含めて入力の順に返すことを確認します。')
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
    thenStepSync('変わっていないものを除いて、入力の順に理由を付けて返す', () => {
      expect(selected).toEqual([
        { ...entry('d', 20), reason: 'no-record' },
        { ...entry('c', 15), reason: 'unknown-files' },
        { ...entry('e', 25, 'eval'), reason: 'no-record' },
        { ...entry('b', 10), reason: 'changed' },
      ])
    })
  })
})

const W_PR = 'plugins/pecot-workflow/features/pw-skill-pr.feature'
const W_ACTIVE = 'plugins/pecot-workflow/features/pw-skill-active.feature'

function evalEntry(feature: string): ScenarioEntry {
  return { feature, name: 'Scenario', line: 4, kind: 'eval' }
}

const ON_MAIN = 'runs/pw-skill-pr/main.json'
const ON_BRANCH = 'runs/pw-skill-pr/branch.json'

function evalInput(current: readonly string[], base: readonly string[], isRerun = false): SelectEvalInput {
  return {
    scenarios: [evalEntry(W_PR), evalEntry(W_ACTIVE), { feature: W_PR, name: 'assert', line: 9, kind: 'assert' }],
    project: scenarioProject('pecot-workflow'),
    changedFiles: ['plugins/pecot-workflow/skills/w-pr/SKILL.md'],
    featureNameOf: ({ feature }) => (feature === W_PR ? 'w-pr' : 'w-active'),
    recordFilesOf: ({ feature }) => (feature === W_PR ? current : []),
    baseRecordFiles: new Set(base),
    rerun: isRerun,
  }
}

describe('selectEvalScenarios', () => {
  it.each([
    { case: '記録が無い', current: [], base: [] },
    { case: '記録が main との分岐点のものだけ', current: [ON_MAIN], base: [ON_MAIN] },
  ])('スキルのディレクトリが変わった @eval を、$case ときに選ぶ', async ({ current, base }) => {
    await explains('eval の対象の選択のテストです。スキルのディレクトリの下が main から変わり、このブランチで記録を書いていない場合に、そのスキルの `@eval` だけを選ぶことを確認します。スキルは、`.feature` のファイル名ではなく `Feature:` の名前から決めます。ディレクトリの変わっていないスキルと、`@eval` の無い Scenario は選びません。')
    const given = givenStepSync('w-pr の SKILL.md だけを変えたブランチがある', () => evalInput(current, base))
    const selected = whenStepSync('eval の対象を選ぶ', () => selectEvalScenarios(given))
    thenStepSync('w-pr の @eval だけを選ぶ', () => {
      expect(selected).toEqual([{ ...evalEntry(W_PR), reason: 'changed' }])
    })
  })

  it.each([
    { case: '分岐点に記録が無い', current: [ON_BRANCH], base: [] },
    { case: '分岐点の記録も残っている', current: [ON_BRANCH, ON_MAIN], base: [ON_MAIN] },
  ])('このブランチで記録を書いた @eval は、$case ときに選ばない', async ({ current, base }) => {
    await explains('eval の対象の選択のテストです。main との分岐点の commit に無い記録のファイルがある場合に、このブランチで実行済みとして選ばないことを確認します。main に載せ直して記録の commit が辿れなくなっても、ファイルのパスで判定します。')
    const given = givenStepSync('w-pr の @eval の記録を、このブランチで書いた', () => evalInput(current, base))
    const selected = whenStepSync('eval の対象を選ぶ', () => selectEvalScenarios(given))
    thenStepSync('どの @eval も選ばない', () => {
      expect(selected).toEqual([])
    })
  })

  it('再実行を指定すると、このブランチで記録を書いた @eval も選ぶ', async () => {
    await explains('eval の対象の選択のテストです。再実行を指定した場合に、このブランチで記録を書いた `@eval` も選ぶことを確認します。')
    const given = givenStepSync('w-pr の @eval の記録を、このブランチで書いた', () => evalInput([ON_BRANCH], [ON_MAIN], true))
    const selected = whenStepSync('再実行を指定して eval の対象を選ぶ', () => selectEvalScenarios(given))
    thenStepSync('w-pr の @eval を選ぶ', () => {
      expect(selected).toEqual([{ ...evalEntry(W_PR), reason: 'changed' }])
    })
  })
})
