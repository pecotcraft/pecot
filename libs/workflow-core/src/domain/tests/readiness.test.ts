/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import type { IssuePrerequisitesReadout, IssueReadout, PullRequestReadout } from '../issue-readout.js'
import { createIssueReference } from '../reference-parser.js'
import type { IssueReference } from '../reference-parser.js'
import { readWaitsForMerge } from '../prerequisites.js'
import type { WaitsForMergeReadout } from '../prerequisites.js'
import { JSON_NULL } from '../json-null.js'
import {
  assumePullRequestState,
  cycleThrough,
  describePrerequisiteState,
  describeReadiness,
  describeReadinessChange,
  describeUnknown,
  findCycle,
  hasReadinessChanged,
  hasStarted,
  isClosedByMerge,
  isInReview,
  isStackedOn,
  judgeReadiness,
  planProgression,
  stackChains,
  toIssueFacts,
} from '../readiness.js'
import type { IssueFacts, IssuePullRequest, IssueWorkKind, PlannedPhase, Prerequisite, Progression, Readiness, Wait } from '../readiness.js'
import { createRepositoryReference } from '../repository-resolver.js'
import type { RepositoryReference } from '../repository-resolver.js'

testFeature('PW-MCP-ISSUE_JUDGE')

const repository_ = createRepositoryReference('acme', 'app')
const otherRepository = createRepositoryReference('acme', 'other')
const DEV = 'main'

function reference(number: number, repository: RepositoryReference = repository_): IssueReference {
  return createIssueReference(repository, number)
}

function pullRequest(number: number, head: string, base: string = DEV, over: Partial<IssuePullRequest> = {}): IssuePullRequest {
  return { repository: repository_, number, state: 'open', headRefName: head, baseRefName: base, isDraft: false, isCrossRepository: false, ...over }
}

function issue(number: number, over: Partial<IssueFacts> = {}, repository: RepositoryReference = repository_): IssueFacts {
  return { ref: reference(number, repository), state: 'open', column: undefined, label: undefined, kind: 'task', branches: [], pullRequests: [], ...over }
}

// 番号 n の Issue が、head `b<n>` の PR を base に出している
function inReview(number: number, base: string = DEV, over: Partial<IssueFacts> = {}, repository: RepositoryReference = repository_): IssueFacts {
  return issue(number, { branches: [`b${String(number)}`], pullRequests: [pullRequest(number + 1000, `b${String(number)}`, base)], ...over }, repository)
}

function merged(number: number): IssueFacts {
  return issue(number, { state: 'closed', pullRequests: [pullRequest(number + 1000, `b${String(number)}`, DEV, { state: 'merged' })] })
}

function need(facts: IssueFacts, wait: Wait = 'stack', reason?: string): Prerequisite {
  return { issue: facts, wait, reason }
}

function reviewing(number: number, base: string = DEV, over: Partial<IssueFacts> = {}, repository: RepositoryReference = repository_): Prerequisite {
  return need(inReview(number, base, over, repository))
}

function reviewingMerge(number: number, reason: string): Prerequisite {
  return need(inReview(number), 'merge', reason)
}

function unstarted(number: number): Prerequisite {
  return need(issue(number))
}

function startedOnly(number: number): Prerequisite {
  return need(issue(number, { branches: ['x'] }))
}

function closedPrerequisite(): Prerequisite {
  return need(issue(1, { state: 'closed', pullRequests: [pullRequest(1001, 'b1', DEV, { state: 'closed' })] }))
}

function donePrerequisite(number: number): Prerequisite {
  return need(merged(number))
}

function judge(prerequisites: readonly Prerequisite[] | 'read-failed', over: { target?: IssueFacts, cycle?: readonly string[], byHead?: readonly IssuePullRequest[] } = {}): Readiness {
  const result = judgeReadiness({
    target: over.target ?? issue(100),
    prerequisites,
    cycle: over.cycle,
    pullRequestsByHead: new Map((over.byHead ?? []).map(value => [value.headRefName, value])),
    developmentBranch: DEV,
  })
  if (result === undefined) throw new Error('expected a readiness')
  return result
}

describe('isClosedByMerge・isInReview・hasStarted', () => {
  it('PR を持たない closed の Issue と、merged の PR だけを持つ open の Issue は、済んだとみなさない', async () => {
    await explains('Issue が済んだ状態かどうかを判定する、`isClosedByMerge` のテストです。PR を持たない closed の Issue や、merged の PR だけを持つ open の Issue が、済んだ状態にならないことを確認します。')
    const facts = givenStepSync('PR を持たない closed の Issue と、merged の PR だけを持つ open の Issue と、済んだ Issue がある', () => ({
      closedWithoutPullRequest: issue(1, { state: 'closed' }),
      mergedOpen: issue(1, { pullRequests: [pullRequest(1, 'a', DEV, { state: 'merged' })] }),
      done: merged(1),
    }))
    const judged = whenStepSync('それぞれを済んだ状態かどうかで判定する', () => ({
      closedWithoutPullRequest: isClosedByMerge(facts.closedWithoutPullRequest),
      mergedOpen: isClosedByMerge(facts.mergedOpen),
      done: isClosedByMerge(facts.done),
    }))
    thenStepSync('済んだ Issue だけを済んだ状態と判定する', () => {
      expect(judged.closedWithoutPullRequest).toBe(false)
      expect(judged.mergedOpen).toBe(false)
      expect(judged.done).toBe(true)
    })
  })

  it('open の PR をちょうど 1 本持ち、fork からの PR でない Issue は、PR 中と判定する', async () => {
    await explains('Issue が PR 中かどうかを判定する、`isInReview` のテストです。open の PR が 1 本だけの Issue が PR 中になり、PR が存在しない場合や closed の場合などは PR 中にならないことを確認します。')
    const facts = givenStepSync('PR の持ち方が異なる 5 件の Issue がある', () => ({
      single: inReview(1),
      none: issue(1),
      closed: inReview(1, DEV, { state: 'closed' }),
      two: issue(1, { pullRequests: [pullRequest(1, 'a'), pullRequest(2, 'b')] }),
      fork: issue(1, { pullRequests: [pullRequest(1, 'a', DEV, { isCrossRepository: true })] }),
    }))
    const judged = whenStepSync('それぞれを PR 中かどうかで判定する', () => ({
      single: isInReview(facts.single),
      none: isInReview(facts.none),
      closed: isInReview(facts.closed),
      two: isInReview(facts.two),
      fork: isInReview(facts.fork),
    }))
    thenStepSync('open の PR を 1 本だけ持つ Issue だけを PR 中と判定する', () => {
      expect(judged.single).toBe(true)
      expect(judged.none).toBe(false)
      expect(judged.closed).toBe(false)
      expect(judged.two).toBe(false)
      expect(judged.fork).toBe(false)
    })
  })

  it('ドラフトの PR を持つ Issue と、open と closed の PR を 1 本ずつ持つ Issue は、PR 中と判定する', async () => {
    await explains('PR 中に数える境界の場合の、`isInReview` のテストです。ドラフトの PR を持つ Issue と、open と closed の PR を 1 本ずつ持つ Issue が、どちらも PR 中になることを確認します。')
    const facts = givenStepSync('ドラフトの PR を持つ Issue と、open と closed の PR を 1 本ずつ持つ Issue がある', () => ({
      draft: issue(1, { pullRequests: [pullRequest(1, 'a', DEV, { isDraft: true })] }),
      openAndClosed: issue(1, { pullRequests: [pullRequest(1, 'a'), pullRequest(2, 'b', DEV, { state: 'closed' })] }),
    }))
    const judged = whenStepSync('それぞれを PR 中かどうかで判定する', () => ({
      draft: isInReview(facts.draft),
      openAndClosed: isInReview(facts.openAndClosed),
    }))
    thenStepSync('どちらも PR 中と判定する', () => {
      expect(judged.draft).toBe(true)
      expect(judged.openAndClosed).toBe(true)
    })
  })

  it('ブランチか PR のどちらかが存在する Issue は、着手済みと判定する', async () => {
    await explains('Issue に着手した跡があるかを判定する、`hasStarted` のテストです。ブランチと PR の両方が存在しない場合は偽、どちらかが存在する場合は真になることを確認します。')
    const facts = givenStepSync('ブランチと PR を持たない Issue と、ブランチだけの Issue と、PR だけの Issue がある', () => ({
      none: issue(1),
      branchOnly: issue(1, { branches: ['a'] }),
      pullRequestOnly: issue(1, { pullRequests: [pullRequest(1, 'a')] }),
    }))
    const judged = whenStepSync('それぞれを着手済みかどうかで判定する', () => ({
      none: hasStarted(facts.none),
      branchOnly: hasStarted(facts.branchOnly),
      pullRequestOnly: hasStarted(facts.pullRequestOnly),
    }))
    thenStepSync('ブランチか PR を持つ Issue だけを着手済みと判定する', () => {
      expect(judged.none).toBe(false)
      expect(judged.branchOnly).toBe(true)
      expect(judged.pullRequestOnly).toBe(true)
    })
  })
})

