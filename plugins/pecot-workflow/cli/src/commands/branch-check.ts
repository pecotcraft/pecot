/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- 入力は zod の出力の型で、readonly にできない */
// branch_check。github-ops の link-branch に渡す前の params が、着手の決まり（前提・base・ブランチ名・作業ディレクトリのリポ）に合うかを返す
import { z } from 'zod'

import type { ProjectConfig } from '@pecot/workflow-core/domain/config.js'
import { formatHinted } from '@pecot/workflow-core/domain/command-hint.js'
import { displayReference } from '@pecot/workflow-core/domain/readiness.js'
import type { Prerequisite } from '@pecot/workflow-core/domain/readiness.js'
import { issueReferenceKey, issueReferenceToCliReference } from '@pecot/workflow-core/domain/reference-parser.js'
import type { IssueReference } from '@pecot/workflow-core/domain/reference-parser.js'
import { isSameRepository, repositoryFullName } from '@pecot/workflow-core/domain/repository-resolver.js'
import { decideStart } from '@pecot/workflow-core/domain/work-start.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { PROJECT_INPUT } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { LINK_BRANCH_PARAMS } from '@pecot/workflow-core/commands-shared/github-ops-parameters.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { resolveCurrentRepository } from '@pecot/workflow-core/commands-shared/repository-match.js'
import { columnNames, configFor, developmentBranchOf, missingDevelopBranchHint, parseReads, READ_BLOCKED_BY, READ_BRANCH_PULL_REQUESTS, READ_ISSUES, READ_PROJECT_FIELDS, READ_PULL_REQUESTS, undecidedText, boardShapeOf, issueText, unreadProblem } from './check-reads.js'
import type { ParsedReads } from './check-reads.js'
import { CHECK_RESULT_SHAPE } from './check-result.js'
import type { CheckProblem } from './check-result.js'
import { parseOfficial, PROJECTS_LIST_ITEMS, referenceOf } from './official-reads.js'
import { dependencyReads, judgeFromReads, referencedReads, unreadIssueProblem } from './readiness-reads.js'

const CHECK_PATH = ['branch', 'check']

const READ_CARDS = z.array(z.object({
  issue: z.string().describe('The prerequisite whose card was read (owner/repo/N)'),
  result: z.unknown().describe('Result of projects_list with method list_project_items, with the pecot-status field. A result without the card means that the prerequisite is not on the board'),
})).optional()

const BRANCH_CHECK_INPUT = z.object({
  owner: z.string().min(1).describe('Owner of the repository of the Issue, where the link-branch operation runs'),
  repo: z.string().min(1).describe('Name of the repository of the Issue'),
  issue: LINK_BRANCH_PARAMS.shape.issue.describe('Same as params.issue of link-branch: number of the work Issue'),
  branch: LINK_BRANCH_PARAMS.shape.branch.describe('Same as params.branch of link-branch: the full branch name, ending with /<Issue number>'),
  base: LINK_BRANCH_PARAMS.shape.base.describe('Same as params.base of link-branch: the branch to start from'),
  project: PROJECT_INPUT,
  reads: z.object({
    issues: READ_ISSUES.describe('Results of issue_read with method get (the structuredContent { issue: ... }, or the Issue object in its text content): the work Issue and each prerequisite'),
    blocked_by: READ_BLOCKED_BY.describe('Results of issue_dependency_read with method get_blocked_by: the work Issue'),
    pull_requests: READ_PULL_REQUESTS,
    branch_pull_requests: READ_BRANCH_PULL_REQUESTS,
    project_items: READ_CARDS.describe('Results of projects_list with method list_project_items: the card of each prerequisite in review, to tell a prerequisite in Pending. Needed when the branch stacks on a prerequisite. When a result has more pages, add each page'),
    project_fields: READ_PROJECT_FIELDS.describe('Result of projects_list with method list_project_fields (optional, with project_items)'),
  }).optional().describe('Results of the official GitHub MCP reads the check needs'),
})

type CheckInput = z.output<typeof BRANCH_CHECK_INPUT>

const BRANCH_CHECK_OUTPUT = z.strictObject({
  ...CHECK_RESULT_SHAPE,
  stacked_on: z.string().optional().describe('Prerequisite Issue the branch stacks on (owner/repo/N); pass it to session_start. Omitted when the branch starts from the develop branch'),
})

type CheckOutput = z.input<typeof BRANCH_CHECK_OUTPUT>

// directory（省けばセッションのディレクトリ）の git remote が Issue のリポと違えば、ブランチを作る前に止める
function repositoryMismatch(target: IssueReference): CheckProblem | undefined {
  const resolved = resolveCurrentRepository(process.cwd())
  if (resolved?.source !== 'current-git' || isSameRepository(resolved.repository, target.repository)) return undefined
  return {
    field: 'repo',
    code: 'repository-mismatch',
    message: `the repository of the work Issue (${repositoryFullName(target.repository)}) differs from the git remote of the directory (${repositoryFullName(resolved.repository)})\ncall branch_check with directory: <path of a clone of ${repositoryFullName(target.repository)}>`,
  }
}

