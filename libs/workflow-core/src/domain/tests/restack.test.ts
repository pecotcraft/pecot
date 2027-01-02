/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import type { PullRequestReadout } from '../issue-readout.js'
import { createIssueReference } from '../reference-parser.js'
import { createRepositoryReference } from '../repository-resolver.js'
import { decideRestack, describeDeletedBase, describeGone, describeMergePath, followDeletedBase } from '../restack.js'
import type { DeletedBaseStep, DeletedBaseStop, RestackDecision, RestackInput } from '../restack.js'

testFeature('PW-MCP-PR_RESTACK')

const RECORDED = 'a'.repeat(40)
const MOVED = 'b'.repeat(40)
const REPOSITORY = createRepositoryReference('acme', 'demo')
const LOWER_ISSUE = createIssueReference(REPOSITORY, 3)
const RECORD: RestackInput['record'] = { branch: 'feat/lower/3', sha: RECORDED, stackedOn: LOWER_ISSUE }

function pullRequest(state: PullRequestReadout['state'], base = 'main'): PullRequestReadout {
  return { repository: REPOSITORY, number: 21, state, headRefName: 'feat/lower/3', baseRefName: base, isDraft: false, isCrossRepository: false }
}

function input(overrides: Partial<RestackInput>): RestackInput {
  return { record: RECORD, lowerPullRequest: pullRequest('OPEN'), lowerHead: RECORDED, ...overrides }
}

describe('decideRestack', () => {
  it.for<{ readonly name: string, readonly given: Partial<RestackInput>, readonly expected: RestackDecision }>([
    { name: '親ブランチの先頭が記録と同じ', given: {}, expected: { kind: 'up-to-date', base: 'feat/lower/3' } },
    { name: '親ブランチの先頭が動いた', given: { lowerHead: MOVED }, expected: { kind: 'moved', base: 'feat/lower/3' } },
    { name: '親 PR が無く、先頭が動いた', given: { lowerPullRequest: undefined, lowerHead: MOVED }, expected: { kind: 'moved', base: 'feat/lower/3' } },
    { name: '親 PR がマージ済みで、ブランチが消えた', given: { lowerPullRequest: pullRequest('MERGED'), lowerHead: undefined }, expected: { kind: 'merged', base: 'main', pullRequest: 21 } },
    { name: '親 PR がマージ済みで、ブランチが残っている', given: { lowerPullRequest: pullRequest('MERGED') }, expected: { kind: 'merged', base: 'main', pullRequest: 21 } },
    {
      name: '親 PR が開発ブランチ以外のブランチへマージ済み',
      given: { lowerPullRequest: pullRequest('MERGED', 'feat/bottom/2'), lowerHead: undefined },
      expected: { kind: 'merged', base: 'feat/bottom/2', pullRequest: 21 },
    },
    { name: 'ブランチが消え、PR が閉じている', given: { lowerPullRequest: pullRequest('CLOSED'), lowerHead: undefined }, expected: { kind: 'gone', base: 'feat/lower/3', pullRequest: 21 } },
    { name: 'ブランチが消え、PR が開いている', given: { lowerHead: undefined }, expected: { kind: 'gone', base: 'feat/lower/3', pullRequest: 21 } },
    { name: 'ブランチが消え、PR が無い', given: { lowerPullRequest: undefined, lowerHead: undefined }, expected: { kind: 'gone', base: 'feat/lower/3', pullRequest: undefined } },
  ])('$name の場合は、$expected.kind と判断する', async ({ name, given, expected }) => {
    await explains('スタックした PR の base を付け替える必要があるかを決める、`decideRestack` のテストです。親ブランチの先頭と記録の違いや、親の PR の状態の組み合わせごとに、期待する判断の種類（`up-to-date` や `moved` など）を返すことを確認します。')
    const restackInput = givenStepSync(`スタックした PR の状況（${name}）がある`, () => input(given))
    const decision = whenStepSync('base を付け替える必要があるかを決める', () => decideRestack(restackInput))
    thenStepSync(`${expected.kind} と判断する`, () => {
      expect(decision).toEqual(expected)
    })
  })
})

