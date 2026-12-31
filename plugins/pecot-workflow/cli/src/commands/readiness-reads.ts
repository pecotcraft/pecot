// 公式の MCP の読み取りの結果から、Issue 1 件の前提をそろえて判定する。branch_check・issue_judge・session_finish が使う
import { readWaitsForMerge } from '@pecot/workflow-core/domain/prerequisites.js'
import { TRACKER_TITLE_PREFIX } from '@pecot/workflow-core/domain/readiness.js'
import type { IssueFacts, IssueWorkKind, Prerequisite, Wait } from '@pecot/workflow-core/domain/readiness.js'
import { issueReferenceKey, parseIssueReference, ReferenceParseError } from '@pecot/workflow-core/domain/reference-parser.js'
import type { IssueReference } from '@pecot/workflow-core/domain/reference-parser.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { columnNames, issueText, judgeMove, unreadProblem } from './check-reads.js'
import type { BoardShape, JudgedMove, ParsedReads } from './check-reads.js'
import type { CheckProblem } from './check-result.js'
import { blockedByOf, ISSUE_DEPENDENCY_READ, issueFactsOf, parseOfficial } from './official-reads.js'
import type { IssueDependencyRead, ReadIssue } from './official-reads.js'

export interface BlockedByReads {
  readonly reads: ReadonlyMap<string, IssueDependencyRead>
  readonly problems: readonly CheckProblem[]
}

interface ReferencedRead {
  /**
  issueReferenceKey の形
  */
  readonly key: string
  readonly result: unknown
  /**
  入力の中の result の置き場所
  */
  readonly where: string
}

/**
reads.blocked_by などの `{ issue, result }` の並びの issue を確かめ、読み取りの対象の Issue ごとの結果にする。field は入力の中の置き場所
*/
export function referencedReads(entries: readonly { readonly issue: string, readonly result: unknown }[], field: string): { readonly reads: readonly ReferencedRead[], readonly problems: readonly CheckProblem[] } {
  const reads: ReferencedRead[] = []
  const problems: CheckProblem[] = []
  for (const [index, entry] of entries.entries()) {
    const where = `${field}[${String(index)}]`
    try {
      reads.push({ key: issueReferenceKey(parseIssueReference(entry.issue)), result: entry.result, where: `${where}.result` })
    }
    catch (error: unknown) {
      if (!(error instanceof ReferenceParseError)) throw error
      problems.push({ field: `${where}.issue`, code: 'value', message: `${entry.issue} is not owner/repo/N` })
    }
  }
  return { reads, problems }
}

/**
reads.blocked_by などの並びを、Issue ごとの issue_dependency_read の結果にする
*/
export function dependencyReads(output: Readonly<Output>, entries: readonly { readonly issue: string, readonly result: unknown }[], field = 'reads.blocked_by'): BlockedByReads {
  const { reads, problems } = referencedReads(entries, field)
  return { reads: new Map(reads.map(({ key, result, where }) => [key, parseOfficial(output, 'issue_dependency_read', ISSUE_DEPENDENCY_READ, result, where)])), problems }
}

/**
Issue の get_blocked_by の結果。読んでいないか、ページが残っていれば、読み取りを求める problem
*/
function readBlockedByOf(reference: IssueReference, reads: ReadonlyMap<string, IssueDependencyRead>): { readonly read: IssueDependencyRead } | { readonly problem: CheckProblem } {
  const read = reads.get(issueReferenceKey(reference))
  const name = issueText(reference)
  if (read === undefined) return { problem: unreadProblem('reads.blocked_by', `read the blocked-by of ${name} with issue_dependency_read (method get_blocked_by) and add it to reads.blocked_by`) }
  if (read.pageInfo?.hasNextPage === true) return { problem: unreadProblem('reads.blocked_by', `the blocked-by of ${name} has more pages: read them all and pass one result with every Issue`) }
  return { read }
}