function branchNameProblem(branch: string, issue: number): CheckProblem | undefined {
  const suffix = `/${String(issue)}`
  return branch.length > suffix.length && branch.endsWith(suffix)
    ? undefined
    : { field: 'branch', code: 'branch-name', message: `the branch name must end with ${suffix} after a prefix, such as feat${suffix}` }
}

interface BaseQuery {
  readonly base: string | undefined
  readonly expected: string | undefined
  readonly stackedOn: IssueReference | undefined
  readonly target: IssueReference
  readonly config: ProjectConfig | undefined
}

function baseProblem({ base, expected, stackedOn, target, config }: Readonly<BaseQuery>): CheckProblem | undefined {
  if (stackedOn !== undefined && expected !== undefined) {
    const via = `the branch stacks on ${displayReference(stackedOn, target.repository)}`
    if (base === undefined) return { field: 'base', code: 'required', message: `${via}: give base ${expected}`, candidates: [expected] }
    return base === expected ? undefined : { field: 'base', code: 'base-mismatch', message: `${via}: base must be ${expected}, not ${base}`, candidates: [expected] }
  }
  if (base !== undefined) return undefined
  // base を省くと link-branch はリポの既定のブランチから作るので、開発ブランチを明示させる
  if (expected === undefined) return { field: 'base', code: 'required', message: `${missingDevelopBranchHint(config, target.repository)}, or give base` }
  return { field: 'base', code: 'required', message: `give base ${expected} (the develop branch); without it, link-branch starts from the default branch of the repository`, candidates: [expected] }
}

interface Judged {
  readonly problems: readonly CheckProblem[]
  readonly stackedOn: IssueReference | undefined
}

interface CardReads {
  readonly cards: ParsedReads['cards']
  /**
  カードを読み取った Issue と、最後のページまで読んだか。キーは issueReferenceKey の形
  */
  readonly pages: ReadonlyMap<string, 'all' | 'partial'>
}

function cardPages(output: Readonly<Output>, reads: ReturnType<typeof referencedReads>['reads']): CardReads['pages'] {
  const pages = new Map<string, 'all' | 'partial'>()
  for (const { key, result, where } of reads) {
    const { items } = parseOfficial(output, 'projects_list', PROJECTS_LIST_ITEMS, result, where)
    if (pages.get(key) !== 'all') pages.set(key, items.pageInfo?.hasNextPage === true ? 'partial' : 'all')
  }
  return pages
}

// スタックする前提が Pending かはカードで決まる。カードを読んだかは、前提ごとの読み取りの結果で決め、読んでいない前提の読み取りを求める
function unreadCardProblems(prerequisites: readonly Prerequisite[], { cards, pages }: CardReads, column: string): readonly CheckProblem[] {
  return prerequisites.filter(({ issue }) => issue.state === 'open').flatMap(({ issue: { ref } }) => {
    const key = issueReferenceKey(ref)
    const read = pages.get(key)
    if (read === 'all' || (read === 'partial' && cards?.has(key) === true)) return []
    if (read === 'partial') return [unreadProblem('reads.project_items', `the cards read for ${issueText(ref)} have more pages: read the next pages and add each of them to reads.project_items`)]
    const query = `repo:${repositoryFullName(ref.repository)} is:issue ${String(ref.number)}`
    return [unreadProblem('reads.project_items', `read the card of ${issueText(ref)} with projects_list (method list_project_items, query: ${JSON.stringify(query)}, field_names: ${JSON.stringify([column])}) and add it to reads.project_items: a branch cannot stack on a prerequisite in Pending`)]
  })
}

function judgeStart(output: Readonly<Output>, input: Readonly<CheckInput>, target: IssueReference, config: ProjectConfig | undefined): Judged {
  const items = referencedReads(input.reads?.project_items ?? [], 'reads.project_items')
  const pages = cardPages(output, items.reads)
  const reads = parseReads(output, { ...input.reads, project_items: items.reads.map(({ result }) => result) }, config)
  const issue = reads.issues.get(issueReferenceKey(target))
  const prerequisites = judgePrerequisites(output, input, { target, config, reads, pages })
  const judged = { ...prerequisites, problems: [...items.problems, ...prerequisites.problems] }
  if (issue?.state !== 'closed') return judged
  const closed: CheckProblem = { field: 'issue', code: 'issue-closed', message: `${displayReference(target, target.repository)} is closed: reopen it before starting work` }
  return { ...judged, problems: [closed, ...judged.problems] }
}

