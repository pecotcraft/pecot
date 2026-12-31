// 書く前のチェックのツールと issue_judge が共有する、読み取りの結果の受け方とボードの形
import { z } from 'zod'

import { decideBoardMove } from '@pecot/workflow-core/domain/board-move.js'
import type { BoardMove } from '@pecot/workflow-core/domain/board-move.js'
import { findRepository, getDevelopBranch, getOptionId, WORKFLOW_FIELD_NAME, workflowFieldId } from '@pecot/workflow-core/domain/config.js'
import type { ProjectConfig } from '@pecot/workflow-core/domain/config.js'
import { formatHinted } from '@pecot/workflow-core/domain/command-hint.js'
import type { BranchPullRequests, MergeablePullRequest, UnreadBranch } from '@pecot/workflow-core/domain/merge-trace.js'
import { hasStarted, isClosedByMerge, judgeReadiness, toIssuePullRequest } from '@pecot/workflow-core/domain/readiness.js'
import type { IssueFacts, IssuePullRequest, Prerequisite, Readiness } from '@pecot/workflow-core/domain/readiness.js'
import { issueReferenceKey, issueReferenceToCliReference } from '@pecot/workflow-core/domain/reference-parser.js'
import type { IssueReference } from '@pecot/workflow-core/domain/reference-parser.js'
import { repositoryFullName } from '@pecot/workflow-core/domain/repository-resolver.js'
import type { RepositoryReference } from '@pecot/workflow-core/domain/repository-resolver.js'
import { configLookupFailure, configSourcePath, findConfigFor } from '@pecot/workflow-core/infra/config-store.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import type { CheckProblem } from './check-result.js'
import { cardsOf, ISSUE_READ_GET, issueFactsOf, parseOfficial, PROJECTS_LIST_FIELDS, PROJECTS_LIST_ITEMS, projectFieldsOf, PULL_REQUEST_READ_GET, readIssueOf, readPullRequestOf } from './official-reads.js'
import { BRANCH_PULL_REQUESTS, pullRequestReadoutsOf } from './official-reads-pr.js'
import type { ReadCard, ReadIssue, ReadProjectField } from './official-reads.js'

export const READ_ISSUES = z.array(z.unknown()).optional().describe('Results of issue_read with method get (the structuredContent { issue: ... }, or the Issue object in its text content): the parent Epic and the prerequisites')
export const READ_BLOCKED_BY = z.array(z.object({
  issue: z.string().describe('The Issue whose blocked-by was read (owner/repo/N)'),
  result: z.unknown().describe('Result of issue_dependency_read with method get_blocked_by'),
})).optional()
export const READ_PROJECT_ITEMS = z.array(z.unknown()).optional().describe('Results of projects_list with method list_project_items (every page): the cards of the target, the parent and the prerequisites')
export const READ_PROJECT_FIELDS = z.unknown().optional().describe('Result of projects_list with method list_project_fields')
export const READ_PULL_REQUESTS = z.array(z.unknown()).optional().describe('Results of pull_request_read with method get: each open or merged pull request that closes a prerequisite (closed_by_pull_requests of issue_read), and those its base branch stacks on; they decide whether the Issue can stack and whether the changes of a closed prerequisite are in the develop branch')
export const READ_BRANCH_PULL_REQUESTS = z.array(z.object({
  repository: z.string().describe('Repository of the branch (owner/repo)'),
  branch: z.string().min(1).describe('The branch whose pull requests were read'),
  result: z.unknown().describe('Result of list_pull_requests with head <owner>:<branch>, state all and perPage 100, without fields. An empty list means that the branch has no pull request'),
})).optional().describe('Pull requests from each branch other than the develop branch that a pull request of a prerequisite was merged into, to tell whether the change reached the develop branch. When a result has more pages, add each page in order')

const STATUS_FIELD_NAME = 'Status'

// 設定のキー → 選択肢の表示名。ボードの選択肢を設定の ID で見つけられないときに名前で探す
const COLUMN_NAMES: Readonly<Record<string, string>> = {
  backlog: 'Backlog',
  pending: 'Pending',
  blocked: 'Blocked',
  ready: 'Ready',
  active: 'Active',
  in_review: 'In Review',
  archived: 'Archived',
}

const LABEL_NAMES: Readonly<Record<string, string>> = {
  needs_attention: 'Needs Attention',
  todo: 'Todo',
}

