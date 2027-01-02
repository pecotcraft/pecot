/* eslint-disable unicorn/no-null -- サーバのテストダブルの応答に JSON の null を使う */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- リポとボードの状態を書き換える */
// 変更の要求に一時的なエラーを返す GitHub。受信した変更をリポとボードの状態に反映し、読み取りの要求に今の状態を返す。
import { z } from 'zod'

import type { RecordedRequest, ResponseFactory, ResponseRule, ResponseSpec } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { PARENT_PULL_REQUEST, PULL_REQUEST, REPOSITORY } from './repository-responses.js'

const ANY_TIMES = Number.MAX_SAFE_INTEGER
const SERVER_ERROR: ResponseSpec = { status: 500, body: { message: 'Internal Server Error' } }
const BOARD_URL = 'https://github.com/orgs/acme/projects/3'
const STACK_NUMBER = 5
const SENT_STACK = z.object({ pull_requests: z.array(z.number()) })
const SENT_NAME = z.object({ name: z.string() })

/**
最初の変更の要求に返すエラー。refused は変更せずに、completed は変更を完了した後に返す
*/
export type FirstFailure = 'completed' | 'refused'

function sentBody(requests: readonly RecordedRequest[]): unknown {
  const last = requests.at(-1)
  return last?.type === 'graphql' ? last.variables : last?.body
}

// 1 件目の変更の要求にだけエラーを返す
function changing(failure: FirstFailure, apply: (body: unknown) => ResponseSpec): ResponseFactory {
  let isFirst = true
  return (requests) => {
    const shouldFail = isFirst
    isFirst = false
    if (shouldFail && failure === 'refused') return SERVER_ERROR
    const applied = apply(sentBody(requests))
    return shouldFail ? SERVER_ERROR : applied
  }
}

function always(match: ResponseRule['match'], respond: ResponseFactory): ResponseRule {
  return { match, respond, times: ANY_TIMES, isOptional: true }
}

interface Stack {
  readonly number: number
  readonly pulls: number[]
}

/**
リポのスタック。PR の番号は、親から子の順に並ぶ
*/
export interface StackScenario {
  readonly stacks: Stack[]
  failure: FirstFailure
}

function stackBody({ number, pulls }: Stack): unknown {
  return { number, pull_requests: pulls.map(pull => ({ number: pull })) }
}

/**
親の PR が入っているスタック。既定では、親の PR の下にもう 1 つ PR がある
*/
export function parentStack(): Stack {
  return { number: STACK_NUMBER, pulls: [PARENT_PULL_REQUEST - 1, PARENT_PULL_REQUEST] }
}

export function stackRules({ stacks, failure }: StackScenario): readonly ResponseRule[] {
  const endpoint = `/repos/${REPOSITORY}/stacks`
  const reads = [PARENT_PULL_REQUEST, PULL_REQUEST].map(pull => always({ method: 'GET', path: endpoint, query: { pull_request: String(pull) } }, () => ({ status: 200, body: stacks.filter(stack => stack.pulls.includes(pull)).map(stack => stackBody(stack)) })))
  const create = changing(failure, (body) => {
    const created = { number: STACK_NUMBER + stacks.length, pulls: SENT_STACK.parse(body).pull_requests }
    stacks.push(created)
    return { status: 201, body: stackBody(created) }
  })
  const additions = stacks.map(stack => always({ method: 'POST', path: `${endpoint}/${String(stack.number)}/add` }, changing(failure, (body) => {
    stack.pulls.push(...SENT_STACK.parse(body).pull_requests)
    return { status: 200, body: stackBody(stack) }
  })))
  return [...reads, always({ method: 'POST', path: endpoint }, create), ...additions]
}

/**
ボードに作成された欄かビューの名前
*/
export type CreatedNames = string[]

function fieldOf(name: string, index: number): unknown {
  return { id: `F_new${String(index)}`, name, options: [{ id: `n${String(index)}`, name: 'S' }] }
}

/**
欄を作成した後にエラーを返すボード。作成した欄の名前を created に追加する
*/
export function fieldRules(created: CreatedNames): readonly ResponseRule[] {
  return [
    always({ operation: 'GetProjectFieldsUser' }, () => ({ status: 200, body: { data: { user: null } } })),
    always({ operation: 'GetProjectFieldsOrg' }, () => ({ status: 200, body: { data: { organization: { projectV2: { id: 'PVT_3', title: 'board', url: BOARD_URL, views: { nodes: [] }, fields: { nodes: created.map((name, index) => fieldOf(name, index)) } } } } } })),
    always({ operation: 'CreateProjectField' }, changing('completed', (body) => {
      const { name } = SENT_NAME.parse(body)
      created.push(name)
      return { status: 200, body: { data: { createProjectV2Field: { projectV2Field: fieldOf(name, created.length - 1) } } } }
    })),
  ]
}

/**
ビューの列と横の分け方に使用する、ボードの欄の名前
*/
export const VIEW_FIELDS = { column: 'pecot-status', row: 'pecot-lane' }

/**
ビューを作成した後にエラーを返すボード。作成したビューの名前を created に追加する
*/
export function viewRules(created: CreatedNames): readonly ResponseRule[] {
  const fields = Object.values(VIEW_FIELDS).map((name, index) => ({ name, databaseId: index + 1 }))
  return [
    always({ operation: 'GetProjectViewTarget' }, () => ({ status: 200, body: { data: { repositoryOwner: { __typename: 'Organization', projectV2: { url: BOARD_URL, views: { nodes: created.map((name, index) => ({ number: index + 1, name })) }, fields: { nodes: fields } } } } } })),
    always({ method: 'POST', path: '/orgs/acme/projectsV2/3/views' }, changing('completed', (body) => {
      const { name } = SENT_NAME.parse(body)
      created.push(name)
      return { status: 201, body: { number: created.length, name, html_url: `${BOARD_URL}/views/${String(created.length)}` } }
    })),
  ]
}