interface StartQuery {
  readonly target: IssueReference
  readonly config: ProjectConfig | undefined
  readonly reads: ParsedReads
  readonly pages: CardReads['pages']
}

function judgePrerequisites(output: Readonly<Output>, input: Readonly<CheckInput>, { target, config, reads, pages }: Readonly<StartQuery>): Judged {
  const dependencies = dependencyReads(output, input.reads?.blocked_by ?? [])
  const board = reads.board ?? boardShapeOf([], config)
  const developmentBranch = developmentBranchOf(config, target.repository)
  const judgment = judgeFromReads({ ref: target, reads, blockedBy: dependencies.reads, board, developmentBranch, startBranch: input.base })
  if (judgment.kind === 'unread') {
    // 前提の一覧が無いと判定はそこで止まるので、Issue の読み取りも同じ結果で求める
    const isIssueUnread = !reads.issues.has(issueReferenceKey(target)) && judgment.problems.every(problem => problem.field !== 'reads.issues')
    return { problems: [...dependencies.problems, ...judgment.problems, ...isIssueUnread ? [unreadIssueProblem(target)] : []], stackedOn: undefined }
  }
  const { judged, prerequisites } = judgment
  const problems: CheckProblem[] = [...dependencies.problems]
  const { stackUndecided } = judged
  if (stackUndecided !== undefined) {
    const code = stackUndecided.kind === 'no-develop-branch' ? 'required' : 'read-required'
    return { problems: [...problems, { field: 'base', code, message: undecidedText('the branch', stackUndecided, config) }], stackedOn: undefined }
  }
  const decision = decideStart(judged.readiness, prerequisites, target)
  if (decision.kind === 'blocked') return { problems: [...problems, { field: 'issue', code: 'prerequisite-open', message: formatHinted(decision.message) }], stackedOn: undefined }
  const unreadCards = decision.kind === 'stack' ? unreadCardProblems(prerequisites, { cards: reads.cards, pages }, columnNames(board).column) : []
  if (unreadCards.length > 0) return { problems: [...problems, ...unreadCards], stackedOn: undefined }
  const stackedOn = decision.kind === 'stack' ? decision.issue : undefined
  const expected = decision.kind === 'stack' ? decision.branch : developmentBranch
  const base = baseProblem({ base: input.base, expected: expected === '' ? undefined : expected, stackedOn, target, config })
  return { problems: base === undefined ? problems : [...problems, base], stackedOn }
}

function runCheck(output: Readonly<Output<CheckOutput>>, input: Readonly<CheckInput>): void {
  const problems: CheckProblem[] = []
  const target = referenceOf(`${input.owner}/${input.repo}`, input.issue)
  if (target === undefined) problems.push({ field: 'repo', code: 'value', message: `${input.owner}/${input.repo} is not a repository name` })
  let config: ProjectConfig | undefined
  if (target !== undefined) {
    const chosen = configFor(target.repository, input.project, CHECK_PATH)
    if (chosen.kind === 'problem') problems.push({ field: 'repo', code: 'not-in-project', message: chosen.message })
    else config = chosen.config
    const mismatch = repositoryMismatch(target)
    if (mismatch !== undefined) problems.push(mismatch)
  }
  const name = branchNameProblem(input.branch, input.issue)
  if (name !== undefined) problems.push(name)
  const judged = target === undefined ? undefined : judgeStart(output, input, target, config)
  const all = [...problems, ...judged?.problems ?? []]
  const stackedOn = judged?.stackedOn
  output.result({ problems: all, ...stackedOn !== undefined && { stacked_on: issueReferenceToCliReference(stackedOn) } })
  const lines = all.length === 0 ? ['ok'] : all.map(problem => `${problem.field}: ${problem.message}`)
  if (stackedOn !== undefined) lines.push(`stacked on: ${issueReferenceToCliReference(stackedOn)}`)
  output.data(lines.join('\n'))
}

export const order = 150

export const tool = defineTool({
  name: 'branch_check',
  title: 'Check Issue branch',
  description: 'Check the params for the link-branch operation of pecot-github-ops against the pecot rules before creating the branch: the Issue is open and its prerequisites allow starting, the base is given and, when the branch stacks on a prerequisite, is the branch of its pull request, a prerequisite in review is not in Pending on the board (pass its card), the branch name ends with the Issue number, and the directory (the session directory when omitted) is in the repository of the Issue. Reads and writes nothing on GitHub; pass the results of the official reads in reads.',
  hasOwnRepo: true,
  ignoresGlobalRepo: true,
  openWorld: false,
  input: BRANCH_CHECK_INPUT,
  output: BRANCH_CHECK_OUTPUT,
  run: (input, io) => {
    runCheck(createOutput<CheckOutput>(false, io), input)
    return Promise.resolve(0)
  },
})
