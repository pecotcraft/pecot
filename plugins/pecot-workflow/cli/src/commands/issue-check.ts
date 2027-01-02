/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- 入力は zod の出力の型で、readonly にできない */
// issue_check。起票の前に、issue_write に渡す引数が pecot の起票の決まり（題・置く列・前提）に合うかを返す
import { z } from 'zod'

import { resolveBatch } from '@pecot/workflow-core/domain/batch-plan.js'
import type { BatchFile, PlanRow, ResolvedPrerequisite } from '@pecot/workflow-core/domain/batch-plan.js'
import { formatHinted } from '@pecot/workflow-core/domain/command-hint.js'
import type { ProjectConfig } from '@pecot/workflow-core/domain/config.js'
import { findBatchDuplicate, planOrders, usedOrdersOf } from '@pecot/workflow-core/domain/issue-order.js'
import type { OrderRequest, UsedOrder } from '@pecot/workflow-core/domain/issue-order.js'
import { buildIssueTitle, epicTargetRepository, splitIssueTitle, titlePrefixOf } from '@pecot/workflow-core/domain/issue-rules.js'
import type { TitleParts } from '@pecot/workflow-core/domain/issue-rules.js'
import { readWaitsForMerge, WAITS_FOR_MERGE_HEADING } from '@pecot/workflow-core/domain/prerequisites.js'
import { pythonStrip } from '@pecot/workflow-core/domain/python-format.js'
import { displayReference, stackChains } from '@pecot/workflow-core/domain/readiness.js'
import type { Prerequisite, Progression } from '@pecot/workflow-core/domain/readiness.js'
import { createIssueReference, issueReferenceKey, parseIssueReference, ReferenceParseError } from '@pecot/workflow-core/domain/reference-parser.js'
import type { IssueReference } from '@pecot/workflow-core/domain/reference-parser.js'
import { createRepositoryReference, splitOwnerRepository } from '@pecot/workflow-core/domain/repository-resolver.js'
import type { RepositoryReference } from '@pecot/workflow-core/domain/repository-resolver.js'
import { configLookupFailure, findConfigFor, loadNamedConfig } from '@pecot/workflow-core/infra/config-store.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { GlobalInput } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { PROJECT_INPUT } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { columnNames, configFor, developmentBranchOf, issueText, judgeMove, parseReads, prerequisiteFacts, READ_BRANCH_PULL_REQUESTS, READ_ISSUES, READ_PROJECT_FIELDS, READ_PROJECT_ITEMS, READ_PULL_REQUESTS, undecidedText, unreadProblem } from './check-reads.js'
import type { BoardShape, ParsedReads } from './check-reads.js'
import { CHECK_RESULT_SHAPE } from './check-result.js'
import type { CheckProblem } from './check-result.js'
import { issueFactsOf, ISSUE_READ_SUB_ISSUES, parseOfficial, subIssueIdsOf, subIssueTitlesOf } from './official-reads.js'
import type { ReadProjectField } from './official-reads.js'
import { targetRepository, undecidedBoardReason } from './target-board.js'
import type { Undecided } from './target-board.js'

const CHECK_PATH = ['issue', 'check']
const PLACEHOLDER_PATTERN = /\{\{issue:([^{}\s]+)\}\}/gu
// GitHub が 1 つの Issue に付けられる blocked by の数
const MAX_BLOCKED_BY = 50
// 一括の key を、Waits for merge の節と判定で Issue の番号として読むための仮の番号
const PLACEHOLDER_NUMBER_BASE = 900_000_000
const STATUS_FIELD_NAME = 'Status'
// GitHub が 1 ページに返す sub-issue の最大の件数
const SUB_ISSUES_PER_PAGE = 100

const BLOCKED_BY_ENTRY = z.object({
  issue: z.string().min(1).describe('Prerequisite: owner/repo/N for an existing Issue, or the key of an earlier Issue in the batch'),
  wait: z.enum(['stack', 'merge']).default('stack').describe('stack (build on its branch; the default) or merge (wait until it is merged)'),
  reason: z.string().optional().describe('With wait merge only: why it waits for the merge, in one line'),
})

const ISSUE_FIELD_ENTRY = z.object({
  field_name: z.string().min(1).describe('Name of the Issue field'),
  // 枝ごとに describe を付けて、JSON Schema を型の配列でなく anyOf にする（定義書の書き出しが受ける形）
  value: z.union([z.string().describe('Value of a text or date field'), z.number().describe('Value of a number field'), z.boolean().describe('Same as issue_write')]).optional().describe('Value of a text, number or date field'),
  field_option_name: z.string().optional().describe('Option name of a single select field'),
  delete: z.boolean().optional().describe('True to clear the field'),
})

const PROJECT_FIELD_ENTRY = z.object({
  name: z.string().optional().describe('Name of the board field'),
  id: z.number().int().optional().describe('Id of the board field (the id in list_project_fields; same as updated_field.id of projects_write)'),
  value: z.union([z.string().describe('Option name, option id or text'), z.number().describe('Number or option id'), z.null().describe('Clears the field')]).describe('Value as passed to projects_write: an option name or option id for a single select, null to clear'),
})