describe('followDeletedBase', () => {
  const ofBottom = (state: PullRequestReadout['state'], number = 11, closedAt?: string): PullRequestReadout => ({ ...pullRequest(state), number, headRefName: 'feat/bottom/2', closedAt })

  it.for<{ readonly name: string, readonly pullRequests: readonly PullRequestReadout[], readonly passed: readonly string[], readonly expected: DeletedBaseStep }>([
    { name: 'PR がマージ済み', pullRequests: [pullRequest('MERGED', 'feat/bottom/2'), ofBottom('MERGED')], passed: [], expected: { kind: 'merged', base: 'main' } },
    { name: '閉じた PR とマージ済みの PR がある', pullRequests: [ofBottom('CLOSED', 9), ofBottom('MERGED')], passed: [], expected: { kind: 'merged', base: 'main' } },
    { name: 'PR がマージされずに閉じている', pullRequests: [ofBottom('CLOSED')], passed: [], expected: { kind: 'unmerged', branch: 'feat/bottom/2', pullRequest: 11 } },
    {
      name: '最新の PR が、マージされずに閉じている',
      pullRequests: [ofBottom('CLOSED', 9, '2026-11-02T00:00:00Z'), ofBottom('MERGED', 11, '2026-11-01T00:00:00Z')],
      passed: [],
      expected: { kind: 'unmerged', branch: 'feat/bottom/2', pullRequest: 9 },
    },
    {
      name: '最新の PR がマージ済みで、番号の大きい PR が閉じている',
      pullRequests: [ofBottom('MERGED', 9, '2026-11-02T00:00:00Z'), ofBottom('CLOSED', 11, '2026-11-01T00:00:00Z')],
      passed: [],
      expected: { kind: 'merged', base: 'main' },
    },
    { name: '閉じた日時の無い、番号の最も大きい PR がマージされていない', pullRequests: [ofBottom('MERGED', 9), ofBottom('CLOSED')], passed: [], expected: { kind: 'unmerged', branch: 'feat/bottom/2', pullRequest: 11 } },
    { name: '開いている PR と、マージ済みの PR がある', pullRequests: [ofBottom('OPEN', 9), ofBottom('MERGED', 11, '2026-11-01T00:00:00Z')], passed: [], expected: { kind: 'unmerged', branch: 'feat/bottom/2', pullRequest: 9 } },
    { name: '一覧に PR が無い', pullRequests: [pullRequest('MERGED', 'feat/bottom/2')], passed: [], expected: { kind: 'unread', branch: 'feat/bottom/2' } },
    { name: '一覧の PR が fork のブランチの PR だけ', pullRequests: [{ ...ofBottom('MERGED'), isCrossRepository: true }], passed: [], expected: { kind: 'unread', branch: 'feat/bottom/2' } },
    { name: '通過済みのブランチ', pullRequests: [ofBottom('MERGED')], passed: ['feat/lower/3', 'feat/bottom/2'], expected: { kind: 'cycle', branch: 'feat/bottom/2' } },
  ])('$name の場合は、$expected.kind を返す', async ({ name, pullRequests, passed, expected }) => {
    await explains('削除されたブランチの PR のマージ先を求める、`followDeletedBase` のテストです。PR の状態と、通過済みのブランチの組み合わせごとに、マージ先か、停止の種類（`unread`・`unmerged`・`cycle`）を返すことを確認します。')
    const given = givenStepSync(`削除されたブランチ feat/bottom/2 の PR の状況（${name}）がある`, () => ({ pullRequests, passed }))
    const step = whenStepSync('PR のマージ先を求める', () => followDeletedBase('feat/bottom/2', given.pullRequests, given.passed))
    thenStepSync(`${expected.kind} を返す`, () => {
      expect(step).toEqual(expected)
    })
  })
})

describe('describeMergePath', () => {
  it.for<{ readonly name: string, readonly isWithoutIssue: boolean, readonly bases: readonly string[], readonly expected: string }>([
    { name: 'マージ先が残っている', isWithoutIssue: false, bases: ['main'], expected: 'the PR of feat/lower/3 is merged into main' },
    {
      name: 'マージ先が 2 回削除されている',
      isWithoutIssue: false,
      bases: ['feat/bottom/2', 'feat/root/1', 'main'],
      expected: 'the PR of feat/lower/3 is merged into feat/bottom/2, which is deleted after its PR was merged into feat/root/1, which is deleted after its PR was merged into main',
    },
    {
      name: 'スタック先の Issue の無い記録のブランチが削除されている',
      isWithoutIssue: true,
      bases: ['feat/root/1', 'main'],
      expected: '.pecot-base records feat/lower/3, which is deleted after its PR was merged into feat/root/1, which is deleted after its PR was merged into main',
    },
  ])('$name の場合は、マージ先を順に並べた文を返す', async ({ name, isWithoutIssue, bases, expected }) => {
    await explains('親の PR のマージ先をたどった順を説明する、`describeMergePath` のテストです。マージ先を、たどった順に並べた文を返すことを確認します。')
    const given = givenStepSync(`たどったマージ先（${name}）がある`, () => ({ lower: 'feat/lower/3', isWithoutIssue, bases }))
    const text = whenStepSync('たどった順の文を作る', () => describeMergePath(given))
    thenStepSync('マージ先が順に並んでいる', () => {
      expect(text).toBe(expected)
    })
  })
})

