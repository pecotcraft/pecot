/**
@module-tag component
*/
/* eslint-disable unicorn/no-null -- 記録の JSON の eval と前回の通過率の null */
import { describe, expect, it } from 'vitest'

import { buildRecord, latestRecord, parseRunRecord } from '../../src/domain/record.js'
import type { BuildRecordInput, RunRecord, ScenarioRecord } from '../../src/domain/record.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { thrownMessage } from '../_helpers/thrown.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-EVAL')

const FEATURE = 'plugins/pecot-workflow/features/w-help.feature'

function input(overrides: Partial<BuildRecordInput>): BuildRecordInput {
  return {
    kind: 'assert',
    result: 'passed',
    commit: 'c0ffee',
    executedAt: '2026-12-08T09:12:08.000Z',
    readFiles: { known: true, files: [] },
    blobs: new Map(),
    ...overrides,
  }
}

const SCENARIO: ScenarioRecord = buildRecord(input({}))

describe('buildRecord', () => {
  it('読み込まれたファイルをパスの順に並べ、blob の SHA を付けて Scenario の記録にする', async () => {
    await explains('Scenario の記録の組み立てのテストです。読み込まれたファイルが重複して順不同の場合に、パスのコードポイントの順で 1 つずつ並べ、`eval` を `null` にした記録を返すことを確認します。')
    const built = givenStepSync('順不同で重複のある読み込まれたファイルと、その blob の SHA がある', () => input({
      readFiles: { known: true, files: ['b/z.md', 'B/a.md', 'b/z.md', 'a/b.md'] },
      blobs: new Map([['a/b.md', '111'], ['B/a.md', '222'], ['b/z.md', '333']]),
    }))
    const record = whenStepSync('記録を組み立てる', () => buildRecord(built))
    thenStepSync('並べたファイルと、assert の記録の項目を持つ', () => {
      expect(record).toEqual({
        kind: 'assert',
        result: 'passed',
        commit: 'c0ffee',
        executed_at: '2026-12-08T09:12:08.000Z',
        read_files: { known: true, files: [{ path: 'B/a.md', blob: '222' }, { path: 'a/b.md', blob: '111' }, { path: 'b/z.md', blob: '333' }] },
        eval: null,
      })
    })
  })

  it('読み込まれたファイルを決められないときは、ファイルを空にする', async () => {
    await explains('Scenario の記録の組み立てのテストです。`read_files.known` が `false` の場合に、ファイルの一覧を空にした記録を返すことを確認します。')
    const built = givenStepSync('読み込まれたファイルの不明な実行がある', () => input({ result: 'failed', readFiles: { known: false, files: ['ignored.md'] } }))
    const record = whenStepSync('記録を組み立てる', () => buildRecord(built))
    thenStepSync('known が false で、ファイルが空の記録になる', () => {
      expect(record.read_files).toEqual({ known: false, files: [] })
      expect(record.result).toBe('failed')
    })
  })

  it('eval の集計を渡すと、そのまま記録に持つ', async () => {
    await explains('Scenario の記録の組み立てのテストです。eval の集計を渡した場合に、記録の `eval` にその値を持つことを確認します。')
    const summary = { runs: 3, pass_rate: 0.8, threshold: 1, previous_pass_rate: null }
    const built = givenStepSync('eval の集計がある', () => input({ kind: 'eval', eval: summary }))
    const record = whenStepSync('記録を組み立てる', () => buildRecord(built))
    thenStepSync('記録の eval が集計と同じになる', () => {
      expect(record.eval).toEqual(summary)
      expect(record.kind).toBe('eval')
    })
  })

  it('blob の SHA の無いファイルがあると、パスを添えて例外にする', async () => {
    await explains('Scenario の記録の組み立てのテストです。読み込まれたファイルの blob の SHA が渡されていない場合に、そのパスを含むエラーを投げることを確認します。')
    const built = givenStepSync('blob の SHA の無いファイルがある', () => input({ readFiles: { known: true, files: ['missing.md'] } }))
    const message = whenStepSync('記録を組み立てる', () => thrownMessage(() => buildRecord(built)))
    thenStepSync('ファイルのパスを含むエラーを投げる', () => {
      expect(message).toBe('blob の SHA がありません: missing.md')
    })
  })
})

function at(executedAt: string, commit: string): ScenarioRecord {
  return { ...SCENARIO, executed_at: executedAt, commit }
}

