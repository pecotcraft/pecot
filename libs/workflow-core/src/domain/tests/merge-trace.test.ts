/**
@module-tag component
*/
// 前提の PR が開発ブランチ以外へマージされたときの判定
import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import type { BranchPullRequests } from '../merge-trace.js'
import { describePrerequisiteState, describeReadiness, judgeReadiness } from '../readiness.js'
import type { IssueFacts, IssuePullRequest, Prerequisite, Readiness, Wait } from '../readiness.js'
import { createIssueReference } from '../reference-parser.js'
import { createRepositoryReference } from '../repository-resolver.js'

testFeature('PW-MCP-ISSUE_JUDGE')

const DEMO = createRepositoryReference('acme', 'demo')
const OTHER = createRepositoryReference('acme', 'other')

function pullRequest(number: number, head: string, base: string, over: Partial<IssuePullRequest> = {}): IssuePullRequest {
  return { repository: DEMO, number, state: 'open', headRefName: head, baseRefName: base, isDraft: false, isCrossRepository: false, ...over }
}

// day 日にマージされた PR
function merged(number: number, head: string, base: string, day: number, over: Partial<IssuePullRequest> = {}): IssuePullRequest {
  return pullRequest(number, head, base, { state: 'merged', mergedAt: `2026-01-0${String(day)}T00:00:00Z`, ...over })
}

function need(number: number, pullRequests: readonly IssuePullRequest[], over: Partial<IssueFacts> = {}, wait: Wait = 'stack'): Prerequisite {
  return { issue: { ref: createIssueReference(DEMO, number), state: 'closed', column: undefined, label: undefined, kind: 'task', branches: [], pullRequests, ...over }, wait, reason: undefined }
}

interface Situation {
  readonly prerequisites: readonly Prerequisite[]
  readonly branches?: Readonly<Record<string, readonly IssuePullRequest[] | BranchPullRequests>>
  readonly startBranch?: string
  readonly developmentBranch?: string
}

function isList(value: readonly IssuePullRequest[] | BranchPullRequests): value is readonly IssuePullRequest[] {
  return Array.isArray(value)
}

function judge({ prerequisites, branches = {}, startBranch, developmentBranch = 'main' }: Situation): Readiness {
  const readiness = judgeReadiness({
    target: { ref: createIssueReference(DEMO, 7), state: 'open', column: undefined, label: undefined, kind: 'task', branches: [], pullRequests: [] },
    prerequisites,
    cycle: undefined,
    pullRequestsByHead: new Map(prerequisites.flatMap(({ issue }) => issue.pullRequests).filter(({ state }) => state === 'open').map(open => [open.headRefName, open])),
    developmentBranch,
    mergedByHead: new Map(Object.entries(branches).map(([branch, listed]) => [branch, isList(listed) ? { pullRequests: listed, isPartial: false } : listed])),
    startBranch,
  })
  if (readiness === undefined) throw new Error('expected a readiness')
  return readiness
}

function textOf(situation: Situation): string {
  return describeReadiness(judge(situation), situation.prerequisites, DEMO)
}

const INTO_FEATURE = need(5, [merged(11, 'feat/5', 'feat/4', 2)])