const ISSUE_ARGS = z.strictObject({
  key: z.string().optional().describe('In a batch: the name blocked_by and {{issue:key}} of later Issues use for this one'),
  kind: z.enum(['task', 'bug', 'epic', 'tracker']).describe('pecot kind of the Issue'),
  owner: z.string().optional().describe('Owner of the repository to write to'),
  repo: z.string().optional().describe('Name of the repository to write to'),
  title: z.string().optional().describe('Same as issue_write'),
  body: z.string().optional().describe('Same as issue_write'),
  type: z.union([z.string().min(1).describe('Issue type name'), z.null().describe('Clears the type')]).optional().describe('Same as issue_write: a GitHub Issue type name'),
  labels: z.array(z.string()).optional().describe('Same as issue_write'),
  assignees: z.array(z.string()).optional().describe('Same as issue_write'),
  milestone: z.number().int().optional().describe('Same as issue_write'),
  issue_fields: z.array(ISSUE_FIELD_ENTRY).optional().describe('Same as issue_write'),
  parent_owner: z.string().optional().describe('Owner of the repository of the parent Epic; omit with parent_repo when it is in owner/repo'),
  parent_repo: z.string().optional().describe('Name of the repository of the parent Epic; omit with parent_owner when it is in owner/repo'),
  parent_issue_number: z.number().int().min(1).optional().describe('Number of the parent Epic'),
  blocked_by: z.array(BLOCKED_BY_ENTRY).optional().describe('Prerequisites to write with issue_dependency_write after the create'),
  project_fields: z.array(PROJECT_FIELD_ENTRY).optional().describe('Board fields to write with projects_write (update_project_item), including the column (pecot-status)'),
})

const SUB_ISSUES_READ = z.object({
  parent: z.string().describe('The parent Epic whose sub-issues were read (owner/repo/N)'),
  result: z.unknown().describe('Result of issue_read with method get_sub_issues'),
})

const ISSUE_CHECK_INPUT = z.object({
  method: z.enum(['create']).describe('create, before issue_write with method create (several Issues for a batch, in the order to write)'),
  project: PROJECT_INPUT,
  issues: z.array(ISSUE_ARGS).min(1).describe('Arguments of each Issue: the same values passed to the write tools'),
  reads: z.object({
    issues: READ_ISSUES,
    sub_issues: z.array(SUB_ISSUES_READ).optional().describe('Results of issue_read with method get_sub_issues for each parent Epic (one entry per page, every page); pass the parent Epic itself in issues'),
    project_items: READ_PROJECT_ITEMS.describe('Results of projects_list with method list_project_items (every page): the cards of the prerequisites, to tell a prerequisite in Pending'),
    project_fields: READ_PROJECT_FIELDS,
    pull_requests: READ_PULL_REQUESTS,
    branch_pull_requests: READ_BRANCH_PULL_REQUESTS,
  }).optional().describe('Results of the official GitHub MCP reads the check needs'),
})

type CheckInput = z.output<typeof ISSUE_CHECK_INPUT> & GlobalInput
type IssueArguments = CheckInput['issues'][number]

const PLAN_PREREQUISITE_DATA = z.strictObject({
  issue: z.string().describe('Prerequisite: key of an Issue in the batch, or #N / owner/repo#N for an existing Issue'),
  wait: z.enum(['stack', 'merge']).describe('How to wait for the prerequisite'),
})

const PLAN_ROW_DATA = z.strictObject({
  key: z.string().describe('Key of the Issue (issues[i] when it has none)'),
  order: z.int().optional().describe('Order number in the title (omitted without a parent Epic, and while reads.sub_issues lacks some of its sub-issues)'),
  blockedBy: z.array(PLAN_PREREQUISITE_DATA).describe('Prerequisites in the order written'),
  approach: z.enum(['alone', 'wait-merge', 'stack', 'join']).describe('How to proceed'),
  stackOn: z.string().optional().describe('Prerequisite to stack on (only when approach is stack)'),
})

const STACK_CHAIN = z.array(z.string())

const ISSUE_CHECK_OUTPUT = z.strictObject({
  ...CHECK_RESULT_SHAPE,
  plan: z.array(PLAN_ROW_DATA).optional().describe('How each Issue proceeds, in the order given'),
  stackableChains: z.array(STACK_CHAIN).optional().describe('Stackable chains, each from the bottom; Issues of the batch by key, existing Issues as #N or owner/repo#N (omitted when none)'),
})

type CheckOutput = z.input<typeof ISSUE_CHECK_OUTPUT>

/**
1 件の Issue の、確かめに使う形
*/
interface Target {
  readonly index: number
  readonly args: IssueArguments
  /**
  problem の issue。一括のときだけ持つ
  */
  readonly label: string | undefined
  /**
  一括の中の名前（key か issues[i]）
  */
  readonly name: string
  readonly home: RepositoryReference | undefined
  readonly parent: IssueReference | undefined
  readonly title: string | undefined
  readonly body: string | undefined
}

class Findings {
  readonly problems: CheckProblem[] = []
  readonly warnings: string[] = []

  add(target: Readonly<Target> | undefined, field: string, code: string, message: string, candidates?: readonly string[]): void {
    this.problems.push({ ...target?.label !== undefined && { issue: target.label }, field, code, message, ...candidates !== undefined && candidates.length > 0 && { candidates: [...candidates] } })
  }

