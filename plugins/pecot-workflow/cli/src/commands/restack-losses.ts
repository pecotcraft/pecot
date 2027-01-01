// スタックし直しで失われる変更を、手元の git と、読み取りの結果の PR から求める。pr_restack が使う
import type { PullRequestReadout } from '@pecot/workflow-core/domain/issue-readout.js'
import { landedPullRequests, latestMerged, mergedPullRequests } from '@pecot/workflow-core/domain/landed-pull-requests.js'
import {
  commitsReachableOnlyFrom,
  commitSummaries,
  differingFiles,
  fetchPullRequestHeads,
  filesChangedInMerge,
  isAncestor,
  mergeBase,
  mergeCommits,
  mergedTree,
  pastPositions,
  remoteOnlyChanges,
  resolveCommit,
} from '@pecot/workflow-core/infra/git.js'
import type { CommitSummary } from '@pecot/workflow-core/infra/git.js'

// 自動のマージの結果から変更したファイルのある、マージコミット
function mergesWithChanges(cwd: string, head: string, excluded: readonly string[]): readonly string[] {
  return mergeCommits(cwd, head, excluded).filter(merge => filesChangedInMerge(cwd, merge).length > 0)
}

export interface DroppedTarget {
  readonly cwd: string
  readonly remote: string
  /**
  作業を開始したブランチ
  */
  readonly recordBranch: string
  /**
  スタックし直す先のブランチと commit
  */
  readonly base: string
  readonly ontoSha: string
  /**
  rebase の起点。ここまでの commit を、今のブランチから削除する
  */
  readonly startSha: string
  readonly pullRequests: readonly PullRequestReadout[]
  readonly signal: Readonly<AbortSignal> | undefined
}

/**
スタックし直しで今のブランチから削除する commit のうち、マージ済みと確認できないもの
*/
export interface DroppedCommits {
  readonly unmerged: readonly CommitSummary[]
  /**
  マージの前に書き換えられた可能性があり、マージ済みかを特定できない commit
  */
  readonly unconfirmed: readonly CommitSummary[]
  /**
  未マージの commit を残すときの rebase の起点。共通の祖先が無ければ undefined
  */
  readonly keepFrom: string | undefined
}

export type DroppedReading
  = | { readonly kind: 'read', readonly dropped: DroppedCommits }
    | { readonly kind: 'head-missing', readonly pullRequests: readonly number[] }
    | { readonly kind: 'fetch-failed', readonly stderr: string }

const NOTHING_DROPPED: DroppedReading = { kind: 'read', dropped: { unmerged: [], unconfirmed: [], keepFrom: undefined } }

interface MergedHead {
  readonly pullRequest: PullRequestReadout
  readonly sha: string
}

// 手元に無い head だけを取得する。取得できなければ、失敗の理由を返す
async function fetchHeads(target: Readonly<DroppedTarget>, heads: readonly MergedHead[]): Promise<string | undefined> {
  const { cwd, remote, signal } = target
  const isMissing = ({ sha }: MergedHead): boolean => resolveCommit(cwd, sha) === undefined
  const missing = heads.filter(head => isMissing(head))
  if (missing.length === 0) return undefined
  const fetched = await fetchPullRequestHeads(cwd, remote, missing.map(({ pullRequest }) => pullRequest.number), signal)
  if (!fetched.succeeded) return fetched.stderr
  const absent = missing.filter(head => isMissing(head)).map(({ pullRequest }) => `#${String(pullRequest.number)}`)
  return absent.length === 0 ? undefined : `the head commit of ${absent.join(', ')} is not on ${remote}`
}

// 今のブランチに残す commit の起点。マージ済みの head のうち、起点にいちばん近いもの
function keepFromOf({ cwd, ontoSha, startSha }: Readonly<DroppedTarget>, landed: readonly string[]): string | undefined {
  const reached = landed.filter(head => isAncestor(cwd, head, startSha))
  const nearest = reached.find(head => reached.every(other => head === other || !isAncestor(cwd, head, other)))
  return nearest ?? mergeBase(cwd, ontoSha, startSha)
}

// マージした head の上に追加したか、マージより後に commit したものは、未マージと判定する
function isAfterMerge(commit: CommitSummary, merged: PullRequestReadout | undefined): boolean {
  return merged?.mergedAt !== undefined && Date.parse(commit.committedAt) > Date.parse(merged.mergedAt)
}

