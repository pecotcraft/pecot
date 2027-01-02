/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import '../../../tests/_helpers/hint-commands.js'
import { formatHinted } from '../command-hint.js'
import { judgeReadiness } from '../readiness.js'
import type { IssueFacts, IssuePullRequest, Prerequisite } from '../readiness.js'
import { createIssueReference } from '../reference-parser.js'
import { createRepositoryReference } from '../repository-resolver.js'
import { decideStart } from '../work-start.js'

testFeature('PW-MCP-BRANCH_CHECK')

const repository = createRepositoryReference('acme', 'demo')
const target = createIssueReference(repository, 7)
const lower = createIssueReference(repository, 3)

describe('decideStart', () => {
  const targetFacts: IssueFacts = { ref: target, state: 'open', column: undefined, label: undefined, kind: 'task', branches: [], pullRequests: [] }
  const mergedPullRequest: IssuePullRequest = { repository, number: 1003, state: 'merged', headRefName: 'feat/3', baseRefName: 'main', isDraft: false, isCrossRepository: false }
  const mergedOpen: Prerequisite = { issue: { ...targetFacts, ref: lower, pullRequests: [mergedPullRequest] }, wait: 'stack', reason: undefined }
  const unblockHint = 'to remove the prerequisite: issue_dependency_write with method: "remove", owner: "acme", repo: "demo", issue_number: 7, type: "blocked_by", related_owner: "acme", related_repo: "demo", related_issue_number: 3'

  function blockedText(prerequisite: Prerequisite): string {
    const judged = judgeReadiness({ target: targetFacts, prerequisites: [prerequisite], cycle: undefined, pullRequestsByHead: new Map(), developmentBranch: 'main' })
    const decision = decideStart(judged, [prerequisite], target)
    return decision.kind === 'blocked' ? formatHinted(decision.message) : decision.kind
  }

  it('マージ済みの PR を持つ open の前提で止める場合は、Issue を close するか再実行するよう案内する', async () => {
    await explains('着手の可否を決める関数のテストです。マージ済みの PR を持つ open の前提で止める場合に、Issue を close するか再実行するよう案内する文を表示することを確認します。')
    const prerequisite = givenStepSync('マージ済みの PR を持つ open の前提がある', () => mergedOpen)
    const text = whenStepSync('着手の可否を決める', () => blockedText(prerequisite))
    thenStepSync('Issue を close するか再実行するよう案内する文を表示する', () => {
      expect(text).toBe([
        '#7 is blocked by #3 (not in review: #3 (PR merged, Issue open))',
        '- #3: PR merged, Issue open',
        '#3 has a merged PR: close #3, or retry once it closes',
        unblockHint,
      ].join('\n'))
    })
  })

  it('open の前提の PR のマージ先が分からない場合は、変更が開発ブランチにあれば close するよう案内する', async () => {
    await explains('着手の可否を決める関数のテストです。マージ先が読まれていない PR を持つ open の前提で止める場合に、変更が開発ブランチにあることを条件として、Issue を close するよう案内することを確認します。')
    const prerequisite = givenStepSync('マージ先が空のマージ済みの PR を持つ open の前提がある', (): Prerequisite => ({ ...mergedOpen, issue: { ...mergedOpen.issue, pullRequests: [{ ...mergedPullRequest, baseRefName: '' }] } }))
    const text = whenStepSync('着手の可否を決める', () => blockedText(prerequisite))
    thenStepSync('条件を付けて、Issue を close するよう案内する', () => {
      expect(text).toContain('#3 has a merged PR: if its change is in the develop branch, close #3, or retry once it closes')
    })
  })

  it('スタックできない前提でも PR がマージ済みの場合は、マージ済みと表示し、スタックへ切り替える案内を表示しない', async () => {
    await explains('着手の可否を決める関数のテストです。スタックできない前提でも PR がマージ済みの場合に、マージ済みと表示し、スタックへ切り替える案内を表示しないことを確認します。')
    const prerequisite = givenStepSync('スタックできないが、PR がマージ済みの前提がある', (): Prerequisite => ({ ...mergedOpen, wait: 'merge', reason: '理由' }))
    const text = whenStepSync('着手の可否を決める', () => blockedText(prerequisite))
    thenStepSync('マージ済みと表示し、スタックへ切り替える案内を表示しない', () => {
      expect(text).toBe([
        '#7 is blocked by #3 (not in review: #3 (PR merged, Issue open))',
        '- #3: PR merged, Issue open',
        '#3 has a merged PR: close #3, or retry once it closes',
        unblockHint,
      ].join('\n'))
    })
  })

  it('マージ済みの PR を持つ前提でも列が Pending の場合は、in Pending と表示し、マージ済みの案内の行を表示しない', async () => {
    await explains('着手の可否を決める関数のテストです。マージ済みの PR を持つ前提でも列が `Pending` の場合に、`in Pending` と表示し、マージ済みの案内の行を表示しないことを確認します。')
    const pending = givenStepSync('マージ済みの PR を持ち、列が Pending の前提がある', (): Prerequisite => ({ ...mergedOpen, issue: { ...mergedOpen.issue, column: 'Pending' } }))
    const text = whenStepSync('着手の可否を決める', () => blockedText(pending))
    thenStepSync('in Pending と表示し、マージ済みの案内の行を表示しない', () => {
      expect(text).toBe([
        '#7 is blocked by #3 (not in review: #3 (in Pending))',
        '- #3: in Pending',
        unblockHint,
      ].join('\n'))
    })
  })

  it('マージを待つ前提の PR が open の場合は、本文の行を issue_write で削除してスタックするよう案内する', async () => {
    await explains('着手の可否を決める関数のテストです。マージを待つ前提の PR が open の場合に、本文の「## Waits for merge」の行を `issue_write` で削除してスタックするよう案内することを確認します。')
    const prerequisite = givenStepSync('PR が open で、マージを待つ前提がある', (): Prerequisite => ({ issue: { ...mergedOpen.issue, pullRequests: [{ ...mergedPullRequest, state: 'open' }] }, wait: 'merge', reason: '理由' }))
    const text = whenStepSync('着手の可否を決める', () => blockedText(prerequisite))
    thenStepSync('本文の行を issue_write で削除してスタックするよう案内する', () => {
      expect(text.split('\n').at(-1)).toBe('to stack on it instead of waiting for merge: remove #3 from the Waits for merge section of the body of acme/demo/7 with issue_write')
    })
  })
})