describe('latestRecord', () => {
  it.each([
    { case: '実行の日時が違う', records: [at('2026-12-02', 'b'), at('2026-12-01', 'a')], commit: 'b' },
    { case: '実行の日時が同じ', records: [at('2026-12-01', 'a'), at('2026-12-01', 'b')], commit: 'b' },
  ])('$case とき、最後に実行した記録を返し、同じ日時なら後の記録を返す', async ({ records, commit }) => {
    await explains('最新の記録の選び方のテストです。実行の日時がいちばん後の記録を返し、同じ日時の場合はパスの順で後の記録を返すことを確認します。')
    const given = givenStepSync('2 つの記録がある', () => records)
    const latest = whenStepSync('最新の記録を求める', () => latestRecord(given))
    thenStepSync('期待の記録を返す', () => {
      expect(latest?.commit).toBe(commit)
    })
  })

  it('記録が無ければ undefined を返す', async () => {
    await explains('最新の記録の選び方のテストです。記録が無い場合に `undefined` を返すことを確認します。')
    const given = givenStepSync('記録が無い', (): ScenarioRecord[] => [])
    const latest = whenStepSync('最新の記録を求める', () => latestRecord(given))
    thenStepSync('undefined になる', () => {
      expect(latest).toBeUndefined()
    })
  })
})

describe('parseRunRecord', () => {
  it('組み立てた記録の JSON を読み戻すと、同じ値になる', async () => {
    await explains('記録のファイルの読み込みのテストです。組み立てた記録を JSON に書いてから読み込んだ場合に、元の記録と同じ値を返すことを確認します。')
    const built = givenStepSync('eval の実行の記録がある', (): RunRecord => ({
      schema: 4,
      feature: FEATURE,
      scenario: '@scenario-w-help-001',
      ...buildRecord(input({
        kind: 'eval',
        readFiles: { known: true, files: ['a.md'] },
        blobs: new Map([['a.md', '111']]),
        eval: { runs: 3, pass_rate: 1, threshold: 1, previous_pass_rate: 0.5 },
      })),
    }))
    const text = givenStepSync('記録を JSON の文字列に書く', () => JSON.stringify(built))
    const record = whenStepSync('記録の JSON を読み込む', () => parseRunRecord(JSON.parse(text), 'runs/a/x.json'))
    thenStepSync('元の記録と同じ値になる', () => {
      expect(record).toEqual(built)
    })
  })

  const valid = { schema: 4, feature: 'f', scenario: '@scenario-f-001', kind: 'assert', result: 'passed', commit: 'c', executed_at: 't', read_files: { known: true, files: [] }, eval: null }
  const evalSummaryOf = { runs: 3, pass_rate: 1, threshold: 1, previous_pass_rate: null }
  it.each([
    { case: 'オブジェクトでない', value: [] },
    { case: 'schema が 5', value: { ...valid, schema: 5 } },
    { case: 'scenario が無い', value: { ...valid, scenario: undefined } },
    { case: 'kind が cuj', value: { ...valid, kind: 'cuj' } },
    { case: 'ファイルの blob が無い', value: { ...valid, read_files: { known: true, files: [{ path: 'a' }] } } },
    { case: 'eval の runs が文字列', value: { ...valid, kind: 'eval', eval: { ...evalSummaryOf, runs: '3' } } },
    { case: 'eval の前回の通過率が文字列', value: { ...valid, kind: 'eval', eval: { ...evalSummaryOf, previous_pass_rate: '0.5' } } },
  ])('記録の形でない JSON（$case）は、ファイルのパスを添えて例外にする', async ({ value }) => {
    await explains('記録のファイルの読み込みのテストです。schema 4 の記録の形でない JSON の場合に、記録のファイルのパスを含むエラーを投げることを確認します。')
    const json = givenStepSync('記録の形でない JSON がある', () => value)
    const message = whenStepSync('記録を読み込む', () => thrownMessage(() => parseRunRecord(json, 'runs/a/broken.json')))
    thenStepSync('記録のファイルのパスを含むエラーを投げる', () => {
      expect(message).toBe('実行の記録の形ではありません: runs/a/broken.json')
    })
  })

  it('schema 3 の記録は、schema 4 への変更の方法を示して例外にする', async () => {
    await explains('識別子を付与する前の形の記録を読み込むテストです。main を取り込んだブランチに schema 3 の記録が残っている場合に、変更する項目と記録のファイルのパスを含むエラーを投げることを確認します。')
    const json = givenStepSync('シナリオの名前を記載した schema 3 の記録がある', () => ({ ...valid, schema: 3, scenario: '在庫を戻す' }))
    const message = whenStepSync('記録を読み込む', () => thrownMessage(() => parseRunRecord(json, 'runs/a/old.json')))
    thenStepSync('変更の方法とパスを含むエラーを投げる', () => {
      expect(message).toBe('実行の記録の schema が 3 です。scenario の値をシナリオの識別子に、記録のファイル名の末尾を識別子の番号に、schema の値を 4 に変更してください: runs/a/old.json')
    })
  })
})