describe('describeDeletedBase', () => {
  it.for<{ readonly stop: DeletedBaseStop, readonly expected: string }>([
    { stop: { kind: 'unmerged', branch: 'feat/bottom/2', pullRequest: 11 }, expected: ', which is deleted although its PR #11 was not merged\nask the user how to handle the changes of feat/bottom/2, and which branch to use as the base' },
    {
      stop: { kind: 'unread', branch: 'feat/bottom/2' },
      expected: ', which is deleted: read its PRs with list_pull_requests (owner acme, repo demo, head acme:feat/bottom/2, state all) and add them to the PRs in reads.pull_requests\nif it returns no PR, ask the user which branch to use as the base',
    },
    { stop: { kind: 'cycle', branch: 'feat/bottom/2' }, expected: ', which is deleted: the merged PRs form a loop\nask the user which branch to use as the base' },
  ])('$stop.kind の場合は、理由と次の操作を返す', async ({ stop, expected }) => {
    await explains('削除されたマージ先から base を決められない場合の文を作る、`describeDeletedBase` のテストです。停止の種類ごとに、理由と、読み取りか利用者への確認の案内を返すことを確認します。')
    const given = givenStepSync(`停止の種類 ${stop.kind} がある`, () => stop)
    const text = whenStepSync('停止の文を作る', () => describeDeletedBase(given, { lower: 'feat/lower/3', isWithoutIssue: false, bases: ['feat/bottom/2'] }, REPOSITORY))
    thenStepSync('理由と次の操作が記載されている', () => {
      expect(text).toBe(`the PR of feat/lower/3 is merged into feat/bottom/2${expected}`)
    })
  })

  it('スタック先の Issue の無い記録のブランチの PR がマージされていない場合は、記録のブランチを理由に含める', async () => {
    await explains('スタック先の Issue の無い記録のブランチが、マージされずに削除された場合の、`describeDeletedBase` のテストです。マージ先が無くても、記録のブランチの名前と PR の番号を含む理由を返すことを確認します。')
    const given = givenStepSync('マージされていない PR 11 番で停止している', (): DeletedBaseStop => ({ kind: 'unmerged', branch: 'integration/demo', pullRequest: 11 }))
    const text = whenStepSync('停止の文を作る', () => describeDeletedBase(given, { lower: 'integration/demo', isWithoutIssue: true, bases: [] }, REPOSITORY))
    thenStepSync('記録のブランチと PR の番号が記載されている', () => {
      expect(text).toBe('.pecot-base records integration/demo, which is deleted although its PR #11 was not merged\nask the user how to handle the changes of integration/demo, and which branch to use as the base')
    })
  })
})

describe('describeGone', () => {
  it('PR が存在すれば、その番号をメッセージに含める', async () => {
    await explains('親ブランチが消えた場合のメッセージを作る `describeGone` のテストです。親の PR が存在する場合に、PR の番号を含めて、マージされていないことを示すメッセージを返すことを確認します。')
    const decision = givenStepSync('親ブランチ feat/lower/3 が消え、親の PR 21 番が存在する', (): Extract<RestackDecision, { kind: 'gone' }> => ({ kind: 'gone', base: 'feat/lower/3', pullRequest: 21 }))
    const message = whenStepSync('親ブランチが消えた場合のメッセージを作る', () => describeGone(decision))
    thenStepSync('PR の番号を含み、マージされていないことを示すメッセージを返す', () => {
      expect(message).toBe('base branch feat/lower/3 is gone and PR #21 was not merged')
    })
  })

  it('PR が存在しなければ、マージされた PR がないことをメッセージに示す', async () => {
    await explains('親ブランチが消えた場合の、`describeGone` のテストです。親の PR が存在しない場合に、マージされた PR がないことを示すメッセージを返すことを確認します。')
    const decision = givenStepSync('親ブランチ feat/lower/3 が消え、親の PR が存在しない', (): Extract<RestackDecision, { kind: 'gone' }> => ({ kind: 'gone', base: 'feat/lower/3', pullRequest: undefined }))
    const message = whenStepSync('親ブランチが消えた場合のメッセージを作る', () => describeGone(decision))
    thenStepSync('マージされた PR が無いことを示すメッセージを返す', () => {
      expect(message).toBe('base branch feat/lower/3 is gone and it has no merged PR')
    })
  })
})
