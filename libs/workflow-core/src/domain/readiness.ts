// Issue の着手の可否の判定と、フェーズの進め方（specs/024 の data-model.md の 2〜4）。I/O を持たない純関数だけを置く。

import { isEpicIssue } from './issue-kind.js'
import type { IssuePrerequisitesReadout, IssueReadout, PullRequestReadout } from './issue-readout.js'
import { traceMerges } from './merge-trace.js'
import type { BranchPullRequests, MergeablePullRequest, MergeTrace, UnreadBranch } from './merge-trace.js'
import type { WaitsForMergeReadout } from './prerequisites.js'
import { issueReferenceKey } from './reference-parser.js'
import type { IssueReference } from './reference-parser.js'
import { isSameRepository, repositoryFullName } from './repository-resolver.js'
import type { RepositoryReference } from './repository-resolver.js'

export type Wait = 'stack' | 'merge'

export type IssueWorkKind = 'task' | 'epic' | 'tracker'

export interface IssuePullRequest extends MergeablePullRequest {
  readonly isDraft: boolean
}

export interface IssueFacts {
  readonly ref: IssueReference
  readonly state: 'open' | 'closed'
  /**
  進行の欄の値。ボードに無ければ undefined
  */
  readonly column: string | undefined
  /**
  Status の値（札）。ボードに無ければ undefined
  */
  readonly label: string | undefined
  readonly kind: IssueWorkKind
  readonly branches: readonly string[]
  readonly pullRequests: readonly IssuePullRequest[]
}

export interface Prerequisite {
  readonly issue: IssueFacts
  readonly wait: Wait
  /**
  wait が merge のときの理由。本文の節が読めないときは undefined
  */
  readonly reason: string | undefined
}

export type PrerequisiteList = readonly Prerequisite[] | 'read-failed'

export type NotInReviewState = 'merged-open' | 'started-without-pr' | 'not-started' | 'multiple-prs' | 'fork-pr' | 'pending'

/**
PR はマージされたが、変更が開発ブランチに入っていない前提
*/
export interface UndeliveredChanges {
  readonly developmentBranch: string
  /**
  branch は変更が入っているブランチ
  */
  readonly issues: readonly { readonly issue: IssueReference, readonly branch: string }[]
}

/**
マージ先をたどる途中で、PR かブランチの PR の一覧を読んでいない前提
*/
export interface UnreadMerge {
  readonly issue: IssueReference
  readonly pullRequests: readonly MergeablePullRequest[]
  readonly branches: readonly UnreadBranch[]
}

export type ReadinessReason
  = | { readonly code: 'unreadable' }
    | { readonly code: 'cycle', readonly cycle: readonly string[] }
    | { readonly code: 'closed-unmerged' | 'other-repository' | 'diverged', readonly issues: readonly IssueReference[] }
    | ({ readonly code: 'not-in-development' } & UndeliveredChanges)
    | { readonly code: 'waits-merge', readonly issues: readonly { readonly issue: IssueReference, readonly reason: string | undefined }[] }
    | { readonly code: 'not-in-review', readonly issues: readonly { readonly issue: IssueReference, readonly state: NotInReviewState }[] }

export interface StackTarget {
  readonly branch: string
  readonly issue: IssueReference
}

export interface Readiness {
  readonly kind: 'startable' | 'stackable' | 'blocked'
  readonly stackOn: StackTarget | undefined
  /**
  blocked のときだけある
  */
  readonly reason: ReadinessReason | undefined
  /**
  閉じて済んでいない前提がある。当たった順とは独立に計算する
  */
  readonly needsReview: boolean
  /**
  札が Needs Attention の、済んでいない前提だけ。済んだ前提は含めず、blocked にも付く
  */
  readonly attention: readonly IssueReference[]
  /**
  無ければ省く。reason がほかの理由でも付く
  */
  readonly undelivered?: UndeliveredChanges
  /**
  無ければ省く。開発ブランチに入っているとみなして判定してある
  */
  readonly unreadMerges?: readonly UnreadMerge[]
}

