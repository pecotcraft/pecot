/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- Scenario のボードの状態を書き換える */
/* eslint-disable unicorn/no-null -- サーバのテストダブルの応答に JSON の null を使う */
// Scenario のボードの状態。GitHub サーバのテストダブルの応答にし、board-sync の action の書き込みを状態に反映する。
import type { World } from '@cucumber/cucumber'
import { z } from 'zod'

import type { RecordedRequest, ResponseRule, ResponseSpec } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { prerequisitesRule, pullRequestNode } from '../../../../libs/workflow-core/tests/_helpers/prerequisites.js'
import type { IssueSpec, PullRequestSpec } from '../../../../libs/workflow-core/tests/_helpers/prerequisites.js'
import { graphqlRule, restRule } from '../../tests/_helpers/github-rules.js'
import { respondWithError } from './github-errors.js'
import type { ErrorReply } from './github-errors.js'
import { FIELDS, TOKEN_REVOKE_PATH } from './repository-responses.js'

const HOST = 'github.com'
const OWNER = 'acme'
const PROJECTS = '.pecot/config/projects'
// 応答の回数を決めない。board-sync の action が読む Issue は、action の判定で決まる
const ANY_TIMES = Number.MAX_SAFE_INTEGER
const COLUMNS = new Map([['Backlog', 'backlog'], ['Blocked', 'blocked'], ['Pending', 'pending'], ['Ready', 'ready'], ['Active', 'active'], ['In Review', 'in_review'], ['Archived', 'archived']])
const STATUSES = new Map([['Todo', 'todo'], ['In Progress', 'in_progress'], ['Done', 'done'], ['Needs Attention', 'needs_attention']])
const DELETION = 'DeleteProjectItem'
const POINTS_LIMIT = 5000
const WRITE = z.object({ projectId: z.string(), itemId: z.string(), optionId: z.string().optional() })

/**
Issue のブランチと PR。ボードにカードが無い前提の Issue にも持たせる
*/
export interface IssueFacts {
  state: 'OPEN' | 'CLOSED'
  branch: string | undefined
  pullRequests: readonly PullRequestSpec[]
}

export interface Card {
  readonly id: string
  readonly number: number
  readonly owner: string
  repository: string
  readonly kind: 'issue' | 'pull-request'
  readonly title: string
  readonly issueType: string
  readonly subIssues: number
  readonly updatedAt: string
  column: string
  status: string | undefined
  blockedBy: number[]
}

export interface Board {
  /**
  プロジェクトの設定のファイルの名前から `.json` を除いたもの
  */
  readonly name: string
  readonly projectId: string
  readonly number: number
  cards: Card[]
}

/**
GitHub がエラーを返す要求
*/
export interface Rejection {
  readonly operation: string
  /**
  カードの ID。無ければ、operation のすべての要求
  */
  readonly itemId?: string
  /**
  要求の変数の Issue の番号。無ければ、番号を比べない
  */
  readonly number?: number
  readonly reply: ErrorReply
  /**
  エラーを返す回数。無ければ、すべての要求にエラーを返す
  */
  readonly times?: number
}

/**
1 回の実行で、board-sync の action が GitHub に送った変更の要求
*/
export interface BoardChange {
  readonly projectId: string
  readonly itemId: string
  /**
  移動した列か、変更した Status の名前。カードの削除では undefined
  */
  readonly value: string | undefined
  readonly kind: 'column' | 'status' | 'deletion'
  readonly isRejected: boolean
}

export interface BoardRun {
  readonly outcome: string
  readonly log: string
  readonly changes: readonly BoardChange[]
  /**
  Issue と PR を変更する要求。ボードの変更は含めない
  */
  readonly others: readonly RecordedRequest[]
}