  push(problem: Readonly<CheckProblem>, target?: Readonly<Target>): void {
    this.problems.push({ ...target?.label !== undefined && { issue: target.label }, ...problem })
  }

  warn(target: Readonly<Target> | undefined, message: string): void {
    this.warnings.push(target?.label === undefined ? message : `${target.label}: ${message}`)
  }
}

function given(value: string | null | undefined): string | undefined {
  return value === null || value === undefined || pythonStrip(value) === '' ? undefined : value
}

function repositoryOf(owner: string | undefined, repository: string | undefined): RepositoryReference | undefined {
  if (owner === undefined || repository === undefined) return undefined
  const parts = splitOwnerRepository(`${pythonStrip(owner)}/${pythonStrip(repository)}`)
  return parts === undefined ? undefined : createRepositoryReference(parts.owner, parts.repository)
}

// parent_owner と parent_repo を省くと、issue_write と同じく起票先のリポの Epic にする
function parentOf(issue: Readonly<IssueArguments>, target: Readonly<Target>, findings: Findings): IssueReference | undefined {
  const owner = given(issue.parent_owner)
  const repository = given(issue.parent_repo)
  const number = issue.parent_issue_number
  const hasRepository = owner !== undefined || repository !== undefined
  if (number === undefined) {
    if (hasRepository) findings.add(target, 'parent_issue_number', 'parent', 'give parent_issue_number with parent_owner and parent_repo')
    return undefined
  }
  if (!hasRepository) return target.home === undefined ? undefined : createIssueReference(target.home, number)
  if (owner === undefined || repository === undefined) {
    findings.add(target, 'parent_issue_number', 'parent', 'give parent_owner and parent_repo together, or omit both to use owner and repo')
    return undefined
  }
  const home = repositoryOf(owner, repository)
  if (home === undefined) {
    findings.add(target, 'parent_repo', 'value', `${owner}/${repository} is not a repository name`)
    return undefined
  }
  return createIssueReference(home, number)
}

function targetsOf(input: Readonly<CheckInput>, findings: Findings): readonly Target[] {
  const isBatch = input.issues.length > 1
  return input.issues.map((issue, index) => {
    const key = given(issue.key)
    const name = key ?? `issues[${String(index)}]`
    const partial: Target = { index, args: issue, label: isBatch ? name : undefined, name, home: repositoryOf(given(issue.owner), given(issue.repo)), parent: undefined, title: given(issue.title), body: issue.body }
    return { ...partial, parent: parentOf(issue, partial, findings) }
  })
}

// --- 起票先と設定 ---

interface ChosenConfig {
  readonly config: ProjectConfig | undefined
  readonly source: string | undefined
}

interface EpicHome {
  /**
  Epic を作成するリポジトリ。設定に無ければ undefined
  */
  readonly aggregation: string | undefined
}

// project か、作業中のリポジトリのボードの設定から、Epic を作成するリポジトリを決める
function epicHomeOf({ project, repo }: Readonly<CheckInput>): EpicHome | Undecided {
  if (project !== undefined) return { aggregation: loadNamedConfig(project)?.config.aggregation_repo }
  const repository = targetRepository(repo)
  if ('reason' in repository) return repository
  const lookup = findConfigFor(repository)
  if (lookup.kind === 'found') return { aggregation: lookup.found.config.aggregation_repo }
  return { reason: lookup.kind === 'ambiguous' ? configLookupFailure(lookup, repository, CHECK_PATH).message : undecidedBoardReason(repository, lookup) }
}

function addMissingRepository(target: Readonly<Target>, input: Readonly<CheckInput>, findings: Findings): void {
  const required = 'owner and repo are required'
  const epicHome = target.args.kind === 'epic' ? epicHomeOf(input) : { aggregation: undefined }
  if ('reason' in epicHome) findings.add(target, 'repo', 'required', `${required}: ${formatHinted(epicHome.reason)}`)
  else if (epicHome.aggregation === undefined) findings.add(target, 'repo', 'required', required)
  else findings.add(target, 'repo', 'required', `${required}: write an Epic to aggregation_repo ${epicHome.aggregation}`, [epicHome.aggregation])
}

// 起票先のリポから設定を選ぶ。Epic は aggregation_repo の方針も見る
function configOfTarget(target: Readonly<Target>, input: Readonly<CheckInput>, findings: Findings): ChosenConfig {
  const { args, home } = target
  if (home === undefined) {
    const isGiven = given(args.owner) !== undefined || given(args.repo) !== undefined
    if (isGiven) findings.add(target, 'repo', 'value', `${String(args.owner)}/${String(args.repo)} is not a repository name`)
    else addMissingRepository(target, input, findings)
    return { config: undefined, source: undefined }
  }
  const chosen = configFor(home, input.project, CHECK_PATH)
  if (chosen.kind === 'problem') {
    findings.add(target, 'repo', 'not-in-project', chosen.message)
    return { config: undefined, source: undefined }
  }
  if (args.kind === 'epic') {
    const aggregation = chosen.config.aggregation_repo
    const epic = epicTargetRepository(`${home.owner}/${home.repository}`, aggregation)
    if (epic.kind === 'resolved' && epic.isException) findings.warn(target, `the Epic is written to ${home.owner}/${home.repository}, not to aggregation_repo ${String(aggregation)}; keep it only when the exception is intended`)
  }
  return { config: chosen.config, source: chosen.source }
}

