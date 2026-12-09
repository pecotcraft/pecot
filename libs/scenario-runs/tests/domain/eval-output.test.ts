import { describe, expect, it } from 'vitest'

import { evalOutcome } from '../../src/domain/eval-output.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

const CASE = 'plugins/pecot-workflow/cli/tests/evals/plan'

interface RunOverrides {
  readonly error?: string | null
  readonly graders?: readonly unknown[]
  readonly skippedPaidGraders?: boolean
  readonly tracePath?: string | null
}

function run(overrides: RunOverrides = {}): unknown {
  // eslint-disable-next-line unicorn/no-null -- claude plugin eval の出力の error は JSON の null
  return { error: null, graders: [{ name: 'g', passed: true }], skippedPaidGraders: false, tracePath: '/t/trace.jsonl', ...overrides }
}

interface Arms {
  readonly with: readonly unknown[]
  readonly without?: readonly unknown[]
}

const AGGREGATES = { score: 0.5, scoreWithout: 0.25 }

function output(arms: Arms, aggregates: unknown = AGGREGATES): unknown {
  return {
    startedAt: '2026-12-09T00:00:00.000Z',
    partial: false,
    cases: [{ name: 'other', arms: { with: [] }, aggregates }, { name: 'plan', runsPerCase: 3, arms, aggregates }],
  }
}

describe('evalOutcome', () => {
  it('ケースの名前の結果から、実行の数・2 つの通過率・trace・開始の日時を返す', async () => {
    await explains('eval の出力の読み取りのテストです。ケースのディレクトリと同じ名前のケースの場合に、実行の数を `arms.with` の数で返し、`tracePath` の無い実行を `undefined` にすることを確認します。')
    const given = givenStepSync('2 回の実行のうち 1 回に trace の無いケースの出力がある', () => output({
      // eslint-disable-next-line unicorn/no-null -- trace の無い実行の tracePath は JSON の null
      with: [run(), run({ tracePath: null })],
      without: [run(), run()],
    }))
    const outcome = whenStepSync('ケースの結果を読む', () => evalOutcome(given, CASE))
    thenStepSync('arms.with の数と score・scoreWithout・trace・startedAt を返す', () => {
      expect(outcome).toEqual({
        runs: 2,
        passRate: 0.5,
        withoutPluginPassRate: 0.25,
        tracePaths: ['/t/trace.jsonl', undefined],
        startedAt: '2026-12-09T00:00:00.000Z',
      })
    })
  })

  it.each([
    { case: '出力が object でない', given: [], message: '出力の形ではありません' },
    { case: '有料の grader を飛ばした実行がある', given: output({ with: [run()], without: [run({ skippedPaidGraders: true })] }), message: 'skippedPaidGraders' },
    { case: 'error を持ち grader の結果の無い実行がある', given: output({ with: [run({ error: 'API error', graders: [] })] }), message: 'error で終わり採点されなかった実行があるので記録しません: API error' },
    { case: 'scoreWithout が無い', given: output({ with: [run()] }, { score: 1 }), message: 'scoreWithout' },
    { case: 'score が無い', given: output({ with: [run()] }, { scoreWithout: 1 }), message: '（score）' },
    { case: 'startedAt が無い', given: { cases: [{ name: 'plan', arms: { with: [run()] }, aggregates: { score: 1, scoreWithout: 1 } }] }, message: 'startedAt' },
  ])('記録できない出力（$case）は、理由を添えて例外にする', async ({ given, message }) => {
    await explains('eval の出力の読み取りのテストです。採点の結果として扱えない出力の場合に、記録しない理由を示すエラーを投げることを確認します。')
    const value = givenStepSync('記録できない出力がある', () => given)
    const thrown = whenStepSync('ケースの結果を読む', () => thrownMessage(() => evalOutcome(value, CASE)))
    thenStepSync('理由を示すエラーを投げる', () => {
      expect(thrown).toContain(message)
    })
  })

  it('error を持っていても grader の結果がある実行は、採点された実行として読む', async () => {
    await explains('eval の出力の読み取りのテストです。`error` を持つが grader の結果がある実行の場合に、採点された実行として扱い、例外にしないことを確認します。')
    const given = givenStepSync('error と grader の結果を持つ実行の出力がある', () => output({ with: [run({ error: 'turn limit' })], without: [run()] }))
    const outcome = whenStepSync('ケースの結果を読む', () => evalOutcome(given, CASE))
    thenStepSync('通過率を返す', () => {
      expect(outcome.passRate).toBe(0.5)
    })
  })
})
