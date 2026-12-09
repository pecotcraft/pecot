/* eslint-disable unicorn/no-null -- 記録の JSON の eval と前回の通過率の null */
import { describe, expect, it } from 'vitest'

import { buildRecord, parseRecord, withScenario } from '../../src/domain/record.js'
import type { BuildRecordInput, ScenarioRecord } from '../../src/domain/record.js'
import { explains } from '../_helpers/explains.js'
import { thrownMessage } from '../_helpers/thrown.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

const FEATURE = 'plugins/pecot-workflow/cli/tests/features/w-help.feature'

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
    const summary = { runs: 3, pass_rate: 0.8, threshold: 0.66, without_plugin_pass_rate: 0.2, previous_pass_rate: null }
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

describe('withScenario', () => {
  it('同じ名前の記録を置き換え、ほかの Scenario の記録を残して名前の順に並べる', async () => {
    await explains('.feature の記録の更新のテストです。前の記録に同じ名前の Scenario がある場合にその記録を置き換え、ほかの Scenario の記録を残し、名前のコードポイントの順に並べた schema 2 の記録を返すことを確認します。')
    const previous = givenStepSync('2 つの Scenario の記録がある', () => withScenario(withScenario(undefined, FEATURE, 'b', SCENARIO), FEATURE, 'c', SCENARIO))
    const failed = givenStepSync('名前 b の失敗の記録がある', (): ScenarioRecord => ({ ...SCENARIO, result: 'failed' }))
    const record = whenStepSync('b と a の記録を足す', () => withScenario(withScenario(previous, FEATURE, 'b', failed), FEATURE, 'a', SCENARIO))
    thenStepSync('a から c の順に、b を置き換えた記録になる', () => {
      expect(record).toEqual({ schema: 2, feature: FEATURE, scenarios: { a: SCENARIO, b: failed, c: SCENARIO } })
      expect(Object.keys(record.scenarios)).toEqual(['a', 'b', 'c'])
    })
  })
})

describe('parseRecord', () => {
  it('組み立てた記録の JSON を読み戻すと、同じ値になる', async () => {
    await explains('記録のファイルの読み込みのテストです。組み立てた記録を JSON に書いてから読み込んだ場合に、元の記録と同じ値を返すことを確認します。')
    const built = givenStepSync('assert と eval の Scenario の記録がある', () => {
      const evalRecord = buildRecord(input({
        kind: 'eval',
        readFiles: { known: true, files: ['a.md'] },
        blobs: new Map([['a.md', '111']]),
        eval: { runs: 3, pass_rate: 1, threshold: 0.66, without_plugin_pass_rate: 0, previous_pass_rate: 0.5 },
      }))
      return withScenario(withScenario(undefined, FEATURE, 'assert', SCENARIO), FEATURE, 'eval', evalRecord)
    })
    const text = givenStepSync('記録を JSON の文字列に書く', () => JSON.stringify(built))
    const record = whenStepSync('記録の JSON を読み込む', () => parseRecord(JSON.parse(text), 'runs/a.json'))
    thenStepSync('元の記録と同じ値になる', () => {
      expect(record).toEqual(built)
    })
  })

  const scenario = { kind: 'assert', result: 'passed', commit: 'c', executed_at: 't', read_files: { known: true, files: [] }, eval: null }
  it.each([
    { case: 'オブジェクトでない', value: [] },
    { case: 'schema が 1', value: { schema: 1, feature: 'f', scenarios: {} } },
    { case: 'scenarios が無い', value: { schema: 2, feature: 'f' } },
    { case: 'kind が cuj', value: { schema: 2, feature: 'f', scenarios: { s: { ...scenario, kind: 'cuj' } } } },
    { case: 'ファイルの blob が無い', value: { schema: 2, feature: 'f', scenarios: { s: { ...scenario, read_files: { known: true, files: [{ path: 'a' }] } } } } },
    { case: 'eval の runs が文字列', value: { schema: 2, feature: 'f', scenarios: { s: { ...scenario, kind: 'eval', eval: { runs: '3', pass_rate: 1, threshold: 1, without_plugin_pass_rate: 0, previous_pass_rate: null } } } } },
    { case: 'eval の前回の通過率が文字列', value: { schema: 2, feature: 'f', scenarios: { s: { ...scenario, kind: 'eval', eval: { runs: 3, pass_rate: 1, threshold: 1, without_plugin_pass_rate: 0, previous_pass_rate: '0.5' } } } } },
  ])('記録の形でない JSON（$case）は、ファイルのパスを添えて例外にする', async ({ value }) => {
    await explains('記録のファイルの読み込みのテストです。schema 2 の記録の形でない JSON の場合に、記録のファイルのパスを含むエラーを投げることを確認します。')
    const json = givenStepSync('記録の形でない JSON がある', () => value)
    const message = whenStepSync('記録を読み込む', () => thrownMessage(() => parseRecord(json, 'runs/broken.json')))
    thenStepSync('記録のファイルのパスを含むエラーを投げる', () => {
      expect(message).toBe('実行の記録の形ではありません: runs/broken.json')
    })
  })
})