export interface JudgeReadinessInput {
  readonly target: IssueFacts
  readonly prerequisites: PrerequisiteList
  /**
  findCycle の結果
  */
  readonly cycle: readonly string[] | undefined
  /**
  head のブランチ名から PR を引く。順 8 で base をたどるのに使い、open で fork からでない PR だけを通る
  */
  readonly pullRequestsByHead: ReadonlyMap<string, IssuePullRequest>
  readonly developmentBranch: string
  /**
  head のブランチ名から、対象のリポの PR の一覧を引く。マージ済みの PR のマージ先をたどるのに使う
  */
  readonly mergedByHead?: ReadonlyMap<string, BranchPullRequests>
  /**
  作業のブランチの作成元に指定されたブランチ。変更がここにある前提も済んだとみなす
  */
  readonly startBranch?: string | undefined
}

export const PENDING_COLUMN = 'Pending'
export const NEEDS_ATTENTION_LABEL = 'Needs Attention'
export const TRACKER_TITLE_PREFIX = '[Tracker]'

function openPullRequests(issue: IssueFacts): readonly IssuePullRequest[] {
  return issue.pullRequests.filter(pullRequest => pullRequest.state === 'open')
}

/**
閉じていて、マージ済みの PR がある。変更が開発ブランチに入ったかは見ない
*/
export function isClosedByMerge(issue: IssueFacts): boolean {
  return issue.state === 'closed' && issue.pullRequests.some(pullRequest => pullRequest.state === 'merged')
}

/**
open で、open の PR がちょうど 1 本あり、fork からでない。ドラフトも含む
*/
export function isInReview(issue: IssueFacts): boolean {
  const open = openPullRequests(issue)
  return issue.state === 'open' && open.length === 1 && open[0]?.isCrossRepository === false
}

/**
open で、open の PR が無く、merged の PR がある。マージから `Closes` で閉じるまでの間と、`Closes` の無いマージで起きる
*/
function isMergedOpen(issue: IssueFacts): boolean {
  return issue.state === 'open' && openPullRequests(issue).length === 0 && issue.pullRequests.some(pullRequest => pullRequest.state === 'merged')
}

/**
前提の状態が `merged-open` になり、Issue を閉じれば済む。列が Pending なら `pending` を先に出すので含めない
*/
export function isAwaitingCloseAfterMerge(issue: IssueFacts): boolean {
  return isMergedOpen(issue) && !isPending(issue)
}

export function hasStarted(issue: IssueFacts): boolean {
  return issue.branches.length > 0 || issue.pullRequests.length > 0
}

function isPending(issue: IssueFacts): boolean {
  return issue.column === PENDING_COLUMN
}

// 列が Pending の前提は、人が後回しにしたものなので、PR があってもスタック先にしない
function isStackable(issue: IssueFacts): boolean {
  return isInReview(issue) && !isPending(issue)
}

function isStackBase(pullRequest: IssuePullRequest): boolean {
  return pullRequest.state === 'open' && !pullRequest.isCrossRepository
}

function notInReviewState(issue: IssueFacts): NotInReviewState {
  if (isPending(issue)) return 'pending'
  const open = openPullRequests(issue)
  if (open.length > 1) return 'multiple-prs'
  if (open.length === 1) return 'fork-pr'
  if (isMergedOpen(issue)) return 'merged-open'
  return hasStarted(issue) ? 'started-without-pr' : 'not-started'
}

// 開発ブランチに届かない（途切れる・輪になる）列は undefined
function headsToDevelopment(start: IssuePullRequest, byHead: ReadonlyMap<string, IssuePullRequest>, developmentBranch: string): ReadonlySet<string> | undefined {
  const reached = new Set([start.headRefName])
  let current = start
  while (current.baseRefName !== developmentBranch) {
    const next = byHead.get(current.baseRefName)
    if (next === undefined || reached.has(next.headRefName)) return undefined
    reached.add(next.headRefName)
    current = next
  }
  return reached
}