export interface BoardScenario {
  boards: Board[]
  /**
  アクティブな設定の名前。無ければ undefined
  */
  active: string | undefined
  repositories: { readonly name: string, developBranch: string | undefined }[]
  readonly facts: Map<number, IssueFacts>
  /**
  head のブランチの名前ごとの PR。前提の PR のマージ先のブランチから作成した PR に使う
  */
  readonly branchPullRequests: Map<string, readonly PullRequestSpec[]>
  readonly rejected: Rejection[]
  /**
  GraphQL API のレート制限の残りと、解除の時刻（epoch の秒）
  */
  readonly rateLimit: { remaining: number, reset: number }
  /**
  board-sync の action がカードの一覧を取得した後に、別の同期が削除するカードの ID
  */
  deletedByOther: string | undefined
  /**
  利用者のワークフローで、board-sync の action に指定する with
  */
  with: Readonly<Record<string, string>>
  /**
  When の前に、ワークフローを手動で起動しておく回数
  */
  earlierRuns: number
  run: BoardRun | undefined
}

const SCENARIOS = new WeakMap<World, BoardScenario>()

export function findBoardScenario(world: World): BoardScenario | undefined {
  return SCENARIOS.get(world)
}

export function boardScenarioOf(world: World): BoardScenario {
  const found = SCENARIOS.get(world)
  if (found !== undefined) return found
  const created: BoardScenario = {
    boards: [{ name: `${HOST}_${OWNER}_board_${OWNER}`, projectId: 'PVT_1', number: 1, cards: [] }],
    active: undefined,
    repositories: [{ name: 'demo', developBranch: 'main' }],
    facts: new Map(),
    branchPullRequests: new Map(),
    rejected: [],
    rateLimit: { remaining: 4900, reset: 1_800_000_000 },
    deletedByOther: undefined,
    with: {},
    earlierRuns: 0,
    run: undefined,
  }
  SCENARIOS.set(world, created)
  return created
}

export function boardRunOf(world: World): BoardRun {
  const run = SCENARIOS.get(world)?.run
  if (run === undefined) throw new Error('board-sync の action をまだ実行していません')
  return run
}

/**
名前の設定のボード。名前が無ければ、設定が 1 つだけのリポジトリのボード
*/
export function boardOf(scenario: BoardScenario, name?: string): Board {
  const found = name === undefined ? scenario.boards.at(0) : scenario.boards.find(board => board.name === name)
  if (found === undefined) throw new Error(`プロジェクトの設定がありません: ${name ?? ''}`)
  return found
}

export function factsOf(scenario: BoardScenario, number: number): IssueFacts {
  const found = scenario.facts.get(number)
  if (found !== undefined) return found
  const created: IssueFacts = { state: 'OPEN', branch: undefined, pullRequests: [] }
  scenario.facts.set(number, created)
  return created
}

export interface CardOptions {
  readonly owner?: string
  readonly repository?: string
  readonly kind?: Card['kind']
  readonly title?: string
  readonly issueType?: string
  readonly subIssues?: number
  readonly updatedAt?: string
}

export function addCard(scenario: BoardScenario, board: Board, column: string, number: number, options: CardOptions = {}): Card {
  if (!COLUMNS.has(column)) throw new Error(`ボードに無い列です: ${column}`)
  const card: Card = {
    id: board.projectId === 'PVT_1' ? `PVTI_${String(number)}` : `PVTI_${board.name}_${String(number)}`,
    number,
    owner: options.owner ?? OWNER,
    repository: options.repository ?? 'demo',
    kind: options.kind ?? 'issue',
    title: options.title ?? `課題${String(number)}`,
    issueType: options.issueType ?? 'Task',
    subIssues: options.subIssues ?? 0,
    updatedAt: options.updatedAt ?? '2026-01-02T03:04:05Z',
    column,
    status: undefined,
    blockedBy: [],
  }
  board.cards.push(card)
  factsOf(scenario, number)
  return card
}

/**
番号の Issue のカード。どのボードにも無ければ例外を投げる
*/
export function cardOf(scenario: BoardScenario, number: number): Card {
  const found = scenario.boards.flatMap(board => board.cards).find(card => card.number === number)
  if (found === undefined) throw new Error(`ボードにカードの無い Issue です: #${String(number)}`)
  return found
}

/**
「その Issue」に当たる、ボードの 1 件だけのカード
*/
export function onlyCard(scenario: BoardScenario): Card {
  const cards = scenario.boards.flatMap(board => board.cards)
  const [card] = cards
  if (card === undefined || cards.length > 1) throw new Error(`ボードのカードが 1 件ではありません: ${String(cards.length)} 件`)
  return card
}

