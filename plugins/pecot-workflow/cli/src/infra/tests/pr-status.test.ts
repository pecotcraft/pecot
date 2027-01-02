/**
@module-tag component
*/
// pr_wait が待ちを終える語を決める関数を、値だけを渡して確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStep, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { checksOf, outcomeOfChecks, outcomeOfState, queueStateOf } from '../pr-status.js'
import type { CheckLists, Checks, ChecksState, WaitMode, WaitOutcome } from '../pr-status.js'

testFeature('PW-MCP-PR_WAIT')

interface ChecksRow {
  readonly name: string
  readonly mode: WaitMode
  readonly state: ChecksState
  readonly emptyReads: number
  readonly expected: WaitOutcome | undefined
}

const OPEN = { state: 'open', merged: false, mergeable: true }
const NO_QUEUE = { removed: 0, last: undefined, isMerged: false }

const PASSED = { name: 'ci-result', status: 'completed', conclusion: 'success' }

describe('checksOf', () => {
  it.for([
    { name: 'check run と commit status がどちらも無い', runs: [], statuses: [], expected: 'NONE' },
    { name: '完了した check run の結論が failure', runs: [{ status: 'completed', conclusion: 'failure' }], statuses: [], expected: 'FAILURE' },
    { name: 'commit status が error', runs: [PASSED], statuses: [{ state: 'error' }], expected: 'FAILURE' },
    { name: 'check run が実行中', runs: [{ status: 'in_progress' }], statuses: [{ state: 'success' }], expected: 'PENDING' },
    { name: 'check run が success と skipped', runs: [PASSED, { name: 'deploy', status: 'completed', conclusion: 'skipped' }], statuses: [], expected: 'SUCCESS' },
    { name: 'GitHub Actions 以外の App の、同じ名前の check run の 1 つが failure', runs: [{ name: 'scan', status: 'completed', conclusion: 'failure', started_at: '2026-01-01T00:00:00Z' }, { name: 'scan', status: 'completed', conclusion: 'success', started_at: '2026-01-01T00:01:00Z' }], statuses: [], expected: 'FAILURE' },
  ])('$name と、状態を $expected にまとめる', async ({ name, runs, statuses, expected }) => {
    await explains(`head の commit のチェックを 1 つの状態にまとめる関数のテストです。条件が「${name}」の場合に、状態が \`${expected}\` になることを確認します。`)
    const lists = await givenStep('check run と commit status の一覧がある', () => ({ workflowRuns: [], checkRuns: runs, statuses }))
    const checks = whenStepSync('チェックの状態をまとめる', () => checksOf(lists))
    thenStepSync('まとめた状態を返す', () => {
      expect(checks.state).toBe(expected)
    })
  })
})

describe('checksOf に、失敗を許可するチェックを指定する', () => {
  it.for([
    { name: '許可した check run の結論が cancelled', runs: [PASSED, { name: 'review', status: 'completed', conclusion: 'cancelled' }], statuses: [], expected: 'SUCCESS' },
    { name: '許可した check run が実行中', runs: [PASSED, { name: 'review', status: 'in_progress' }], statuses: [], expected: 'PENDING' },
    { name: '許可した commit status が failure', runs: [PASSED], statuses: [{ context: 'review', state: 'failure' }], expected: 'SUCCESS' },
    { name: '許可していない check run の結論が failure', runs: [{ name: 'review', status: 'completed', conclusion: 'failure' }, { name: 'test', status: 'completed', conclusion: 'failure' }], statuses: [], expected: 'FAILURE' },
    { name: '許可していない commit status が failure', runs: [PASSED], statuses: [{ context: 'deploy', state: 'failure' }], expected: 'FAILURE' },
  ])('$name と、状態を $expected にまとめる', async ({ name, runs, statuses, expected }) => {
    await explains(`失敗を許可するチェックに \`review\` を指定して、head の commit のチェックを 1 つの状態にまとめる関数のテストです。条件が「${name}」の場合に、状態が \`${expected}\` になることを確認します。`)
    const lists = await givenStep('check run と commit status の一覧がある', () => ({ workflowRuns: [], checkRuns: runs, statuses }))
    const checks = whenStepSync('review の失敗を許可して、チェックの状態をまとめる', () => checksOf(lists, ['review']))
    thenStepSync('まとめた状態を返す', () => {
      expect(checks.state).toBe(expected)
    })
  })
})

interface RunRow {
  readonly workflow?: string
  readonly event?: string
  readonly minute: number
  readonly status?: string
  readonly conclusion?: string
  // この実行が作成した check run の結論。無ければ check run を作成しない
  readonly check?: string
}