// inReview の前提は、open の PR がちょうど 1 本ある。辿る PR も、対象と同じリポのものだけにする
// carriers は、変更が開発ブランチに届いていない前提ごとの、変更が入ったブランチ
function findStackTarget(inReview: readonly Prerequisite[], input: JudgeReadinessInput, carriers: readonly (readonly string[])[]): StackTarget | undefined {
  const targetRepository = input.target.ref.repository
  const entries = inReview.flatMap(({ issue }) => {
    const [pullRequest] = openPullRequests(issue)
    return pullRequest === undefined ? [] : { issue: issue.ref, pullRequest }
  })
  const byHead = new Map([...input.pullRequestsByHead].filter(([, pullRequest]) => isStackBase(pullRequest) && isSameRepository(pullRequest.repository, targetRepository)))
  for (const { pullRequest } of entries) byHead.set(pullRequest.headRefName, pullRequest)
  for (const start of entries) {
    const reached = headsToDevelopment(start.pullRequest, byHead, input.developmentBranch)
    if (reached !== undefined && entries.every(other => reached.has(other.pullRequest.headRefName)) && carriers.every(branches => branches.some(branch => reached.has(branch)))) {
      return { branch: start.pullRequest.headRefName, issue: start.issue }
    }
  }
  return undefined
}

interface SettledMerges {
  readonly traces: ReadonlyMap<Prerequisite, MergeTrace>
  readonly isUndelivered: (prerequisite: Prerequisite) => boolean
}

// 開発ブランチが未設定か、PR が別のリポにあると、マージ先をたどれないので、届いたとみなす
function settleMerges(prerequisites: readonly Prerequisite[], input: JudgeReadinessInput): SettledMerges {
  const { target, developmentBranch, startBranch, mergedByHead = new Map<string, BranchPullRequests>() } = input
  const { repository } = target.ref
  const targets = new Set(startBranch === undefined ? [developmentBranch] : [developmentBranch, startBranch])
  const traces = new Map(prerequisites.flatMap((prerequisite): (readonly [Prerequisite, MergeTrace])[] => {
    const { issue } = prerequisite
    if (!isClosedByMerge(issue) && !isAwaitingCloseAfterMerge(issue)) return []
    const merged = issue.pullRequests.filter(pullRequest => pullRequest.state === 'merged')
    const isUntraceable = developmentBranch === '' || merged.some(pullRequest => !isSameRepository(pullRequest.repository, repository))
    return [[prerequisite, isUntraceable ? { kind: 'reached' } : traceMerges(merged, { targets, repository, byHead: mergedByHead })]]
  }))
  return { traces, isUndelivered: prerequisite => traces.get(prerequisite)?.kind === 'stopped' }
}

function undeliveredOf(prerequisites: readonly Prerequisite[], { traces }: SettledMerges, developmentBranch: string): UndeliveredChanges | undefined {
  const issues = prerequisites.flatMap((prerequisite) => {
    const trace = traces.get(prerequisite)
    const branch = trace?.kind === 'stopped' ? trace.branches.at(-1) : undefined
    return branch === undefined ? [] : { issue: prerequisite.issue.ref, branch }
  })
  return issues.length === 0 ? undefined : { developmentBranch, issues }
}

function unreadMergesOf({ traces }: SettledMerges): readonly UnreadMerge[] {
  return [...traces].flatMap(([{ issue }, trace]) => (trace.kind === 'unread' ? { issue: issue.ref, pullRequests: trace.pullRequests, branches: trace.branches } : []))
}

function result(
  kind: Readiness['kind'],
  fields: Pick<Readiness, 'needsReview' | 'attention' | 'undelivered' | 'unreadMerges'> & { readonly reason?: ReadinessReason, readonly stackOn?: StackTarget },
): Readiness {
  const { stackOn, reason, ...rest } = fields
  return { kind, stackOn, reason, ...rest }
}

