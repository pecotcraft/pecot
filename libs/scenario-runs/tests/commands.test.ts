/* eslint-disable unicorn/no-null -- 記録の JSON の null */
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { recordAssert, recordEval } from '../src/commands.js'
import { evalOutcome } from '../src/domain/eval-output.js'
import type { EvalOutcome } from '../src/domain/eval-output.js'
import { evalRepository, FEATURES, FIXTURE_CASE, headBlob, outputWithTraces, PLUGIN, readJson, setScore, W_READY, W_READY_RECORD, W_READY_SCENARIO, writeTrace } from './_helpers/eval-run.js'
import { explains } from './_helpers/explains.js'
import type { TemporaryRepository } from './_helpers/repository.js'
import { thrownMessage } from './_helpers/thrown.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

// fixtures/eval/two-arms.json の値。claude plugin eval 2.1.340 の --runs 1 の実際の出力
const STARTED_AT = '2026-12-09T02:37:04.333Z'
const EXECUTED_AT = '2026-12-09T09:00:00.000Z'
const W_PR = `${FEATURES}/w-pr.feature`

function outcomeOf(traces: readonly string[], edit?: (output: unknown) => void): EvalOutcome {
  const output = outputWithTraces('two-arms.json', traces)
  edit?.(output)
  return evalOutcome(output, FIXTURE_CASE)
}

function evalRecord(repository: TemporaryRepository, outcome: EvalOutcome): ReturnType<typeof recordEval> {
  return recordEval({ repositoryRoot: repository.root, feature: W_READY, name: W_READY_SCENARIO, outcome, executedAt: EXECUTED_AT })
}

// 通過率 0.33 の前の記録。読み込まれたファイルは不明として書く
function previousRecord(repository: TemporaryRepository): void {
  const record = {
    schema: 2,
    feature: W_READY,
    scenarios: {
      [W_READY_SCENARIO]: {
        kind: 'eval',
        result: 'failed',
        commit: repository.git('rev-parse', 'HEAD').trim(),
        executed_at: '2026-12-01T00:00:00.000Z',
        read_files: { known: false, files: [] },
        eval: { runs: 3, pass_rate: 0.33, threshold: 0.66, without_plugin_pass_rate: 0, previous_pass_rate: null },
      },
    },
  }
  repository.write(W_READY_RECORD, `${JSON.stringify(record, undefined, 2)}\n`)
}