function chooseConfig(targets: readonly Target[], input: Readonly<CheckInput>, findings: Findings): ProjectConfig | undefined {
  const chosen = targets.map(target => ({ target, ...configOfTarget(target, input, findings) }))
  const found = chosen.filter(entry => entry.source !== undefined)
  const [first] = found
  if (first !== undefined && found.some(entry => entry.source !== first.source)) {
    findings.add(undefined, 'issues', 'project', `the Issues belong to different project configs: ${found.map(entry => `${entry.target.name} (${String(entry.source)})`).join(', ')}; check them separately`)
  }
  return first?.config
}

// --- 本文 ---

function bodyProblems(target: Readonly<Target>, earlierKeys: ReadonlySet<string>, findings: Findings): void {
  const { body } = target
  if (body === undefined || pythonStrip(body) === '') {
    findings.add(target, 'body', 'required', 'create needs body')
    return
  }
  for (const [, key] of body.matchAll(PLACEHOLDER_PATTERN)) {
    if (key !== undefined && earlierKeys.has(key)) continue
    findings.add(target, 'body', 'placeholder', `{{issue:${String(key)}}} does not point to an earlier Issue of the batch (forward reference or unknown key); put the Issue it points to earlier`)
  }
}

// --- 題と番号 ---

interface OrderPlan {
  /**
  Issue の順の、決まった番号。親の無い Issue は undefined
  */
  readonly orders: ReadonlyMap<number, number>
}

function titleParts(target: Readonly<Target>): TitleParts | undefined {
  return target.title === undefined ? undefined : splitIssueTitle(target.args.kind, target.title)
}

function orderOf(target: Readonly<Target>): number | undefined {
  const parts = titleParts(target)
  return parts !== undefined && parts.parentEpic === target.parent?.number ? parts.order : undefined
}

/**
親 Epic 1 件の sub-issue の、渡されたすべてのページの内容
*/
interface ReadSiblings {
  readonly used: readonly UsedOrder[]
  readonly ids: ReadonlySet<number | string>
  /**
  空のページがあれば、最後まで読んでいる
  */
  readonly isAtEnd: boolean
}

function siblingsByParent(output: Readonly<Output>, reads: Readonly<RawReads>, findings: Findings): ReadonlyMap<string, ReadSiblings> {
  const siblings = new Map<string, ReadSiblings>()
  const entries = reads.sub_issues ?? []
  for (const [index, entry] of entries.entries()) {
    let parent: IssueReference
    try {
      parent = parseIssueReference(entry.parent)
    }
    catch (error: unknown) {
      if (!(error instanceof ReferenceParseError)) throw error
      findings.add(undefined, `reads.sub_issues[${String(index)}].parent`, 'value', `${entry.parent} is not owner/repo/N`)
      continue
    }
    const read = parseOfficial(output, 'issue_read', ISSUE_READ_SUB_ISSUES, entry.result, `reads.sub_issues[${String(index)}].result`)
    const key = issueReferenceKey(parent)
    const earlier = siblings.get(key)
    siblings.set(key, {
      used: [...earlier?.used ?? [], ...usedOrdersOf(subIssueTitlesOf(read), parent.number)],
      ids: new Set([...earlier?.ids ?? [], ...subIssueIdsOf(read)]),
      isAtEnd: earlier?.isAtEnd === true || (read.sub_issues ?? []).length === 0,
    })
  }
  return siblings
}

// 親 Epic の sub-issue を最後まで読んだか。足りない読み取りは problem にする
function hasAllSiblings(parent: IssueReference, siblings: ReadSiblings | undefined, issues: ParsedReads['issues'], findings: Findings): boolean {
  if (siblings === undefined) {
    findings.push(unreadProblem('reads.sub_issues', `read the sub-issues of ${issueText(parent)} with issue_read (method get_sub_issues) and add it to reads.sub_issues with parent ${issueText(parent)}: the order in the title must not be used by a sibling`))
    return false
  }
  const epic = issues.get(issueReferenceKey(parent))
  if (epic === undefined) {
    findings.push(unreadProblem('reads.issues', `read ${issueText(parent)} with issue_read (method get) and add it to reads.issues: its number of sub-issues tells whether reads.sub_issues has all of them`))
    return false
  }
  const { subIssuesTotal: total } = epic
  if (total === undefined) {
    findings.warn(undefined, `the result of issue_read for ${issueText(parent)} has no number of sub-issues; whether reads.sub_issues has all of them is not checked`)
    return true
  }
  const count = siblings.ids.size
  if (count >= total) return true
  if (siblings.isAtEnd) {
    findings.warn(undefined, `${String(total - count)} of the ${String(total)} sub-issues of ${issueText(parent)} cannot be read; an order one of them uses is not detected`)
    return true
  }
  const page = Math.floor(count / SUB_ISSUES_PER_PAGE) + 1
  findings.push(unreadProblem('reads.sub_issues', `reads.sub_issues has ${String(count)} of the ${String(total)} sub-issues of ${issueText(parent)}: read the rest with issue_read (method get_sub_issues, page ${String(page)}, perPage ${String(SUB_ISSUES_PER_PAGE)}) and add every page to reads.sub_issues. If that page is already added, read the next one, and add an empty page too`))
  return false
}

