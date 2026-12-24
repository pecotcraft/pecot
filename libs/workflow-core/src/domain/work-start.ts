// 着手の判定から、base の選び方・止める文・スタック先の表示を決める。I/O を持たない。

import { commandHint, hinted, joinHinted } from './command-hint.js'
import type { HintedText } from './command-hint.js'
import { isAwaitingCloseAfterMerge, describePrerequisiteState, describeReadiness, displayReference, isDone } from './readiness.js'
import type { Prerequisite, Readiness } from './readiness.js'
import { issueReferenceToCliReference } from './reference-parser.js'
import type { IssueReference } from './reference-parser.js'

export type StartDecision
  = | { readonly kind: 'start' }
    | { readonly kind: 'stack', readonly branch: string, readonly issue: IssueReference }
    | { readonly kind: 'blocked', readonly message: HintedText }

function blockedMessage(target: IssueReference, readiness: Readiness, prerequisites: readonly Prerequisite[]): HintedText {
  const home = target.repository
  const unfinished = prerequisites.filter(({ issue }) => !isDone(issue))
  const subject = issueReferenceToCliReference(target)
  const mergedOpen = unfinished.filter(({ issue }) => isAwaitingCloseAfterMerge(issue)).map(({ issue }) => issue.ref)
  const waitsMerge = readiness.reason?.code === 'waits-merge' ? readiness.reason.issues : []
  return joinHinted([
    `${displayReference(target, home)} is ${describeReadiness(readiness, prerequisites, home)}`,
    ...unfinished.map(prerequisite => `- ${displayReference(prerequisite.issue.ref, home)}: ${describePrerequisiteState(prerequisite)}`),
    ...mergedOpen.map(issue => displayReference(issue, home)).map(shown => `${shown} has a merged PR: close ${shown}, or retry once it closes`),
    ...unfinished.map(({ issue }) => hinted`to remove the prerequisite: ${removalText(target, issue.ref)}`),
    ...waitsMerge.map(({ issue }) => hinted`to stack on it instead of waiting for merge: remove ${displayReference(issue, home)} from the Waits for merge section of the body of ${subject}, then ${commandHint(['issue', 'check'], { method: 'update' })} and issue_write`),
  ])
}

// 公式の MCP のツールは案内の定義（registerHintCommands）に無いので、commandHint と同じ形の文字列にする
function removalText(target: IssueReference, prerequisite: IssueReference): string {
  const input = {
    method: 'remove',
    owner: target.repository.owner,
    repo: target.repository.repository,
    issue_number: target.number,
    type: 'blocked_by',
    related_owner: prerequisite.repository.owner,
    related_repo: prerequisite.repository.repository,
    related_issue_number: prerequisite.number,
  }
  return `issue_dependency_write with ${Object.entries(input).map(([name, value]) => `${name}: ${JSON.stringify(value)}`).join(', ')}`
}

/**
判定から着手の仕方を決める。stackable はスタック先のブランチから、blocked は止める。
startable と、判定を持たない Epic・Tracker（undefined）は、今までどおり
*/
export function decideStart(readiness: Readiness | undefined, prerequisites: readonly Prerequisite[], target: IssueReference): StartDecision {
  if (readiness?.kind === 'blocked') return { kind: 'blocked', message: blockedMessage(target, readiness, prerequisites) }
  if (readiness?.kind === 'stackable' && readiness.stackOn !== undefined) return { kind: 'stack', branch: readiness.stackOn.branch, issue: readiness.stackOn.issue }
  return { kind: 'start' }
}
