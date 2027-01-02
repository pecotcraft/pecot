/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- Scenario の PR の状態を書き換える */
// Scenario で session-finish の action が読み取る PR の状態。action への応答にする。
import type { World } from '@cucumber/cucumber'

import { timesOf } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { ResponseRule } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { graphqlRule } from '../../tests/_helpers/github-rules.js'
import { pullRequestFactsOf } from './events.js'
import { hasErrorReply, respondWithError } from './github-errors.js'
import type { ErrorReply } from './github-errors.js'
import { issueRules } from './issues.js'
import { PULL_REQUEST, REPOSITORY_SETTINGS } from './repository-responses.js'

const DESCRIPTION = '変更の説明です。\n'
const OWNER = 'acme'
const REPOSITORY_NAME = 'demo'

interface LinkedIssue {
  readonly repository: string
  readonly number: number
}

export interface PullRequestScenario {
  readonly number: number
  readonly head: string
  readonly base: string
  body: string
  state: 'MERGED' | 'OPEN'
  /**
  Development の欄で紐づけた Issue
  */
  linked: readonly LinkedIssue[]
  /**
  PR の読み取りの要求に GitHub が返すエラー
  */
  readError?: ErrorReply
}

const SCENARIOS = new WeakMap<World, PullRequestScenario>()

/**
ブランチ head から base への、開いている PR を用意する
*/
export function addPullRequest(world: World, head: string, base: string): PullRequestScenario {
  const created: PullRequestScenario = { number: PULL_REQUEST, head, base, body: DESCRIPTION, state: 'OPEN', linked: [] }
  SCENARIOS.set(world, created)
  Object.assign(pullRequestFactsOf(world), { branch: head, base })
  return created
}

export function findPullRequest(world: World): PullRequestScenario | undefined {
  return SCENARIOS.get(world)
}

export function pullRequestOf(world: World): PullRequestScenario {
  const found = SCENARIOS.get(world)
  if (found === undefined) throw new Error('PR を用意していません')
  return found
}

/**
本文に issues を閉じるキーワードを記載する
*/
export function writeClosingKeywords(pull: PullRequestScenario, issues: readonly number[]): void {
  pull.body = issues.map(issue => `Closes #${String(issue)}\n`).join('')
}

/**
本文のキーワードの Issue の番号
*/
export function closingKeywordsOf(pull: Readonly<PullRequestScenario>): readonly number[] {
  return Array.from(pull.body.matchAll(/^Closes #(\d+)$/gmu), ([, number]) => Number(number))
}

// GitHub は、既定のブランチへの PR でだけ、本文のキーワードの Issue を PR に紐づける
function linkedIssues(pull: Readonly<PullRequestScenario>): readonly LinkedIssue[] {
  const keywords = pull.base === REPOSITORY_SETTINGS.default_branch ? closingKeywordsOf(pull) : []
  return [...pull.linked, ...keywords.map(number => ({ repository: REPOSITORY_NAME, number }))]
}

// session-finish が状態を読み取る Issue。同じリポジトリの Issue だけを、番号の重複を除いて返す
function targetsOf(pull: Readonly<PullRequestScenario>): readonly number[] {
  const branch = /\/(\d+)$/u.exec(pull.head)?.[1]
  const linked = linkedIssues(pull).filter(({ repository }) => repository === REPOSITORY_NAME).map(({ number }) => number)
  return [...new Set([...branch === undefined ? [] : [Number(branch)], ...linked, ...closingKeywordsOf(pull)])]
}

function pullRequestRule(pull: Readonly<PullRequestScenario>): ResponseRule {
  const variables = { number: pull.number }
  if (pull.readError !== undefined) return { match: { operation: 'GetPullRequestForFinish', variables }, respond: respondWithError(pull.readError), times: timesOf({ status: 502 }) }
  const nodes = linkedIssues(pull).map(({ repository, number }) => ({ number, repository: { name: repository, owner: { login: OWNER } } }))
  return graphqlRule('GetPullRequestForFinish', { repository: { pullRequest: {
    number: pull.number,
    state: pull.state,
    body: pull.body,
    headRefName: pull.head,
    baseRefName: pull.base,
    isDraft: false,
    closingIssuesReferences: { nodes },
    baseRepository: { defaultBranchRef: { name: REPOSITORY_SETTINGS.default_branch } },
  } } }, variables)
}

/**
session-finish の action への応答。PR がマージされていないときと、GitHub がエラーを返すときは、途中までの要求だけを受信する
*/
export function pullRequestRules(world: World, pull: Readonly<PullRequestScenario>): readonly ResponseRule[] {
  const isPartial = pull.state === 'OPEN' || hasErrorReply(world)
  const issues = issueRules(world, targetsOf(pull))
  return [pullRequestRule(pull), ...isPartial ? issues.map(rule => ({ ...rule, isOptional: true })) : issues]
}