// 親ごとに、兄弟の題と一括の中の番号から、重なりを見て、番号の無い Issue に振る番号を決める
function planTitleOrders(targets: readonly Target[], read: ReadonlyMap<string, ReadSiblings>, issues: ParsedReads['issues'], findings: Findings): OrderPlan {
  const groups = new Map<string, { readonly parent: IssueReference, readonly members: Target[] }>()
  for (const target of targets) {
    if (target.parent === undefined) continue
    const key = issueReferenceKey(target.parent)
    const group = groups.get(key) ?? { parent: target.parent, members: [] }
    group.members.push(target)
    groups.set(key, group)
  }
  const orders = new Map<number, number>()
  for (const [key, { parent, members }] of groups) {
    const requests = members.map((target): OrderRequest => ({ file: target.name, order: orderOf(target) }))
    const duplicate = findBatchDuplicate(requests)
    if (duplicate !== undefined) {
      findings.add(undefined, 'title', 'order-conflict', `order ${String(duplicate.order)} under ${issueText(parent)} is given to more than one Issue: ${duplicate.files.join(', ')}`)
      continue
    }
    const siblings = read.get(key)
    const isComplete = hasAllSiblings(parent, siblings, issues, findings)
    const plan = planOrders(siblings?.used, requests)
    if (plan.kind === 'duplicate-existing') {
      const member = members.find(target => orderOf(target) === plan.order)
      const rest = member === undefined ? undefined : titleParts(member)?.rest
      const fixed = !isComplete || member === undefined || rest === undefined ? [] : [expectedTitle(member, rest, plan.nextAvailable)]
      const next = isComplete ? `; the next free order is ${String(plan.nextAvailable)}` : ''
      findings.add(member, 'title', 'order-conflict', `order ${String(plan.order)} under ${issueText(parent)} is used by #${String(plan.existing.number)} (${plan.existing.title})${next}`, fixed)
      continue
    }
    if (!isComplete || plan.kind !== 'planned') continue
    for (const [position, order] of plan.orders.entries()) {
      const member = members.at(position)
      if (member !== undefined) orders.set(member.index, order)
    }
  }
  return { orders }
}

function expectedTitle(target: Readonly<Target>, rest: string, order: number | undefined): string {
  return buildIssueTitle(target.args.kind, rest, { parentEpic: target.parent?.number, order: target.parent === undefined ? undefined : order })
}

function titleProblems(target: Readonly<Target>, plan: Readonly<OrderPlan>, findings: Findings): void {
  const order = plan.orders.get(target.index)
  const parts = titleParts(target)
  if (parts === undefined) {
    findings.add(target, 'title', 'required', 'create needs title')
    return
  }
  const expected = expectedTitle(target, parts.rest, order ?? orderOf(target))
  if (titlePrefixOf(target.args.kind) !== '' && !parts.hasPrefix) {
    findings.add(target, 'title', 'title-prefix', `the title of kind ${target.args.kind} starts with ${titlePrefixOf(target.args.kind)}`, [expected])
  }
  if (target.parent === undefined) {
    if (parts.order !== undefined && target.args.parent_issue_number === undefined) findings.add(target, 'title', 'title-order', `${parts.orderText.trim()} needs a parent Epic: give parent_issue_number, or remove it from the title`)
  }
  else if (parts.parentEpic !== target.parent.number || parts.order === undefined) {
    findings.add(target, 'title', 'title-order', `the title of a sub-issue of ${issueText(target.parent)} starts with #${String(target.parent.number)}-<order>: after the prefix`, order === undefined ? [] : [expected])
  }
}

// --- ボードの欄 ---

interface ProjectEntry {
  readonly field: ReadProjectField | undefined
  readonly value: string | number | null
}

function projectEntries(target: Readonly<Target>, board: BoardShape | undefined): readonly ProjectEntry[] {
  return (target.args.project_fields ?? []).map((entry): ProjectEntry => {
    const name = given(entry.name)
    const byId = entry.id === undefined ? undefined : board?.fields.find(field => field.id === String(entry.id))
    const field = byId ?? (name === undefined ? undefined : board?.fields.find(field => field.name.toLowerCase() === name.toLowerCase()))
    // 単一選択の値は、選択肢の ID でも名前でも書ける。照らすときは名前にそろえる
    const option = typeof entry.value === 'string' ? field?.options.find(candidate => candidate.id === entry.value) : undefined
    return { field, value: option?.name ?? entry.value }
  })
}

function isField(field: ReadProjectField | undefined, other: ReadProjectField | undefined): boolean {
  return field !== undefined && field.id === other?.id
}

interface CheckContext {
  readonly board: BoardShape | undefined
  readonly parsed: ParsedReads
  readonly config: ProjectConfig | undefined
}

// --- 置く列 ---