export function issueText(reference: IssueReference): string {
  return issueReferenceToCliReference(reference)
}

/**
読んでいない結果を求める problem
*/
export function unreadProblem(field: string, message: string, issue?: string): CheckProblem {
  return { ...issue !== undefined && { issue }, field, code: 'read-required', message }
}

/**
ボードの欄のうち、チェックが使うもの。選択肢と表示名は list_project_fields の結果を正にする
*/
export interface BoardShape {
  readonly fields: readonly ReadProjectField[]
  /**
  進行の欄（列）。見つからなければ undefined
  */
  readonly workflow: ReadProjectField | undefined
  readonly status: ReadProjectField | undefined
  /**
  進行の欄の、設定のキー（ready など）の選択肢の表示名。ボードに無ければ undefined
  */
  readonly column: (key: string) => string | undefined
  readonly label: (key: string) => string | undefined
}

function optionName(field: ReadProjectField | undefined, configId: string | undefined, fallback: string | undefined): string | undefined {
  if (field === undefined) return undefined
  const byId = configId === undefined ? undefined : field.options.find(option => option.id === configId)
  return (byId ?? field.options.find(option => option.name.toLowerCase() === fallback?.toLowerCase()))?.name
}

export function boardShapeOf(fields: readonly ReadProjectField[], config: ProjectConfig | undefined): BoardShape {
  const configuredId = config === undefined ? undefined : workflowFieldId(config)
  const workflow = fields.find(field => configuredId !== undefined && field.nodeId === configuredId)
    ?? fields.find(field => field.name.toLowerCase() === WORKFLOW_FIELD_NAME)
  const status = fields.find(field => field.dataType === 'SINGLE_SELECT' && field.name === STATUS_FIELD_NAME)
  return {
    fields,
    workflow,
    status,
    // eslint-disable-next-line security/detect-object-injection -- key は設定のキー
    column: key => optionName(workflow, config === undefined ? undefined : getOptionId(config, 'workflow', key), COLUMN_NAMES[key]),
    // eslint-disable-next-line security/detect-object-injection -- key は設定のキー
    label: key => optionName(status, config === undefined ? undefined : getOptionId(config, 'status', key), LABEL_NAMES[key]),
  }
}

/**
入力の reads を確かめて、使う形にしたもの
*/
export interface ParsedReads {
  /**
  閉じる PR は、pull_request_read の結果があればそれに差し替えてある
  */
  readonly issues: ReadonlyMap<string, ReadIssue>
  readonly cards: ReadonlyMap<string, ReadCard> | undefined
  readonly board: BoardShape | undefined
  /**
  pull_request_read（get）で読んだ PR。キーは issueReferenceKey の形
  */
  readonly pullRequests: ReadonlyMap<string, IssuePullRequest>
  /**
  list_pull_requests で読んだ、ブランチごとの PR。キーは branchKey の形
  */
  readonly branchPullRequests: ReadonlyMap<string, BranchPullRequests>
}

export interface RawReads {
  readonly issues?: readonly unknown[] | undefined
  readonly project_items?: readonly unknown[] | undefined
  readonly project_fields?: unknown
  readonly pull_requests?: readonly unknown[] | undefined
  readonly branch_pull_requests?: readonly { readonly repository: string, readonly branch: string, readonly result: unknown }[] | undefined
}

// 案内する perPage。最後のページにこの件数があれば、続きがあるとみなす
const BRANCH_PAGE_SIZE = 100

function branchKey(repository: string, branch: string): string {
  return `${repository.toLowerCase()}:${branch}`
}

function readBranchPullRequests(output: Readonly<Output>, entries: NonNullable<RawReads['branch_pull_requests']>): ReadonlyMap<string, BranchPullRequests> {
  const branches = new Map<string, BranchPullRequests>()
  for (const [index, { repository, branch, result }] of entries.entries()) {
    const read = parseOfficial(output, 'list_pull_requests', BRANCH_PULL_REQUESTS, result, `reads.branch_pull_requests[${String(index)}].result`)
    const key = branchKey(repository, branch)
    const pullRequests = pullRequestReadoutsOf(read).map(pullRequest => toIssuePullRequest(pullRequest))
    branches.set(key, { pullRequests: [...branches.get(key)?.pullRequests ?? [], ...pullRequests], isPartial: (read ?? []).length >= BRANCH_PAGE_SIZE })
  }
  return branches
}

