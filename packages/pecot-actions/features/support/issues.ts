/* eslint-disable unicorn/no-null -- サーバのテストダブルの応答に JSON の null を使う */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- Scenario の Issue の状態を書き換える */
// Scenario のリポジトリの Issue の状態。session-finish の action の、Issue の読み取りとクローズの要求への応答にする。
import type { World } from '@cucumber/cucumber'
import { z } from 'zod'

import { timesOf } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { ResponseFactory, ResponseRule, ResponseSpec } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { graphqlRule } from '../../tests/_helpers/github-rules.js'
import { OPS_REPO } from '../../tests/_helpers/ops-branch-rules.js'
import { respondWithError } from './github-errors.js'
import type { ErrorReply } from './github-errors.js'
import { receivedRequests } from './received-requests.js'

/**
番号の示すもの。pull-request と none は、GraphQL API で Issue として読み取れない
*/
export type IssueKind = 'epic' | 'none' | 'pull-request' | 'task'

export interface IssueScenario {
  readonly number: number
  readonly kind: IssueKind
  readonly state: 'CLOSED' | 'OPEN'
  /**
  読み取りの要求に GitHub が返すエラー
  */
  readError?: ErrorReply
  /**
  閉じる要求に GitHub が返すエラー
  */
  closeError?: ErrorReply
  /**
  session-finish の読み取りの後に、ほかの処理が閉じるか
  */
  isClosedAfterRead?: boolean
}

const ISSUES = new WeakMap<World, Map<number, IssueScenario>>()

function issuesOf(world: World): Map<number, IssueScenario> {
  const found = ISSUES.get(world)
  if (found !== undefined) return found
  const created = new Map<number, IssueScenario>()
  ISSUES.set(world, created)
  return created
}

export function addIssues(world: World, numbers: readonly number[], kind: IssueKind, state: 'CLOSED' | 'OPEN' = 'OPEN'): void {
  for (const number of numbers) issuesOf(world).set(number, { number, kind, state })
}

export function issueOf(world: World, number: number): IssueScenario {
  const found = issuesOf(world).get(number)
  if (found === undefined) throw new Error(`状態を用意していない Issue です: #${String(number)}`)
  return found
}

function issuePath(number: number): string {
  return `${OPS_REPO}/issues/${String(number)}`
}

// 一時的なエラーは、action が同じ要求を再送するので、同じ回数だけ返す
function errorRule(match: ResponseRule['match'], reply: ErrorReply): ResponseRule {
  const respond: ResponseFactory = respondWithError(reply)
  return { match, respond, times: reply.failure === 'bad-gateway' || reply.failure === 'disconnect' ? timesOf({ status: 502 }) : 1 }
}

function readRule({ number, kind, state, readError }: Readonly<IssueScenario>): ResponseRule {
  if (readError !== undefined) return errorRule({ operation: 'GetIssueKind', variables: { number } }, readError)
  if (kind === 'none' || kind === 'pull-request') {
    const errors = [{ type: 'NOT_FOUND', path: ['repository', 'issue'], message: `Could not resolve to an Issue with the number of ${String(number)}.` }]
    return { match: { operation: 'GetIssueKind', variables: { number } }, respond: { status: 200, body: { data: { repository: { issue: null } }, errors } }, times: 1 }
  }
  const issueType = { name: kind === 'epic' ? 'Epic' : 'Task' }
  return graphqlRule('GetIssueKind', { repository: { issue: { number, state, issueType, subIssues: { totalCount: kind === 'epic' ? 1 : 0 } } } }, { number })
}

// REST API の Issue の更新は、PR の番号も受け付け、その PR を閉じる
function closeReply({ number, kind, isClosedAfterRead = false }: Readonly<IssueScenario>): ResponseSpec {
  if (kind === 'none') return { status: 404, body: { message: 'Not Found' } }
  if (isClosedAfterRead) return { status: 422, body: { message: 'Validation Failed', errors: [{ message: 'This issue was closed by another request. Reload it and try again.' }] } }
  return { status: 200, body: { number, state: 'closed' } }
}

function closeRule(issue: Readonly<IssueScenario>): ResponseRule {
  const match = { method: 'PATCH', path: issuePath(issue.number) }
  return issue.closeError === undefined ? { match, respond: closeReply(issue), times: 1 } : errorRule(match, issue.closeError)
}

/**
numbers の Issue の読み取りへの応答と、Scenario のすべての Issue を閉じる要求への応答。閉じる要求は、送信されなくても誤りにしない
*/
export function issueRules(world: World, numbers: readonly number[]): readonly ResponseRule[] {
  const reads = numbers.map(number => readRule(issueOf(world, number)))
  const closes = Array.from(issuesOf(world).values(), (issue): ResponseRule => ({ ...closeRule(issue), isOptional: true }))
  return [...reads, ...closes]
}

const CLOSE = z.object({ state: z.literal('closed'), state_reason: z.string().optional() })

/**
GitHub が受け付けた、Issue か PR を閉じる要求の理由。閉じていなければ undefined
*/
export function closedReasonOf(world: World, number: number): string | undefined {
  const accepted = receivedRequests(world).filter(({ request, status }) => status === 200 && request.type === 'rest' && request.method === 'PATCH' && request.path === issuePath(number))
  const sent = accepted.at(-1)?.request
  return sent?.type === 'rest' ? CLOSE.parse(sent.body).state_reason ?? '' : undefined
}
