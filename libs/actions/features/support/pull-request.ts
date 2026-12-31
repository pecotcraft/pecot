/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- Scenario の PR の状態を書き換える */
// Scenario でマージする PR の状態。session-finish の action への応答にする。
import type { World } from '@cucumber/cucumber'

import type { ResponseRule } from '../../../workflow-core/tests/_helpers/fake-github/server.js'
import { graphqlRule } from '../../tests/_helpers/github-rules.js'
import { factsOf } from './board.js'
import type { BoardScenario, Card } from './board.js'
import type { ErrorReply } from './github-errors.js'
import { FIELDS, mergedPullRequestRead, openIssueRead, openIssueToClose, rejectedClose, REPOSITORY } from './repository-responses.js'

export interface PullRequestScenario {
  readonly number: number
  readonly head: string
  readonly base: string
  body: string
  /**
  GitHub が、閉じる要求にエラーを返す Issue
  */
  rejectedClose?: { readonly number: number, readonly reply: ErrorReply }
}

const SCENARIOS = new WeakMap<World, PullRequestScenario>()
const OPEN_ISSUES = new WeakMap<World, readonly number[]>()

export function setPullRequest(world: World, pull: PullRequestScenario): void {
  SCENARIOS.set(world, pull)
}

/**
Scenario でマージする PR
*/
export function mergingPullRequest(world: World): PullRequestScenario {
  const found = SCENARIOS.get(world)
  if (found === undefined) throw new Error('マージする PR を用意していません')
  return found
}

export function pullRequestOf(world: World, number: number): PullRequestScenario {
  const found = SCENARIOS.get(world)
  if (found?.number !== number) throw new Error(`用意していない PR です: #${String(number)}`)
  return found
}

export function setOpenIssues(world: World, numbers: readonly number[]): void {
  OPEN_ISSUES.set(world, numbers)
}

// session-finish の action が閉じる Issue。ブランチの名前の末尾の番号と、本文の `Closes #N`
function closedIssues(pull: PullRequestScenario): readonly number[] {
  const keywords = Array.from(pull.body.matchAll(/^Closes #(\d+)$/gmu), ([, number]) => Number(number))
  return [...new Set([Number(pull.head.split('/').at(-1)), ...keywords])]
}

function boardItemRead(card: Card): ResponseRule {
  const projectItems = { nodes: [{ id: card.id, project: { id: 'PVT_1' }, fieldValues: { nodes: [{ field: { id: FIELDS.workflow.id, name: 'pecot-status' }, name: card.column }] } }] }
  const issue = { number: card.number, title: card.title, state: 'OPEN', url: `https://github.com/${REPOSITORY}/issues/${String(card.number)}`, repository: { owner: { login: 'acme' }, name: card.repository }, projectItems }
  return graphqlRule('GetIssueBoardItem', { repository: { issue } }, { number: card.number })
}

/**
PR をマージし、PR が閉じる Issue の状態をボードに反映して、session-finish の action への応答を返す
*/
export function mergePullRequest(world: World, number: number, board: BoardScenario | undefined): readonly ResponseRule[] {
  const pull = pullRequestOf(world, number)
  const issues = closedIssues(pull)
  const open = OPEN_ISSUES.get(world) ?? []
  const missing = issues.filter(issue => !open.includes(issue))
  if (missing.length > 0) throw new Error(`状態を用意していない Issue を、PR が閉じます: ${missing.map(issue => `#${String(issue)}`).join('・')}`)
  const { rejectedClose: rejected } = pull
  // action は、エラーを受信した後に要求を送信しない。送信すると、想定に無い要求として失敗する
  if (rejected !== undefined) return [mergedPullRequestRead(pull), ...issues.map(issue => openIssueRead(issue)), rejectedClose(rejected.number, rejected.reply)]
  const cards = board?.boards.flatMap(each => each.cards) ?? []
  const closing = issues.flatMap((issue) => {
    const waiting = cards.filter(card => card.blockedBy.includes(issue))
    // 待つ Issue の前提は、action が Issue を閉じた後に読む
    if (board !== undefined) Object.assign(factsOf(board, issue), { state: 'CLOSED', branch: pull.head, pullRequests: [{ number, state: 'MERGED', head: pull.head, base: pull.base }] })
    return [...openIssueToClose(issue, waiting.map(card => card.number)), ...waiting.map(card => boardItemRead(card))]
  })
  return [mergedPullRequestRead(pull), ...closing]
}
