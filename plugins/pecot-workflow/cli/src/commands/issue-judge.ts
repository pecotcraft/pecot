/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- 入力は zod の出力の型で、readonly にできない */
// issue_judge。公式の MCP で読んだボードのカードと前提から、Ready・Blocked の Issue に着手できるかを判定する。GitHub を読まず書かない
import { z } from 'zod'

import { formatHinted } from '@pecot/workflow-core/domain/command-hint.js'
import { workflowFieldId } from '@pecot/workflow-core/domain/config.js'
import type { ProjectConfig } from '@pecot/workflow-core/domain/config.js'
import { JSON_NULL } from '@pecot/workflow-core/domain/json-null.js'
import { describeReadiness, describeUnknown } from '@pecot/workflow-core/domain/readiness.js'
import type { Prerequisite } from '@pecot/workflow-core/domain/readiness.js'
import { issueReferenceKey } from '@pecot/workflow-core/domain/reference-parser.js'
import type { IssueReference } from '@pecot/workflow-core/domain/reference-parser.js'
import { repositoryFullName } from '@pecot/workflow-core/domain/repository-resolver.js'
import type { RepositoryReference } from '@pecot/workflow-core/domain/repository-resolver.js'
import { findConfigFor, listAllConfigs } from '@pecot/workflow-core/infra/config-store.js'
import type { ConfigLookup, FoundConfig } from '@pecot/workflow-core/infra/config-store.js'
import { ISSUE_JUDGE_OUTPUT } from '@pecot/workflow-core/commands-shared/issue-judge-output.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { NO_ACTIVE_PROJECT, stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { USAGE_EXIT_CODE } from '@pecot/workflow-core/commands-shared/usage-error.js'
import { readinessJson } from '@pecot/workflow-core/commands-shared/readiness-json.js'
import type { BoardReadinessJson } from '@pecot/workflow-core/commands-shared/readiness-json.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { boardShapeOf, developmentBranchOf, issueText, parseReads, READ_BLOCKED_BY, READ_BRANCH_PULL_REQUESTS, READ_ISSUES, READ_PULL_REQUESTS, stackUndecidedHint } from './check-reads.js'
import type { BoardShape, ParsedReads } from './check-reads.js'
import { cardsOfItems, itemFieldValue, PROJECT_ITEMS_PAGE } from './official-reads-board.js'
import type { ProjectItem } from './official-reads-board.js'
import { parseOfficial, referenceOf } from './official-reads.js'
import type { IssueDependencyRead } from './official-reads.js'
import { dependencyReads, judgeFromReads, workKindOf } from './readiness-reads.js'
import { undecidedBoardReason } from './target-board.js'

const JUDGED_STATUSES: ReadonlySet<string> = new Set(['Ready', 'Blocked'])
const REMAINING_PAGES = 'read the remaining pages with projects_list (method list_project_items) and pass every page in reads.items'

type IssueJudgeData = z.input<typeof ISSUE_JUDGE_OUTPUT>
type JudgedIssue = IssueJudgeData['issues'][number]

const READ_ITEM_PAGES = z.array(z.unknown()).min(1).describe('Results of projects_list with method list_project_items, every page: pass the field ID of pecot-status in fields')

const ISSUE_JUDGE_INPUT = z.strictObject({
  reads: z.object({
    items: READ_ITEM_PAGES,
    fields: z.unknown().describe('Result of projects_list with method list_project_fields'),
    issues: READ_ISSUES.describe('Results of issue_read with method get (the structuredContent { issue: ... }, or the Issue object in its text content): the Ready and Blocked Issues to judge, and their prerequisites'),
    blocked_by: READ_BLOCKED_BY.describe('Results of issue_dependency_read with method get_blocked_by: every Ready and Blocked Issue; an Issue without it is judged unknown'),
    pull_requests: READ_PULL_REQUESTS,
    branch_pull_requests: READ_BRANCH_PULL_REQUESTS,
  }).describe('Results of the official GitHub MCP reads'),
})

type JudgeInput = z.output<typeof ISSUE_JUDGE_INPUT>

interface Candidate {
  readonly reference: IssueReference
  readonly repository: string
  readonly title: string
  readonly url: string
}

// 判定する Issue。Ready・Blocked の列にある、Epic と Tracker 以外の開いた Issue だけ
function candidateOf(item: ProjectItem, statusField: string): Candidate | undefined {
  const { content } = item
  const { number, repository, title = '', html_url: url = '' } = content ?? {}
  const isTask = content?.state?.toLowerCase() === 'open' && !url.includes('/pull/') && workKindOf(title) === 'task'
  if (number === undefined || repository === undefined || !isTask || !JUDGED_STATUSES.has(itemFieldValue(item, statusField) ?? '')) return undefined
  const reference = referenceOf(repository, number)
  return reference === undefined ? undefined : { reference, repository, title, url }
}

interface JudgeContext {
  readonly reads: ParsedReads
  readonly blockedBy: ReadonlyMap<string, IssueDependencyRead>
  readonly board: BoardShape
  readonly lookupOf: (repository: RepositoryReference) => ConfigLookup
  readonly hasUnreadPages: boolean
}

function unknownJson(reasons: readonly string[]): BoardReadinessJson {
  return { kind: 'unknown', stackOn: JSON_NULL, reason: JSON_NULL, text: describeUnknown(reasons.join('; ')) }
}