/**
data-model.md の 3 の表を上から当てはめる。Epic と Tracker には判定を出さず undefined を返す
*/
export function judgeReadiness(input: JudgeReadinessInput): Readiness | undefined {
  const { target, prerequisites, cycle } = input
  if (target.kind !== 'task') return undefined
  if (prerequisites === 'read-failed') {
    return result('blocked', { reason: { code: 'unreadable' }, needsReview: false, attention: [] })
  }

  const merges = settleMerges(prerequisites, input)
  const { isUndelivered } = merges
  const undelivered = undeliveredOf(prerequisites, merges, input.developmentBranch)
  const unreadMerges = unreadMergesOf(merges)
  const unfinished = prerequisites.filter(prerequisite => !isClosedByMerge(prerequisite.issue) || isUndelivered(prerequisite))
  const closedUnmerged = unfinished.filter(({ issue }) => issue.state === 'closed' && !isClosedByMerge(issue))
  const isNeedsReview = closedUnmerged.length > 0
  const attention = unfinished.filter(({ issue }) => issue.label === NEEDS_ATTENTION_LABEL).map(({ issue }) => issue.ref)
  const notes = { needsReview: isNeedsReview, attention, ...undelivered !== undefined && { undelivered }, ...unreadMerges.length > 0 && { unreadMerges } }
  const blocked = (reason: ReadinessReason): Readiness => result('blocked', { ...notes, reason })

  if (cycle !== undefined) return blocked({ code: 'cycle', cycle })
  if (isNeedsReview) return blocked({ code: 'closed-unmerged', issues: closedUnmerged.map(({ issue }) => issue.ref) })
  // PR がマージ済みなら、スタック不可の前提でも待つものが無いので、順 7 の状態で示す
  const remaining = unfinished.filter(prerequisite => !isUndelivered(prerequisite))
  const waitsMerge = remaining.filter(({ issue, wait }) => wait === 'merge' && !isMergedOpen(issue))
  if (waitsMerge.length > 0) {
    return blocked({ code: 'waits-merge', issues: waitsMerge.map(({ issue, reason }) => ({ issue: issue.ref, reason })) })
  }
  if (unfinished.length === 0) return result('startable', notes)

  // 前提の Issue か、その PR が別のリポにあると、スタック先のブランチを対象のリポで引けない
  const otherRepository = remaining.filter(({ issue }) => !isSameRepository(issue.ref.repository, target.ref.repository)
    || (isInReview(issue) && openPullRequests(issue).some(pullRequest => !isSameRepository(pullRequest.repository, target.ref.repository))))
  if (otherRepository.length > 0) return blocked({ code: 'other-repository', issues: otherRepository.map(({ issue }) => issue.ref) })
  const notInReview = remaining.filter(({ issue }) => !isStackable(issue))
  if (notInReview.length > 0) {
    return blocked({ code: 'not-in-review', issues: notInReview.map(({ issue }) => ({ issue: issue.ref, state: notInReviewState(issue) })) })
  }

  if (undelivered !== undefined && remaining.length === 0) return blocked({ code: 'not-in-development', ...undelivered })
  const carriers = unfinished.flatMap((prerequisite) => {
    const trace = merges.traces.get(prerequisite)
    return trace?.kind === 'stopped' ? [trace.branches] : []
  })
  const stackOn = findStackTarget(remaining, input, carriers)
  if (stackOn !== undefined) return result('stackable', { ...notes, stackOn })
  // レビュー中の前提だけならスタックできるときは、変更が届いていない前提が理由になる
  return blocked(undelivered === undefined || findStackTarget(remaining, input, []) === undefined
    ? { code: 'diverged', issues: remaining.map(({ issue }) => issue.ref) }
    : { code: 'not-in-development', ...undelivered })
}

export interface PlannedPhase {
  readonly key: string
  readonly prerequisites: readonly { readonly key: string, readonly wait: Wait }[]
}

export type Progression
  = | { readonly kind: 'alone' }
    | { readonly kind: 'wait-merge' }
    | { readonly kind: 'stack', readonly on: string }
    | { readonly kind: 'join' }

export type ProgressionPlan
  = | { readonly kind: 'cycle', readonly cycle: readonly string[] }
    | { readonly kind: 'planned', readonly progressions: ReadonlyMap<string, Progression> }

// localeCompare は環境で順が変わるので、コード単位の順にする
function compareKeys(left: string, right: string): number {
  if (left < right) return -1
  return left > right ? 1 : 0
}