interface Batch {
  readonly prerequisites: readonly (readonly ResolvedPrerequisite[])[]
  readonly progressions: ReadonlyMap<string, Progression>
}

function placeholderReference(home: RepositoryReference, index: number): IssueReference {
  return createIssueReference(home, PLACEHOLDER_NUMBER_BASE + index)
}

// 起票の時に置く列の表示名。前提がすべて既存の Issue なら、済んだかで Ready にする
function expectedColumns(target: Readonly<Target>, prerequisites: readonly ResolvedPrerequisite[], context: Readonly<CheckContext>, board: BoardShape, findings: Findings): readonly string[] | undefined {
  const name = (key: string, fallback: string): string => board.column(key) ?? fallback
  if (target.args.kind === 'epic' || target.args.kind === 'tracker') return [name('backlog', 'Backlog')]
  if (prerequisites.length === 0) return [name('ready', 'Ready')]
  const blocked = board.column('blocked')
  if (blocked === undefined) {
    findings.warn(target, 'the board has no Blocked column; an Issue with blocked-by is placed in Ready')
    return [name('ready', 'Ready')]
  }
  if (prerequisites.some(({ target: prerequisite }) => prerequisite.kind === 'file') || target.home === undefined) return [blocked]
  const facts: Prerequisite[] = []
  for (const prerequisite of prerequisites) {
    if (prerequisite.target.kind !== 'existing') continue
    const { reference } = prerequisite.target
    const issue = context.parsed.issues.has(issueReferenceKey(reference)) ? prerequisiteFacts(reference, undefined, context.parsed, board) : undefined
    if (issue === undefined) {
      findings.push(unreadProblem('reads.issues', `read ${issueText(reference)} with issue_read (method get): the column depends on whether the prerequisites are done`), target)
      return undefined
    }
    facts.push({ issue, wait: prerequisite.wait, reason: prerequisite.reason })
  }
  const self = issueFactsOf({ ref: placeholderReference(target.home, target.index), title: '', state: 'open', body: '', pullRequests: [] }, undefined, columnNames(board))
  const judged = judgeMove({
    target: { ...self, column: blocked },
    prerequisites: facts,
    hasPrerequisites: true,
    board,
    pullRequests: context.parsed.pullRequests,
    branchPullRequests: context.parsed.branchPullRequests,
    developmentBranch: developmentBranchOf(context.config, target.home),
  })
  if (judged.stackUndecided !== undefined) {
    findings.warn(target, `${undecidedText('the Issue', judged.stackUndecided, context.config)}; Ready and Blocked are both accepted`)
    return [name('ready', 'Ready'), blocked]
  }
  return [judged.move?.column?.to === 'Ready' ? name('ready', 'Ready') : blocked]
}

interface WrittenColumn {
  readonly workflow: ReadProjectField
  readonly entry: ProjectEntry | undefined
}

// Status を書いていないかを見る。列を確かめられるなら、列の欄と書いた値を返す
function writtenColumn(target: Readonly<Target>, entries: readonly ProjectEntry[], board: BoardShape | undefined, findings: Findings): WrittenColumn | undefined {
  if (board === undefined) return undefined
  if (entries.some(entry => isField(entry.field, board.status))) findings.add(target, `project_fields.${STATUS_FIELD_NAME}`, 'status-field', `${STATUS_FIELD_NAME} is written by the pecot automation; leave it out`)
  const { workflow } = board
  if (workflow === undefined) {
    findings.add(target, 'reads.project_fields', 'board', 'the board has no column field (pecot-status) of the project config; add it with project_check and the project-fields operation of github-ops, then read the board again with project_activate')
    return undefined
  }
  return { workflow, entry: entries.find(entry => isField(entry.field, workflow)) }
}

function columnValueProblems(target: Readonly<Target>, column: Readonly<WrittenColumn>, names: readonly string[], findings: Findings): void {
  const { workflow, entry } = column
  const field = `project_fields.${workflow.name}`
  if (entry === undefined) {
    findings.add(target, field, 'required', `write the column ${workflow.name}: ${names.join(' or ')}`, names)
    return
  }
  const { value } = entry
  if (typeof value !== 'string' || names.every(name => name.toLowerCase() !== value.toLowerCase())) findings.add(target, field, 'column', `the column at creation is ${names.join(' or ')} (given: ${String(value)})`, names)
}

// --- 前提 ---

function displayOf(prerequisite: Readonly<ResolvedPrerequisite>, home: RepositoryReference): string {
  return prerequisite.target.kind === 'file' ? prerequisite.key : displayReference(prerequisite.target.reference, home)
}

function blockedByUsage(target: Readonly<Target>, findings: Findings): void {
  const entries = target.args.blocked_by ?? []
  if (entries.length === 0) return
  if (target.args.kind === 'epic' || target.args.kind === 'tracker') findings.add(target, 'blocked_by', 'unexpected', `an Issue of kind ${target.args.kind} has no prerequisites`)
  if (entries.length > MAX_BLOCKED_BY) findings.add(target, 'blocked_by', 'limit', `an Issue takes up to ${String(MAX_BLOCKED_BY)} blocked-by Issues`)
  for (const [index, entry] of entries.entries()) {
    const reason = entry.reason?.trim()
    if (entry.wait === 'merge' && (reason === undefined || reason === '')) findings.add(target, `blocked_by[${String(index)}].reason`, 'required', 'wait merge needs reason: why it waits for the merge, in one line')
    if (entry.wait === 'stack' && entry.reason !== undefined) findings.add(target, `blocked_by[${String(index)}].reason`, 'unexpected', 'reason is only for wait merge; a stack prerequisite has no reason')
    if (reason !== undefined && /[\r\n]/u.test(reason)) findings.add(target, `blocked_by[${String(index)}].reason`, 'value', 'reason must be a single line')
  }
}