function pullRequestKey(pullRequest: Readonly<IssuePullRequest>): string {
  return issueReferenceKey({ repository: pullRequest.repository, number: pullRequest.number })
}

export function parseReads(output: Readonly<Output>, reads: Readonly<RawReads> | undefined, config: ProjectConfig | undefined): ParsedReads {
  const pullRequests = new Map<string, IssuePullRequest>()
  const rawPullRequests = reads?.pull_requests ?? []
  for (const [index, raw] of rawPullRequests.entries()) {
    const where = `reads.pull_requests[${String(index)}]`
    const pullRequest = readPullRequestOf(output, parseOfficial(output, 'pull_request_read', PULL_REQUEST_READ_GET, raw, where), where)
    pullRequests.set(pullRequestKey(pullRequest), pullRequest)
  }
  const issues = new Map<string, ReadIssue>()
  const rawIssues = reads?.issues ?? []
  for (const [index, raw] of rawIssues.entries()) {
    const where = `reads.issues[${String(index)}]`
    const issue = readIssueOf(output, parseOfficial(output, 'issue_read', ISSUE_READ_GET, raw, where), where)
    const closing = issue.pullRequests.map(pullRequest => pullRequests.get(pullRequestKey(pullRequest)) ?? pullRequest)
    issues.set(issueReferenceKey(issue.ref), { ...issue, pullRequests: closing })
  }
  const items = reads?.project_items?.map((raw, index) => parseOfficial(output, 'projects_list', PROJECTS_LIST_ITEMS, raw, `reads.project_items[${String(index)}]`))
  const fields = reads?.project_fields === undefined ? undefined : projectFieldsOf(parseOfficial(output, 'projects_list', PROJECTS_LIST_FIELDS, reads.project_fields, 'reads.project_fields'))
  return {
    issues,
    cards: items === undefined ? undefined : cardsOf(items),
    board: fields === undefined ? undefined : boardShapeOf(fields, config),
    pullRequests,
    branchPullRequests: readBranchPullRequests(output, reads?.branch_pull_requests ?? []),
  }
}

export function columnNames(board: BoardShape): { readonly column: string, readonly label: string } {
  return { column: board.workflow?.name ?? WORKFLOW_FIELD_NAME, label: board.status?.name ?? STATUS_FIELD_NAME }
}

/**
前提 1 件の判定の事実。Issue を読んでいなければ、状態だけの事実にする（閉じた前提は済んだかが分からない）
*/
export function prerequisiteFacts(reference: IssueReference, state: 'open' | 'closed' | undefined, reads: ParsedReads, board: BoardShape): IssueFacts | undefined {
  const key = issueReferenceKey(reference)
  const issue = reads.issues.get(key)
  const card = reads.cards?.get(key)
  if (issue !== undefined) return issueFactsOf(issue, card, columnNames(board))
  if (state === undefined) return undefined
  return issueFactsOf({ ref: reference, title: '', state, body: '', pullRequests: [] }, card, columnNames(board))
}

export interface MoveRequest {
  readonly target: IssueFacts
  readonly prerequisites: readonly Prerequisite[]
  readonly hasPrerequisites: boolean
  readonly board: BoardShape
  /**
  pull_request_read で読んだ PR。スタック先をたどるのに使う
  */
  readonly pullRequests: ReadonlyMap<string, IssuePullRequest>
  readonly branchPullRequests: ReadonlyMap<string, BranchPullRequests>
  /**
  対象のリポの develop_branch。設定に無ければ undefined
  */
  readonly developmentBranch: string | undefined
  /**
  作業のブランチの作成元に指定されたブランチ
  */
  readonly startBranch?: string | undefined
}

/**
着手できるかを決められなかった理由。unread-merges は、前提の変更が開発ブランチにあるかが決まらない
*/
export type StackUndecided
  = | { readonly kind: 'unread-merges', readonly repository: RepositoryReference, readonly pullRequests: readonly MergeablePullRequest[], readonly branches: readonly UnreadBranch[] }
    | { readonly kind: 'unread-pull-requests', readonly pullRequests: readonly IssuePullRequest[] }
    | { readonly kind: 'missing-bases', readonly branches: readonly string[] }
    | { readonly kind: 'no-develop-branch', readonly repository: RepositoryReference }

