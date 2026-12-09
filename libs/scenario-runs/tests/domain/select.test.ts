/* eslint-disable unicorn/no-null -- 記録の JSON の eval の null */
import { describe, expect, it } from 'vitest'

import type { RunRecord } from '../../src/domain/record.js'
import { selectScenarios } from '../../src/domain/select.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

const FEATURE = 'plugins/pecot-workflow/cli/tests/cuj/w-help.feature'
const SKILL = 'plugins/pecot-workflow/skills/w-help/SKILL.md'

function cujRecord(files: RunRecord['read_files']): RunRecord {
  return {
    schema: 1,
    kind: 'cuj',
    scenario: FEATURE,
    result: 'passed',
    commit: 'c0ffee',
    executed_at: '2026-12-08T00:00:00.000Z',
    read_files: files,
    eval: null,
  }
}

const KNOWN = cujRecord({ known: true, files: [{ path: FEATURE, blob: 'aaa' }, { path: SKILL, blob: 'bbb' }] })

describe('selectScenarios', () => {
  it('記録の無いシナリオを no-record で選ぶ', async () => {
    await explains('再実行の対象の選択のテストです。記録の無いシナリオの場合に、理由を `no-record` として選ぶことを確認します。')
    const input = givenStepSync('記録の無い CUJ のテストが 1 つある', () => ({ scenarios: [FEATURE], records: new Map<string, RunRecord>(), currentBlobs: new Map<string, string>(), release: false }))
    const selected = whenStepSync('再実行の対象を選ぶ', () => selectScenarios(input))
    thenStepSync('記録が無いことを理由に選ぶ', () => {
      expect(selected).toEqual([{ scenario: FEATURE, reason: 'no-record' }])
    })
  })

  it('読み込まれたファイルを決められなかった記録のシナリオを unknown-files で選ぶ', async () => {
    await explains('再実行の対象の選択のテストです。記録の `read_files.known` が `false` の場合に、ファイルの比較をせずに理由を `unknown-files` として選ぶことを確認します。')
    const input = givenStepSync('読み込まれたファイルを決められなかった記録がある', () => ({
      scenarios: [FEATURE],
      records: new Map([[FEATURE, cujRecord({ known: false, files: [] })]]),
      currentBlobs: new Map<string, string>(),
      release: false,
    }))
    const selected = whenStepSync('再実行の対象を選ぶ', () => selectScenarios(input))
    thenStepSync('読み込まれたファイルが不明なことを理由に選ぶ', () => {
      expect(selected).toEqual([{ scenario: FEATURE, reason: 'unknown-files' }])
    })
  })

  it.each([
    { case: 'blob の SHA が変わった', blobs: new Map([[FEATURE, 'aaa'], [SKILL, 'ccc']]) },
    { case: 'ファイルが無くなった', blobs: new Map([[FEATURE, 'aaa']]) },
  ])('読み込まれたファイルの $case とき changed で選ぶ', async ({ blobs }) => {
    await explains('再実行の対象の選択のテストです。記録の読み込まれたファイルの blob の SHA が作業ツリーと違う場合と、ファイルが無い場合に、理由を `changed` として選ぶことを確認します。')
    const input = givenStepSync('記録のファイルの 1 つが作業ツリーで変わっている', () => ({ scenarios: [FEATURE], records: new Map([[FEATURE, KNOWN]]), currentBlobs: blobs, release: false }))
    const selected = whenStepSync('再実行の対象を選ぶ', () => selectScenarios(input))
    thenStepSync('ファイルが変わったことを理由に選ぶ', () => {
      expect(selected).toEqual([{ scenario: FEATURE, reason: 'changed' }])
    })
  })

  it('記録の後に変えて元に戻したファイルは、変わっていないとして選ばない', async () => {
    await explains('再実行の対象の選択のテストです。記録の後でファイルを変えて元の内容へ戻した場合に、blob の SHA が記録と同じなので選ばないことを確認します。')
    const input = givenStepSync('SKILL.md を変えてから元に戻し、blob の SHA が記録と同じになっている', () => ({
      scenarios: [FEATURE],
      records: new Map([[FEATURE, KNOWN]]),
      currentBlobs: new Map([[FEATURE, 'aaa'], [SKILL, 'bbb']]),
      release: false,
    }))
    const selected = whenStepSync('再実行の対象を選ぶ', () => selectScenarios(input))
    thenStepSync('どのシナリオも選ばない', () => {
      expect(selected).toEqual([])
    })
  })

  it('理由は記録の無さ・ファイルの不明・変更の順で決め、シナリオの順に並べる', async () => {
    await explains('再実行の対象の選択のテストです。複数のシナリオがある場合に、各シナリオの理由を `no-record`・`unknown-files`・`changed` の順で決め、入力のシナリオの順に返すことを確認します。')
    const input = givenStepSync('記録の無いもの・不明なもの・変わったもの・変わっていないものが 1 つずつある', () => ({
      scenarios: ['d.feature', 'c.feature', 'b.feature', 'a.feature'],
      records: new Map<string, RunRecord>([
        ['c.feature', cujRecord({ known: false, files: [] })],
        ['b.feature', cujRecord({ known: true, files: [{ path: SKILL, blob: 'old' }] })],
        ['a.feature', cujRecord({ known: true, files: [{ path: SKILL, blob: 'bbb' }] })],
      ]),
      currentBlobs: new Map([[SKILL, 'bbb']]),
      release: false,
    }))
    const selected = whenStepSync('再実行の対象を選ぶ', () => selectScenarios(input))
    thenStepSync('変わっていないものを除いて、入力の順に理由を付けて返す', () => {
      expect(selected).toEqual([
        { scenario: 'd.feature', reason: 'no-record' },
        { scenario: 'c.feature', reason: 'unknown-files' },
        { scenario: 'b.feature', reason: 'changed' },
      ])
    })
  })

  it('リリースの前の選択では、記録とファイルに関わらず全件を release で選ぶ', async () => {
    await explains('再実行の対象の選択のテストです。リリースの前の eval の選択の場合に、ファイルが変わっていないシナリオも含めて、すべてを理由 `release` で選ぶことを確認します。')
    const input = givenStepSync('変わっていない記録を持つシナリオと記録の無いシナリオがある', () => ({
      scenarios: [FEATURE, 'other'],
      records: new Map([[FEATURE, KNOWN]]),
      currentBlobs: new Map([[FEATURE, 'aaa'], [SKILL, 'bbb']]),
      release: true,
    }))
    const selected = whenStepSync('リリースの前の対象を選ぶ', () => selectScenarios(input))
    thenStepSync('すべてのシナリオを release で選ぶ', () => {
      expect(selected).toEqual([{ scenario: FEATURE, reason: 'release' }, { scenario: 'other', reason: 'release' }])
    })
  })
})