function configOf(scenario: BoardScenario, board: Board): string {
  const repositories = scenario.repositories.map(({ name, developBranch }) => ({ owner: OWNER, name, ...(developBranch !== undefined && { develop_branch: developBranch }) }))
  const project = { number: board.number, id: board.projectId, board_url: `https://${HOST}/orgs/${OWNER}/projects/${String(board.number)}`, fields: FIELDS }
  return `${JSON.stringify({ host: HOST, owner: OWNER, project, repositories }, undefined, 2)}\n`
}

/**
checkout のテストダブルが作業ディレクトリに書く、プロジェクトの設定のファイル（相対パス → 内容）
*/
export function configFiles(scenario: BoardScenario): ReadonlyMap<string, string> {
  const files = new Map(scenario.boards.map(board => [`${PROJECTS}/${board.name}.json`, configOf(scenario, board)]))
  if (scenario.active !== undefined) files.set(`${PROJECTS}/.active`, `${scenario.active}.json\n`)
  return files
}

function issueSpec(scenario: BoardScenario, number: number, repository = 'demo'): IssueSpec {
  const { state, branch, pullRequests } = factsOf(scenario, number)
  return { number, repo: repository, state, ...(branch !== undefined && { branch }), pullRequests }
}

function listedItem(card: Card, state: string): unknown {
  const kind = card.kind === 'issue' ? 'issues' : 'pull'
  return {
    id: card.id,
    updatedAt: card.updatedAt,
    fieldValues: { nodes: [{ field: { id: FIELDS.workflow.id, name: 'pecot-status' }, name: card.column }] },
    content: {
      id: `I_${String(card.number)}`,
      number: card.number,
      title: card.title,
      state,
      url: `https://${HOST}/${card.owner}/${card.repository}/${kind}/${String(card.number)}`,
      labels: { nodes: [] },
      repository: { owner: { login: card.owner }, name: card.repository },
      issueType: null,
      subIssues: { totalCount: card.subIssues },
      parent: null,
      blockedBy: { totalCount: card.blockedBy.length },
    },
  }
}

// テスト環境のボードで、削除済みのカードを削除したときの応答と同じ形
function notFound(itemId: string): ResponseSpec {
  return { status: 200, body: { data: { deleteProjectV2Item: null }, errors: [{ type: 'NOT_FOUND', path: ['deleteProjectV2Item'], message: `Could not resolve to a node with the global id of '${itemId}'.` }] } }
}

function rejectionRules(scenario: BoardScenario): ResponseRule[] {
  const { deletedByOther } = scenario
  const rejections = scenario.rejected.map(({ operation, itemId, number, reply, times = ANY_TIMES }) => ({ match: { operation, variables: { ...(itemId !== undefined && { itemId }), ...(number !== undefined && { number }) } }, respond: respondWithError(reply), times }))
  return deletedByOther === undefined ? rejections : [...rejections, { match: { operation: DELETION, variables: { itemId: deletedByOther } }, respond: notFound(deletedByOther), times: ANY_TIMES }]
}

function lenient(rule: ResponseRule): ResponseRule {
  return { ...rule, times: ANY_TIMES }
}

function cardRules(scenario: BoardScenario, board: Board, card: Card): ResponseRule[] {
  const { projectId } = board
  const write = graphqlRule('UpdateProjectItemField', { updateProjectV2ItemFieldValue: { projectV2Item: { id: card.id } } }, { projectId, itemId: card.id })
  const deletion = graphqlRule(DELETION, { deleteProjectV2Item: { deletedItemId: card.id } }, { projectId, itemId: card.id })
  const blockedBy = card.blockedBy.map(number => issueSpec(scenario, number))
  const read = prerequisitesRule({ ...issueSpec(scenario, card.number, card.repository), owner: card.owner, title: card.title, issueType: card.issueType, subIssues: card.subIssues, ...(card.status !== undefined && { label: card.status }), blockedBy })
  return [write, deletion, read].map(rule => lenient(rule))
}