describe('judgeReadiness の順', () => {
  it('順 1: 前提の読み取りに失敗すると unreadable で blocked になる', async () => {
    await explains('前提の Issue を読み取れなかった場合の判定のテストです。読み取りが失敗した場合に、理由を `unreadable` とする `blocked` を返すことを確認します。')
    const prerequisites = givenStepSync('前提の読み取りに失敗している', (): 'read-failed' => 'read-failed')
    const readiness = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('unreadable の理由で blocked を返す', () => {
      expect(readiness).toEqual({ kind: 'blocked', stackOn: undefined, reason: { code: 'unreadable' }, needsReview: false, attention: [] })
    })
  })

  it('順 2: 輪があると cycle で blocked になる', async () => {
    await explains('前提の依存関係に循環がある場合の判定のテストです。循環を渡した場合に、理由を `cycle` とする `blocked` を返し、循環に含まれる Issue の並びを添えることを確認します。')
    const input = givenStepSync('PR 中の前提が 1 件と、a から b を経て a に戻る循環がある', () => ({ prerequisites: [reviewing(1)], cycle: ['a', 'b', 'a'] }))
    const readiness = whenStepSync('準備の状態を判定する', () => judge(input.prerequisites, { cycle: input.cycle }))
    thenStepSync('cycle の理由に循環の並びを添えて返す', () => {
      expect(readiness.reason).toEqual({ code: 'cycle', cycle: ['a', 'b', 'a'] })
    })
  })

  it('順 3: 閉じて済んでいない前提があると closed-unmerged で blocked になる', async () => {
    await explains('閉じられたが merge されていない前提がある場合の判定のテストです。そのような前提が含まれる場合に、理由を `closed-unmerged` とする `blocked` を返し、見直しが必要になることを確認します。')
    const prerequisites = givenStepSync('閉じて済んでいない前提と、PR 中の前提がある', () => [closedPrerequisite(), reviewing(2)])
    const result = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('closed-unmerged の理由で blocked を返し、見直しを求める', () => {
      expect(result.kind).toBe('blocked')
      expect(result.reason).toEqual({ code: 'closed-unmerged', issues: [reference(1)] })
      expect(result.needsReview).toBe(true)
    })
  })

  it('順 4: 済んでいない merge の前提があると waits-merge で blocked になり、理由を添える', async () => {
    await explains('merge を待つ前提がある場合の判定のテストです。merge を待つ前提が済んでいない場合に、理由を `waits-merge` とする `blocked` を返し、添えた理由の文を含めることを確認します。')
    const prerequisites = givenStepSync('merge を待つ前提と、PR 中の前提がある', () => [reviewingMerge(1, '理由'), reviewing(2)])
    const result = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('waits-merge の理由に前提の理由の文を添えて返す', () => {
      expect(result.reason).toEqual({ code: 'waits-merge', issues: [{ issue: reference(1), reason: '理由' }] })
      expect(result.needsReview).toBe(false)
    })
  })

  it('順 5: 前提が無ければ startable になる', async () => {
    await explains('前提が存在しない場合の判定のテストです。前提が 1 件もない場合に、`startable` を返すことを確認します。')
    const prerequisites = givenStepSync('前提が 1 件も無い', () => new Array<Prerequisite>())
    const readiness = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('startable を返す', () => {
      expect(readiness).toEqual({ kind: 'startable', stackOn: undefined, reason: undefined, needsReview: false, attention: [] })
    })
  })

  it('順 6: 別のリポジトリの前提があると、other-repository で blocked になる', async () => {
    await explains('別のリポジトリの前提がある場合の判定のテストです。別のリポジトリの Issue が前提に含まれる場合、理由を `other-repository` とする `blocked` を返すことを確認します。')
    const prerequisites = givenStepSync('別のリポジトリの前提と、PR 中の前提がある', () => [reviewing(1, DEV, {}, otherRepository), reviewing(2)])
    const result = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('other-repository の理由で blocked を返す', () => {
      expect(result.reason).toEqual({ code: 'other-repository', issues: [reference(1, otherRepository)] })
    })
  })

  it('順 6: 前提の Issue が同じリポジトリでも、その PR が別のリポジトリにあると other-repository で blocked になる', async () => {
    await explains('前提の PR だけが別のリポジトリにある場合の判定のテストです。前提の Issue が同じリポジトリでも、その PR が別のリポジトリにあれば、理由を `other-repository` とする `blocked` になることを確認します。')
    const prerequisites = givenStepSync('PR だけが別のリポジトリにある前提がある', () => {
      const facts = issue(1, { pullRequests: [pullRequest(1001, 'b1', DEV, { repository: otherRepository })] })
      return [need(facts)]
    })
    const result = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('other-repository の理由で blocked を返す', () => {
      expect(result.kind).toBe('blocked')
      expect(result.reason).toEqual({ code: 'other-repository', issues: [reference(1)] })
    })
  })

  it('順 8: 別のリポジトリの PR は、base をたどる途中の PR として扱わない', async () => {
    await explains('スタック先を決めるために base のブランチをたどる処理のテストです。head が同じ PR が別のリポジトリにある場合は、その PR をたどらず `diverged` を返すことを確認します。')
    const input = givenStepSync('前提が 2 件と、head が同じで別のリポジトリにある PR がある', () => ({
      prerequisites: [reviewing(1), reviewing(3, 'b2')],
      byHead: [pullRequest(1002, 'b2', 'b1', { repository: otherRepository })],
    }))
    const readiness = whenStepSync('準備の状態を判定する', () => judge(input.prerequisites, { byHead: input.byHead }))
    thenStepSync('diverged の理由を返す', () => {
      expect(readiness.reason?.code).toBe('diverged')
    })
  })

  it('順 6 の判定では、リポジトリ名の大文字と小文字を区別しない', async () => {
    await explains('リポジトリ名の大文字と小文字の扱いのテストです。前提のリポジトリ名が `ACME/App` のように大文字を含む場合でも、同じリポジトリとみなして `stackable` を返すことを確認します。')
    const prerequisites = givenStepSync('大文字を含むリポジトリ名の前提がある', () => {
      const upper = createRepositoryReference('ACME', 'App')
      return [reviewing(1, DEV, {}, upper)]
    })
    const readiness = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('同じリポジトリとみなして stackable を返す', () => {
      expect(readiness.kind).toBe('stackable')
    })
  })

  it.for([
    { name: '着手済みで PR が無い前提', facts: issue(1, { branches: ['x'] }), expected: 'started-without-pr' },
    { name: 'merged の PR だけの open の前提', facts: issue(1, { pullRequests: [pullRequest(1, 'x', DEV, { state: 'merged' })] }), expected: 'merged-open' },
    { name: 'merged の PR とブランチを持つ open の前提', facts: issue(1, { branches: ['x'], pullRequests: [pullRequest(1, 'x', DEV, { state: 'merged' })] }), expected: 'merged-open' },
    { name: '列が Pending で merged の PR を持つ前提', facts: issue(1, { column: 'Pending', pullRequests: [pullRequest(1, 'x', DEV, { state: 'merged' })] }), expected: 'pending' },
    { name: 'merged の PR と fork からの open の PR を持つ前提', facts: issue(1, { pullRequests: [pullRequest(1, 'x', DEV, { state: 'merged' }), pullRequest(2, 'y', DEV, { isCrossRepository: true })] }), expected: 'fork-pr' },
    { name: '未着手の前提', facts: issue(1), expected: 'not-started' },
    { name: 'PR が 2 本の前提', facts: issue(1, { pullRequests: [pullRequest(1, 'x'), pullRequest(2, 'y')] }), expected: 'multiple-prs' },
    { name: 'fork からの PR の前提', facts: issue(1, { pullRequests: [pullRequest(1, 'x', DEV, { isCrossRepository: true })] }), expected: 'fork-pr' },
    { name: '列が Pending の前提', facts: inReview(1, DEV, { column: 'Pending' }), expected: 'pending' },
  ])('順 7: $name は $expected として not-in-review になる', async ({ facts, expected }) => {
    await explains(`前提が PR 中でない場合の判定のテストです。前提の状態が \`${expected}\` と分類される場合、理由を \`not-in-review\` とする \`blocked\` を返すことを確認します。`)
    const prerequisites = givenStepSync('PR 中でない前提が 1 件ある', () => [need(facts)])
    const readiness = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('前提の状態を添えた not-in-review の理由を返す', () => {
      expect(readiness.reason).toEqual({ code: 'not-in-review', issues: [{ issue: reference(1), state: expected }] })
    })
  })

  it('順 7: PR 中でない前提をすべて一覧に含め、PR 中の前提は含めない', async () => {
    await explains('PR 中でない前提が複数ある場合の判定のテストです。未着手の前提と PR が存在しない前提を一覧に含め、PR 中の前提は含めないことを確認します。')
    const prerequisites = givenStepSync('未着手の前提と、PR 中の前提と、PR の無い前提がある', () => [unstarted(1), reviewing(2), startedOnly(3)])
    const result = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('PR 中でない前提だけを not-in-review の一覧に含める', () => {
      expect(result.reason).toEqual({
        code: 'not-in-review',
        issues: [{ issue: reference(1), state: 'not-started' }, { issue: reference(3), state: 'started-without-pr' }],
      })
    })
  })

  it('merge を待つ前提でも、PR が merged で Issue が open なら、waits-merge でなく merged-open として not-in-review になる', async () => {
    await explains('merge を待つ前提で、PR が merged のまま Issue が open の場合の判定のテストです。`waits-merge` ではなく、状態を `merged-open` とする `not-in-review` の理由で `blocked` になることを確認します。')
    const prerequisites = givenStepSync('merge を待つ前提のうち、PR の状態は merged で Issue の状態は open のものがある', () => {
      const facts = issue(1, { pullRequests: [pullRequest(1001, 'b1', DEV, { state: 'merged' })] })
      return [need(facts, 'merge', '理由')]
    })
    const readiness = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('merged-open の状態を添えた not-in-review の理由を返す', () => {
      expect(readiness.reason).toEqual({ code: 'not-in-review', issues: [{ issue: reference(1), state: 'merged-open' }] })
    })
  })

  it('merged の PR と open の PR を 1 本ずつ持つ前提は、open の PR にスタックする', async () => {
    await explains('前提が merged の PR と open の PR を 1 本ずつ持つ場合の判定のテストです。open の PR の head をスタック先とする `stackable` を返すことを確認します。')
    const prerequisites = givenStepSync('merged の PR と open の PR を 1 本ずつ持つ前提がある', () => {
      const facts = inReview(1, DEV, { pullRequests: [pullRequest(1000, 'old', DEV, { state: 'merged' }), pullRequest(1001, 'b1')] })
      return [need(facts)]
    })
    const readiness = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('open の PR の head をスタック先にした stackable を返す', () => {
      expect(readiness).toMatchObject({ kind: 'stackable', stackOn: { branch: 'b1', issue: reference(1) } })
    })
  })

  it('順 8: 前提が 1 件なら、その PR の head にスタックする', async () => {
    await explains('前提が 1 件の場合の判定のテストです。前提が PR 中の Issue 1 件だけなら、その PR の head をスタック先とする `stackable` を返すことを確認します。')
    const prerequisites = givenStepSync('PR 中の前提が 1 件ある', () => [reviewing(1)])
    const readiness = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('その PR の head をスタック先にした stackable を返す', () => {
      expect(readiness).toEqual({ kind: 'stackable', stackOn: { branch: 'b1', issue: reference(1) }, reason: undefined, needsReview: false, attention: [] })
    })
  })

  it('順 8: 3 件を逆の順で渡しても、鎖の一番上にスタックする', async () => {
    await explains('前提が鎖になっている場合の判定のテストです。3 件の前提を昇順と降順のどちらの順で渡しても、鎖の一番上の PR の head をスタック先にすることを確認します。')
    const { one, two, three } = givenStepSync('PR が鎖になった 3 件の前提がある', () => {
      const one = inReview(1)
      const two = inReview(2, 'b1')
      const three = inReview(3, 'b2')
      return { one, two, three }
    })
    const stackOns = whenStepSync('前提を昇順と降順に並べて、それぞれ判定する', () => {
      return [[one, two, three], [three, two, one]].map(order => judge(order.map(value => need(value))).stackOn)
    })
    thenStepSync('どちらも鎖の一番上の PR の head をスタック先にする', () => {
      for (const stackOn of stackOns) {
        expect(stackOn).toEqual({ branch: 'b3', issue: reference(3) })
      }
    })
  })

  it('順 8: 間接の前提を挟む鎖にもスタックできる', async () => {
    await explains('前提の間に、前提に含まれない Issue の PR が挟まる場合の判定のテストです。間接の PR を渡した場合に、鎖がつながっているとみなし、一番上の前提の head をスタック先にすることを確認します。')
    const input = givenStepSync('前提が 2 件と、その間をつなぐ間接の PR がある', () => ({
      prerequisites: [need(inReview(1)), need(inReview(3, 'b2'))],
      byHead: [pullRequest(1002, 'b2', 'b1')],
    }))
    const result = whenStepSync('準備の状態を判定する', () => judge(input.prerequisites, { byHead: input.byHead }))
    thenStepSync('一番上の前提の head をスタック先にする', () => {
      expect(result.stackOn).toEqual({ branch: 'b3', issue: reference(3) })
    })
  })

  it('順 8: 間接の PR が存在しないと、鎖が切れて diverged になる', async () => {
    await explains('前提の間をつなぐ PR が存在しない場合の判定のテストです。base をたどっても前提どうしがつながらないため、理由を `diverged` とする `blocked` を返すことを確認します。')
    const prerequisites = givenStepSync('間をつなぐ PR が存在しない前提が 2 件ある', () => [reviewing(1), reviewing(3, 'b2')])
    const readiness = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('diverged の理由を返す', () => {
      expect(readiness.reason).toEqual({ code: 'diverged', issues: [reference(1), reference(3)] })
    })
  })

  it('順 8: base がどちらも開発ブランチの 2 本は diverged になる', async () => {
    await explains('前提が 2 件とも開発ブランチを base にしている場合の判定のテストです。1 本の鎖にならないため、理由を `diverged` とする `blocked` を返すことを確認します。')
    const prerequisites = givenStepSync('base がどちらも開発ブランチの前提が 2 件ある', () => [reviewing(1), reviewing(2)])
    const result = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('diverged の理由で blocked を返す', () => {
      expect(result.kind).toBe('blocked')
      expect(result.reason).toEqual({ code: 'diverged', issues: [reference(1), reference(2)] })
    })
  })

  it('順 8: base をたどる途中で輪になっても止まり、開発ブランチに届かない列は diverged になる', async () => {
    await explains('base をたどる途中で循環する場合の判定のテストです。たどる処理が止まり、開発ブランチに届かない前提について、理由を `diverged` とする `blocked` を返すことを確認します。')
    const prerequisites = givenStepSync('base が互いを指して輪になる前提が 2 件ある', () => [reviewing(1, 'b2'), reviewing(2, 'b1')])
    const result = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('diverged の理由で blocked を返す', () => {
      expect(result.kind).toBe('blocked')
      expect(result.reason).toEqual({ code: 'diverged', issues: [reference(1), reference(2)] })
    })
  })

  const untraversed: readonly { readonly name: string, readonly over: Partial<IssuePullRequest> }[] = [
    { name: 'merged の PR', over: { state: 'merged' } },
    { name: 'closed の PR', over: { state: 'closed' } },
    { name: 'fork からの PR', over: { isCrossRepository: true } },
  ]
  it.for(untraversed)('順 8: head が同じ $name は、base をたどる先にしない', async ({ over }) => {
    await explains('base のブランチをたどる処理のテストです。head が同じ PR が merged や closed、fork からの PR なら、たどらず `diverged` になることを確認します。')
    const prerequisites = givenStepSync('前提が 2 件と、head が同じ PR がある', () => [reviewing(1), reviewing(3, 'b2')])
    const outcomes = whenStepSync('その PR の状態ごとに準備の状態を判定する', () => ({
      untraversed: judge(prerequisites, { byHead: [pullRequest(1002, 'b2', 'b1', over)] }),
      open: judge(prerequisites, { byHead: [pullRequest(1002, 'b2', 'b1')] }),
    }))
    thenStepSync('たどれない PR では diverged、open の PR では stackable を返す', () => {
      expect(outcomes.untraversed.reason?.code).toBe('diverged')
      expect(outcomes.open.kind).toBe('stackable')
    })
  })

  it('順 8: 開発ブランチを head に持つ PR は、スタック先の途中として通らない', async () => {
    await explains('スタック先をたどる途中の PR のテストです。開発ブランチを head に持つ PR がある場合に、その PR をたどる先にせず、`diverged` を返すことを確認します。')
    const input = givenStepSync('前提が 2 件と、開発ブランチを head に持つ PR がある', () => ({
      prerequisites: [reviewing(1), reviewing(2)],
      byHead: [pullRequest(2000, DEV, 'x')],
    }))
    const result = whenStepSync('準備の状態を判定する', () => judge(input.prerequisites, { byHead: input.byHead }))
    thenStepSync('diverged の理由を返す', () => {
      expect(result.reason?.code).toBe('diverged')
    })
  })

  it('済んだ merge の前提と、済んだ別のリポジトリの前提は、判定の対象にしない', async () => {
    await explains('済んだ前提を判定から除くことのテストです。済んだ merge の前提と別のリポジトリの前提だけなら `startable` になり、PR 中の前提が加わるとその head をスタック先にすることを確認します。')
    const { doneMerge, doneOther } = givenStepSync('済んだ merge の前提と、済んだ別のリポジトリの前提がある', () => {
      const doneMerge = need(merged(1), 'merge', '理由')
      const doneOther = need({ ...merged(2), ref: reference(2, otherRepository) })
      return { doneMerge, doneOther }
    })
    const outcomes = whenStepSync('PR 中の前提を加えない場合と加えた場合を判定する', () => ({
      onlyDone: judge([doneMerge, doneOther]),
      withReviewing: judge([doneMerge, doneOther, reviewing(3)]),
    }))
    thenStepSync('加えない場合は startable、加えた場合はその PR の head をスタック先にする', () => {
      expect(outcomes.onlyDone.kind).toBe('startable')
      expect(outcomes.withReviewing.stackOn).toEqual({ branch: 'b3', issue: reference(3) })
    })
  })

  it('前提がすべて済んでいれば startable になる', async () => {
    await explains('前提がすべて済んでいる場合の判定のテストです。済んだ前提だけを渡した場合に、`startable` を返すことを確認します。')
    const prerequisites = givenStepSync('済んだ前提だけがある', () => [donePrerequisite(1), donePrerequisite(2)])
    const readiness = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('startable を返す', () => {
      expect(readiness.kind).toBe('startable')
    })
  })
})