describe('マージ先のブランチをたどる判定', () => {
  const startable: readonly (readonly [string, Situation])[] = [
    ['マージ先の feat/4 が、後から main へマージされている', { prerequisites: [INTO_FEATURE], branches: { 'feat/4': [merged(12, 'feat/4', 'main', 3)] } }],
    ['マージ先の feat/4 が、同じ時刻に main へマージされている', { prerequisites: [INTO_FEATURE], branches: { 'feat/4': [merged(12, 'feat/4', 'main', 2)] } }],
    ['feat/4 と feat/3 を順に通って main へマージされている', { prerequisites: [INTO_FEATURE], branches: { 'feat/4': [merged(12, 'feat/4', 'feat/3', 3)], 'feat/3': [merged(13, 'feat/3', 'main', 4)] } }],
    ['先に見つかったマージ先より早いマージから main へ届く', {
      prerequisites: [need(5, [merged(11, 'feat/5', 'feat/4', 2)])],
      branches: {
        'feat/4': [merged(12, 'feat/4', 'feat/3', 6), merged(14, 'feat/4', 'feat/3', 3)],
        'feat/3': [merged(13, 'feat/3', 'main', 4)],
      },
    }],
    ['2 本のマージ済みの PR のうち 1 本が main へマージされている', { prerequisites: [need(5, [merged(11, 'feat/5', 'feat/4', 2), merged(15, 'feat/5b', 'main', 2)])], branches: { 'feat/4': [] } }],
    ['作業のブランチの作成元に feat/4 が指定されている', { prerequisites: [INTO_FEATURE], branches: { 'feat/4': [] }, startBranch: 'feat/4' }],
    ['前提の PR が別のリポジトリにある', { prerequisites: [need(5, [merged(11, 'feat/5', 'develop', 2, { repository: OTHER })])] }],
    ['開発ブランチが設定されていない', { prerequisites: [INTO_FEATURE], developmentBranch: '' }],
  ]

  it.each(startable)('%s場合は、startable と判定する', async (_name, situation) => {
    await explains('前提の変更が、開発ブランチか作成元のブランチに入っている場合と、マージ先をたどれない場合のテストです。`startable` と判定することを確認します。')
    const given = givenStepSync('閉じた前提と、マージ先のブランチの PR がある', () => situation)
    const readiness = whenStepSync('着手の可否を判定する', () => judge(given))
    thenStepSync('startable と判定し、読んでいない PR を返さない', () => {
      expect({ kind: readiness.kind, unread: readiness.unreadMerges }).toEqual({ kind: 'startable', unread: undefined })
    })
  })

  const undelivered: readonly (readonly [string, Situation, string])[] = [
    ['feat/4 の PR が無い', { prerequisites: [INTO_FEATURE], branches: { 'feat/4': [] } }, 'feat/4'],
    ['feat/4 が、前提の PR より前に main へマージされている', { prerequisites: [INTO_FEATURE], branches: { 'feat/4': [merged(12, 'feat/4', 'main', 1)] } }, 'feat/4'],
    ['feat/4 の PR が、マージされずに閉じている', { prerequisites: [INTO_FEATURE], branches: { 'feat/4': [pullRequest(12, 'feat/4', 'main', { state: 'closed' })] } }, 'feat/4'],
    ['同じ名前のブランチの PR が、fork から main へマージされている', { prerequisites: [INTO_FEATURE], branches: { 'feat/4': [merged(12, 'feat/4', 'main', 3, { isCrossRepository: true })] } }, 'feat/4'],
    ['feat/3 までマージされている', { prerequisites: [INTO_FEATURE], branches: { 'feat/4': [merged(12, 'feat/4', 'feat/3', 3)], 'feat/3': [] } }, 'feat/3'],
    ['feat/4 と feat/3 が互いにマージされている', { prerequisites: [INTO_FEATURE], branches: { 'feat/4': [merged(12, 'feat/4', 'feat/3', 3)], 'feat/3': [merged(13, 'feat/3', 'feat/4', 4)] } }, 'feat/3'],
    ['前提にマージを待つ指定がある', { prerequisites: [need(5, INTO_FEATURE.issue.pullRequests, {}, 'merge')], branches: { 'feat/4': [] } }, 'feat/4'],
    ['前提の Issue が開いている', { prerequisites: [need(5, INTO_FEATURE.issue.pullRequests, { state: 'open' })], branches: { 'feat/4': [] } }, 'feat/4'],
  ]

  it.each(undelivered)('%s場合は、変更が main に無いことを理由に blocked と判定する', async (_name, situation, branch) => {
    await explains('前提の変更が開発ブランチに入っていない場合のテストです。`blocked` と判定し、理由に、変更が入っているブランチを含めることを確認します。')
    const given = givenStepSync('前提と、マージ先のブランチの PR がある', () => situation)
    const readiness = whenStepSync('着手の可否を判定する', () => judge(given))
    thenStepSync('変更が入っているブランチを理由に含め、見直しは求めない', () => {
      expect(readiness.needsReview).toBe(false)
      expect(describeReadiness(readiness, given.prerequisites, DEMO)).toBe(`blocked by #5 (not in main: #5 (merged into ${branch}))`)
      expect(given.prerequisites.map(prerequisite => describePrerequisiteState(prerequisite, readiness.undelivered))).toEqual([`merged into ${branch}, not in main`])
    })
  })
})