export interface JudgedMove {
  readonly readiness: Readiness | undefined
  readonly move: BoardMove | undefined
  /**
  判定に要る PR か設定が足りず、着手できるかを決められなかった。決まれば undefined
  */
  readonly stackUndecided: StackUndecided | undefined
}

export function developmentBranchOf(config: ProjectConfig | undefined, repository: Readonly<RepositoryReference>): string | undefined {
  return config === undefined ? undefined : getDevelopBranch(config, repository.owner, repository.repository)
}

// PR から base をたどり、開発ブランチにも読んだ PR の head にも当たらない base を返す。届くか輪になれば undefined
function missingBaseOf(start: Readonly<IssuePullRequest>, byHead: ReadonlyMap<string, IssuePullRequest>, developmentBranch: string): string | undefined {
  const seen = new Set([start.headRefName])
  let current = start
  while (current.baseRefName !== developmentBranch) {
    const next = byHead.get(current.baseRefName)
    if (next === undefined) return current.baseRefName
    if (seen.has(next.headRefName)) return undefined
    seen.add(next.headRefName)
    current = next
  }
  return undefined
}

function missingBases(heads: readonly IssuePullRequest[], byHead: ReadonlyMap<string, IssuePullRequest>, developmentBranch: string): readonly string[] {
  const missing = heads.map(start => missingBaseOf(start, byHead, developmentBranch)).filter(branch => branch !== undefined)
  return [...new Set(missing)]
}

function stackUndecidedOf(request: Readonly<MoveRequest>, byHead: ReadonlyMap<string, IssuePullRequest>, readiness: Readiness): StackUndecided | undefined {
  // スタック先を探すのは、stackable と diverged に当たったときだけ。ほかの判定は PR のブランチに依らない
  const isStackJudged = readiness.kind === 'stackable' || readiness.reason?.code === 'diverged'
  const stack = isStackJudged ? unreadStackOf(request, byHead, readiness) : undefined
  const merges = readiness.kind === 'blocked' ? [] : readiness.unreadMerges ?? []
  if (merges.length === 0) return stack
  const branches = new Map(merges.flatMap(merge => merge.branches).map(unread => [unread.branch, unread]))
  return {
    kind: 'unread-merges',
    repository: request.target.ref.repository,
    pullRequests: [...stack?.kind === 'unread-pull-requests' ? stack.pullRequests : [], ...merges.flatMap(merge => merge.pullRequests)],
    branches: Array.from(branches, ([, unread]) => unread),
  }
}

function unreadStackOf(request: Readonly<MoveRequest>, byHead: ReadonlyMap<string, IssuePullRequest>, readiness: Readiness): StackUndecided | undefined {
  const { prerequisites, developmentBranch } = request
  const heads = prerequisites.filter(({ issue }) => !isClosedByMerge(issue)).flatMap(({ issue }) => issue.pullRequests.filter(pullRequest => pullRequest.state === 'open'))
  // 公式の issue_read の PR は head・base が空。pull_request_read で読んだ PR だけが持つ
  const unread = heads.filter(pullRequest => pullRequest.headRefName === '')
  if (unread.length > 0) return { kind: 'unread-pull-requests', pullRequests: unread }
  if (developmentBranch === undefined || developmentBranch === '') return { kind: 'no-develop-branch', repository: request.target.ref.repository }
  const missing = readiness.kind === 'blocked' ? missingBases(heads, byHead, developmentBranch) : []
  return missing.length > 0 ? { kind: 'missing-bases', branches: missing } : undefined
}

/**
develop_branch を追加する設定ファイルの案内。config は findConfigFor で選んだ設定
*/
export function missingDevelopBranchHint(config: ProjectConfig | undefined, { owner, repository }: Readonly<RepositoryReference>): string {
  const name = `${owner}/${repository}`
  const source = config === undefined ? undefined : configSourcePath(config)
  if (config === undefined || source === undefined) return `develop_branch is not set for ${name} in the project config`
  const change = findRepository(config, owner, repository) === undefined
    ? `an entry with "owner": "${owner}", "name": "${repository}" and "develop_branch" to repositories`
    : `"develop_branch" to the entry of ${name} in repositories`
  return `develop_branch is not set for ${name}: add ${change} of ${source}`
}