describe('judgeReadiness の順の優先', () => {
  it('順 2 と順 3 が同時に成り立つと、順 2 が勝つ', async () => {
    await explains('判定の順の優先のテストです。循環と、閉じて済んでいない前提が同時に成り立つ場合に、順 2 の `cycle` が優先されることを確認します。')
    const input = givenStepSync('閉じて済んでいない前提と、循環がある', () => ({ prerequisites: [closedPrerequisite()], cycle: ['a', 'a'] }))
    const readiness = whenStepSync('準備の状態を判定する', () => judge(input.prerequisites, { cycle: input.cycle }))
    thenStepSync('cycle の理由を返す', () => {
      expect(readiness.reason?.code).toBe('cycle')
    })
  })

  it('順 3 と順 4 が同時に成り立つと、順 3 が勝つ', async () => {
    await explains('判定の順の優先のテストです。閉じて済んでいない前提と、merge を待つ前提が同時に成り立つ場合に、順 3 の `closed-unmerged` が優先されることを確認します。')
    const prerequisites = givenStepSync('閉じて済んでいない前提と、merge を待つ前提がある', () => [closedPrerequisite(), reviewingMerge(2, 'r')])
    const readiness = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('closed-unmerged の理由を返す', () => {
      expect(readiness.reason?.code).toBe('closed-unmerged')
    })
  })

  it('順 4 と順 6 が同時に成り立つと、順 4 が勝つ', async () => {
    await explains('判定の順の優先のテストです。merge を待つ前提と、別のリポジトリの前提が同時に成り立つ場合に、順 4 の `waits-merge` が優先されることを確認します。')
    const prerequisites = givenStepSync('別のリポジトリの前提と、merge を待つ前提がある', () => [reviewing(1, DEV, {}, otherRepository), reviewingMerge(2, 'r')])
    const readiness = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('waits-merge の理由を返す', () => {
      expect(readiness.reason?.code).toBe('waits-merge')
    })
  })

  it('順 6 と順 7 が同時に成り立つと、順 6 が勝つ', async () => {
    await explains('判定の順の優先のテストです。別のリポジトリの前提と、未着手の前提が同時に成り立つ場合に、順 6 の `other-repository` が優先されることを確認します。')
    const prerequisites = givenStepSync('別のリポジトリの前提と、未着手の前提がある', () => [reviewing(1, DEV, {}, otherRepository), unstarted(2)])
    const readiness = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('other-repository の理由を返す', () => {
      expect(readiness.reason?.code).toBe('other-repository')
    })
  })

  it('順 7 と順 8 が同時に成り立つと、順 7 が勝つ', async () => {
    await explains('判定の順の優先のテストです。PR 中でない前提と、スタック先が複数になる前提が同時に成り立つ場合に、順 7 の `not-in-review` が優先されることを確認します。')
    const prerequisites = givenStepSync('未着手の前提と、スタック先が複数になる PR 中の前提がある', () => [unstarted(1), reviewing(2), reviewing(3)])
    const readiness = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('not-in-review の理由を返す', () => {
      expect(readiness.reason?.code).toBe('not-in-review')
    })
  })
})

describe('judgeReadiness の見直しと注記', () => {
  it('順 1 では見直しは要らず、順 2 で止まっても閉じて済んでいない前提があれば要る', async () => {
    await explains('見直しが必要かどうかの判定のテストです。前提の読み取りに失敗した場合は不要で、循環で止まった場合も、閉じて済んでいない前提があれば必要になることを確認します。')
    const inputs = givenStepSync('閉じて済んでいない前提と、PR 中の前提と、循環がある', () => ({
      closed: [closedPrerequisite()],
      reviewing: [reviewing(1)],
      cycle: ['a', 'a'],
    }))
    const judged = whenStepSync('見直しの要否を判定する', () => ({
      readFailed: judge('read-failed').needsReview,
      closedWithCycle: judge(inputs.closed, { cycle: inputs.cycle }).needsReview,
      reviewingWithCycle: judge(inputs.reviewing, { cycle: inputs.cycle }).needsReview,
    }))
    thenStepSync('閉じて済んでいない前提があるときだけ見直しを求める', () => {
      expect(judged.readFailed).toBe(false)
      expect(judged.closedWithCycle).toBe(true)
      expect(judged.reviewingWithCycle).toBe(false)
    })
  })

  it('前提がすべて済んでいれば、見直しは要らない', async () => {
    await explains('前提がすべて済んでいる場合の、見直しの要否のテストです。済んだ前提だけの場合に、見直しが不要になることを確認します。')
    const prerequisites = givenStepSync('済んだ前提だけがある', () => [donePrerequisite(1)])
    const result = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('見直しを求めない', () => {
      expect(result.needsReview).toBe(false)
    })
  })

  it('ラベルが Needs Attention の前提は、注記に含め、判定の区分は変えない', async () => {
    await explains('前提のラベルが `Needs Attention` の場合の注記のテストです。済んでいない前提は注記に含め、済んだ前提と読み取りに失敗した場合は含めず、どの場合も判定の区分は変えないことを確認します。')
    const { flagged, flaggedDone, done } = givenStepSync('ラベルが Needs Attention の前提が、PR 中と済んだ状態で 1 件ずつある', () => {
      const flagged = inReview(1, DEV, { label: 'Needs Attention' })
      const flaggedDone = need({ ...merged(2), label: 'Needs Attention' })
      const done = donePrerequisite(3)
      return { flagged, flaggedDone, done }
    })
    const outcomes = whenStepSync('済んだ前提だけの場合と、PR 中の前提の場合と、読み取りに失敗した場合を判定する', () => ({
      startable: judge([flaggedDone, done]),
      stackable: judge([need(flagged)]),
      readFailed: judge('read-failed'),
    }))
    thenStepSync('済んでいない前提だけを注記に含め、区分は変えない', () => {
      expect(outcomes.startable.kind).toBe('startable')
      expect(outcomes.startable.attention).toEqual([])
      expect(outcomes.stackable.kind).toBe('stackable')
      expect(outcomes.stackable.attention).toEqual([reference(1)])
      expect(outcomes.readFailed.attention).toEqual([])
    })
  })

  it('blocked の場合も、済んでいない前提のラベルが Needs Attention なら注記に含める', async () => {
    await explains('`blocked` の場合の注記のテストです。済んでいない前提のラベルが `Needs Attention` なら、`blocked` の理由とは別に、その前提を注記に含めることを確認します。')
    const prerequisites = givenStepSync('ラベルが Needs Attention で未着手の前提と、PR 中の前提がある', () => {
      const flagged = need(issue(1, { label: 'Needs Attention' }))
      return [flagged, reviewing(2)]
    })
    const result = whenStepSync('準備の状態を判定する', () => judge(prerequisites))
    thenStepSync('blocked の理由とは別に、その前提を注記に含める', () => {
      expect(result.kind).toBe('blocked')
      expect(result.reason?.code).toBe('not-in-review')
      expect(result.attention).toEqual([reference(1)])
    })
  })
})