/**
ボードの今の状態を返す、GitHub サーバのテストダブルの応答
*/
export function boardRules(scenario: BoardScenario): readonly ResponseRule[] {
  const { remaining, reset } = scenario.rateLimit
  const resource = (left: number): unknown => ({ limit: POINTS_LIMIT, used: POINTS_LIMIT - left, remaining: left, reset })
  const rateLimit = lenient(restRule('GET', '/rate_limit', 200, { resources: { core: resource(POINTS_LIMIT), graphql: resource(remaining) } }))
  const boards = scenario.boards.flatMap((board) => {
    const nodes = board.cards.map(card => listedItem(card, factsOf(scenario, card.number).state))
    const list = graphqlRule('ListProjectItems', { node: { items: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } } }, { projectId: board.projectId })
    return [lenient(list), ...board.cards.flatMap(card => cardRules(scenario, board, card))]
  })
  const branches = Array.from(scenario.branchPullRequests, ([head, pullRequests]) => {
    const nodes = pullRequests.map(pullRequest => pullRequestNode({ ...pullRequest, head }, OWNER, 'demo'))
    return lenient(graphqlRule('ListPullRequestsByHead', { repository: { pullRequests: { pageInfo: { hasNextPage: false }, nodes } } }, { headRefName: head }))
  })
  return [...rejectionRules(scenario), rateLimit, ...branches, ...boards]
}

function nameOf(names: ReadonlyMap<string, string>, options: Readonly<Record<string, string>>, optionId: string): string | undefined {
  const key = Object.entries(options).find(([, id]) => id === optionId)?.[0]
  return [...names].find(([, each]) => each === key)?.[0]
}

type RejectionJudge = (operation: string, itemId: string) => boolean

// サーバのテストダブルと同じ順に回数を数え、受信した要求にエラーを返したかを判定する
function createRejectionJudge(scenario: BoardScenario): RejectionJudge {
  const remaining = scenario.rejected.map(each => ({ ...each, left: each.times ?? ANY_TIMES }))
  return (operation, itemId) => {
    if (operation === DELETION && itemId === scenario.deletedByOther) return true
    const found = remaining.find(each => each.left > 0 && each.operation === operation && (each.itemId === undefined || each.itemId === itemId))
    if (found === undefined) return false
    found.left -= 1
    return true
  }
}

function changeOf(isRejected: RejectionJudge, request: RecordedRequest): BoardChange | undefined {
  if (request.type !== 'graphql' || (request.operation !== 'UpdateProjectItemField' && request.operation !== DELETION)) return undefined
  const { projectId, itemId, optionId } = WRITE.parse(request.variables)
  const target = { projectId, itemId, isRejected: isRejected(request.operation, itemId) }
  if (optionId === undefined) return { ...target, value: undefined, kind: 'deletion' }
  const column = nameOf(COLUMNS, FIELDS.workflow.options, optionId)
  return column === undefined ? { ...target, value: nameOf(STATUSES, FIELDS.status.options, optionId), kind: 'status' } : { ...target, value: column, kind: 'column' }
}

function apply(scenario: BoardScenario, change: BoardChange): void {
  if (change.isRejected) return
  const board = scenario.boards.find(each => each.projectId === change.projectId)
  const card = board?.cards.find(each => each.id === change.itemId)
  if (board === undefined || card === undefined) return
  switch (change.kind) {
    case 'deletion': {
      board.cards = board.cards.filter(each => each !== card)
      break
    }
    case 'column': {
      card.column = change.value ?? card.column
      break
    }
    case 'status': {
      card.status = change.value
      break
    }
  }
}

function isOtherWrite(request: RecordedRequest): boolean {
  return request.type === 'rest' ? request.method !== 'GET' && request.path !== TOKEN_REVOKE_PATH : !['ListProjectItems', 'GetIssuePrerequisites', 'ListPullRequestsByHead', 'UpdateProjectItemField', DELETION].includes(request.operation)
}

/**
1 回の実行の要求から、ボードの状態を更新し、Then が読む結果を記録する
*/
export function recordBoardRun(scenario: BoardScenario, requests: readonly RecordedRequest[], outcome: string, log: string): void {
  const isRejected = createRejectionJudge(scenario)
  const changes = requests.flatMap(request => changeOf(isRejected, request) ?? [])
  for (const board of scenario.boards) board.cards = board.cards.filter(card => card.id !== scenario.deletedByOther)
  for (const change of changes) apply(scenario, change)
  scenario.run = { outcome, log, changes, others: requests.filter(request => isOtherWrite(request)) }
}
