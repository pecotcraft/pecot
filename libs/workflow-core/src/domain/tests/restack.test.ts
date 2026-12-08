import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import type { PullRequestReadout } from '../issue-readout.js'
import { createIssueReference } from '../reference-parser.js'
import { createRepositoryReference } from '../repository-resolver.js'
import { decideRestack, describeGone, describeRestackCheck } from '../restack.js'
import type { RestackDecision, RestackInput } from '../restack.js'

const RECORDED = 'a'.repeat(40)
const MOVED = 'b'.repeat(40)
const REPOSITORY = createRepositoryReference('acme', 'demo')
const LOWER_ISSUE = createIssueReference(REPOSITORY, 3)
const STACKED: RestackInput['reading'] = { kind: 'stacked', record: { branch: 'feat/lower/3', sha: RECORDED, stackedOn: LOWER_ISSUE }, stackedOn: LOWER_ISSUE }

function pullRequest(state: PullRequestReadout['state']): PullRequestReadout {
  return { repository: REPOSITORY, number: 21, state, headRefName: 'feat/lower/3', baseRefName: 'main', isDraft: false, isCrossRepository: false }
}

function input(overrides: Partial<RestackInput>): RestackInput {
  return { reading: STACKED, developBranch: 'main', lowerPullRequest: pullRequest('OPEN'), lowerHead: RECORDED, ...overrides }
}

describe('decideRestack', () => {
  it.for<{ readonly name: string, readonly given: Partial<RestackInput>, readonly expected: RestackDecision }>([
    { name: '記録が無い', given: { reading: { kind: 'development', record: undefined } }, expected: { kind: 'not-stacked', base: 'main' } },
    {
      name: '開発ブランチから着手した記録',
      given: { reading: { kind: 'development', record: { branch: 'main', sha: RECORDED, stackedOn: undefined } } },
      expected: { kind: 'not-stacked', base: 'main' },
    },
    { name: '親ブランチの先頭が記録と同じ', given: {}, expected: { kind: 'up-to-date', base: 'feat/lower/3' } },
    { name: '親ブランチの先頭が動いた', given: { lowerHead: MOVED }, expected: { kind: 'moved', base: 'feat/lower/3' } },
    { name: '親 PR が無く、先頭が動いた', given: { lowerPullRequest: undefined, lowerHead: MOVED }, expected: { kind: 'moved', base: 'feat/lower/3' } },
    { name: '親 PR がマージ済みで、ブランチが消えた', given: { lowerPullRequest: pullRequest('MERGED'), lowerHead: undefined }, expected: { kind: 'merged', base: 'main', pullRequest: 21 } },
    { name: '親 PR がマージ済みで、ブランチが残っている', given: { lowerPullRequest: pullRequest('MERGED') }, expected: { kind: 'merged', base: 'main', pullRequest: 21 } },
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

describe('describeRestackCheck', () => {
  it.for<{ readonly decision: Exclude<RestackDecision, { kind: 'gone' }>, readonly expected: string }>([
    { decision: { kind: 'not-stacked', base: 'main' }, expected: 'up to date: feat/upper/4 on main' },
    { decision: { kind: 'up-to-date', base: 'feat/lower/3' }, expected: 'up to date: feat/upper/4 on feat/lower/3' },
    { decision: { kind: 'moved', base: 'feat/lower/3' }, expected: 'needs restack: feat/upper/4 on feat/lower/3 (base moved)' },
    { decision: { kind: 'merged', base: 'main', pullRequest: 21 }, expected: 'needs restack: feat/upper/4 onto main (base #21 merged)' },
    { decision: { kind: 'rebased', base: 'main' }, expected: 'up to date: feat/upper/4 on main' },
  ])('$decision.kind の判断では、メッセージを $expected と表示する', async ({ decision, expected }) => {
    await explains('判断をメッセージにする `describeRestackCheck` のテストです。判断の種類ごとに、`up to date` か `needs restack` で始まる英語のメッセージを返すことを確認します。')
    const given = givenStepSync(`ブランチ feat/upper/4 と、${decision.kind} の判断がある`, () => decision)
    const message = whenStepSync('判断をメッセージにする', () => describeRestackCheck('feat/upper/4', given))
    thenStepSync(`メッセージ ${expected} を返す`, () => {
      expect(message).toBe(expected)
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
