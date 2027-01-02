/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { failedStepLogs, jobLog, jobsOfRun, stepLog, withoutRunnerCommands } from '../../src/infra/run-logs.js'
import type { GhCall } from '../../src/infra/run-logs.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

testFeature('SCENARIO_RUNS-COMMAND-SCENARIO_RUN')

const REPOSITORY = 'octo/demo'
const LOG_ENDPOINT = `repos/${REPOSITORY}/actions/jobs/2/logs`
const COLORED_LOG = '2026-12-28T16:17:30.0000000Z \u{1B}[36;1mecho a\u{1B}[0m'
const STEP = { name: 'Sync', conclusion: 'failure', startedAt: '2026-12-28T16:17:30Z', completedAt: '2026-12-28T16:17:39Z' }
const JOBS = JSON.stringify({ jobs: [
  { id: 1, name: 'finish', conclusion: 'skipped', steps: [] },
  {
    id: 2,
    name: 'sync',
    conclusion: 'failure',
    steps: [
      { name: 'Checkout', conclusion: 'success', started_at: '2026-12-28T16:17:20Z', completed_at: '2026-12-28T16:17:22Z' },
      { name: 'Sync', conclusion: 'failure', started_at: STEP.startedAt, completed_at: STEP.completedAt },
    ],
  },
] })

function fakeGh(jobs: () => string, log: () => string): GhCall {
  return arguments_ => (arguments_.at(-1)?.endsWith('/logs') === true ? log() : jobs())
}

function recordingGh(): { readonly calls: readonly (readonly string[])[], readonly gh: GhCall } {
  const calls: (readonly string[])[] = []
  return {
    calls,
    gh: (arguments_) => {
      calls.push(arguments_)
      return JOBS
    },
  }
}

function refusingGh(): { readonly calls: readonly (readonly string[])[], readonly gh: GhCall } {
  const calls: (readonly string[])[] = []
  return {
    calls,
    gh: (arguments_) => {
      calls.push(arguments_)
      if (arguments_.includes('--allow-escape-sequences')) return COLORED_LOG
      throw new Error('the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway')
    },
  }
}

function notFound(): never {
  throw new Error('gh: Not Found (HTTP 404)')
}

function withoutJobs(): string {
  return 'null'
}

function withByteOrderMark(): string {
  return '\u{FEFF}2026-12-28T16:17:30.0000000Z a'
}

describe('jobsOfRun', () => {
  it('job の一覧から、job と step の名前・結論・時刻を返す', async () => {
    await explains('GitHub Actions の実行の job を読む関数のテストです。REST の応答の項目を、job と step の値に変換することを確認します。')
    const { calls, gh } = givenStepSync('job が 2 つの応答がある', () => recordingGh())
    const jobs = whenStepSync('jobsOfRun を呼び出す', () => jobsOfRun(gh, REPOSITORY, 9))
    thenStepSync('REST の jobs を読み、2 つの job を返す', () => {
      expect(calls).toEqual([['api', 'repos/octo/demo/actions/runs/9/jobs?per_page=100']])
      expect(jobs.map(job => [job.id, job.name, job.conclusion])).toEqual([[1, 'finish', 'skipped'], [2, 'sync', 'failure']])
      expect(jobs[1]?.steps[1]).toEqual(STEP)
    })
  })

  it('jobs の無い応答は、空の配列を返す', async () => {
    await explains('GitHub Actions の実行の job を読む関数のテストです。応答に jobs が無い場合に、空の配列を返すことを確認します。')
    const gh = givenStepSync('jobs の無い応答がある', () => fakeGh(withoutJobs, withoutJobs))
    const jobs = whenStepSync('jobsOfRun を呼び出す', () => jobsOfRun(gh, REPOSITORY, 9))
    thenStepSync('空の配列を返す', () => {
      expect(jobs).toEqual([])
    })
  })
})

describe('jobLog', () => {
  it('ログの先頭の BOM を除いて返す', async () => {
    await explains('job のログを取得する関数のテストです。GitHub がログの先頭に付ける BOM を、返す文字列に含めないことを確認します。')
    const gh = givenStepSync('先頭に BOM のあるログがある', () => fakeGh(() => JOBS, withByteOrderMark))
    const log = whenStepSync('jobLog を呼び出す', () => jobLog(gh, REPOSITORY, 2))
    thenStepSync('時刻から始まるログを返す', () => {
      expect(log).toBe('2026-12-28T16:17:30.0000000Z a')
    })
  })

  it('gh がログの端末の制御文字を理由に出力を拒否すると、出力を許可する引数を指定して取得し直す', async () => {
    await explains('job のログを取得する関数のテストです。色を変更する制御文字を含むログの出力を gh が拒否した場合に、出力を許可する引数を指定して、ログをそのまま返すことを確認します。')
    const { calls, gh } = givenStepSync('制御文字を含むログの出力を拒否する gh がある', () => refusingGh())
    const log = whenStepSync('jobLog を呼び出す', () => jobLog(gh, REPOSITORY, 2))
    thenStepSync('引数を追加して取得し直し、制御文字を含むログを返す', () => {
      expect(log).toBe(COLORED_LOG)
      expect(calls).toEqual([['api', LOG_ENDPOINT], ['api', LOG_ENDPOINT, '--allow-escape-sequences']])
    })
  })

  it('ほかの理由で取得に失敗すると、取得し直さずに、gh のエラーを送出する', async () => {
    await explains('job のログを取得する関数のテストです。ログが存在しない場合に、引数を変更して取得し直さずに、gh のエラーを送出することを確認します。')
    const gh = givenStepSync('ログの取得が 404 になる gh がある', () => fakeGh(() => JOBS, notFound))
    const message = whenStepSync('jobLog を呼び出す', () => thrownMessage(() => jobLog(gh, REPOSITORY, 2)))
    thenStepSync('404 のエラーを送出する', () => {
      expect(message).toBe('gh: Not Found (HTTP 404)')
    })
  })
})