// 本文の Waits for merge の節が、wait merge の前提と理由を挙げているか。一括の key は {{issue:key}} で書く
function waitsForMergeProblems(target: Readonly<Target>, prerequisites: readonly ResolvedPrerequisite[], keyIndexes: ReadonlyMap<string, number>, findings: Findings): void {
  const { home, body } = target
  if (home === undefined || body === undefined) return
  const localBody = body.replaceAll(PLACEHOLDER_PATTERN, (whole: string, key: string) => {
    const index = keyIndexes.get(key)
    return index === undefined ? whole : `#${String(PLACEHOLDER_NUMBER_BASE + index)}`
  })
  const section = readWaitsForMerge(localBody, home)
  if (section.kind === 'malformed') {
    findings.add(target, 'body', 'waits-for-merge', `the ${WAITS_FOR_MERGE_HEADING} section is malformed: ${section.reason}; write one line per prerequisite as "- #N: <reason>"`)
    return
  }
  const lines = section.kind === 'ok' ? section.lines : []
  const referenceOfPrerequisite = (prerequisite: Readonly<ResolvedPrerequisite>): IssueReference => prerequisite.target.kind === 'existing' ? prerequisite.target.reference : placeholderReference(home, prerequisite.target.index)
  const written = (prerequisite: Readonly<ResolvedPrerequisite>): string => prerequisite.target.kind === 'file' ? `{{issue:${prerequisite.key}}}` : displayReference(prerequisite.target.reference, home)
  const merges = prerequisites.filter(prerequisite => prerequisite.wait === 'merge')
  for (const prerequisite of merges) {
    const key = issueReferenceKey(referenceOfPrerequisite(prerequisite))
    const line = lines.find(candidate => issueReferenceKey(candidate.ref) === key)
    const reason = prerequisite.reason?.trim() ?? ''
    if (line === undefined) findings.add(target, 'body', 'waits-for-merge', `add the line of ${displayOf(prerequisite, home)} to the ${WAITS_FOR_MERGE_HEADING} section at the end of the body`, [`- ${written(prerequisite)}: ${reason}`])
    else if (line.reason !== reason) findings.add(target, 'body', 'waits-for-merge', `the reason of ${displayOf(prerequisite, home)} in the ${WAITS_FOR_MERGE_HEADING} section differs from blocked_by`, [`- ${written(prerequisite)}: ${reason}`])
  }
  const mergeKeys = new Set(merges.map(prerequisite => issueReferenceKey(referenceOfPrerequisite(prerequisite))))
  for (const line of lines) {
    if (mergeKeys.has(issueReferenceKey(line.ref))) continue
    const index = line.ref.number - PLACEHOLDER_NUMBER_BASE
    const shown = index >= 0 && isSameHome(line.ref, home) ? [...keyIndexes].find(([, value]) => value === index)?.[0] ?? displayReference(line.ref, home) : displayReference(line.ref, home)
    findings.add(target, 'body', 'waits-for-merge', `remove the line of ${shown} from the ${WAITS_FOR_MERGE_HEADING} section: it is not a wait merge prerequisite in blocked_by`)
  }
}

function isSameHome(reference: IssueReference, home: RepositoryReference): boolean {
  return reference.repository.owner.toLowerCase() === home.owner.toLowerCase() && reference.repository.repository.toLowerCase() === home.repository.toLowerCase()
}

function resolveTargets(targets: readonly Target[], findings: Findings): Batch | undefined {
  const keyed = new Map<string, Target>()
  for (const target of targets) {
    const key = given(target.args.key)
    if (key === undefined) continue
    if (keyed.has(key)) findings.add(target, 'key', 'duplicate-key', `key ${key} is given to more than one Issue`)
    keyed.set(key, target)
  }
  const files = targets.map((target): BatchFile => {
    const key = given(target.args.key)
    return {
      name: target.name,
      key: target.name,
      keys: key === undefined ? [] : [key],
      blockedBy: (target.args.blocked_by ?? []).map(({ issue, wait, reason }) => ({ issue, wait, reason: reason?.trim() })),
    }
  })
  const resolution = resolveBatch(files)
  if (resolution.kind === 'error') {
    findings.add(undefined, 'blocked_by', 'blocked-by', resolution.message)
    return undefined
  }
  return { prerequisites: resolution.prerequisites, progressions: resolution.progressions }
}

// --- 出力 ---

function planRows(targets: readonly Target[], batch: Readonly<Batch>, plan: Readonly<OrderPlan>): readonly PlanRow[] {
  return targets.map((target): PlanRow => ({
    file: target.name,
    order: plan.orders.get(target.index),
    prerequisites: batch.prerequisites.at(target.index) ?? [],
    progression: batch.progressions.get(target.name),
  }))
}