const nonTaskKinds: readonly { readonly kind: IssueWorkKind }[] = [{ kind: 'epic' }, { kind: 'tracker' }]

describe('Epic と Tracker', () => {
  it.for(nonTaskKinds)('$kind には判定を返さない', async ({ kind }) => {
    await explains('Epic と Tracker の判定のテストです。対象の種別が `epic` または `tracker` の場合に、判定の結果を返さず `undefined` になることを確認します。')
    const target = givenStepSync(`種別が ${kind} の Issue がある`, () => issue(1, { kind }))
    const result = whenStepSync('準備の状態を判定する', () => judgeReadiness({ target, prerequisites: [], cycle: undefined, pullRequestsByHead: new Map(), developmentBranch: DEV }))
    thenStepSync('判定の結果を返さない', () => {
      expect(result).toBeUndefined()
    })
  })
})

function phase(key: string, ...prerequisites: readonly (readonly [string, Wait?])[]): PlannedPhase {
  return { key, prerequisites: prerequisites.map(([name, wait = 'stack']) => ({ key: name, wait })) }
}

function planned(phases: readonly PlannedPhase[]): ReadonlyMap<string, Progression> {
  const plan = planProgression(phases)
  if (plan.kind === 'cycle') throw new Error('unexpected cycle')
  return plan.progressions
}

const quickstart = [
  phase('phase1'),
  phase('phase2', ['phase1']),
  phase('phase3', ['phase2']),
  phase('phase4', ['phase2']),
  phase('phase5', ['phase3'], ['phase4', 'merge']),
]

describe('planProgression', () => {
  it('前提が存在しなければ alone になり、merge の前提があれば他の前提の形を問わず wait-merge になる', async () => {
    await explains('フェーズの進め方を決める `planProgression` のテストです。前提を持たないフェーズは `alone`、merge を待つ前提を持つフェーズは `wait-merge` になることを確認します。')
    const phases = givenStepSync('前提を持たないフェーズと、merge を待つ前提を持つフェーズがある', () => [phase('a'), phase('b', ['a'], ['c', 'merge']), phase('c'), phase('d', ['a', 'merge'])])
    const progressions = whenStepSync('進め方を決める', () => planned(phases))
    thenStepSync('前提の無いフェーズは alone、merge の前提を持つフェーズは wait-merge になる', () => {
      expect(progressions.get('a')).toEqual({ kind: 'alone' })
      expect(progressions.get('b')).toEqual({ kind: 'wait-merge' })
      expect(progressions.get('d')).toEqual({ kind: 'wait-merge' })
    })
  })

  it('前提が 1 つなら、その前提にスタックする', async () => {
    await explains('前提が 1 つのフェーズのテストです。前提が 1 つだけの場合に、その前提の上にスタックする進め方（`stack`）になることを確認します。')
    const phases = givenStepSync('前提を 1 つだけ持つフェーズがある', () => [phase('a'), phase('b', ['a'])])
    const progressions = whenStepSync('進め方を決める', () => planned(phases))
    thenStepSync('その前提にスタックする', () => {
      expect(progressions.get('b')).toEqual({ kind: 'stack', on: 'a' })
    })
  })

  it('互いに依存しない 2 件の前提は join になる', async () => {
    await explains('前提が 2 つで、互いに依存しない場合のテストです。どちらの前提からも他方へ届かない場合に、進め方が `join` になることを確認します。')
    const phases = givenStepSync('互いに依存しない 2 つの前提を持つフェーズがある', () => [phase('a'), phase('b'), phase('c', ['a'], ['b'])])
    const progressions = whenStepSync('進め方を決める', () => planned(phases))
    thenStepSync('join になる', () => {
      expect(progressions.get('c')).toEqual({ kind: 'join' })
    })
  })

  it('前提の一方がもう一方に依存している場合は、依存している側の前提にスタックする', async () => {
    await explains('前提どうしに依存関係がある場合のテストです。一方の前提が他方に依存している場合、依存している側の前提の上へスタックする進め方になることを確認します。')
    const phases = givenStepSync('一方の前提が他方に依存する 2 つの前提を持つフェーズがある', () => [phase('a'), phase('b', ['a']), phase('c', ['a'], ['b'])])
    const progressions = whenStepSync('進め方を決める', () => planned(phases))
    thenStepSync('依存している側の前提にスタックする', () => {
      expect(progressions.get('c')).toEqual({ kind: 'stack', on: 'b' })
    })
  })

  it('既存の Issue を経由して依存している前提にも、スタックする', async () => {
    await explains('前提の依存が既存の Issue を経由する場合のテストです。フェーズ `b` が `a` と既存の Issue の両方を前提にし、`a` が既存の Issue に依存しているときに、`a` の上にスタックすることを確認します。')
    const phases = givenStepSync('既存の Issue を経由して依存する前提を持つフェーズがある', () => [phase('a', ['acme/app/9']), phase('b', ['a'], ['acme/app/9'])])
    const progressions = whenStepSync('進め方を決める', () => planned(phases))
    thenStepSync('経由して依存している前提にスタックする', () => {
      expect(progressions.get('b')).toEqual({ kind: 'stack', on: 'a' })
    })
  })

  it('merge を待つ依存は、前提どうしの依存関係の判定に使わない', async () => {
    await explains('merge を待つ依存の扱いのテストです。merge を待つ依存は、前提どうしが届くかどうかの判定に使わず、進め方が `join` になることを確認します。')
    const phases = givenStepSync('merge を待つ依存を含む 3 つのフェーズがある', () => [phase('a'), phase('b', ['a', 'merge']), phase('c', ['a'], ['b'])])
    const progressions = whenStepSync('進め方を決める', () => planned(phases))
    thenStepSync('merge を待つ依存を除いて join になる', () => {
      expect(progressions.get('c')).toEqual({ kind: 'join' })
    })
  })

  it('循環があれば、進め方を返さずに循環を返す', async () => {
    await explains('依存関係に循環がある場合のテストです。進め方を返さず、`cycle` の種別と、循環に含まれるフェーズの並びを返すことを確認します。')
    const phases = givenStepSync('互いを前提にする 2 つのフェーズがある', () => [phase('a', ['b']), phase('b', ['a'])])
    const plan = whenStepSync('進め方を決める', () => planProgression(phases))
    thenStepSync('進め方でなく循環を返す', () => {
      expect(plan).toEqual({ kind: 'cycle', cycle: ['a', 'b', 'a'] })
    })
  })

  it('quickstart の 5 フェーズの進め方を出す', async () => {
    await explains('5 つのフェーズからなる例（quickstart）の進め方のテストです。最初のフェーズが `alone`、途中の 3 つがそれぞれの前提へのスタック、最後のフェーズが `wait-merge` になることを確認します。')
    const phases = givenStepSync('quickstart の 5 フェーズがある', () => quickstart)
    const progressions = whenStepSync('進め方を決める', () => planned(phases))
    thenStepSync('最初は alone、途中の 3 つは前提へのスタック、最後は wait-merge になる', () => {
      expect([...progressions]).toEqual([
        ['phase1', { kind: 'alone' }],
        ['phase2', { kind: 'stack', on: 'phase1' }],
        ['phase3', { kind: 'stack', on: 'phase2' }],
        ['phase4', { kind: 'stack', on: 'phase2' }],
        ['phase5', { kind: 'wait-merge' }],
      ])
    })
  })
})

describe('stackChains', () => {
  it('quickstart の 5 フェーズは、枝分かれして 2 本のスタックの並びになる', async () => {
    await explains('スタックの並びを求める `stackChains` のテストです。5 つのフェーズの例で、枝分かれした 2 本の並び（`phase1 -> phase2 -> phase3` と `phase1 -> phase2 -> phase4`）を返すことを確認します。')
    const phases = givenStepSync('quickstart の 5 フェーズがある', () => quickstart)
    const progressions = givenStepSync('それぞれの進め方を決めてある', () => planned(phases))
    const chains = whenStepSync('スタックの並びを求める', () => stackChains(progressions).map(chain => chain.join(' -> ')))
    thenStepSync('枝分かれした 2 本の並びを返す', () => {
      expect(chains).toEqual([
        'phase1 -> phase2 -> phase3',
        'phase1 -> phase2 -> phase4',
      ])
    })
  })

  it('stack の循環があっても処理が止まり、循環の外の並びだけを返す', async () => {
    await explains('スタックの並びに循環がある場合のテストです。循環に含まれるフェーズを除き、循環の外の並びだけを返して、処理が止まらないことを確認します。')
    const progressions = givenStepSync('stack の循環と、循環の外の並びがある', () => new Map<string, Progression>([
      ['x', { kind: 'stack', on: 'y' }],
      ['y', { kind: 'stack', on: 'x' }],
      ['b', { kind: 'stack', on: 'a' }],
    ]))
    const chains = whenStepSync('スタックの並びを求める', () => stackChains(progressions))
    thenStepSync('循環の外の並びだけを返す', () => {
      expect(chains).toEqual([['a', 'b']])
    })
  })

  it('スタック先を持つフェーズが存在しなければ、並びを返さない', async () => {
    await explains('スタック先を持たないフェーズだけの場合のテストです。スタックするフェーズが存在しない場合に、空の配列を返すことを確認します。')
    const progressions = givenStepSync('スタック先を持つフェーズが存在しない', () => planned([phase('a'), phase('b', ['a', 'merge']), phase('c', ['a'], ['b'])]))
    const chains = whenStepSync('スタックの並びを求める', () => stackChains(progressions))
    thenStepSync('空の配列を返す', () => {
      expect(chains).toEqual([])
    })
  })

  it('スタック先が既存の Issue なら、その Issue から始まる並びを返す', async () => {
    await explains('スタック先が既存の Issue の場合のテストです。既存の Issue を先頭にした並びを返すことを確認します。')
    const progressions = givenStepSync('スタック先が既存の Issue のフェーズがある', () => planned([phase('a', ['acme/app/9']), phase('b', ['a'])]))
    const chains = whenStepSync('スタックの並びを求める', () => stackChains(progressions))
    thenStepSync('既存の Issue から始まる並びを返す', () => {
      expect(chains).toEqual([['acme/app/9', 'a', 'b']])
    })
  })
})