/**
キーから前提のキーへの辺の表から、輪を 1 つ返す。始点を末尾にも置き、始点は輪のキーの最小にする。
キーと辺をソートして探すので、入力の順に依らない。自分自身への辺は長さ 1 の輪になる
*/
export function findCycle(edges: ReadonlyMap<string, readonly string[]>): readonly string[] | undefined {
  const states = new Map<string, 'visiting' | 'done'>()
  const path: string[] = []

  const visit = (key: string): readonly string[] | undefined => {
    states.set(key, 'visiting')
    path.push(key)
    const neighbors = (edges.get(key) ?? []).toSorted(compareKeys)
    for (const next of neighbors) {
      const state = states.get(next)
      if (state === 'visiting') {
        const loop = path.slice(path.indexOf(next))
        const smallest = loop.indexOf(loop.toSorted(compareKeys).at(0) ?? next)
        return [...loop.slice(smallest), ...loop.slice(0, smallest), loop.at(smallest) ?? next]
      }
      const found = state === undefined ? visit(next) : undefined
      if (found !== undefined) return found
    }
    path.pop()
    states.set(key, 'done')
    return undefined
  }

  const roots = [...edges].map(([key]) => key).toSorted(compareKeys)
  for (const key of roots) {
    const found = states.has(key) ? undefined : visit(key)
    if (found !== undefined) return found
  }
  return undefined
}

function reachableThrough(start: string, stackEdges: ReadonlyMap<string, readonly string[]>): ReadonlySet<string> {
  const reached = new Set<string>()
  const pending = [start]
  for (let key = pending.pop(); key !== undefined; key = pending.pop()) {
    const nextKeys = stackEdges.get(key) ?? []
    for (const next of nextKeys) {
      if (reached.has(next)) continue
      reached.add(next)
      pending.push(next)
    }
  }
  return reached
}

/**
フェーズごとの進め方を、Issue の状態を見ずに前提の形と種類だけで決める。輪があれば進め方を出さず輪を返す
*/
export function planProgression(phases: readonly PlannedPhase[]): ProgressionPlan {
  const cycle = findCycle(new Map(phases.map(phase => [phase.key, phase.prerequisites.map(({ key }) => key)])))
  if (cycle !== undefined) return { kind: 'cycle', cycle }

  const stackEdges = new Map(phases.map(phase => [phase.key, phase.prerequisites.filter(({ wait }) => wait === 'stack').map(({ key }) => key)]))
  const progressions = new Map<string, Progression>()
  for (const phase of phases) {
    const keys = phase.prerequisites.map(({ key }) => key)
    if (keys.length === 0) {
      progressions.set(phase.key, { kind: 'alone' })
    }
    else if (phase.prerequisites.some(({ wait }) => wait === 'merge')) {
      progressions.set(phase.key, { kind: 'wait-merge' })
    }
    else {
      const top = keys.find((key) => {
        const reached = reachableThrough(key, stackEdges)
        return keys.every(other => other === key || reached.has(other))
      })
      progressions.set(phase.key, top === undefined ? { kind: 'join' } : { kind: 'stack', on: top })
    }
  }
  return { kind: 'planned', progressions }
}

/**
stack のスタック先をたどった木の、根から葉までの道を、下から並べて返す。stack の無い根は道を作らないので、1 段だけの道は出ない
*/
export function stackChains(progressions: ReadonlyMap<string, Progression>): readonly (readonly string[])[] {
  const children = new Map<string, string[]>()
  for (const [key, progression] of progressions) {
    if (progression.kind === 'stack') children.set(progression.on, [...children.get(progression.on) ?? [], key])
  }
  const roots = [...children].map(([key]) => key).filter(key => progressions.get(key)?.kind !== 'stack')

  const walk = (key: string, path: readonly string[]): (readonly string[])[] => {
    const next = (children.get(key) ?? []).filter(child => !path.includes(child))
    return next.length === 0 ? [path] : next.flatMap(child => walk(child, [...path, child]))
  }
  return roots.flatMap(root => walk(root, [root]))
}