// 前提が Pending の列にあるとスタックできない。カードが見つからない前提は、読んでいないページにある可能性があり、列が分からない
function unreadCardHint(prerequisites: readonly Prerequisite[], context: Readonly<JudgeContext>): string | undefined {
  if (!context.hasUnreadPages) return undefined
  const missing = prerequisites.filter(({ issue }) => issue.state === 'open' && context.reads.cards?.has(issueReferenceKey(issue.ref)) !== true)
  return missing.length === 0 ? undefined : `${REMAINING_PAGES}: the columns of ${missing.map(({ issue }) => issueText(issue.ref)).join(', ')} decide whether it can stack`
}

function readinessOf({ reference, title }: Candidate, context: Readonly<JudgeContext>): BoardReadinessJson | undefined {
  const { reads, blockedBy, board, lookupOf } = context
  const lookup = lookupOf(reference.repository)
  if (lookup.kind !== 'found') return unknownJson([formatHinted(undecidedBoardReason(reference.repository, lookup)).replaceAll(/\n\s*/gu, '; ')])
  const { config } = lookup.found
  const judgment = judgeFromReads({
    ref: reference,
    reads,
    blockedBy,
    board,
    developmentBranch: developmentBranchOf(config, reference.repository),
    fallback: { ref: reference, title, state: 'open', body: '', pullRequests: [] },
  })
  if (judgment.kind === 'unread') return unknownJson(judgment.problems.map(problem => problem.message))
  const { readiness, stackUndecided } = judgment.judged
  if (readiness === undefined) return undefined
  const hints = [
    stackUndecided === undefined ? undefined : stackUndecidedHint(stackUndecided, config),
    readiness.kind === 'stackable' ? unreadCardHint(judgment.prerequisites, context) : undefined,
  ].filter(hint => hint !== undefined)
  return hints.length > 0 ? unknownJson(hints) : readinessJson(readiness, describeReadiness(readiness, judgment.prerequisites, reference.repository))
}

// リポジトリのボードの設定の検索。同じリポジトリの Issue では、設定ファイルを読み直さない
function createConfigLookup(): JudgeContext['lookupOf'] {
  const lookups = new Map<string, ConfigLookup>()
  return (repository) => {
    const key = repositoryFullName(repository).toLowerCase()
    const lookup = lookups.get(key) ?? findConfigFor(repository)
    lookups.set(key, lookup)
    return lookup
  }
}

// 読み取ったボードの設定。進行の欄の ID で決める。無ければ、欄を名前で決める
function configOfBoard(configs: readonly FoundConfig[], { fields }: BoardShape): ProjectConfig | undefined {
  return configs.find(({ config }) => fields.some(field => field.nodeId === workflowFieldId(config)))?.config
}

function tableOf(issues: readonly JudgedIssue[]): string {
  if (issues.length === 0) return '_No Ready or Blocked Issues to judge_'
  const rows = issues.map(({ repository, number, title, readiness }) => `| ${repository}#${String(number)} | ${title} | ${readiness.text} |`)
  return ['| Ref | Title | Readiness |', '|-----|-------|-----------|', ...rows].join('\n')
}

function judge(output: Readonly<Output<IssueJudgeData>>, input: Readonly<JudgeInput>): void {
  const configs = listAllConfigs()
  if (configs.length === 0) return stopWith(output, NO_ACTIVE_PROJECT, 'no-active-project')
  const pages = input.reads.items.map((raw, index) => parseOfficial(output, 'projects_list', PROJECT_ITEMS_PAGE, raw, `reads.items[${String(index)}]`))
  const projectItems = pages.flatMap(page => page.items.items ?? [])
  const hasUnreadPages = pages.at(-1)?.items.pageInfo?.hasNextPage === true
  const parsed = parseReads(output, { issues: input.reads.issues, project_fields: input.reads.fields, pull_requests: input.reads.pull_requests, branch_pull_requests: input.reads.branch_pull_requests }, undefined)
  if (parsed.board === undefined) return stopWith(output, 'reads.fields is required: read the board fields with projects_list (method list_project_fields)', 'invalid-input', USAGE_EXIT_CODE)
  const board = boardShapeOf(parsed.board.fields, configOfBoard(configs, parsed.board))
  if (hasUnreadPages) output.warning(`the board has more pages: ${REMAINING_PAGES}`)
  const statusField = board.workflow?.name
  if (statusField === undefined) output.warning('the board has no pecot-status field: no Issue can be judged without its column')
  const dependencies = dependencyReads(output, input.reads.blocked_by ?? [])
  for (const problem of dependencies.problems) output.warning(`${problem.field}: ${problem.message}`)
  const context: JudgeContext = { reads: { ...parsed, board, cards: cardsOfItems(projectItems) }, blockedBy: dependencies.reads, board, lookupOf: createConfigLookup(), hasUnreadPages }
  const candidates = statusField === undefined ? [] : projectItems.flatMap(item => candidateOf(item, statusField) ?? [])
  const issues = candidates.flatMap((candidate): readonly JudgedIssue[] => {
    const readiness = readinessOf(candidate, context)
    const { reference, repository, title, url } = candidate
    return readiness === undefined ? [] : [{ number: reference.number, repository, title, url, readiness }]
  })
  output.result({ issues })
  output.data(tableOf(issues))
}

export const order = 60

export const tool = defineTool({
  name: 'issue_judge',
  title: 'Judge Issue readiness',
  description: 'Judge whether work can start on each open Issue in the Ready and Blocked columns, except Epics and Trackers, from the current state of its prerequisites. An Issue whose reads are missing is unknown, with the reads to add. Reads and writes nothing on GitHub; pass the results of the official reads in reads.',
  input: ISSUE_JUDGE_INPUT,
  rejectsRepo: true,
  openWorld: false,
  output: ISSUE_JUDGE_OUTPUT,
  run: (input, io) => {
    judge(createOutput<IssueJudgeData>(false, io), input)
    return Promise.resolve(0)
  },
})