function expectedOutcome(progression: Progression | undefined, heads: ReadonlyMap<string, string>): string {
  switch (progression?.kind) {
    case 'alone': { return 'startable'
    }
    case 'wait-merge': { return 'waits-merge'
    }
    case 'join': { return 'diverged'
    }
    case 'stack': { return `stackable:${heads.get(progression.on) ?? ''}`
    }
    case undefined: { return 'missing'
    }
  }
}

describe('進め方と判定の一致', () => {
  // 同じリポの入力だけで、すべての前提を PR 中と置いて判定する。PR の base は、スタック先の head にそろえる
  const cases: readonly { readonly name: string, readonly phases: readonly PlannedPhase[] }[] = [
    { name: 'quickstart の 5 フェーズ', phases: quickstart },
    { name: 'join を含む並び', phases: [phase('a'), phase('b'), phase('c', ['a'], ['b']), phase('d', ['a'])] },
    { name: '間接の前提を付けた並び', phases: [phase('a'), phase('b', ['a']), phase('c', ['a'], ['b'])] },
    { name: 'merge の辺を届くかの判定に使わない並び', phases: [phase('a'), phase('b', ['a', 'merge']), phase('c', ['a'], ['b'])] },
    { name: '既存の Issue を経由して届く並び', phases: [phase('a', ['acme/app/9']), phase('b', ['a'], ['acme/app/9'])] },
  ]

  it.for(cases)('$name では、判定の結果が進め方と一致する', async ({ phases }) => {
    await explains('進め方と判定の結果が一致することのテストです。すべての前提を PR 中として判定した結果が、フェーズの進め方から期待する結果と、複数の並びで一致することを確認します。')
    const { progressions, heads, facts, byHead } = givenStepSync('すべての前提が PR 中の Issue と、フェーズごとの進め方がある', () => {
      const progressions = planned(phases)
      // フェーズに無いキー（既存の Issue、`acme/app/9`）は、末尾の数字を番号にして PR 中に置く
      const numbers = new Map(phases.map((value, index) => [value.key, index + 1]))
      const prerequisiteKeys = phases.flatMap(value => value.prerequisites)
      for (const { key } of prerequisiteKeys) {
        if (!numbers.has(key)) numbers.set(key, Number(key.split('/').at(-1)))
      }
      const heads = new Map([...numbers].map(([key, number]) => [key, `b${String(number)}`]))
      const facts = new Map([...numbers].map(([key, number]) => {
        const progression = progressions.get(key)
        return [key, inReview(number, progression?.kind === 'stack' ? heads.get(progression.on) : DEV)]
      }))
      const byHead = [...numbers].flatMap(([key]) => facts.get(key)?.pullRequests ?? [])
      return { progressions, heads, facts, byHead }
    })
    const actual = whenStepSync('フェーズごとに準備の状態を判定する', () => phases.map((value) => {
      const prerequisites = value.prerequisites.map(({ key, wait }) => need(facts.get(key) ?? issue(0), wait, 'r'))
      const result = judge(prerequisites, { target: facts.get(value.key) ?? issue(0), byHead })
      return result.kind === 'stackable' ? `stackable:${result.stackOn?.branch ?? ''}` : (result.reason?.code ?? result.kind)
    }))
    thenStepSync('進め方から期待する結果と一致する', () => {
      expect(actual).toEqual(phases.map(value => expectedOutcome(progressions.get(value.key), heads)))
    })
  })
})

function edges(entries: readonly (readonly [string, readonly string[]])[]): ReadonlyMap<string, readonly string[]> {
  return new Map(entries)
}

describe('findCycle', () => {
  it('3 つのノードがつながる循環を、始点を末尾にも置いて返す', async () => {
    await explains('循環を探す `findCycle` のテストです。3 つのノードがつながる循環を、始点を末尾にも置いた並びで返すことを確認します。')
    const graph = givenStepSync('3 つのノードをたどる循環がある', () => edges([['a', ['b']], ['b', ['c']], ['c', ['a']]]))
    const cycle = whenStepSync('循環を探す', () => findCycle(graph))
    thenStepSync('始点を末尾にも置いた並びを返す', () => {
      expect(cycle).toEqual(['a', 'b', 'c', 'a'])
    })
  })

  it('自分自身への依存は、長さ 1 の循環になる', async () => {
    await explains('自分自身へ依存する場合の、`findCycle` のテストです。自分自身を指すノードが、同じキーを 2 回並べた循環になることを確認します。')
    const graph = givenStepSync('自分自身に依存するノードがある', () => edges([['a', ['a']]]))
    const cycle = whenStepSync('循環を探す', () => findCycle(graph))
    thenStepSync('同じキーを 2 回並べた循環を返す', () => {
      expect(cycle).toEqual(['a', 'a'])
    })
  })

  it('循環が存在しなければ undefined を返す', async () => {
    await explains('循環が存在しない場合の、`findCycle` のテストです。循環を持たない入力と空の入力で、`undefined` を返すことを確認します。')
    const graphs = givenStepSync('循環を持たない入力と、空の入力がある', () => ({
      acyclic: edges([['a', ['b', 'c']], ['b', ['c']], ['c', []]]),
      empty: edges([]),
    }))
    const cycles = whenStepSync('それぞれの循環を探す', () => ({
      acyclic: findCycle(graphs.acyclic),
      empty: findCycle(graphs.empty),
    }))
    thenStepSync('どちらも undefined を返す', () => {
      expect(cycles.acyclic).toBeUndefined()
      expect(cycles.empty).toBeUndefined()
    })
  })

  it('循環の外から入る依存でも、その循環を見つける', async () => {
    await explains('循環の途中から入る場合の、`findCycle` のテストです。始点が循環に含まれず、途中から循環に入る依存でも、その循環を返すことを確認します。')
    const graph = givenStepSync('始点が循環の外にあり、途中から循環に入る依存がある', () => edges([['a', ['b']], ['b', ['c']], ['c', ['d']], ['d', ['b']]]))
    const cycle = whenStepSync('循環を探す', () => findCycle(graph))
    thenStepSync('途中から入った循環を返す', () => {
      expect(cycle).toEqual(['b', 'c', 'd', 'b'])
    })
  })

  it('入力の順を変えても、始点がキーの最小の同じ輪を返す', async () => {
    await explains('入力の順が異なる場合の、`findCycle` のテストです。同じ循環を入力の順を入れ替えて渡しても、キーが最小のノードを始点にした同じ並びを返すことを確認します。')
    const { forward, backward } = givenStepSync('順を入れ替えた同じ循環が 2 通りある', () => {
      const forward = edges([['c', ['a']], ['a', ['b']], ['b', ['c']]])
      const backward = edges([['b', ['c']], ['a', ['b']], ['c', ['a']]])
      return { forward, backward }
    })
    const cycles = whenStepSync('それぞれの循環を探す', () => ({ forward: findCycle(forward), backward: findCycle(backward) }))
    thenStepSync('どちらもキーが最小のノードを始点にした同じ並びを返す', () => {
      expect(cycles.forward).toEqual(['a', 'b', 'c', 'a'])
      expect(cycles.backward).toEqual(['a', 'b', 'c', 'a'])
    })
  })

  it('依存先のキーが表に存在しなくても、処理できる', async () => {
    await explains('依存先が入力の表に存在しない場合の、`findCycle` のテストです。依存先のキーが表に含まれなくても、例外を発生させず `undefined` を返すことを確認します。')
    const graph = givenStepSync('依存先のキーが表に存在しない入力がある', () => edges([['a', ['x']]]))
    const cycle = whenStepSync('循環を探す', () => findCycle(graph))
    thenStepSync('例外を発生させず undefined を返す', () => {
      expect(cycle).toBeUndefined()
    })
  })
})

function prReadout(number: number, head: string, over: Partial<PullRequestReadout> = {}, repository: RepositoryReference = repository_): PullRequestReadout {
  return { repository, number, state: 'OPEN', headRefName: head, baseRefName: DEV, isDraft: false, isCrossRepository: false, ...over }
}

function issueReadout(number: number, over: Partial<IssueReadout> = {}): IssueReadout {
  return {
    id: `id${String(number)}`,
    repository: repository_,
    number,
    state: 'OPEN',
    title: `Issue ${String(number)}`,
    issueType: 'Task',
    subIssuesTotal: 0,
    projectFieldValues: [],
    linkedBranches: [],
    closingPullRequests: [],
    ...over,
  }
}

function readout(blockers: IssuePrerequisitesReadout['blockedBy'], target: Partial<IssueReadout> = {}): IssuePrerequisitesReadout {
  return { issue: { ...issueReadout(100, target), body: '', parent: JSON_NULL }, blockedBy: blockers }
}

const options = { columnFieldId: 'f1', labelFieldName: 'Status' }
const absent: WaitsForMergeReadout = { kind: 'absent' }

function kindOf(over: Partial<IssueReadout>): string {
  return toIssueFacts(readout({ kind: 'ok', issues: [] }, over), absent, options).target.kind
}