/**
base のブランチの PR がマージされた後のスタックし直しで、今のブランチから削除する commit を、PR の head と比べて分類する
*/
export async function readDroppedCommits(target: Readonly<DroppedTarget>): Promise<DroppedReading> {
  const { cwd, recordBranch, base, ontoSha, startSha, pullRequests } = target
  const candidates = new Set([...remoteOnlyChanges(cwd, ontoSha, startSha, []), ...mergesWithChanges(cwd, startSha, [ontoSha])])
  if (candidates.size === 0) return NOTHING_DROPPED
  const merged = mergedPullRequests(pullRequests)
  const withoutHead = merged.filter(({ headSha }) => headSha === undefined)
  if (withoutHead.length > 0) return { kind: 'head-missing', pullRequests: withoutHead.map(({ number }) => number) }
  const heads = merged.flatMap((pullRequest): MergedHead | [] => pullRequest.headSha === undefined ? [] : { pullRequest, sha: pullRequest.headSha })
  const failure = await fetchHeads(target, heads)
  if (failure !== undefined) return { kind: 'fetch-failed', stderr: failure }

  const landed = landedPullRequests(base, pullRequests)
  const landedHeads = heads.filter(({ pullRequest }) => landed.includes(pullRequest)).map(({ sha }) => sha)
  const otherHeads = heads.filter(({ pullRequest }) => !landed.includes(pullRequest)).map(({ sha }) => sha)
  const remaining = commitsReachableOnlyFrom(cwd, [startSha], [ontoSha, ...landedHeads]).filter(sha => candidates.has(sha)).toReversed()
  if (remaining.length === 0) return NOTHING_DROPPED

  const isOwn = ({ headRefName }: PullRequestReadout): boolean => headRefName === recordBranch
  const reference = latestMerged(landed.filter(pullRequest => isOwn(pullRequest))) ?? latestMerged(merged.filter(pullRequest => isOwn(pullRequest)))
  const isOnMergedHead = reference?.headSha !== undefined && isAncestor(cwd, reference.headSha, startSha)
  const outsideOthers = new Set(otherHeads.length === 0 ? remaining : commitsReachableOnlyFrom(cwd, [startSha], [ontoSha, ...landedHeads, ...otherHeads]))
  const isUnmerged = (commit: CommitSummary): boolean => isOnMergedHead || !outsideOthers.has(commit.sha) || isAfterMerge(commit, reference)
  const commits = commitSummaries(cwd, remaining)
  const unmerged = commits.filter(commit => isUnmerged(commit))
  return {
    kind: 'read',
    dropped: { unmerged, unconfirmed: commits.filter(commit => !unmerged.includes(commit)), keepFrom: unmerged.length === 0 ? undefined : keepFromOf(target, landedHeads) },
  }
}

interface RebasedRange {
  readonly ontoSha: string
  readonly startSha: string | undefined
  readonly originalSha: string
}

/**
スタックし直す commit のうち、マージコミットだけで変更したファイル。rebase は、マージコミットを作成し直さない
*/
export function filesOnlyInMerges(cwd: string, { ontoSha, startSha, originalSha }: Readonly<RebasedRange>): readonly string[] {
  const merges = mergeCommits(cwd, originalSha, [ontoSha, ...startSha === undefined ? [] : [startSha]])
  return [...new Set(merges.flatMap(merge => filesChangedInMerge(cwd, merge)))]
}

/**
完了した rebase で変更が失われた、マージコミットだけで変更したファイル。起点からの 3-way マージの結果と比べ、比べられなければすべてのファイルを返す
*/
export function filesLostInRebase(cwd: string, range: Readonly<RebasedRange & { startSha: string }>): readonly string[] {
  const files = filesOnlyInMerges(cwd, range)
  if (files.length === 0) return []
  const expected = mergedTree(cwd, range.startSha, range.ontoSha, range.originalSha)
  if (expected === undefined) return files
  const differing = new Set(differingFiles(cwd, expected, 'HEAD'))
  return files.filter(file => differing.has(file))
}

interface RemoteRange {
  readonly branch: string
  readonly originalSha: string
  readonly remoteBranch: string
  readonly excluded: readonly string[]
}

/**
remote のブランチにだけある commit。手元のブランチが前に含んでいた commit は、利用者が書き換えたものとして除く
*/
export function remoteOnlyCommits(cwd: string, { branch, originalSha, remoteBranch, excluded }: Readonly<RemoteRange>): readonly string[] {
  // patch-id は前後の行も含むので、スタックし直す前と後のどちらとも合わないものだけを数える
  const before = remoteOnlyChanges(cwd, originalSha, remoteBranch, excluded)
  const after = before.length === 0 ? new Set<string>() : new Set(remoteOnlyChanges(cwd, 'HEAD', remoteBranch, excluded))
  const found = [...before.filter(sha => after.has(sha)), ...mergesWithChanges(cwd, remoteBranch, [originalSha, ...excluded])]
  if (found.length === 0) return []
  const unknown = new Set(commitsReachableOnlyFrom(cwd, found, pastPositions(cwd, branch)))
  return found.filter(sha => unknown.has(sha))
}