describe('recordEval', () => {
  it('記録の無い Scenario の結果を、通過率と閾値で .feature の記録に書く', async () => {
    await explains('@eval の Scenario の記録のテストです。記録の無い Scenario の場合に、前の通過率を `null` にすることを確認します。出力の `score`・`scoreWithout` と閾値 0.66 を、.feature の `runs/` の記録の Scenario の名前の下に書くことも確認します。')
    const repository = givenStepSync('claude plugin eval --json の実際の出力の fixture があり、Scenario の記録は無い', () => evalRepository())
    const outcome = givenStepSync('出力からケースの結果を読む', () => outcomeOf([writeTrace(repository)]))
    const record = whenStepSync('記録する', () => evalRecord(repository, outcome))
    thenStepSync('passed の記録を書き、前の通過率を null にする', () => {
      expect(outcome.startedAt).toBe(STARTED_AT)
      expect(record).toMatchObject({
        kind: 'eval',
        result: 'passed',
        commit: repository.git('rev-parse', 'HEAD').trim(),
        executed_at: EXECUTED_AT,
        eval: { runs: 1, pass_rate: 1, threshold: 0.66, without_plugin_pass_rate: 1, previous_pass_rate: null },
      })
      expect(readJson(repository, W_READY_RECORD)).toEqual({ schema: 2, feature: W_READY, scenarios: { [W_READY_SCENARIO]: record } })
    })
  })

  it('前の記録があると、前の通過率を previous_pass_rate に残す', async () => {
    await explains('@eval の Scenario の記録のテストです。同じ Scenario の前の記録がある場合に、前の記録の `pass_rate` を新しい記録の `previous_pass_rate` に書くことを確認します。')
    const repository = givenStepSync('@eval の Scenario のあるリポがある', () => evalRepository())
    givenStepSync('通過率 0.33 の前の記録がある', () => {
      previousRecord(repository)
    })
    const record = whenStepSync('同じ Scenario の結果を記録する', () => evalRecord(repository, outcomeOf([writeTrace(repository)])))
    thenStepSync('previous_pass_rate が 0.33 になる', () => {
      expect(record?.eval).toMatchObject({ pass_rate: 1, previous_pass_rate: 0.33 })
    })
  })

  it('通過率が閾値を下回ると、failed で記録する', async () => {
    await explains('@eval の Scenario の記録のテストです。出力の `score` が閾値 0.66 より小さい場合に、記録の `result` を `failed` にすることを確認します。')
    const repository = givenStepSync('@eval の Scenario のあるリポがある', () => evalRepository())
    const outcome = givenStepSync('score が 0.33 の出力がある', () => outcomeOf([writeTrace(repository)], (output) => {
      setScore(output, 0.33)
    }))
    const record = whenStepSync('記録する', () => evalRecord(repository, outcome))
    thenStepSync('result が failed になる', () => {
      expect(record).toMatchObject({ result: 'failed', eval: { pass_rate: 0.33, threshold: 0.66 } })
    })
  })

  it('Skill で呼んだスキルの trace があると、.feature・step 定義・support・スキルのファイルを blob の SHA と記録する', async () => {
    await explains('@eval の Scenario の記録のテストです。`Skill` で `w-ready` を呼んだ trace の場合に、.feature・step 定義・support・eval の実行の処理・スキルのファイルを記録することを確認します。これらは読み込まれたファイルとして扱います。ほかの .feature は記録しません。')
    const repository = givenStepSync('@eval の Scenario のあるリポがある', () => evalRepository())
    const outcome = givenStepSync('Skill で w-ready を呼び出した trace を指す出力がある', () => outcomeOf([writeTrace(repository)]))
    const record = whenStepSync('記録する', () => evalRecord(repository, outcome))
    thenStepSync('read_files.known が true で、Scenario とスキルのファイルが入る', () => {
      const files = [
        'libs/scenario-runs/src/cucumber/eval/run.ts',
        'libs/scenario-runs/src/domain/eval-case.ts',
        'libs/scenario-runs/src/domain/eval-output.ts',
        'libs/scenario-runs/src/infra/copy-plugin.ts',
        'libs/scenario-runs/src/infra/plugin-eval.ts',
        `${PLUGIN}/.claude-plugin/plugin.json`,
        `${PLUGIN}/cli/src/main.ts`,
        `${PLUGIN}/cli/templates/issue/task.md`,
        `${FEATURES}/cucumber.mjs`,
        `${FEATURES}/steps/eval/example-app.ts`,
        `${FEATURES}/support/mocks/github/issue_read.md`,
        `${FEATURES}/support/scaffold/common.sh`,
        W_READY,
        `${PLUGIN}/skills/w-help/SKILL.md`,
        `${PLUGIN}/skills/w-ready/SKILL.md`,
        `${PLUGIN}/skills/w-ready/references/gap.md`,
      ]
      expect(record?.read_files).toEqual({ known: true, files: files.map(file => ({ path: file, blob: headBlob(repository, file) })) })
    })
  })

  it.each([
    { name: 'trace の無い実行', traces: [undefined] },
    { name: '読めない trace', traces: ['.pecot/missing.jsonl'] },
  ])('$name は、読み込まれたファイルを不明として記録する', async ({ traces }) => {
    await explains('@eval の Scenario の記録のテストです。出力の `tracePath` が無い、または trace が存在しない場合に、`read_files.known` を `false` にし、`files` を空にして記録することを確認します。')
    const repository = givenStepSync('@eval の Scenario のあるリポがある', () => evalRepository())
    const outcome = givenStepSync('trace を読めない出力がある', (): EvalOutcome => ({
      ...outcomeOf([]),
      tracePaths: traces.map(trace => trace === undefined ? undefined : path.join(repository.root, trace)),
    }))
    const record = whenStepSync('記録する', () => evalRecord(repository, outcome))
    thenStepSync('read_files.known が false で、files が空になる', () => {
      expect(record?.read_files).toEqual({ known: false, files: [] })
    })
  })
})