describe('toIssueFacts', () => {
  it('読み取った Issue と PR の状態から、済んだ・PR 中・着手済みの判定に使う値を作成する', async () => {
    await explains('読み取った前提の Issue を、判定用の値に変換する `toIssueFacts` のテストです。merged の PR を持つ closed の Issue、ドラフトの PR を持つ Issue、closed の PR を持つ Issue が、それぞれ期待どおりの状態になることを確認します。')
    const input = givenStepSync('merged の PR を持つ closed の Issue と、ドラフトの PR を持つ Issue と、closed の PR を持つ Issue がある', () => {
      const blocker = issueReadout(1, {
        state: 'CLOSED',
        linkedBranches: [{ name: 'b1', pullRequests: [prReadout(11, 'b1', { state: 'MERGED' })] }],
      })
      const open = issueReadout(2, { closingPullRequests: [prReadout(12, 'b2', { isDraft: true })] })
      const dropped = issueReadout(3, { closingPullRequests: [prReadout(13, 'b3', { state: 'CLOSED' })] })
      return readout({ kind: 'ok', issues: [blocker, open, dropped] })
    })
    const { first, second, third } = whenStepSync('判定用の値に変換する', () => {
      const { prerequisites } = toIssueFacts(input, absent, options)
      if (prerequisites === 'read-failed') throw new Error('unexpected')
      const [first, second, third] = prerequisites.map(value => value.issue)
      return { first, second, third }
    })
    thenStepSync('それぞれ済んだ・PR 中・着手済みの状態になる', () => {
      expect(first && isClosedByMerge(first)).toBe(true)
      expect(first?.branches).toEqual(['b1'])
      expect(second && isInReview(second)).toBe(true)
      expect(second?.pullRequests[0]?.isDraft).toBe(true)
      expect(third?.pullRequests[0]?.state).toBe('closed')
      expect(third && hasStarted(third)).toBe(true)
    })
  })

  it('ボードの列・ラベル・種別と、Issue 自身の状態を、判定用の値に変換する', async () => {
    await explains('`toIssueFacts` が、ボードの列・ラベル・種別と Issue の状態を変換することのテストです。列とラベルの値が設定されている場合は `Ready` と `Todo` になり、設定されていない場合は `undefined` になることを確認します。')
    const inputs = givenStepSync('列とラベルの値を持つ closed の Issue と、値を持たない Issue がある', () => ({
      configured: readout({ kind: 'ok', issues: [] }, {
        state: 'CLOSED',
        projectFieldValues: [
          { fieldId: 'f1', fieldName: 'pecot-workflow-x', optionId: 'o1', optionName: 'Ready' },
          { fieldId: 'f2', fieldName: 'Status', optionId: 'o2', optionName: 'Todo' },
          { fieldId: 'f3', fieldName: 'Other', optionId: 'o3', optionName: 'Ignored' },
        ],
      }),
      unset: readout({ kind: 'ok', issues: [] }),
    }))
    const targets = whenStepSync('それぞれを判定用の値に変換する', () => ({
      configured: toIssueFacts(inputs.configured, absent, options).target,
      unset: toIssueFacts(inputs.unset, absent, options).target,
    }))
    thenStepSync('設定した値は変換し、設定しない列とラベルは undefined にする', () => {
      expect(targets.configured).toMatchObject({ ref: reference(100), state: 'closed', column: 'Ready', label: 'Todo', kind: 'task' })
      expect(targets.unset).toMatchObject({ column: undefined, label: undefined })
    })
  })

  it('Issue の種別から、Epic と Tracker を判別する', async () => {
    await explains('`toIssueFacts` が Issue の種別を判別することのテストです。Epic の型またはサブ Issue を持つ Issue は `epic`、タイトルが `[Tracker]` で始まる Issue は `tracker`、それ以外は `task` になることを確認します。')
    const overs = givenStepSync('Epic の型と、サブ Issue と、Tracker のタイトルを持つ Issue がある', () => ({
      epicType: { issueType: 'Epic' },
      subIssues: { issueType: JSON_NULL, subIssuesTotal: 2 },
      tracker: { title: '[Tracker] security' },
      trackerInMiddle: { title: 'about [Tracker]' },
    }))
    const kinds = whenStepSync('それぞれの種別を判別する', () => ({
      epicType: kindOf(overs.epicType),
      subIssues: kindOf(overs.subIssues),
      tracker: kindOf(overs.tracker),
      trackerInMiddle: kindOf(overs.trackerInMiddle),
    }))
    thenStepSync('Epic と Tracker を判別し、それ以外は task にする', () => {
      expect(kinds.epicType).toBe('epic')
      expect(kinds.subIssues).toBe('epic')
      expect(kinds.tracker).toBe('tracker')
      expect(kinds.trackerInMiddle).toBe('task')
    })
  })

  it('リンクしたブランチと閉じる参照の両方に現れる同じ PR は、1 本として数える', async () => {
    await explains('`toIssueFacts` が PR の重複を除くことのテストです。リンクしたブランチと閉じる参照の両方に同じ PR があり、リポジトリ名の大文字と小文字だけが異なる場合に、PR を 1 本として数えることを確認します。')
    const input = givenStepSync('リンクしたブランチと閉じる参照に、大文字と小文字だけが違う同じ PR がある', () => {
      const blocker = issueReadout(1, {
        linkedBranches: [{ name: 'b1', pullRequests: [prReadout(11, 'b1')] }],
        closingPullRequests: [prReadout(11, 'b1', { repository: createRepositoryReference('ACME', 'App') })],
      })
      return readout({ kind: 'ok', issues: [blocker] })
    })
    const prerequisites = whenStepSync('判定用の値に変換する', () => toIssueFacts(input, absent, options).prerequisites)
    thenStepSync('PR を 1 本として数える', () => {
      expect(prerequisites === 'read-failed' ? [] : prerequisites[0]?.issue.pullRequests).toHaveLength(1)
    })
  })

  it('別のリポジトリにある同じ番号の PR は、別の PR として数える', async () => {
    await explains('`toIssueFacts` が PR の重複を除くときの境界のテストです。番号と head が同じでも別のリポジトリの PR は同じ PR とみなさず、2 本として数えることを確認します。')
    const input = givenStepSync('番号と head が同じで、リポジトリが違う 2 本の PR がある', () => {
      const blocker = issueReadout(1, {
        closingPullRequests: [prReadout(11, 'b1')],
        linkedBranches: [{ name: 'b1', pullRequests: [prReadout(11, 'b1', {}, otherRepository)] }],
      })
      return readout({ kind: 'ok', issues: [blocker] })
    })
    const prerequisites = whenStepSync('判定用の値に変換する', () => toIssueFacts(input, absent, options).prerequisites)
    thenStepSync('PR を 2 本として数える', () => {
      expect(prerequisites === 'read-failed' ? [] : prerequisites[0]?.issue.pullRequests).toHaveLength(2)
    })
  })

  it('リンクしたブランチの fork からの PR は捨て、閉じる参照の fork からの PR は残す', async () => {
    await explains('`toIssueFacts` が fork からの PR を扱うことのテストです。リンクしたブランチ経由の fork からの PR は結果に含めず、閉じる参照経由の fork からの PR は含めることを確認します。')
    const input = givenStepSync('リンクしたブランチと閉じる参照に、fork からの PR がある', () => {
      const fork = prReadout(11, 'b1', { isCrossRepository: true })
      const fromBranch = issueReadout(1, { linkedBranches: [{ name: 'b1', pullRequests: [fork] }] })
      const fromClosing = issueReadout(2, { closingPullRequests: [fork] })
      return readout({ kind: 'ok', issues: [fromBranch, fromClosing] })
    })
    const prerequisites = whenStepSync('判定用の値に変換する', () => {
      const { prerequisites } = toIssueFacts(input, absent, options)
      if (prerequisites === 'read-failed') throw new Error('unexpected')
      return prerequisites
    })
    thenStepSync('リンクしたブランチ経由の PR は捨て、閉じる参照経由の PR は残す', () => {
      expect(prerequisites[0]?.issue.pullRequests).toEqual([])
      expect(prerequisites[1]?.issue.pullRequests).toHaveLength(1)
      expect(prerequisites[1]?.issue.pullRequests[0]?.isCrossRepository).toBe(true)
    })
  })

  it('Waits for merge の節に存在しない前提は stack、存在する前提は merge と理由を持つ', async () => {
    await explains('`toIssueFacts` が前提の待ち方を決めることのテストです。本文の `Waits for merge` の節に書かれていない前提は `stack`、書かれている前提は `merge` となり、節に書かれた理由も持つことを確認します。')
    const { input, waits } = givenStepSync('Waits for merge の節に書かれた前提と、書かれていない前提がある', () => {
      const body = '## Waits for merge\n\n- #2: 理由 2\n- acme/other#5: 理由 5\n'
      const blockers = [issueReadout(1), issueReadout(2), issueReadout(5, { repository: otherRepository })]
      return { input: readout({ kind: 'ok', issues: blockers }), waits: readWaitsForMerge(body, repository_) }
    })
    const result = whenStepSync('判定用の値に変換する', () => {
      const result = toIssueFacts(input, waits, options)
      if (result.prerequisites === 'read-failed') throw new Error('unexpected')
      return { ...result, prerequisites: result.prerequisites }
    })
    thenStepSync('書かれていない前提は stack、書かれた前提は merge と理由を持つ', () => {
      expect(result.prerequisites.map(({ wait, reason }) => [wait, reason])).toEqual([['stack', undefined], ['merge', '理由 2'], ['merge', '理由 5']])
      expect(result.mismatches).toEqual([])
    })
  })

  it('Waits for merge の節が不正な形式のときは、前提をすべて merge にし、判定は順 4 になる', async () => {
    await explains('`Waits for merge` の節が不正な形式の場合のテストです。前提をすべて `merge` として扱い、判定が理由を `waits-merge` とする `blocked` になることを確認します。')
    const { input, malformed } = givenStepSync('不正な形式の Waits for merge の節と、前提が 1 件ある', () => {
      const blocker = issueReadout(1, { closingPullRequests: [prReadout(11, 'b1')] })
      return {
        input: readout({ kind: 'ok', issues: [blocker] }),
        malformed: readWaitsForMerge('## Waits for merge\n\nbroken', repository_),
      }
    })
    const { result, judged } = whenStepSync('判定用の値に変換して、準備の状態を判定する', () => {
      const result = toIssueFacts(input, malformed, options)
      if (result.prerequisites === 'read-failed') throw new Error('unexpected')
      const judged = judgeReadiness({ target: result.target, prerequisites: result.prerequisites, cycle: undefined, pullRequestsByHead: new Map(), developmentBranch: DEV })
      return { result: { ...result, prerequisites: result.prerequisites }, judged }
    })
    thenStepSync('前提をすべて merge にし、waits-merge の理由を返す', () => {
      expect(result.prerequisites.map(({ wait, reason }) => [wait, reason])).toEqual([['merge', undefined]])
      expect(judged?.reason?.code).toBe('waits-merge')
    })
  })

  it('Waits for merge の節にあって blocked by に存在しない組は、判定の入力から外し、食い違いとして返す', async () => {
    await explains('`Waits for merge` の節と `blocked by` の食い違いのテストです。節に書かれていても `blocked by` に存在しない Issue は、判定の入力から除き、食い違いとして返すことを確認します。')
    const { input, waits } = givenStepSync('Waits for merge の節にあって、blocked by に存在しない Issue がある', () => {
      const body = '## Waits for merge\n\n- #2: 理由 2\n- #3: 理由 3\n'
      return { input: readout({ kind: 'ok', issues: [issueReadout(2)] }), waits: readWaitsForMerge(body, repository_) }
    })
    const result = whenStepSync('判定用の値に変換する', () => toIssueFacts(input, waits, options))
    thenStepSync('判定の入力から外し、食い違いとして返す', () => {
      expect(result.mismatches).toEqual([{ ref: reference(3), reason: '理由 3' }])
      expect(result.prerequisites).toHaveLength(1)
    })
  })

  it('前提の読み取りに失敗した場合は、read-failed を返す', async () => {
    await explains('前提の読み取りに失敗した場合のテストです。読み取りの結果が失敗のとき、`prerequisites` が `read-failed` になり、食い違いは空になることを確認します。')
    const input = givenStepSync('前提の読み取りの結果が失敗している', () => readout({ kind: 'read-failed', reason: 'null node' }))
    const result = whenStepSync('判定用の値に変換する', () => toIssueFacts(input, absent, options))
    thenStepSync('read-failed を返し、食い違いは空にする', () => {
      expect(result.prerequisites).toBe('read-failed')
      expect(result.mismatches).toEqual([])
    })
  })
})