/**
題の接頭辞から、Epic・Tracker・Task を決める
*/
export function workKindOf(title: string): IssueWorkKind {
  if (title.startsWith('[Epic]')) return 'epic'
  return title.startsWith(TRACKER_TITLE_PREFIX) ? 'tracker' : 'task'
}

/**
判定の対象の Issue の issue_read の結果を求める problem
*/
export function unreadIssueProblem(reference: IssueReference): CheckProblem {
  return unreadProblem('reads.issues', `read ${issueText(reference)} with issue_read (method get): the judgment needs its title, body and pull requests`)
}

export interface JudgeQuery {
  readonly ref: IssueReference
  readonly reads: ParsedReads
  readonly blockedBy: ReadonlyMap<string, IssueDependencyRead>
  readonly board: BoardShape
  readonly developmentBranch: string | undefined
  /**
  作業のブランチの作成元に指定されたブランチ（branch_check の base）
  */
  readonly startBranch?: string | undefined
  /**
  issue_read が無く前提も無いときに、代わりに使う Issue（issue_judge のカードの中身）
  */
  readonly fallback?: ReadIssue | undefined
  /**
  前提を判定の前に置き換える（session_finish のマージの前後）
  */
  readonly assume?: ((prerequisites: readonly Prerequisite[]) => readonly Prerequisite[]) | undefined
}

export type ReadJudgment
  = | { readonly kind: 'judged', readonly target: IssueFacts, readonly prerequisites: readonly Prerequisite[], readonly judged: JudgedMove }
    | { readonly kind: 'unread', readonly problems: readonly CheckProblem[] }

/**
前提の事実を読み取りの結果からそろえて判定する。前提はすべて issue_read の結果を求める（済んだか・レビュー中かは PR で決まる）
*/
export function judgeFromReads(query: Readonly<JudgeQuery>): ReadJudgment {
  const { ref, reads, board } = query
  const own = readBlockedByOf(ref, query.blockedBy)
  if ('problem' in own) return { kind: 'unread', problems: [own.problem] }
  const listed = blockedByOf(own.read)
  const issue = reads.issues.get(issueReferenceKey(ref)) ?? (listed.length === 0 ? query.fallback : undefined)
  const problems: CheckProblem[] = []
  if (issue === undefined) problems.push(unreadIssueProblem(ref))
  const section = readWaitsForMerge(issue?.body ?? '', ref.repository)
  const lines = section.kind === 'ok' ? section.lines : []
  const names = columnNames(board)
  const prerequisites: Prerequisite[] = []
  for (const { ref: prerequisite } of listed) {
    const read = reads.issues.get(issueReferenceKey(prerequisite))
    if (read === undefined) {
      problems.push(unreadProblem('reads.issues', `read ${issueText(prerequisite)} with issue_read (method get): whether a prerequisite is done or in review depends on its pull requests`))
      continue
    }
    const line = lines.find(candidate => issueReferenceKey(candidate.ref) === issueReferenceKey(prerequisite))
    // 節が読めないときは、前提をすべて merge として扱う
    const wait: Wait = line !== undefined || section.kind === 'malformed' ? 'merge' : 'stack'
    const card = reads.cards?.get(issueReferenceKey(prerequisite))
    prerequisites.push({ issue: issueFactsOf(read, card, names), wait, reason: line?.reason })
  }
  if (issue === undefined || problems.length > 0) return { kind: 'unread', problems }
  const target = issueFactsOf(issue, reads.cards?.get(issueReferenceKey(ref)), names, workKindOf(issue.title))
  const assumed = query.assume === undefined ? prerequisites : query.assume(prerequisites)
  const judged = judgeMove({ target, prerequisites: assumed, hasPrerequisites: listed.length > 0, board, pullRequests: reads.pullRequests, branchPullRequests: reads.branchPullRequests, developmentBranch: query.developmentBranch, startBranch: query.startBranch })
  return { kind: 'judged', target, prerequisites: assumed, judged }
}
