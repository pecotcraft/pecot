// マージ済みの PR の変更が開発ブランチまで届いたかを、マージ先のブランチからの PR をたどって調べる。I/O を持たない純関数だけを置く。

import { isSameRepository } from './repository-resolver.js'
import type { RepositoryReference } from './repository-resolver.js'

export interface MergeablePullRequest {
  readonly repository: RepositoryReference
  readonly number: number
  readonly state: 'open' | 'merged' | 'closed'
  readonly headRefName: string
  /**
  読み取り元が返さなければ空文字
  */
  readonly baseRefName: string
  readonly isCrossRepository: boolean
  /**
  マージの時刻（ISO 8601 の UTC）。分からなければ省く
  */
  readonly mergedAt?: string | undefined
}

/**
head のブランチから作成した PR の一覧
*/
export interface BranchPullRequests {
  readonly pullRequests: readonly MergeablePullRequest[]
  /**
  一覧の続きを読んでいない
  */
  readonly isPartial: boolean
}

export interface UnreadBranch {
  readonly branch: string
  readonly isPartial: boolean
}

export type MergeTrace
  = | { readonly kind: 'reached' }
    /**
    branches は変更が入ったブランチ。最後の 1 つが、マージが進んだ先
    */
    | { readonly kind: 'stopped', readonly branches: readonly string[] }
    | { readonly kind: 'unread', readonly pullRequests: readonly MergeablePullRequest[], readonly branches: readonly UnreadBranch[] }

export interface MergeTraceInput {
  /**
  変更が入っていれば届いたとみなすブランチ
  */
  readonly targets: ReadonlySet<string>
  readonly repository: RepositoryReference
  readonly byHead: ReadonlyMap<string, BranchPullRequests>
}

// 時刻が分からない PR は、後にマージされたものとして扱う
function isMergedSince(pullRequest: MergeablePullRequest, since: string | undefined): boolean {
  return since === undefined || pullRequest.mergedAt === undefined || pullRequest.mergedAt >= since
}

/**
1 本のマージ済みの PR から、マージ先のブランチの PR を、マージの時刻の順にたどる
*/
export function traceMerge(start: MergeablePullRequest, { targets, repository, byHead }: MergeTraceInput): MergeTrace {
  if (start.baseRefName === '') return { kind: 'unread', pullRequests: [start], branches: [] }
  const arrivals = new Map<string, string | undefined>()
  const unread = new Map<string, UnreadBranch>()
  const pending = [start]
  for (let current = pending.shift(); current !== undefined; current = pending.shift()) {
    const { baseRefName: branch, mergedAt } = current
    if (targets.has(branch)) return { kind: 'reached' }
    // 前より早く届いたときだけ、条件に合う PR が増える
    if (arrivals.has(branch)) {
      const earlier = arrivals.get(branch)
      if (earlier === undefined || (mergedAt !== undefined && mergedAt >= earlier)) continue
    }
    arrivals.set(branch, mergedAt)
    const listed = byHead.get(branch)
    if (listed?.isPartial !== false) unread.set(branch, { branch, isPartial: listed !== undefined })
    pending.push(...(listed?.pullRequests ?? []).filter(pullRequest => pullRequest.state === 'merged'
      && pullRequest.headRefName === branch
      && !pullRequest.isCrossRepository
      && isSameRepository(pullRequest.repository, repository)
      && isMergedSince(pullRequest, mergedAt)))
  }
  return unread.size > 0
    ? { kind: 'unread', pullRequests: [], branches: Array.from(unread, ([, value]) => value) }
    : { kind: 'stopped', branches: Array.from(arrivals, ([branch]) => branch) }
}

/**
1 つの Issue のマージ済みの PR のうち、1 本でも届けば reached にする
*/
export function traceMerges(pullRequests: readonly MergeablePullRequest[], input: MergeTraceInput): MergeTrace {
  const traces = pullRequests.map(pullRequest => traceMerge(pullRequest, input))
  if (traces.some(({ kind }) => kind === 'reached')) return { kind: 'reached' }
  const unread = traces.filter(trace => trace.kind === 'unread')
  return unread.length > 0
    ? { kind: 'unread', pullRequests: unread.flatMap(trace => trace.pullRequests), branches: unread.flatMap(trace => trace.branches) }
    : { kind: 'stopped', branches: traces.flatMap(trace => (trace.kind === 'stopped' ? trace.branches : [])) }
}