function describeFor(prerequisites: readonly Prerequisite[], over: Parameters<typeof judge>[1] = {}): string {
  return describeReadiness(judge(prerequisites, over), prerequisites, repository_)
}

describe('describeReadiness', () => {
  it('前提が存在しなければ startable を返す', async () => {
    await explains('判定の結果を文字列にする `describeReadiness` のテストです。前提が存在しない場合に、`startable` を返すことを確認します。')
    const prerequisites = givenStepSync('前提が 1 件も無い', () => new Array<Prerequisite>())
    const description = whenStepSync('判定の結果を文字列にする', () => describeFor(prerequisites))
    thenStepSync('startable を返す', () => {
      expect(description).toBe('startable')
    })
  })

  it('スタックできる前提には、stackable on #N を返す', async () => {
    await explains('スタックできる場合の、`describeReadiness` の文字列のテストです。PR 中の前提が 1 件ある場合に、スタック先を示す `stackable on #1` を返すことを確認します。')
    const prerequisites = givenStepSync('PR 中の前提が 1 件ある', () => [reviewing(1)])
    const description = whenStepSync('判定の結果を文字列にする', () => describeFor(prerequisites))
    thenStepSync('スタック先を示す stackable on #1 を返す', () => {
      expect(description).toBe('stackable on #1')
    })
  })

  it('済んでいない前提をすべて並べ、済んだ前提は除く', async () => {
    await explains('済んでいない前提の、`describeReadiness` の文字列のテストです。済んでいない前提だけを `blocked by` に並べ、済んだ前提は含めないことを確認します。')
    const prerequisites = givenStepSync('済んだ前提と、merge を待つ前提と、PR 中の前提がある', () => [donePrerequisite(9), reviewingMerge(1, '理由'), reviewing(2)])
    const description = whenStepSync('判定の結果を文字列にする', () => describeFor(prerequisites))
    thenStepSync('済んでいない前提だけを並べる', () => {
      expect(description).toBe('blocked by #1, #2 (waits for merge)')
    })
  })

  it('closed-unmerged は、閉じて済んでいない前提を括弧の中に示す', async () => {
    await explains('閉じて済んでいない前提の、`describeReadiness` の文字列のテストです。`blocked by` に続く括弧の中に、`closed without merge` と該当の前提を示すことを確認します。')
    const prerequisites = givenStepSync('閉じて済んでいない前提と、PR 中の前提がある', () => [closedPrerequisite(), reviewing(2)])
    const description = whenStepSync('判定の結果を文字列にする', () => describeFor(prerequisites))
    thenStepSync('括弧の中に closed without merge と該当の前提を示す', () => {
      expect(description).toBe('blocked by #1, #2 (closed without merge: #1)')
    })
  })

  it('not-in-review は前提ごとの状態を示す', async () => {
    await explains('PR 中でない前提の、`describeReadiness` の文字列のテストです。未着手や PR が存在しない場合など、前提ごとの状態を括弧の中に示すことを確認します。')
    const prerequisites = givenStepSync('PR 中でない理由の違う前提が 6 件ある', () => {
      const forked = need(issue(4, { pullRequests: [pullRequest(1004, 'b4', DEV, { isCrossRepository: true })] }))
      const multiple = need(issue(5, { pullRequests: [pullRequest(1005, 'a'), pullRequest(1006, 'b')] }))
      const pending = need(inReview(6, DEV, { column: 'Pending' }))
      const mergedOpen = need(issue(7, { pullRequests: [pullRequest(1007, 'b7', DEV, { state: 'merged' })] }))
      return [unstarted(1), startedOnly(2), forked, multiple, pending, mergedOpen]
    })
    const description = whenStepSync('判定の結果を文字列にする', () => describeFor(prerequisites))
    thenStepSync('前提ごとの状態を括弧の中に示す', () => {
      expect(description).toBe(
        'blocked by #1, #2, #4, #5, #6, #7 (not in review: #1 (not started), #2 (no PR), #4 (PR from fork), #5 (multiple PRs), #6 (in Pending), #7 (PR merged, Issue open))',
      )
    })
  })

  it('別のリポジトリの前提は owner/repo#N で示す', async () => {
    await explains('別のリポジトリの前提の、`describeReadiness` の文字列のテストです。別のリポジトリの前提を `owner/repo#N` の形で示すことを確認します。')
    const prerequisites = givenStepSync('別のリポジトリの前提と、同じリポジトリの前提がある', () => [reviewing(5, DEV, {}, otherRepository), reviewing(1)])
    const description = whenStepSync('判定の結果を文字列にする', () => describeFor(prerequisites))
    thenStepSync('別のリポジトリの前提を owner/repo#N の形で示す', () => {
      expect(description).toBe('blocked by acme/other#5, #1 (other repository: acme/other#5)')
    })
  })

  it('diverged は、1 本の鎖でないことを示す', async () => {
    await explains('前提が 1 本の鎖にならない場合の、`describeReadiness` の文字列のテストです。括弧の中に `not in one chain` を示すことを確認します。')
    const prerequisites = givenStepSync('1 本の鎖にならない前提が 2 件ある', () => [reviewing(1), reviewing(2)])
    const description = whenStepSync('判定の結果を文字列にする', () => describeFor(prerequisites))
    thenStepSync('括弧の中に not in one chain を示す', () => {
      expect(description).toBe('blocked by #1, #2 (not in one chain)')
    })
  })

  it('cycle は、循環を #N の並びで示す', async () => {
    await explains('循環がある場合の、`describeReadiness` の文字列のテストです。循環を `#100 -> #1 -> #100` のように `#N` の並びで、括弧の中に示すことを確認します。')
    const input = givenStepSync('PR 中の前提と、3 つの Issue をたどる循環がある', () => ({ prerequisites: [reviewing(1)], cycle: ['acme/app#100', 'acme/app#1', 'acme/app#100'] }))
    const description = whenStepSync('判定の結果を文字列にする', () => describeFor(input.prerequisites, { cycle: input.cycle }))
    thenStepSync('括弧の中に循環を #N の並びで示す', () => {
      expect(description).toBe('blocked by #1 (cycle: #100 -> #1 -> #100)')
    })
  })

  it('unreadable は、括弧の中に unreadable を示す', async () => {
    await explains('前提を読み取れない場合の、`describeReadiness` の文字列のテストです。読み取りが失敗した場合、`blocked (unreadable)` を返すことを確認します。')
    const readiness = givenStepSync('前提の読み取りに失敗した判定がある', () => judge('read-failed'))
    const description = whenStepSync('判定の結果を文字列にする', () => describeReadiness(readiness, [], repository_))
    thenStepSync('括弧の中に unreadable を示す', () => {
      expect(description).toBe('blocked (unreadable)')
    })
  })

  it('describeUnknown は、理由を括弧の中に入れる', async () => {
    await explains('`describeUnknown` のテストです。理由を渡した場合に、理由を括弧の中に入れた `unknown (…)` の形の文字列を返すことを確認します。')
    const reason = givenStepSync('読み取れなかった理由の文がある', () => 'no dependencies api')
    const description = whenStepSync('不明な状態を文字列にする', () => describeUnknown(reason))
    thenStepSync('理由を括弧の中に入れた文字列を返す', () => {
      expect(description).toBe('unknown (no dependencies api)')
    })
  })
})

describe('cycleThrough', () => {
  it('指定した Issue を含む循環だけを返す', async () => {
    await explains('指定した Issue を含む循環を求める `cycleThrough` のテストです。2 つの Issue が互いに依存する場合に、指定した Issue を始点と終点にした循環を返すことを確認します。')
    const graph = givenStepSync('2 つの Issue が互いに依存している', () => new Map([['a', ['b']], ['b', ['a']]]))
    const cycle = whenStepSync('指定した Issue を含む循環を求める', () => cycleThrough('a', graph))
    thenStepSync('指定した Issue を始点と終点にした循環を返す', () => {
      expect(cycle).toEqual(['a', 'b', 'a'])
    })
  })

  it('循環に行き当たるだけの Issue には、循環を返さない', async () => {
    await explains('循環に途中から入るだけの Issue の、`cycleThrough` のテストです。指定した Issue が循環に含まれず、前提をたどった先で循環に入るだけの場合は、`undefined` を返すことを確認します。')
    const graph = givenStepSync('指定した Issue が、前提をたどった先で循環に入る', () => new Map([['t', ['a']], ['a', ['b']], ['b', ['a']]]))
    const cycle = whenStepSync('指定した Issue を含む循環を求める', () => cycleThrough('t', graph))
    thenStepSync('undefined を返す', () => {
      expect(cycle).toBeUndefined()
    })
  })

  it('指定した Issue から到達できない循環は、対象にしない', async () => {
    await explains('指定した Issue から到達できない循環の、`cycleThrough` のテストです。別の場所に循環があっても、指定した Issue から届かなければ `undefined` を返すことを確認します。')
    const graph = givenStepSync('指定した Issue から届かない場所に循環がある', () => new Map([['t', ['a']], ['a', []], ['x', ['y']], ['y', ['x']]]))
    const cycle = whenStepSync('指定した Issue を含む循環を求める', () => cycleThrough('t', graph))
    thenStepSync('undefined を返す', () => {
      expect(cycle).toBeUndefined()
    })
  })

  it('自分自身への依存は、長さ 1 の循環になる', async () => {
    await explains('自分自身へ依存する Issue の、`cycleThrough` のテストです。指定した Issue が自分自身を前提にしている場合、同じ Issue を 2 回並べた循環を返すことを確認します。')
    const graph = givenStepSync('指定した Issue が自分自身を前提にしている', () => new Map([['a', ['a']]]))
    const cycle = whenStepSync('指定した Issue を含む循環を求める', () => cycleThrough('a', graph))
    thenStepSync('同じ Issue を 2 回並べた循環を返す', () => {
      expect(cycle).toEqual(['a', 'a'])
    })
  })
})