describe('マージ先が読まれていない判定', () => {
  it('マージ先の無い PR と、PR の一覧が読まれていないブランチは、startable のまま unreadMerges に返す', async () => {
    await explains('判定に必要な PR が読まれていない場合のテストです。読まれていない PR とブランチを返すことを確認します。')
    const situations = givenStepSync('マージ先が空の PR と、一覧の無いブランチと、一覧に続きのあるブランチを用意する', (): readonly Situation[] => [
      { prerequisites: [need(5, [merged(11, '', '', 2)])] },
      { prerequisites: [INTO_FEATURE] },
      { prerequisites: [INTO_FEATURE], branches: { 'feat/4': { pullRequests: [], isPartial: true } } },
    ])
    const judged = whenStepSync('それぞれの着手の可否を判定する', () => situations.map(situation => judge(situation)))
    thenStepSync('読まれていない PR とブランチを返す', () => {
      expect(judged.map(({ kind }) => kind)).toEqual(['startable', 'startable', 'startable'])
      expect(judged.map(({ unreadMerges = [] }) => unreadMerges.map(({ pullRequests, branches }) => ({ pullRequests: pullRequests.map(({ number }) => number), branches })))).toEqual([
        [{ pullRequests: [11], branches: [] }],
        [{ pullRequests: [], branches: [{ branch: 'feat/4', isPartial: false }] }],
        [{ pullRequests: [], branches: [{ branch: 'feat/4', isPartial: true }] }],
      ])
    })
  })
})

describe('変更が開発ブランチに無い前提と、ほかの前提の組み合わせ', () => {
  const inReview = (number: number): Prerequisite => need(number, [pullRequest(number + 10, `feat/${String(number)}`, 'main')], { state: 'open' })

  it.each([
    ['スタック先に変更が入っている', { prerequisites: [INTO_FEATURE, inReview(4)], branches: { 'feat/4': [] } }, 'stackable on #4'],
    ['スタック先に変更が入っていない', { prerequisites: [INTO_FEATURE, inReview(6)], branches: { 'feat/4': [] } }, 'blocked by #5, #6 (not in main: #5 (merged into feat/4))'],
    ['ほかの前提がスタックできない', { prerequisites: [INTO_FEATURE, inReview(6), inReview(8)], branches: { 'feat/4': [] } }, 'blocked by #5, #6, #8 (not in one chain)'],
    ['ほかの前提に着手していない', { prerequisites: [INTO_FEATURE, need(6, [], { state: 'open' })], branches: { 'feat/4': [] } }, 'blocked by #5, #6 (not in review: #6 (not started))'],
    ['ほかの前提がマージされずに閉じている', { prerequisites: [INTO_FEATURE, need(6, [])], branches: { 'feat/4': [] } }, 'blocked by #5, #6 (closed without merge: #6)'],
  ] satisfies readonly (readonly [string, Situation, string])[])('%s場合の判定を確認する', async (_name, situation, expected) => {
    await explains('変更が開発ブランチに無い前提のほかに、別の前提がある場合のテストです。スタックできるか、どの理由を先に表示するかを確認します。')
    const given = givenStepSync('feat/4 へマージされた前提と、別の前提がある', () => situation)
    const text = whenStepSync('着手の可否を判定する', () => textOf(given))
    thenStepSync('組み合わせに合う判定の文を返す', () => {
      expect(text).toBe(expected)
    })
  })
})