/**
target から前提をたどって届く部分のグラフに findCycle をかけ、輪が target を含むときだけ返す。
別の Issue の輪に行き当たっただけの Issue には、輪を付けない
*/
export function cycleThrough(target: string, edges: ReadonlyMap<string, readonly string[]>): readonly string[] | undefined {
  const reached = new Set([target])
  const pending = [target]
  for (let key = pending.pop(); key !== undefined; key = pending.pop()) {
    const nextKeys = edges.get(key) ?? []
    for (const next of nextKeys) {
      if (reached.has(next)) continue
      reached.add(next)
      pending.push(next)
    }
  }
  const subgraph = new Map([...reached].map(key => [key, edges.get(key) ?? []]))
  const cycle = findCycle(subgraph)
  return cycle?.includes(target) === true ? cycle : undefined
}

/**
メッセージに出す Issue の表記。home と同じリポジトリは `#N`、別のリポジトリは `owner/repo#N`。home が無ければ常に `owner/repo#N`
*/
export function displayReference(reference: IssueReference, home?: RepositoryReference): string {
  const number = `#${String(reference.number)}`
  return home !== undefined && isSameRepository(reference.repository, home) ? number : `${repositoryFullName(reference.repository)}${number}`
}

const NOT_IN_REVIEW_TEXT: ReadonlyMap<NotInReviewState, string> = new Map([
  ['not-started', 'not started'],
  ['merged-open', 'PR merged, Issue open'],
  ['started-without-pr', 'no PR'],
  ['multiple-prs', 'multiple PRs'],
  ['fork-pr', 'PR from fork'],
  ['pending', 'in Pending'],
])

function undeliveredBranchOf(undelivered: UndeliveredChanges | undefined, issue: IssueReference): string | undefined {
  const key = issueReferenceKey(issue)
  return undelivered?.issues.find(entry => issueReferenceKey(entry.issue) === key)?.branch
}

/**
判定で済んでいないとした前提
*/
export function unfinishedPrerequisites(readiness: Readiness, prerequisites: readonly Prerequisite[]): readonly Prerequisite[] {
  return prerequisites.filter(({ issue }) => !isClosedByMerge(issue) || undeliveredBranchOf(readiness.undelivered, issue.ref) !== undefined)
}

/**
前提 1 件の状態の文。`done`・`closed without merge`・`in review`・`wait: merge — <理由>`、またはスタックできない理由（not started など）。
undelivered にある前提は `merged into <ブランチ>, not in <開発ブランチ>`
*/
export function describePrerequisiteState(prerequisite: Readonly<Prerequisite>, undelivered?: UndeliveredChanges): string {
  const { issue, wait, reason } = prerequisite
  const branch = undeliveredBranchOf(undelivered, issue.ref)
  if (undelivered !== undefined && branch !== undefined) return `merged into ${branch}, not in ${undelivered.developmentBranch}`
  if (isClosedByMerge(issue)) return 'done'
  if (issue.state === 'closed') return 'closed without merge'
  if (wait === 'merge' && !isMergedOpen(issue)) return reason === undefined ? 'wait: merge' : `wait: merge — ${reason}`
  const state = notInReviewState(issue)
  return isStackable(issue) ? 'in review' : (NOT_IN_REVIEW_TEXT.get(state) ?? state)
}

function describeReason(reason: ReadinessReason, targetRepository: RepositoryReference): string {
  const show = (reference: IssueReference): string => displayReference(reference, targetRepository)
  switch (reason.code) {
    case 'unreadable': {
      return 'unreadable'
    }
    case 'waits-merge': {
      return 'waits for merge'
    }
    case 'diverged': {
      return 'not in one chain'
    }
    case 'closed-unmerged': {
      return `closed without merge: ${reason.issues.map(issue => show(issue)).join(', ')}`
    }
    case 'other-repository': {
      return `other repository: ${reason.issues.map(issue => show(issue)).join(', ')}`
    }
    case 'not-in-review': {
      return `not in review: ${reason.issues.map(({ issue, state }) => `${show(issue)} (${NOT_IN_REVIEW_TEXT.get(state) ?? state})`).join(', ')}`
    }
    case 'not-in-development': {
      return `not in ${reason.developmentBranch}: ${reason.issues.map(({ issue, branch }) => `${show(issue)} (merged into ${branch})`).join(', ')}`
    }
    case 'cycle': {
      const prefix = `${repositoryFullName(targetRepository).toLowerCase()}#`
      return `cycle: ${reason.cycle.map(key => (key.startsWith(prefix) ? `#${key.slice(prefix.length)}` : key)).join(' -> ')}`
    }
  }
}

