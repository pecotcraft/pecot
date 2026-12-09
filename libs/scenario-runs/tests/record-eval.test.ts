/* eslint-disable unicorn/no-null -- 記録の JSON の null */
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { main } from '../src/cli.js'
import { EVALS, evalRepository, fixtureJson, headBlob, outputWithTraces, PLUGIN, readJson, setScore, W_PR, W_READY, W_READY_RECORD, writeOutput, writeTrace } from './_helpers/eval-run.js'
import { explains } from './_helpers/explains.js'
import type { TemporaryRepository } from './_helpers/repository.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

// fixtures/eval/two-arms.json の値。claude plugin eval 2.1.340 の --runs 1 の実際の出力
const SCORE = 1
const SCORE_WITHOUT = 1
const STARTED_AT = '2026-12-09T02:37:04.333Z'

interface Run {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

function runCli(cwd: string, arguments_: readonly string[]): Run {
  const stdout: string[] = []
  const stderr: string[] = []
  const code = main(arguments_, {
    cwd,
    stdout: (text) => {
      stdout.push(text)
    },
    stderr: (text) => {
      stderr.push(text)
    },
  })
  return { code, stdout: stdout.join(''), stderr: stderr.join('') }
}

function recordEval(repository: TemporaryRepository, output: string, scenario = W_READY): Run {
  return runCli(repository.root, ['record', 'eval', '--case', scenario, '--json', output, '--threshold', '0.67'])
}

// 通過率 0.33 の前の記録。読み込まれたファイルは不明として書く
function previousRecord(repository: TemporaryRepository): string {
  const record = {
    schema: 1,
    kind: 'eval',
    scenario: W_READY,
    result: 'failed',
    commit: repository.git('rev-parse', 'HEAD').trim(),
    executed_at: '2026-12-01T00:00:00.000Z',
    read_files: { known: false, files: [] },
    eval: { runs: 3, pass_rate: 0.33, threshold: 0.67, without_plugin_pass_rate: 0, previous_pass_rate: null },
  }
  const text = `${JSON.stringify(record, undefined, 2)}\n`
  repository.write(W_READY_RECORD, text)
  return text
}

function recordText(repository: TemporaryRepository): string {
  return readFileSync(path.join(repository.root, W_READY_RECORD), 'utf8')
}

function outputOf(repository: TemporaryRepository, edit?: (output: unknown) => void): string {
  const output = outputWithTraces('two-arms.json', [writeTrace(repository)])
  edit?.(output)
  return writeOutput(repository, output)
}

describe('scenario-runs record eval', () => {
  it('記録の無いケースの結果を、出力の通過率と閾値で記録する', async () => {
    await explains('`scenario-runs record eval` のテストです。記録の無いケースの場合に、出力の `score`・`scoreWithout` と指定した閾値を記録に書き、前の通過率を `null` にすることを確認します。')
    const repository = givenStepSync('claude plugin eval --json の実際の出力の fixture があり、ケースの記録は無い', () => evalRepository())
    const output = givenStepSync('出力の fixture を置く', () => outputOf(repository))
    const run = whenStepSync('record eval --case <ケース> --json <fixture> --threshold 0.67 を実行する', () => recordEval(repository, output))
    thenStepSync('通過率が出力の値で、閾値が 0.67 で、前の通過率が null の passed の記録が書かれる', () => {
      expect(run).toMatchObject({ code: 0, stderr: '' })
      expect(readJson(repository, W_READY_RECORD)).toMatchObject({
        schema: 1,
        kind: 'eval',
        scenario: W_READY,
        result: 'passed',
        commit: repository.git('rev-parse', 'HEAD').trim(),
        executed_at: STARTED_AT,
        eval: { runs: 1, pass_rate: SCORE, threshold: 0.67, without_plugin_pass_rate: SCORE_WITHOUT, previous_pass_rate: null },
      })
      expect(JSON.parse(run.stdout)).toEqual(readJson(repository, W_READY_RECORD))
    })
  })

  it('前の記録があると、前の通過率を previous_pass_rate に残す', async () => {
    await explains('`scenario-runs record eval` のテストです。同じケースの前の記録がある場合に、前の記録の `pass_rate` を新しい記録の `previous_pass_rate` に書くことを確認します。')
    const repository = givenStepSync('eval のケースのあるリポがある', () => evalRepository())
    givenStepSync('通過率 0.33 の前の記録がある', () => previousRecord(repository))
    const run = whenStepSync('同じケースの結果を記録する', () => recordEval(repository, outputOf(repository)))
    thenStepSync('previous_pass_rate が 0.33 になる', () => {
      expect(run.code).toBe(0)
      expect(getEval(readJson(repository, W_READY_RECORD))).toMatchObject({ pass_rate: SCORE, previous_pass_rate: 0.33 })
    })
  })

  it('通過率が閾値を下回ると、failed で記録する', async () => {
    await explains('`scenario-runs record eval` のテストです。出力の `score` が閾値より小さい場合に、記録の `result` を `failed` にすることを確認します。')
    const repository = givenStepSync('eval のケースのあるリポがある', () => evalRepository())
    const output = givenStepSync('score が 0.33 の出力の fixture がある', () => outputOf(repository, (value) => {
      setScore(value, 0.33)
    }))
    const run = whenStepSync('閾値 0.67 で記録する', () => recordEval(repository, output))
    thenStepSync('result が failed になる', () => {
      expect(run.code).toBe(0)
      expect(readJson(repository, W_READY_RECORD)).toMatchObject({ result: 'failed', eval: { pass_rate: 0.33, threshold: 0.67 } })
    })
  })

  it.each([
    { name: '打ち切られた出力', fixture: 'partial.json', scenario: W_READY, message: 'partial' },
    { name: '指定したケースの無い出力', fixture: 'two-arms.json', scenario: W_PR, message: 'w-pr-writes-title-and-body' },
    { name: 'API エラーで終わった実行を含む出力', fixture: 'run-error.json', scenario: W_READY, message: 'error' },
  ])('$name は記録せず、終了コード 1 と 1 行の理由を返す', async ({ fixture, scenario, message }) => {
    await explains('`scenario-runs record eval` のテストです。打ち切られた出力・ケースの無い出力・API エラーの実行を含む出力の場合に、記録のファイルを変えずに終了コード 1 と理由の 1 行を返すことを確認します。')
    const repository = givenStepSync('eval のケースと前の記録のあるリポがある', () => evalRepository())
    const before = givenStepSync('前の記録を控える', () => previousRecord(repository))
    const output = givenStepSync('記録できない出力の fixture がある', () => writeOutput(repository, fixtureJson(fixture)))
    const run = whenStepSync('record eval を実行する', () => recordEval(repository, output, scenario))
    thenStepSync('終了コード 1 と 1 行の理由を返し、記録のファイルを変えない', () => {
      expect(run.code).toBe(1)
      expect(run.stdout).toBe('')
      expect(run.stderr).toMatch(/^scenario-runs: [^\n]+\n$/)
      expect(run.stderr).toContain(message)
      expect(recordText(repository)).toBe(before)
    })
  })

  it('Skill で呼んだスキルの trace があると、ケースとスキルのファイルを blob の SHA と記録する', async () => {
    await explains('`scenario-runs record eval` のテストです。`Skill` で `w-ready` を呼んだ trace を指す出力の場合に、ケースのディレクトリ・`evals/` の共通のファイル・スキルのファイルを、読み込まれたファイルとして記録することを確認します。')
    const repository = givenStepSync('eval のケースのあるリポがある', () => evalRepository())
    const output = givenStepSync('Skill で w-ready を呼び出した trace を指す出力の fixture がある', () => outputOf(repository))
    const run = whenStepSync('record eval を実行する', () => recordEval(repository, output))
    thenStepSync('read_files.known が true で、ケースのディレクトリの下と skills/w-ready/ の下のファイルが入る', () => {
      const files = [
        'libs/scenario-runs/bin/test-eval.mjs',
        'libs/scenario-runs/src/infra/copy-plugin.ts',
        'libs/scenario-runs/src/test-eval.ts',
        `${PLUGIN}/.claude-plugin/plugin.json`,
        `${PLUGIN}/cli/src/main.ts`,
        `${PLUGIN}/cli/templates/issue/task.md`,
        `${EVALS}/mocks/github/issue_read.md`,
        `${EVALS}/scaffold/common.sh`,
        `${EVALS}/thresholds.json`,
        `${W_READY}/graders/plans-second-gap.md`,
        `${W_READY}/prompt.md`,
        `${PLUGIN}/skills/w-help/SKILL.md`,
        `${PLUGIN}/skills/w-ready/SKILL.md`,
        `${PLUGIN}/skills/w-ready/references/gap.md`,
      ]
      expect(run.code).toBe(0)
      expect(readJson(repository, W_READY_RECORD)).toMatchObject({
        read_files: { known: true, files: files.map(file => ({ path: file, blob: headBlob(repository, file) })) },
      })
    })
  })

  it('trace を読めないと、読み込まれたファイルを不明として記録する', async () => {
    await explains('`scenario-runs record eval` のテストです。出力の `tracePath` の trace が存在しない場合に、`read_files.known` を `false` にし、`files` を空にして記録することを確認します。')
    const repository = givenStepSync('eval のケースのあるリポがある', () => evalRepository())
    const output = givenStepSync('tracePath の trace が無い出力の fixture がある', () => writeOutput(repository, outputWithTraces('two-arms.json', [path.join(repository.root, '.pecot/missing.jsonl')])))
    const run = whenStepSync('record eval を実行する', () => recordEval(repository, output))
    thenStepSync('read_files.known が false で、files が空になる', () => {
      expect(run.code).toBe(0)
      expect(readJson(repository, W_READY_RECORD)).toMatchObject({ read_files: { known: false, files: [] } })
    })
  })
})

function getEval(record: unknown): unknown {
  return typeof record === 'object' && record !== null && 'eval' in record ? record.eval : undefined
}