describe('describePrerequisiteState', () => {
  it('merge されて閉じた前提は、done と示す', async () => {
    await explains('前提の状態を文字列にする `describePrerequisiteState` のテストです。merge されて閉じた前提について、`done` を返すことを確認します。')
    const prerequisite = givenStepSync('merge されて閉じた前提がある', () => need(merged(3)))
    const description = whenStepSync('前提の状態を文字列にする', () => describePrerequisiteState(prerequisite))
    thenStepSync('done を返す', () => {
      expect(description).toBe('done')
    })
  })

  it('merge されずに閉じた前提は、待ち方が stack でも merge でも closed without merge と示す', async () => {
    await explains('merge されずに閉じた前提の、`describePrerequisiteState` のテストです。待ち方が `stack` でも `merge` でも、`closed without merge` を返すことを確認します。')
    const { stacked, waiting } = givenStepSync('merge されずに閉じた Issue を、stack と merge で待つ前提がある', () => {
      const closed = issue(3, { state: 'closed' })
      const stacked = need(closed)
      const waiting = need(closed, 'merge', '理由')
      return { stacked, waiting }
    })
    const descriptions = whenStepSync('それぞれの状態を文字列にする', () => ({
      stacked: describePrerequisiteState(stacked),
      waiting: describePrerequisiteState(waiting),
    }))
    thenStepSync('どちらも closed without merge を返す', () => {
      expect(descriptions.stacked).toBe('closed without merge')
      expect(descriptions.waiting).toBe('closed without merge')
    })
  })

  it('open の前提は、PR が存在すれば in review、存在しなければ not started と示す', async () => {
    await explains('open の前提の、`describePrerequisiteState` のテストです。PR が存在する前提は `in review`、PR が存在しない前提は `not started` を返すことを確認します。')
    const { inReviewed, notStarted } = givenStepSync('PR を持つ open の前提と、PR を持たない open の前提がある', () => {
      const inReviewed = reviewing(3)
      const notStarted = need(issue(3))
      return { inReviewed, notStarted }
    })
    const descriptions = whenStepSync('それぞれの状態を文字列にする', () => ({
      inReviewed: describePrerequisiteState(inReviewed),
      notStarted: describePrerequisiteState(notStarted),
    }))
    thenStepSync('PR を持つ前提は in review、持たない前提は not started を返す', () => {
      expect(descriptions.inReviewed).toBe('in review')
      expect(descriptions.notStarted).toBe('not started')
    })
  })

  it('merged の PR を持つ open の前提は、待ち方が stack でも merge でも PR merged, Issue open と示す', async () => {
    await explains('PR が merged のまま Issue が open の前提の、`describePrerequisiteState` のテストです。待ち方が `stack` でも `merge` でも、`PR merged, Issue open` を返すことを確認します。')
    const mergedOpen = givenStepSync('PR の状態は merged で Issue の状態は open の Issue がある', () => issue(3, { pullRequests: [pullRequest(1003, 'b3', DEV, { state: 'merged' })] }))
    const descriptions = whenStepSync('stack と merge で待つ前提の状態を文字列にする', () => ({
      stack: describePrerequisiteState(need(mergedOpen)),
      merge: describePrerequisiteState(need(mergedOpen, 'merge', '理由')),
    }))
    thenStepSync('どちらも PR merged, Issue open を返す', () => {
      expect(descriptions.stack).toBe('PR merged, Issue open')
      expect(descriptions.merge).toBe('PR merged, Issue open')
    })
  })

  it('merged の PR を持つ open の前提は、列が Pending なら、待ち方によらず in Pending と示す', async () => {
    await explains('列が `Pending` の前提の、`describePrerequisiteState` のテストです。merged の PR を持つ open の前提でも、列が `Pending` なら、待ち方によらず `in Pending` を返すことを確認します。')
    const pending = givenStepSync('列が Pending で、PR は merged の Issue がある', () => issue(3, { column: 'Pending', pullRequests: [pullRequest(1003, 'b3', DEV, { state: 'merged' })] }))
    const descriptions = whenStepSync('stack と merge で待つ前提の状態を文字列にする', () => ({
      stack: describePrerequisiteState(need(pending)),
      merge: describePrerequisiteState(need(pending, 'merge', '理由')),
    }))
    thenStepSync('どちらも in Pending を返す', () => {
      expect(descriptions.stack).toBe('in Pending')
      expect(descriptions.merge).toBe('in Pending')
    })
  })
})

describe('assumePullRequestState', () => {
  const mergedPullRequest = pullRequest(1001, 'b1', DEV, { state: 'merged' })
  const openPullRequest = pullRequest(1001, 'b1')
  const heads = [reference(1)]
  const reopened = need(issue(1, { pullRequests: [openPullRequest] }))

  it('open と仮定すると、前提の Issue と該当の PR を open にし、判定は merge 前の stackable に戻る', async () => {
    await explains('PR の状態を仮定して前提を作り直す `assumePullRequestState` のテストです。merged の PR を `open` と仮定した場合に、前提の Issue と該当の PR を open に直し、判定が merge 前の `stackable` に戻ることを確認します。')
    const prerequisites = givenStepSync('merged の PR を持つ済んだ前提がある', () => [donePrerequisite(1)])
    const assumed = whenStepSync('PR を open と仮定して前提を作り直す', () => assumePullRequestState(prerequisites, heads, mergedPullRequest, 'open'))
    thenStepSync('前提の Issue と PR を open にし、判定は merge 前の stackable に戻る', () => {
      expect(assumed).toEqual([reopened])
      expect(judge(assumed)).toMatchObject({ kind: 'stackable', stackOn: { branch: 'b1', issue: heads[0] } })
      expect(judge(prerequisites).kind).toBe('startable')
    })
  })

  it('merged と仮定すると、閉じる前の前提を済んだ前提にする', async () => {
    await explains('`assumePullRequestState` で PR を `merged` と仮定する場合のテストです。open の PR を merged と仮定すると、閉じる前の前提が済んだ前提に変わり、判定が `startable` になることを確認します。')
    const unclosed = givenStepSync('open の PR と、merged の PR を持つ前提がある', () => issue(1, { pullRequests: [mergedPullRequest] }))
    const assumed = whenStepSync('PR を merged と仮定して前提を作り直す', () => assumePullRequestState([need(unclosed)], heads, openPullRequest, 'merged'))
    thenStepSync('閉じる前の前提を済んだ前提にし、判定は startable になる', () => {
      expect(assumed).toEqual([donePrerequisite(1)])
      expect(judge(assumed).kind).toBe('startable')
    })
  })

  it('前提の PR の一覧に該当の PR が存在しなければ、仮定した状態で追加する', async () => {
    await explains('前提の PR の一覧に該当の PR が存在しない場合の、`assumePullRequestState` のテストです。仮定した状態の PR を、一覧に追加することを確認します。')
    const closed = givenStepSync('PR の一覧に該当の PR が存在しない前提がある', () => issue(1, { state: 'closed' }))
    const assumed = whenStepSync('PR を open と仮定して前提を作り直す', () => assumePullRequestState([need(closed)], heads, mergedPullRequest, 'open'))
    thenStepSync('仮定した状態の PR を一覧に追加する', () => {
      expect(assumed).toEqual([reopened])
    })
  })

  it('対象でない前提と、ほかの PR は変えない', async () => {
    await explains('`assumePullRequestState` が変更しない対象のテストです。仮定の対象でない前提と、同じ Issue のほかの PR は、変更せずにそのまま残すことを確認します。')
    const { other, closed } = givenStepSync('対象の前提と、対象でない前提と、ほかの PR を持つ前提がある', () => {
      const other = pullRequest(2001, 'old', DEV, { state: 'closed' })
      const closed = issue(1, { state: 'closed', pullRequests: [other, mergedPullRequest] })
      return { other, closed }
    })
    const assumed = whenStepSync('PR を open と仮定して前提を作り直す', () => assumePullRequestState([need(closed), donePrerequisite(2)], heads, mergedPullRequest, 'open'))
    thenStepSync('対象でない前提とほかの PR を変えずに残す', () => {
      const expected = issue(1, { pullRequests: [other, openPullRequest] })
      expect(assumed).toEqual([need(expected), donePrerequisite(2)])
    })
  })
})

describe('hasReadinessChanged・describeReadinessChange', () => {
  const stackable = judge([reviewing(1)])
  const startable = judge([])
  const blocked = judge([unstarted(1)])

  it('区分かスタック先のブランチが違えば変化とし、理由だけの違いは変化としない', async () => {
    await explains('判定の変化を見分ける `hasReadinessChanged` のテストです。区分またはスタック先のブランチが異なる場合は変化あり、理由だけが異なる場合は変化なしと判定することを確認します。')
    const { otherBase, blockedOtherReason } = givenStepSync('スタック先が違う判定と、理由だけが違う判定がある', () => {
      const otherBase = { ...stackable, stackOn: { branch: 'b9', issue: reference(9) } }
      const blockedOtherReason = judge([startedOnly(1)])
      return { otherBase, blockedOtherReason }
    })
    const changes = whenStepSync('判定が変化したかどうかを調べる', () => ({
      kind: hasReadinessChanged(stackable, startable),
      same: hasReadinessChanged(stackable, { ...stackable }),
      branch: hasReadinessChanged(stackable, otherBase),
      reason: hasReadinessChanged(blocked, blockedOtherReason),
    }))
    thenStepSync('区分かスタック先が違えば変化あり、理由だけの違いは変化なしにする', () => {
      expect(changes.kind).toBe(true)
      expect(changes.same).toBe(false)
      expect(changes.branch).toBe(true)
      expect(changes.reason).toBe(false)
    })
  })

  it('変化を示す文字列は、blocked では理由を付けず、stackable ではスタック先を付ける', async () => {
    await explains('判定の変化を文字列にする `describeReadinessChange` のテストです。`blocked` は理由を付けず、`stackable` はスタック先を付けて返し、別のリポジトリではリポジトリ名も含めることを確認します。')
    const readinesses = givenStepSync('blocked の判定、stackable の判定、startable の判定がある', () => ({ blocked, stackable, startable }))
    const descriptions = whenStepSync('判定の変化を文字列にする', () => ({
      blocked: describeReadinessChange(readinesses.blocked, repository_),
      stackable: describeReadinessChange(readinesses.stackable, repository_),
      otherRepository: describeReadinessChange(readinesses.stackable, otherRepository),
      startable: describeReadinessChange(readinesses.startable, repository_),
    }))
    thenStepSync('blocked は理由を付けず、stackable はスタック先を付ける', () => {
      expect(descriptions.blocked).toBe('blocked')
      expect(descriptions.stackable).toBe('stackable on #1')
      expect(descriptions.otherRepository).toBe('stackable on acme/app#1')
      expect(descriptions.startable).toBe('startable')
    })
  })
})

describe('isStackedOn', () => {
  it('着手済みで、指定した Issue を stack で待つ Issue だけを、スタック済みと判定する', async () => {
    await explains('指定した Issue の上にスタックしているかを判定する `isStackedOn` のテストです。着手した跡があり、指定した Issue を `stack` で待つ Issue だけが真になることを確認します。')
    const { started, heads, done, waitsMerge } = givenStepSync('着手済みの Issue と、済んだ前提と、merge を待つ前提がある', () => {
      const started = issue(100, { branches: ['b100'] })
      const heads = [reference(1)]
      const done = [donePrerequisite(1)]
      const waitsMerge = [need(merged(1), 'merge', '理由')]
      return { started, heads, done, waitsMerge }
    })
    const judged = whenStepSync('スタック済みかどうかを判定する', () => ({
      stacked: isStackedOn(started, done, heads),
      notStarted: isStackedOn(issue(100), done, heads),
      waitsMerge: isStackedOn(started, waitsMerge, heads),
      otherIssue: isStackedOn(started, [donePrerequisite(2)], heads),
    }))
    thenStepSync('着手済みで、指定した Issue を stack で待つ Issue だけをスタック済みと判定する', () => {
      expect(judged.stacked).toBe(true)
      expect(judged.notStarted).toBe(false)
      expect(judged.waitsMerge).toBe(false)
      expect(judged.otherIssue).toBe(false)
    })
  })
})