describe('recordAssert', () => {
  it('コマンドを打たない Scenario は、.feature と step 定義と support を記録し、ほかの Scenario の記録を残す', async () => {
    await explains('assert の Scenario の記録のテストです。コマンドの無い Scenario を記録した場合に、.feature・共通の step 定義・`features/` の step 定義・support を読み込まれたファイルとして書くことを確認します。同じ .feature のほかの Scenario の記録は残します。')
    const repository = givenStepSync('@eval の Scenario の記録のあるリポがある', () => {
      const created = evalRepository()
      previousRecord(created)
      return created
    })
    const record = whenStepSync('同じ .feature の assert の Scenario を記録する', () => recordAssert({ repositoryRoot: repository.root, feature: W_READY, name: '前提を確かめる', result: 'passed', commands: [], executedAt: EXECUTED_AT }))
    thenStepSync('assert の記録を足し、@eval の記録を残す', () => {
      const files = [
        'libs/scenario-runs/src/cucumber/eval/run.ts',
        'libs/scenario-runs/src/infra/copy-plugin.ts',
        `${FEATURES}/cucumber.mjs`,
        `${FEATURES}/steps/eval/example-app.ts`,
        `${FEATURES}/support/mocks/github/issue_read.md`,
        `${FEATURES}/support/scaffold/common.sh`,
        W_READY,
      ]
      expect(record).toEqual({
        kind: 'assert',
        result: 'passed',
        commit: repository.git('rev-parse', 'HEAD').trim(),
        executed_at: EXECUTED_AT,
        read_files: { known: true, files: files.map(file => ({ path: file, blob: headBlob(repository, file) })) },
        eval: null,
      })
      expect(readJson(repository, W_READY_RECORD)).toMatchObject({ scenarios: { 前提を確かめる: record, [W_READY_SCENARIO]: { kind: 'eval', result: 'failed' } } })
    })
  })

  it('features の外の .feature は記録しない', async () => {
    await explains('assert の Scenario の記録のテストです。project の `features/` の外の .feature の場合に、記録のファイルを書かず、undefined を返すことを確認します。')
    const repository = givenStepSync('@eval の Scenario のあるリポがある', () => evalRepository())
    const record = whenStepSync('features の外の .feature を記録する', () => recordAssert({ repositoryRoot: repository.root, feature: 'docs/a.feature', name: 'a', result: 'passed', commands: [], executedAt: EXECUTED_AT }))
    thenStepSync('undefined を返し、何も書かない', () => {
      expect(record).toBeUndefined()
      expect(existsSync(path.join(repository.root, 'docs/runs/a.json'))).toBe(false)
    })
  })

  it('読み込まれたファイルが HEAD と作業ツリーで違うと、記録せず例外にする', async () => {
    await explains('assert の Scenario の記録のテストです。step 定義を commit しないで変えた場合に、記録のファイルを書かず、違うファイルを含むエラーを投げることを確認します。')
    const repository = givenStepSync('step 定義を commit せずに変えている', () => {
      const created = evalRepository()
      created.write(`${FEATURES}/steps/eval/example-app.ts`, 'export const changed = 1\n')
      return created
    })
    const message = whenStepSync('記録する', () => thrownMessage(() => recordAssert({ repositoryRoot: repository.root, feature: W_PR, name: 'PR を作る', result: 'passed', commands: [], executedAt: EXECUTED_AT })))
    thenStepSync('違うファイルを含むエラーを投げ、記録を書かない', () => {
      expect(message).toBe(`作業ツリーで HEAD と違うファイルがあるので記録しません。commit してから実行し直してください: ${FEATURES}/steps/eval/example-app.ts`)
      expect(existsSync(path.join(repository.root, `${FEATURES}/runs/w-pr.json`))).toBe(false)
    })
  })

  it('記録を commit せずに、続けて記録できる', async () => {
    await explains('assert の Scenario の記録のテストです。1 回目の記録のファイルを commit せずに 2 回目を記録する場合に、記録のファイルを HEAD との比較から除き、2 回目の結果で上書きすることを確認します。')
    const repository = givenStepSync('@eval の Scenario のあるリポがある', () => evalRepository())
    const input = { repositoryRoot: repository.root, feature: W_PR, name: 'PR を作る', commands: [], executedAt: EXECUTED_AT }
    givenStepSync('1 回目の記録を commit せずに残している', () => recordAssert({ ...input, result: 'failed' }))
    whenStepSync('2 回目の記録を書く', () => recordAssert({ ...input, result: 'passed' }))
    thenStepSync('2 回目の結果で上書きする', () => {
      expect(readFileSync(path.join(repository.root, `${FEATURES}/runs/w-pr.json`), 'utf8')).toContain('"result": "passed"')
    })
  })
})