describe('stepLog', () => {
  it.each([
    { case: '開始の時刻の行', line: '2026-12-28T16:17:30.0000000Z x', expected: true },
    { case: '終了と同じ秒の行', line: '2026-12-28T16:17:39.9999999Z x', expected: true },
    { case: '開始の前の行', line: '2026-12-28T16:17:29.9999999Z x', expected: false },
    { case: '終了の次の秒の行', line: '2026-12-28T16:17:40.0000000Z x', expected: false },
  ])('$case は、含めるかが $expected になる', async ({ line, expected }) => {
    await explains('job のログから step のログを抽出する関数のテストです。step の開始から、終了と同じ秒までの行だけを含めることを確認します。')
    const log = givenStepSync('1 行のログがある', () => line)
    const text = whenStepSync('stepLog を呼び出す', () => stepLog(log, STEP))
    thenStepSync('時刻で行を選ぶ', () => {
      expect(text !== '').toBe(expected)
    })
  })

  it('時刻の無い行は、直前の行と同じ step に含める', async () => {
    await explains('job のログから step のログを抽出する関数のテストです。複数行の出力の 2 行目以降のように時刻の無い行を、直前の行と同じ step に含めることを確認します。')
    const log = givenStepSync('時刻の無い行が、step の外と中にある', () => '2026-12-28T16:17:20Z before\nbefore 2\n2026-12-28T16:17:31Z in\r\nin 2\n2026-12-28T16:17:45Z after\nafter 2\n')
    const text = whenStepSync('stepLog を呼び出す', () => stepLog(log, STEP))
    thenStepSync('step の中の 2 行を返す', () => {
      expect(text).toBe('2026-12-28T16:17:31Z in\nin 2')
    })
  })
})

describe('failedStepLogs', () => {
  it('失敗した step だけの、名前とログを返す', async () => {
    await explains('失敗した step のログを集める関数のテストです。成功した step を除き、失敗した step の job と step の名前とログを返すことを確認します。')
    const gh = givenStepSync('step が 1 つ失敗した実行がある', () => fakeGh(() => JOBS, () => '2026-12-28T16:17:21Z checkout\n2026-12-28T16:17:39.08Z ##[error]boom\n'))
    const logs = whenStepSync('failedStepLogs を呼び出す', () => failedStepLogs(gh, REPOSITORY, 9))
    thenStepSync('失敗した step の 1 件を返す', () => {
      expect(logs).toEqual([{ title: '実行 9 の sync の job の「Sync」の step', text: '2026-12-28T16:17:39.08Z ##[error]boom' }])
    })
  })

  it.each([
    { case: 'ログの取得の失敗', gh: fakeGh(() => JOBS, notFound), title: '実行 9 の sync の job の「Sync」の step', reason: 'HTTP 404' },
    { case: '該当する行の無いログ', gh: fakeGh(() => JOBS, () => '2026-12-28T16:17:21Z checkout'), title: '実行 9 の sync の job の「Sync」の step', reason: '時刻の行がありません' },
    { case: 'job の一覧の取得の失敗', gh: fakeGh(notFound, () => ''), title: '実行 9 の job の一覧', reason: 'HTTP 404' },
  ])('$case は、例外を送出せずに理由を返す', async ({ gh: call, title, reason }) => {
    await explains('失敗した step のログを集める関数のテストです。ログを取得できない場合に、例外を送出せず、理由をログの代わりに返すことを確認します。')
    const gh = givenStepSync('ログを取得できない実行がある', () => call)
    const logs = whenStepSync('failedStepLogs を呼び出す', () => failedStepLogs(gh, REPOSITORY, 9))
    thenStepSync('取得できない理由を返す', () => {
      expect(logs.map(log => log.title)).toEqual([title])
      expect(logs[0]?.text).toContain('取得できません')
      expect(logs[0]?.text).toContain(reason)
    })
  })
})

describe('withoutRunnerCommands', () => {
  it('コマンドの停止と再開の行で囲み、前後に空行を付ける', async () => {
    await explains('ログの中の記法を CI の runner に実行させないための関数のテストです。GitHub の stop-commands の行で囲み、前後に空行を付けることを確認します。')
    const text = givenStepSync('コマンドの記法を含むログがある', () => '##[error]boom')
    const quoted = whenStepSync('withoutRunnerCommands を呼び出す', () => withoutRunnerCommands(text, 'token'))
    thenStepSync('停止と再開の行の間にログがある', () => {
      expect(quoted).toBe('\n::stop-commands::token\n##[error]boom\n::token::\n')
    })
  })
})
