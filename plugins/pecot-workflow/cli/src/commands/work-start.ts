// 今のブランチの作業を開始したブランチ。session_start の記録が今のブランチのものかを確認してから使う。session_show・pr_check・pr_restack が共有する
import { extractIssueNumberFromBranch } from '@pecot/workflow-core/domain/branch-name.js'
import { commandHint, hinted, joinHinted, placeholder, RUN } from '@pecot/workflow-core/commands-shared/command-hint.js'
import type { HintedText } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { createIssueReference, issueReferenceToCliReference } from '@pecot/workflow-core/domain/reference-parser.js'
import type { IssueReference } from '@pecot/workflow-core/domain/reference-parser.js'
import type { RepositoryReference } from '@pecot/workflow-core/domain/repository-resolver.js'
import { baseRecordOf } from '@pecot/workflow-core/domain/state.js'
import type { BaseReading, BaseRecord } from '@pecot/workflow-core/domain/state.js'

const START_PATH = ['session', 'start']

/**
worktree の作業の記録
*/
export interface WorkRecord {
  readonly reading: BaseReading
  /**
  記録した作業の Issue の番号。読めなければ undefined
  */
  readonly issueNumber: number | undefined
}

/**
作業を開始したブランチ。recorded は開発ブランチ以外の記録、unknown は、今のブランチの作業の記録を確認できないもの
*/
export type WorkStart
  = | { readonly kind: 'develop' }
    | { readonly kind: 'recorded', readonly record: BaseRecord }
    | { readonly kind: 'unknown', readonly reason: string, readonly recordedNumber?: number }

export function workStartOf(branch: string, developBranch: string | undefined, { reading, issueNumber }: Readonly<WorkRecord>): WorkStart {
  if (branch === developBranch) return { kind: 'develop' }
  if (reading.kind !== 'malformed' && reading.record === undefined) return { kind: 'unknown', reason: '.pecot-base has no record' }
  if (issueNumber !== undefined && issueNumber !== extractIssueNumberFromBranch(branch)) return { kind: 'unknown', reason: `.pecot-base records the work on #${String(issueNumber)}`, recordedNumber: issueNumber }
  if (reading.kind === 'malformed') return { kind: 'unknown', reason: `.pecot-base is malformed: ${reading.content}` }
  const record = baseRecordOf(reading, developBranch)
  return record === undefined ? { kind: 'develop' } : { kind: 'recorded', record }
}

/**
作業を開始したブランチを記録する session_start の案内。issue が無ければ、Issue の番号を利用者が埋める形にする
*/
export function startHint(issue: Readonly<IssueReference> | undefined): HintedText {
  return hinted`to record the branch the work started from, ${RUN} ${commandHint(START_PATH, { issue_ref: issue === undefined ? placeholder('ISSUE') : issueReferenceToCliReference(issue), base: placeholder('BRANCH'), sha: placeholder('COMMIT'), title: placeholder('TITLE') })}`
}

export function unknownStartReason(branch: string, reason: string): string {
  return `cannot confirm the branch that the work on ${branch} started from: ${reason}`
}

function issueNumberOf(branch: string): number | undefined {
  const number = extractIssueNumberFromBranch(branch)
  return number !== undefined && number > 0 ? number : undefined
}

/**
PR の base を決めるための、作業を開始したブランチ。確認できなければ、記録の案内を guidance に入れる
*/
export type PullRequestStart = Exclude<WorkStart, { kind: 'unknown' }> | { readonly kind: 'malformed' } | { readonly kind: 'unknown', readonly guidance: HintedText }

/**
session_start の記録の無い作業では、番号の無いブランチを、開発ブランチから開始したものとして扱う
*/
export function pullRequestStartOf(branch: string, developBranch: string | undefined, location: RepositoryReference, work: Readonly<WorkRecord>): PullRequestStart {
  const start = workStartOf(branch, developBranch, work)
  if (start.kind !== 'unknown') return start
  const { reason, recordedNumber } = start
  const number = issueNumberOf(branch)
  if (recordedNumber === undefined) {
    if (work.reading.kind === 'malformed') return { kind: 'malformed' }
    if (number === undefined) return { kind: 'develop' }
  }
  const issue = number === undefined ? undefined : createIssueReference(location, number)
  return {
    kind: 'unknown',
    guidance: joinHinted([
      unknownStartReason(branch, reason),
      ...number === undefined ? [`${branch} does not end with an Issue number: move the work to a branch whose name ends with /<Issue number> first`] : [],
      startHint(issue),
      ...recordedNumber === undefined ? [] : [`the new record replaces the record of #${String(recordedNumber)} in this worktree: when you go back to the branch of #${String(recordedNumber)}, record its start again`],
    ]),
  }
}