function planData(rows: readonly PlanRow[], home: RepositoryReference): NonNullable<CheckOutput['plan']> {
  return rows.map((row) => {
    const { progression } = row
    const stackOn = progression?.kind === 'stack' ? row.prerequisites.find(({ key }) => key === progression.on) : undefined
    return {
      key: row.file,
      ...row.order !== undefined && { order: row.order },
      blockedBy: row.prerequisites.map(prerequisite => ({ issue: displayOf(prerequisite, home), wait: prerequisite.wait })),
      approach: progression?.kind ?? 'alone',
      ...progression?.kind === 'stack' && { stackOn: stackOn === undefined ? progression.on : displayOf(stackOn, home) },
    }
  })
}

function chainLabels(batch: Readonly<Batch>, home: RepositoryReference): ReadonlyMap<string, string> {
  const labels = new Map<string, string>()
  for (const list of batch.prerequisites) {
    for (const prerequisite of list) {
      if (prerequisite.target.kind === 'existing') labels.set(prerequisite.key, displayOf(prerequisite, home))
    }
  }
  return labels
}

interface RawReads {
  readonly issues?: readonly unknown[] | undefined
  readonly sub_issues?: readonly { readonly parent: string, readonly result: unknown }[] | undefined
  readonly project_items?: readonly unknown[] | undefined
  readonly project_fields?: unknown
}

interface Checked {
  readonly findings: Findings
  readonly plan?: CheckOutput['plan']
  readonly stackableChains?: CheckOutput['stackableChains']
}

function checkIssues(output: Readonly<Output>, input: Readonly<CheckInput>): Checked {
  const findings = new Findings()
  const reads: RawReads = input.reads ?? {}
  const targets = targetsOf(input, findings)
  const config = chooseConfig(targets, input, findings)
  const parsed = parseReads(output, reads, config)
  const { board } = parsed
  const context: CheckContext = { board, parsed, config }
  if (board === undefined) {
    findings.push(unreadProblem('reads.project_fields', 'read the board fields with projects_list (method list_project_fields): the check needs the columns and fields of the board'))
  }

  const earlierKeys = new Set<string>()
  for (const target of targets) {
    if (target.parent !== undefined && target.args.kind === 'epic') findings.warn(target, 'giving a parent Epic to an Epic is not recommended')
    bodyProblems(target, earlierKeys, findings)
    const key = given(target.args.key)
    if (key !== undefined) earlierKeys.add(key)
  }

  const orders = planTitleOrders(targets, siblingsByParent(output, reads, findings), parsed.issues, findings)
  for (const target of targets) blockedByUsage(target, findings)
  const batch = resolveTargets(targets, findings)
  const keyIndexes = new Map(targets.flatMap((target): [string, number][] => given(target.args.key) === undefined ? [] : [[target.name, target.index]]))
  for (const target of targets) {
    titleProblems(target, orders, findings)
    const entries = projectEntries(target, board)
    const prerequisites = batch?.prerequisites.at(target.index)
    if (prerequisites !== undefined) waitsForMergeProblems(target, prerequisites, keyIndexes, findings)
    const column = writtenColumn(target, entries, board, findings)
    const names = column === undefined || board === undefined || prerequisites === undefined ? undefined : expectedColumns(target, prerequisites, context, board, findings)
    if (column !== undefined && names !== undefined) columnValueProblems(target, column, names, findings)
  }
  const home = targets.find(target => target.home !== undefined)?.home
  if (batch === undefined || home === undefined) return { findings }
  const rows = planRows(targets, batch, orders)
  const labels = chainLabels(batch, home)
  const chains = stackChains(batch.progressions).filter(chain => chain.length >= 2).map(chain => chain.map(key => labels.get(key) ?? key))
  return {
    findings,
    plan: planData(rows, home),
    ...chains.length > 0 && { stackableChains: chains },
  }
}

export const order = 50

export const tool = defineTool({
  name: 'issue_check',
  title: 'Check Issue',
  description: 'Check the arguments for issue_write with method create (and the board fields and blocked-by written after it) against the pecot rules before writing: the title prefix and order, the column to place the Issue in, and the prerequisites. A batch gives the order numbers and how each Issue proceeds. Reads and writes nothing on GitHub; pass the results of the official reads in reads.',
  openWorld: false,
  input: ISSUE_CHECK_INPUT,
  output: ISSUE_CHECK_OUTPUT,
  run: (input, io) => {
    const output = createOutput<CheckOutput>(false, io)
    const checked = checkIssues(output, input)
    const { problems, warnings } = checked.findings
    for (const warning of warnings) output.warning(warning)
    output.result({
      problems,
      ...checked.plan !== undefined && { plan: checked.plan },
      ...checked.stackableChains !== undefined && { stackableChains: checked.stackableChains },
    })
    const lines = problems.length === 0 ? ['ok'] : problems.map(problem => `${problem.issue === undefined ? '' : `${problem.issue}: `}${problem.field}: ${problem.message}`)
    output.data(lines.join('\n'))
    return Promise.resolve(0)
  },
})
