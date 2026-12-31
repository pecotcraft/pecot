// pr_wait が待ちを終える語を決める関数を、値だけを渡して確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { givenStep, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { checksStateOf, outcomeOfChecks, outcomeOfState, queueStateOf } from '../pr-status.js'
import type { ChecksState, WaitMode, WaitOutcome } from '../pr-status.js'

interface ChecksRow {
  readonly name: string
  readonly mode: WaitMode
  readonly state: ChecksState
  readonly emptyReads: number
  readonly expected: WaitOutcome | undefined
}

const OPEN = { state: 'open', merged: false, mergeable: true }
const NO_QUEUE = { removed: 0, last: undefined, isMerged: false }

describe('checksStateOf', () => {
  it.for([
    { name: 'check run と commit status がどちらも無い', runs: [], statuses: [], expected: 'NONE' },
    { name: '完了した check run の結論が failure', runs: [{ status: 'completed', conclusion: 'failure' }], statuses: [], expected: 'FAILURE' },
    { name: 'commit status が error', runs: [{ status: 'completed', conclusion: 'success' }], statuses: [{ state: 'error' }], expected: 'FAILURE' },
    { name: 'check run が実行中', runs: [{ status: 'in_progress' }], statuses: [{ state: 'success' }], expected: 'PENDING' },
    { name: 'check run が success と skipped', runs: [{ status: 'completed', conclusion: 'success' }, { status: 'completed', conclusion: 'skipped' }], statuses: [], expected: 'SUCCESS' },
  ])('$name と、状態を $expected にまとめる', async ({ name, runs, statuses, expected }) => {
    await explains(`head の commit のチェックを 1 つの状態にまとめる関数のテストです。条件が「${name}」の場合に、状態が \`${expected}\` になることを確認します。`)
    const lists = await givenStep('check run と commit status の一覧がある', () => ({ runs, statuses }))
    const state = whenStepSync('チェックの状態をまとめる', () => checksStateOf(lists.runs, lists.statuses))
    thenStepSync('まとめた状態を返す', () => {
      expect(state).toBe(expected)
    })
  })
})

describe('checksStateOf に、失敗を許可するチェックを指定する', () => {
  const PASSED = { name: 'ci-result', status: 'completed', conclusion: 'success' }
  it.for([
    { name: '許可した check run の結論が cancelled', runs: [PASSED, { name: 'review', status: 'completed', conclusion: 'cancelled' }], statuses: [], expected: 'SUCCESS' },
    { name: '許可した check run が実行中', runs: [PASSED, { name: 'review', status: 'in_progress' }], statuses: [], expected: 'PENDING' },
    { name: '許可した commit status が failure', runs: [PASSED], statuses: [{ context: 'review', state: 'failure' }], expected: 'SUCCESS' },
    { name: '許可していない check run の結論が failure', runs: [{ name: 'review', status: 'completed', conclusion: 'failure' }, { name: 'test', status: 'completed', conclusion: 'failure' }], statuses: [], expected: 'FAILURE' },
    { name: '許可していない commit status が failure', runs: [PASSED], statuses: [{ context: 'deploy', state: 'failure' }], expected: 'FAILURE' },
  ])('$name と、状態を $expected にまとめる', async ({ name, runs, statuses, expected }) => {
    await explains(`失敗を許可するチェックに \`review\` を指定して、head の commit のチェックを 1 つの状態にまとめる関数のテストです。条件が「${name}」の場合に、状態が \`${expected}\` になることを確認します。`)
    const lists = await givenStep('check run と commit status の一覧がある', () => ({ runs, statuses }))
    const state = whenStepSync('review の失敗を許可して、チェックの状態をまとめる', () => checksStateOf(lists.runs, lists.statuses, ['review']))
    thenStepSync('まとめた状態を返す', () => {
      expect(state).toBe(expected)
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
