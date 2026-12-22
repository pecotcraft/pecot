/* eslint-disable unicorn/no-null -- 記録の JSON の null */
import { describe, expect, it } from 'vitest'

import { allureResult, isLevelSelected } from '../../src/domain/allure.js'
import type { ScenarioDefinition } from '../../src/domain/allure.js'
import type { EvalSummary, ScenarioRecord } from '../../src/domain/record.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

const FEATURE = 'plugins/pecot-workflow/cli/tests/features/w-help.feature'
const EXECUTED_AT = '2026-12-08T09:00:00.000Z'
const NOW = 1_800_000_000_000

const SCENARIO: ScenarioDefinition = {
  feature: FEATURE,
  name: '使い方を尋ねると w-help で答える',
  line: 4,
  kind: 'assert',
  featureName: 'w-help',
  tags: ['@system'],
  steps: [
    { keyword: 'Given', text: '利用者がいる' },
    { keyword: 'When', text: '依頼を送る' },
    { keyword: 'Then', text: '答える' },
  ],
}

const EVAL: EvalSummary = { runs: 3, pass_rate: 0.67, threshold: 1, previous_pass_rate: null }

function record(result: ScenarioRecord['result'], evalSummary: EvalSummary | null = null): ScenarioRecord {
  return { kind: evalSummary === null ? 'assert' : 'eval', result, commit: 'c0ffee', executed_at: EXECUTED_AT, read_files: { known: true, files: [] }, eval: evalSummary }
}

describe('allureResult', () => {
  it('記録の無い Scenario を、今の時刻の skipped の結果にする', async () => {
    await explains('記録を Allure の結果にする処理のテストです。記録の無い Scenario の場合に、今の時刻で `skipped` とし、記録が無いことを理由に書くことを確認します。')
    const scenario = givenStepSync('記録の無い @system の Scenario がある', () => SCENARIO)
    const result = whenStepSync('Allure の結果にする', () => allureResult({ project: 'pecot-workflow', scenario, record: undefined, uuid: 'u1', now: NOW }))
    thenStepSync('skipped で、引数を持たない', () => {
      expect(result).toMatchObject({ uuid: 'u1', status: 'skipped', statusDetails: { message: '実行の記録がありません' }, start: NOW, stop: NOW, parameters: [] })
      expect(result.fullName).toBe(`pecot-workflow:${FEATURE}#${SCENARIO.name}`)
      expect(result.steps.map(step => [step.name, step.status])).toEqual([['Given: 利用者がいる', 'skipped'], ['When: 依頼を送る', 'skipped'], ['Then: 答える', 'skipped']])
    })
  })

  it('passed の assert の記録を、記録の日時と commit を持つ結果にする', async () => {
    await explains('記録を Allure の結果にする処理のテストです。passed の assert の記録の場合に、記録の日時と、履歴から外す `commit` の引数と、epic などのラベルを持つことを確認します。')
    const given = givenStepSync('passed の記録がある', () => record('passed'))
    const result = whenStepSync('Allure の結果にする', () => allureResult({ project: 'pecot-workflow', scenario: SCENARIO, record: given, uuid: 'u2', now: NOW }))
    thenStepSync('passed で、ラベルと引数を持つ', () => {
      expect(result).toMatchObject({ status: 'passed', statusDetails: {}, start: Date.parse(EXECUTED_AT), stop: Date.parse(EXECUTED_AT) })
      expect(result.parameters).toEqual([{ name: 'commit', value: 'c0ffee', excluded: true }])
      expect(result.labels).toEqual([
        { name: 'epic', value: 'pecot-workflow' },
        { name: 'feature', value: 'w-help' },
        { name: 'project', value: 'pecot-workflow' },
        { name: 'lane', value: 'test-features-records' },
        { name: 'layer', value: 'system' },
        { name: 'severity', value: 'normal' },
        { name: 'tag', value: '@system' },
      ])
      expect(result.steps.every(step => step.status === 'passed')).toBe(true)
    })
  })

  it('failed の assert の記録は、step を unknown にして commit を理由に書く', async () => {
    await explains('記録を Allure の結果にする処理のテストです。failed の assert の記録の場合に、落ちた step が分からないので step を `unknown` にし、理由に commit を書くことを確認します。')
    const given = givenStepSync('failed の記録がある', () => record('failed'))
    const result = whenStepSync('Allure の結果にする', () => allureResult({ project: 'pecot-workflow', scenario: SCENARIO, record: given, uuid: 'u3', now: NOW }))
    thenStepSync('failed で、step は unknown になる', () => {
      expect(result.status).toBe('failed')
      expect(result.statusDetails).toEqual({ message: '実行の記録の結果が failed です（commit c0ffee）' })
      expect(result.steps.map(step => step.status)).toEqual(['unknown', 'unknown', 'unknown'])
    })
  })

  it('failed の eval の記録は、通過率と閾値を引数と理由に書く', async () => {
    await explains('記録を Allure の結果にする処理のテストです。failed の eval の記録の場合に、通過率・閾値・前回の通過率を履歴から外す引数に持ち、通過率が閾値を下回ったことを理由に書くことを確認します。')
    const given = givenStepSync('通過率が閾値を下回った eval の記録と、テストレベルのタグの無い Scenario がある', () => {
      const scenario: ScenarioDefinition = { ...SCENARIO, kind: 'eval', tags: ['@eval'] }
      return { scenario, record: record('failed', EVAL) }
    })
    const result = whenStepSync('Allure の結果にする', () => allureResult({ project: 'pecot-workflow', ...given, uuid: 'u4', now: NOW }))
    thenStepSync('通過率と閾値を持つ failed の結果になる', () => {
      expect(result.statusDetails).toEqual({ message: '通過率 0.67 が閾値 1 を下回りました（commit c0ffee）' })
      expect(result.parameters).toEqual([
        { name: 'commit', value: 'c0ffee', excluded: true },
        { name: '通過率', value: '0.67', excluded: true },
        { name: '前回の通過率', value: 'なし', excluded: true },
        { name: '実行の回数', value: '3', excluded: true },
        { name: '閾値', value: '1', excluded: true },
      ])
      expect(result.labels.some(label => label.name === 'layer')).toBe(false)
    })
  })
})

describe('isLevelSelected', () => {
  it.for([
    { name: '値が無い', tags: ['@system', '@eval'], value: undefined, expected: true },
    { name: '値が空文字', tags: ['@system', '@eval'], value: '', expected: true },
    { name: '値が Scenario のテストレベルを含む', tags: ['@eval', '@system'], value: 'component,system', expected: true },
    { name: '値が Scenario のテストレベルを含まない', tags: ['@system', '@eval'], value: 'system-integration', expected: false },
    { name: 'Scenario がテストレベルのタグを持たない', tags: ['@eval'], value: 'system', expected: false },
  ])('$name と、Scenario を選ぶかは $expected になる', async ({ tags, value, expected }) => {
    await explains('`PECOT_TEST_LEVEL` の値で Scenario を選ぶ処理のテストです。値が無いか空の場合はすべての Scenario を選び、値がある場合は、Scenario のテストレベルのタグが値に含まれるときだけ選ぶことを確認します。')
    const given = givenStepSync('Scenario のタグと PECOT_TEST_LEVEL の値がある', () => ({ tags, value }))
    const isSelected = whenStepSync('Scenario を選ぶかを求める', () => isLevelSelected(given.tags, given.value))
    thenStepSync('期待どおりに選ぶ', () => {
      expect(isSelected).toBe(expected)
    })
  })
})