/**
判定を 1 行の文にする。`startable`・`stackable on #N`・`blocked by #N, #M (<理由>)`。
blocked by の後には、済んでいない前提をすべて並べる。別のリポジトリの Issue は `owner/repo#N`
*/
export function describeReadiness(readiness: Readiness, prerequisites: readonly Prerequisite[], targetRepository: RepositoryReference): string {
  if (readiness.kind === 'startable') return 'startable'
  if (readiness.kind === 'stackable') {
    return readiness.stackOn === undefined ? 'stackable' : `stackable on ${displayReference(readiness.stackOn.issue, targetRepository)}`
  }
  const unfinished = unfinishedPrerequisites(readiness, prerequisites).map(({ issue }) => displayReference(issue.ref, targetRepository))
  const reason = readiness.reason === undefined ? '' : ` (${describeReason(readiness.reason, targetRepository)})`
  return `blocked${unfinished.length === 0 ? '' : ` by ${unfinished.join(', ')}`}${reason}`
}

/**
issues の前提と、その pullRequest を state にしたものとして置き換える。一覧に pullRequest が無ければ足す。
マージの後の読み取りから、マージの前（open）や閉じた後（merged）の判定を作るのに使う
*/
export function assumePullRequestState(prerequisites: readonly Prerequisite[], issues: readonly IssueReference[], pullRequest: IssuePullRequest, state: 'open' | 'merged'): readonly Prerequisite[] {
  const keys = new Set(issues.map(issue => issueReferenceKey(issue)))
  const assumed: IssuePullRequest = { ...pullRequest, state }
  const isSame = (other: IssuePullRequest): boolean => other.number === pullRequest.number && isSameRepository(other.repository, pullRequest.repository)
  return prerequisites.map((prerequisite) => {
    const { issue } = prerequisite
    if (!keys.has(issueReferenceKey(issue.ref))) return prerequisite
    const pullRequests = issue.pullRequests.some(other => isSame(other))
      ? issue.pullRequests.map(other => (isSame(other) ? { ...assumed, mergedAt: assumed.mergedAt ?? other.mergedAt } : other))
      : [...issue.pullRequests, assumed]
    return { ...prerequisite, issue: { ...issue, state: state === 'open' ? 'open' : 'closed', pullRequests } }
  })
}

/**
判定の区分かスタック先のブランチが違うか。理由と注記の違いは変化としない
*/
export function hasReadinessChanged(before: Readiness, after: Readiness): boolean {
  return before.kind !== after.kind || before.stackOn?.branch !== after.stackOn?.branch
}

/**
判定の変化の行の文。blocked は理由を付けず、stackable はスタック先を付ける
*/
export function describeReadinessChange(readiness: Readiness, targetRepository: RepositoryReference): string {
  return readiness.kind === 'blocked' ? 'blocked' : describeReadiness(readiness, [], targetRepository)
}

/**
着手の跡があり、issues のどれかを stack で待つ（その子ブランチの）Issue か
*/
export function isStackedOn(target: IssueFacts, prerequisites: readonly Prerequisite[], issues: readonly IssueReference[]): boolean {
  const keys = new Set(issues.map(issue => issueReferenceKey(issue)))
  return hasStarted(target) && prerequisites.some(({ issue, wait }) => wait === 'stack' && keys.has(issueReferenceKey(issue.ref)))
}

/**
読めなかった Issue の表示。列と札は動かさない
*/
export function describeUnknown(reason: string): string {
  return `unknown (${reason})`
}

export interface FactsMismatch {
  readonly ref: IssueReference
  readonly reason: string
}

