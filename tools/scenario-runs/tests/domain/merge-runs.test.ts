/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { unmetCreationConditions, unmetMergeConditions, unmetOpenConditions } from '../../src/domain/merge-runs.js'
import type { BranchRun, TriggeredRun } from '../../src/domain/merge-runs.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-EVAL')

const MERGED_AT = '2026-12-22T02:56:45Z'
const OPENED: TriggeredRun = { id: 1, event: 'pull_request', status: 'completed', createdAt: '2026-12-22T02:55:30Z' }
const CLOSED: TriggeredRun = { id: 2, event: 'pull_request', status: 'completed', createdAt: '2026-12-22T02:56:48Z' }
const ISSUES: TriggeredRun = { id: 3, event: 'issues', status: 'completed', createdAt: '2026-12-22T02:56:49Z' }

describe('unmetMergeConditions', () => {
  it.for([
    { name: 'PR がマージされていない', runs: [OPENED], mergedAt: undefined, expected: ['PR がマージされていません'] },
    { name: 'マージ以後の issues の実行が無い', runs: [OPENED, CLOSED], mergedAt: MERGED_AT, expected: ['マージ以後の issues の実行がありません'] },
    { name: 'pull_request の実行がマージより前にしか無い', runs: [OPENED, ISSUES], mergedAt: MERGED_AT, expected: ['マージ以後の pull_request の実行がありません'] },
    { name: 'マージで開始した実行が完了していない', runs: [OPENED, { ...CLOSED, status: 'in_progress' }, ISSUES], mergedAt: MERGED_AT, expected: ['実行 2 が完了していません'] },
    { name: 'PR の作成で開始した実行が完了していない', runs: [{ ...OPENED, status: 'queued' }, CLOSED, ISSUES], mergedAt: MERGED_AT, expected: ['実行 1 が完了していません'] },
    { name: '実行がマージと同じ秒に作成され、すべて完了している', runs: [OPENED, { ...CLOSED, createdAt: MERGED_AT }, { ...ISSUES, createdAt: MERGED_AT }], mergedAt: MERGED_AT, expected: [] },
    { name: '必要な実行がそろい、すべて完了している', runs: [OPENED, CLOSED, ISSUES], mergedAt: MERGED_AT, expected: [] },
  ])('$name とき、満たしていない条件として $expected を返す', async ({ runs, mergedAt, expected }) => {
    await explains('PR のマージで開始したワークフローの実行を待つ処理の、終了の判定のテストです。満たしていない条件が無い場合だけ、待機を終了できることを確認します。')
    const given = givenStepSync('PR のマージの日時と、実行の一覧がある', () => ({ runs, mergedAt }))
    const unmet = whenStepSync('満たしていない条件を求める', () => unmetMergeConditions(given.runs, given.mergedAt))
    thenStepSync('期待した条件だけを返す', () => {
      expect(unmet).toEqual(expected)
    })
  })
})

describe('unmetOpenConditions', () => {
  it.for([
    { name: 'pull_request の実行が無い', runs: [ISSUES], expected: ['PR の作成以後の pull_request の実行がありません'] },
    { name: 'PR の作成で開始した実行が完了していない', runs: [{ ...OPENED, status: 'in_progress' }], expected: ['実行 1 が完了していません'] },
    { name: 'PR の作成で開始した実行がすべて完了している', runs: [OPENED], expected: [] },
  ])('$name とき、満たしていない条件として $expected を返す', async ({ runs, expected }) => {
    await explains('PR の作成で開始したワークフローの実行を待つ処理の、終了の判定のテストです。満たしていない条件が無い場合だけ、待機を終了できることを確認します。')
    const given = givenStepSync('PR の作成以後の、実行の一覧がある', () => runs)
    const unmet = whenStepSync('満たしていない条件を求める', () => unmetOpenConditions(given))
    thenStepSync('期待した条件だけを返す', () => {
      expect(unmet).toEqual(expected)
    })
  })
})

describe('unmetCreationConditions', () => {
  const branch = 'cuj/1-abcd/31'
  const closed: BranchRun = { ...CLOSED, status: 'queued', headBranch: branch }
  const issues: BranchRun = { ...ISSUES, status: 'queued', headBranch: 'main' }
  it.for<{ readonly name: string, readonly runs: readonly BranchRun[], readonly mergedAt: string | undefined, readonly expected: readonly string[] }>([
    { name: 'PR がマージされていない', runs: [], mergedAt: undefined, expected: ['PR がマージされていません'] },
    { name: '実行が 1 つも無い', runs: [], mergedAt: MERGED_AT, expected: ['マージ以後の pull_request の実行がありません', 'マージ以後の issues の実行がありません'] },
    { name: 'pull_request の実行が別のブランチにだけある', runs: [{ ...closed, headBranch: 'cuj/1-abcd/30' }, issues], mergedAt: MERGED_AT, expected: ['マージ以後の pull_request の実行がありません'] },
    { name: 'pull_request の実行がマージより前にだけある', runs: [{ ...closed, createdAt: OPENED.createdAt }, issues], mergedAt: MERGED_AT, expected: ['マージ以後の pull_request の実行がありません'] },
    { name: '完了していない実行がそろっている', runs: [closed, issues], mergedAt: MERGED_AT, expected: [] },
  ])('$name とき、満たしていない条件として $expected を返す', async ({ runs, mergedAt, expected }) => {
    await explains('PR のマージの後に、ワークフローの実行が作成されたかを判定する関数のテストです。実行の完了を待たず、対象の PR の実行があるかだけを判定することを確認します。')
    const given = givenStepSync('PR のマージの日時と、実行の一覧がある', () => ({ runs, mergedAt }))
    const unmet = whenStepSync('満たしていない条件を求める', () => unmetCreationConditions(given.runs, { mergedAt: given.mergedAt, headBranch: branch, events: ['pull_request', 'issues'] }))
    thenStepSync('期待した条件だけを返す', () => {
      expect(unmet).toEqual(expected)
    })
  })
})