function pullRequestHint(pullRequests: readonly MergeablePullRequest[]): string {
  const names = pullRequests.map(pullRequest => `${repositoryFullName(pullRequest.repository)}#${String(pullRequest.number)}`).join(', ')
  return `pass the result of pull_request_read (method get) for ${names} in reads.pull_requests to decide it`
}

function branchHint({ owner, repository }: RepositoryReference, { branch, isPartial }: UnreadBranch): string {
  const query = `list_pull_requests (head: ${JSON.stringify(`${owner}:${branch}`)}, state: "all", perPage: ${String(BRANCH_PAGE_SIZE)}${isPartial ? ', page: <the number after the last page read>' : ''})`
  return isPartial
    ? `the pull requests from ${branch} of ${owner}/${repository} may have more pages: read the next page with ${query} and add it to reads.branch_pull_requests, until a page has fewer than ${String(BRANCH_PAGE_SIZE)} pull requests`
    : `pass the result of ${query} for ${owner}/${repository} in reads.branch_pull_requests with branch ${branch} to decide it`
}

/**
着手できるかを決めるのに足りない読み取りの案内
*/
export function stackUndecidedHint(undecided: StackUndecided, config: ProjectConfig | undefined): string {
  switch (undecided.kind) {
    case 'unread-merges': {
      const { repository, pullRequests, branches } = undecided
      return [...pullRequests.length > 0 ? [pullRequestHint(pullRequests)] : [], ...branches.map(branch => branchHint(repository, branch))].join('; ')
    }
    case 'unread-pull-requests': {
      return pullRequestHint(undecided.pullRequests)
    }
    case 'missing-bases': {
      return `find the open pull request whose head is ${undecided.branches.join(', ')} (list_pull_requests with head) and pass its pull_request_read (method get) result in reads.pull_requests to decide it`
    }
    case 'no-develop-branch': {
      return missingDevelopBranchHint(config, undecided.repository)
    }
  }
}

/**
決められなかったことの文。subject は着手の対象（the branch・the Issue）
*/
export function undecidedText(subject: string, undecided: StackUndecided, config: ProjectConfig | undefined): string {
  const question = undecided.kind === 'unread-merges' ? 'whether the changes of its closed prerequisites are in the develop branch' : `whether ${subject} can stack on its prerequisites`
  return `${question} is not decided: ${stackUndecidedHint(undecided, config)}`
}

/**
前提をそろえた後の判定と、列と札の動き。スタックの判定に要る PR のブランチは、pull_request_read の結果から取る
*/
export function judgeMove(request: Readonly<MoveRequest>): JudgedMove {
  const { target, prerequisites, board } = request
  const byHead = new Map(Array.from(request.pullRequests.values(), pullRequest => [pullRequest.headRefName, pullRequest]))
  const prefix = branchKey(repositoryFullName(target.ref.repository), '')
  const mergedByHead = new Map([...request.branchPullRequests].filter(([key]) => key.startsWith(prefix)).map(([key, read]) => [key.slice(prefix.length), read]))
  const readiness = judgeReadiness({ target, prerequisites, cycle: undefined, pullRequestsByHead: byHead, developmentBranch: request.developmentBranch ?? '', mergedByHead, startBranch: request.startBranch })
  const stackUndecided = readiness === undefined ? undefined : stackUndecidedOf(request, byHead, readiness)
  const move = decideBoardMove({
    eligible: target.state === 'open' && target.kind === 'task',
    column: target.column,
    label: target.label,
    hasStarted: hasStarted(target),
    hasPrerequisites: request.hasPrerequisites,
    readiness,
    available: {
      blocked: board.column('blocked') !== undefined,
      needsAttention: board.label('needs_attention') !== undefined,
      todo: board.label('todo') !== undefined,
    },
  })
  return { readiness, move, stackUndecided }
}

export type ConfigChoice
  = | { readonly kind: 'found', readonly config: ProjectConfig, readonly source: string }
    | { readonly kind: 'problem', readonly message: string }

/**
起票先のリポの設定を選ぶ。選べなければ、その理由の文
*/
export function configFor(target: Readonly<RepositoryReference>, project: string | undefined, commandPath: readonly string[]): ConfigChoice {
  const lookup = findConfigFor(target, project)
  return lookup.kind === 'found' ? { kind: 'found', config: lookup.found.config, source: lookup.found.path } : { kind: 'problem', message: formatHinted(configLookupFailure(lookup, target, commandPath).message) }
}