// 実行と、その実行の check run の一覧を作成する。check run の名前は、どの実行でも test にする
function listsOf(rows: readonly RunRow[]): CheckLists {
  const timeOf = (row: RunRow): string => `2026-01-01T00:0${String(row.minute)}:00Z`
  return {
    workflowRuns: rows.map((row, index) => ({
      name: row.workflow ?? 'ci', workflow_id: row.workflow ?? 'ci', event: row.event ?? 'pull_request', check_suite_id: index,
      status: row.status ?? 'completed', run_started_at: timeOf(row), ...row.conclusion !== undefined && { conclusion: row.conclusion },
    })),
    checkRuns: rows.flatMap((row, index) => row.check === undefined ? [] : { name: 'test', status: 'completed', conclusion: row.check, started_at: timeOf(row), check_suite: { id: index } }),
    statuses: [],
  }
}

describe('checksOf に、GitHub Actions の実行を渡す', () => {
  it.for<{ name: string, rows: readonly RunRow[], expected: ChecksState }>([
    { name: 'check run がすべて成功し、実行が残っている', rows: [{ minute: 0, status: 'in_progress', check: 'success' }], expected: 'PENDING' },
    { name: 'check run が無く、実行の状態が読めない', rows: [{ minute: 0, status: '' }], expected: 'PENDING' },
    { name: '実行が承認を待っている', rows: [{ minute: 0, conclusion: 'action_required' }], expected: 'PENDING' },
    { name: '失敗した実行の後の実行が、承認を待っている', rows: [{ minute: 0, conclusion: 'failure', check: 'failure' }, { minute: 1, conclusion: 'action_required' }], expected: 'PENDING' },
    { name: '承認を待つ実行の後に、同じ workflow の実行が成功した', rows: [{ minute: 0, conclusion: 'action_required' }, { minute: 1, conclusion: 'success', check: 'success' }], expected: 'SUCCESS' },
    { name: '失敗した実行の後に、同じ workflow の実行が成功した', rows: [{ minute: 0, conclusion: 'failure', check: 'failure' }, { minute: 1, conclusion: 'success', check: 'success' }], expected: 'SUCCESS' },
    { name: '後に成功した実行が、一覧で失敗した実行より前にある', rows: [{ minute: 1, conclusion: 'success', check: 'success' }, { minute: 0, conclusion: 'failure', check: 'failure' }], expected: 'SUCCESS' },
    { name: '成功した実行の後に、同じ workflow の実行が失敗した', rows: [{ minute: 0, conclusion: 'success', check: 'success' }, { minute: 1, conclusion: 'failure', check: 'failure' }], expected: 'FAILURE' },
    { name: '失敗した実行の後の実行が、check run をまだ作成していない', rows: [{ minute: 0, conclusion: 'failure', check: 'failure' }, { minute: 1, status: 'queued' }], expected: 'PENDING' },
    { name: '失敗した実行の後に、別の event の実行が成功した', rows: [{ minute: 0, conclusion: 'failure', check: 'failure' }, { event: 'push', minute: 1, conclusion: 'success', check: 'success' }], expected: 'FAILURE' },
    { name: '失敗した実行の後に、別の workflow の実行が残っている', rows: [{ minute: 0, conclusion: 'failure', check: 'failure' }, { workflow: 'deploy', minute: 1, status: 'queued' }], expected: 'FAILURE' },
  ])('$name と、状態を $expected にまとめる', async ({ name, rows, expected }) => {
    await explains(`GitHub Actions の実行と check run から、チェックの状態をまとめる関数のテストです。条件が「${name}」の場合に、状態が \`${expected}\` になることを確認します。`)
    const lists = await givenStep('実行と check run の一覧がある', () => listsOf(rows))
    const checks = whenStepSync('チェックの状態をまとめる', () => checksOf(lists))
    thenStepSync('まとめた状態を返す', () => {
      expect(checks.state).toBe(expected)
    })
  })

  const FAILED_TO_START: RunRow = { workflow: 'deploy', minute: 0, conclusion: 'startup_failure' }
  it.for<{ name: string, rows: readonly RunRow[], allowed: readonly string[], expected: Checks }>([
    { name: 'workflow の開始が失敗した', rows: [FAILED_TO_START], allowed: [], expected: { state: 'FAILURE', workflowsFailedToStart: ['deploy'] } },
    { name: '失敗を許可した workflow の開始が失敗した', rows: [FAILED_TO_START, { minute: 0, conclusion: 'success', check: 'success' }], allowed: ['deploy'], expected: { state: 'SUCCESS', workflowsFailedToStart: [] } },
    { name: '開始の失敗の後に、同じ workflow の実行が成功した', rows: [FAILED_TO_START, { workflow: 'deploy', minute: 1, conclusion: 'success', check: 'success' }], allowed: [], expected: { state: 'SUCCESS', workflowsFailedToStart: [] } },
  ])('$name ときの状態と、開始に失敗した workflow の名前を返す', async ({ name, rows, allowed, expected }) => {
    await explains(`開始に失敗した workflow を判定する関数のテストです。条件が「${name}」の場合に、状態が \`${expected.state}\` になることと、開始に失敗した workflow の名前を確認します。`)
    const lists = await givenStep('実行と check run の一覧がある', () => listsOf(rows))
    const checks = whenStepSync('チェックの状態をまとめる', () => checksOf(lists, allowed))
    thenStepSync('状態と、開始に失敗した workflow の名前を返す', () => {
      expect(checks).toEqual(expected)
    })
  })
})