export interface ToIssueFactsResult {
  readonly target: IssueFacts
  readonly prerequisites: PrerequisiteList
  /**
  本文の節にあって blocked by に無い組。判定には使わない
  */
  readonly mismatches: readonly FactsMismatch[]
}

export interface ToIssueFactsOptions {
  /**
  進行の欄のフィールド ID
  */
  readonly columnFieldId: string
  /**
  札のフィールド名。このフェーズでは `Status`
  */
  readonly labelFieldName: string
}

const LOWER_STATE = { OPEN: 'open', MERGED: 'merged', CLOSED: 'closed' } satisfies Record<PullRequestReadout['state'], IssuePullRequest['state']>

/**
infra が読み取った PR を、判定の PR にする
*/
export function toIssuePullRequest(readout: PullRequestReadout): IssuePullRequest {
  return {
    repository: readout.repository,
    number: readout.number,
    state: LOWER_STATE[readout.state],
    headRefName: readout.headRefName,
    baseRefName: readout.baseRefName,
    isDraft: readout.isDraft,
    isCrossRepository: readout.isCrossRepository,
    ...readout.mergedAt !== undefined && { mergedAt: readout.mergedAt },
  }
}

// スタック PR は開いている間 Development 欄に載らず、マージ済みの PR はブランチが消えるので、2 つの読み口を合わせる。
// 同じ PR は 1 本に数え、fork からの PR は、リンクしたブランチの読み口だけ捨てる
function collectPullRequests(readout: IssueReadout): readonly IssuePullRequest[] {
  const sources = [
    ...readout.linkedBranches.flatMap(branch => branch.pullRequests).filter(pullRequest => !pullRequest.isCrossRepository),
    ...readout.closingPullRequests,
  ]
  const seen = new Set<string>()
  return sources
    .filter((source) => {
      const key = issueReferenceKey({ repository: source.repository, number: source.number })
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .map(source => toIssuePullRequest(source))
}

function workKind(readout: IssueReadout): IssueWorkKind {
  if (isEpicIssue({ issue_type: readout.issueType, sub_issues_total: readout.subIssuesTotal })) return 'epic'
  return readout.title.startsWith(TRACKER_TITLE_PREFIX) ? 'tracker' : 'task'
}

function toFacts(readout: IssueReadout, options: ToIssueFactsOptions): IssueFacts {
  const values = readout.projectFieldValues
  return {
    ref: { repository: readout.repository, number: readout.number },
    state: LOWER_STATE[readout.state],
    column: values.find(value => value.fieldId === options.columnFieldId)?.optionName,
    label: values.find(value => value.fieldName === options.labelFieldName)?.optionName,
    kind: workKind(readout),
    branches: readout.linkedBranches.map(branch => branch.name),
    pullRequests: collectPullRequests(readout),
  }
}

/**
infra の読み取り結果を、判定の入力（Issue の実態）にまとめる。
本文の節が malformed なら前提をすべて merge にし、節にあって blocked by に無い組は mismatches に返す
*/
export function toIssueFacts(readout: IssuePrerequisitesReadout, section: WaitsForMergeReadout, options: ToIssueFactsOptions): ToIssueFactsResult {
  const target = toFacts(readout.issue, options)
  if (readout.blockedBy.kind === 'read-failed') return { target, prerequisites: 'read-failed', mismatches: [] }

  const lines = section.kind === 'ok' ? section.lines : []
  const reasons = new Map(lines.map(line => [issueReferenceKey(line.ref), line.reason]))
  const prerequisites = readout.blockedBy.issues.map((blocker): Prerequisite => {
    const issue = toFacts(blocker, options)
    const reason = reasons.get(issueReferenceKey(issue.ref))
    const wait: Wait = reason !== undefined || section.kind === 'malformed' ? 'merge' : 'stack'
    return { issue, wait, reason }
  })

  const present = new Set(prerequisites.map(({ issue }) => issueReferenceKey(issue.ref)))
  const mismatches = lines
    .filter(line => !present.has(issueReferenceKey(line.ref)))
    .map(line => ({ ref: line.ref, reason: line.reason }))
  return { target, prerequisites, mismatches }
}