describe('outcomeOfState', () => {
  it.for([
    { name: 'timeline に merged がある', pullRequest: OPEN, timeline: [{ event: 'merged' }, { event: 'removed_from_merge_queue' }], baseline: 0, expected: 'MERGED' },
    { name: 'マージされずに閉じられた', pullRequest: { ...OPEN, state: 'closed' }, timeline: [], baseline: 0, expected: 'CLOSED' },
    { name: 'base とコンフリクトした', pullRequest: { ...OPEN, mergeable: false }, timeline: [], baseline: 0, expected: 'CONFLICTING' },
    { name: '待ちを始めた後に merge queue から外れた', pullRequest: OPEN, timeline: [{ event: 'added_to_merge_queue' }, { event: 'removed_from_merge_queue' }], baseline: 0, expected: 'DEQUEUED' },
    { name: '待ちを始める前に merge queue から外れていた', pullRequest: OPEN, timeline: [{ event: 'added_to_merge_queue' }, { event: 'removed_from_merge_queue' }], baseline: 1, expected: undefined },
  ])('$name と、待ちを終える語を $expected にする', async ({ name, pullRequest, timeline, baseline, expected }) => {
    await explains(`PR の状態から待ちを終える語を決める関数のテストです。条件が「${name}」の場合の語を確認します。`)
    const queue = await givenStep('PR と timeline を読んだ結果がある', () => queueStateOf(timeline))
    const outcome = whenStepSync('待ちを終える語を決める', () => outcomeOfState(pullRequest, queue, baseline))
    thenStepSync('語を返す', () => {
      expect(outcome).toBe(expected)
    })
  })
})

describe('outcomeOfChecks', () => {
  it.for<ChecksRow>([
    { name: 'ci の待ちでチェックが失敗した', mode: 'ci', state: 'FAILURE', emptyReads: 0, expected: 'CI_FAILED' },
    { name: 'merge の待ちでチェックが失敗した', mode: 'merge', state: 'FAILURE', emptyReads: 0, expected: 'CI_FAILED' },
    { name: 'merge の待ちでチェックが成功した', mode: 'merge', state: 'SUCCESS', emptyReads: 0, expected: undefined },
    { name: 'ci の待ちでチェックの無い回が 2 回続いた', mode: 'ci', state: 'NONE', emptyReads: 2, expected: undefined },
    { name: 'ci の待ちでチェックの無い回が 3 回続いた', mode: 'ci', state: 'NONE', emptyReads: 3, expected: 'NO_CHECKS' },
  ])('$name と、待ちを終える語を $expected にする', async ({ name, mode, state, emptyReads, expected }) => {
    await explains(`チェックの状態から待ちを終える語を決める関数のテストです。条件が「${name}」の場合の語を確認します。`)
    const checks = await givenStep('チェックの状態と、チェックの無い回の数がある', () => ({ state, emptyReads }))
    const outcome = whenStepSync('待ちを終える語を決める', () => outcomeOfChecks(mode, checks.state, checks.emptyReads))
    thenStepSync('語を返す', () => {
      expect(outcome).toBe(expected)
    })
  })

  it('PR が open のままでコンフリクトも無いと、待ちを終える語を決めない', async () => {
    await explains('待ちを続ける場合のテストです。PR が open でコンフリクトも無い場合に、待ちを終える語が決まらないことを確認します。')
    const pullRequest = await givenStep('open の PR がある', () => OPEN)
    const outcome = whenStepSync('待ちを終える語を決める', () => outcomeOfState(pullRequest, NO_QUEUE, 0))
    thenStepSync('語を返さない', () => {
      expect(outcome).toBeUndefined()
    })
  })
})
