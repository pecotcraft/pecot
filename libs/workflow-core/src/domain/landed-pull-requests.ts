// 読み取りの結果の PR から、変更が base に届いた PR を求める。pr_restack が、マージ済みの commit を見分けるために使う
import type { PullRequestReadout } from './issue-readout.js'

/**
fork でないブランチの、マージ済みの PR
*/
export function mergedPullRequests(pullRequests: readonly PullRequestReadout[]): readonly PullRequestReadout[] {
  return pullRequests.filter(({ state, isCrossRepository }) => state === 'MERGED' && !isCrossRepository)
}

// 日時が無ければ、マージの順番を判定できないので、先にマージされたとみなす
function isMergedByThen(earlier: PullRequestReadout, later: PullRequestReadout): boolean {
  return earlier.mergedAt === undefined || later.mergedAt === undefined || Date.parse(earlier.mergedAt) <= Date.parse(later.mergedAt)
}

/**
変更が base に届いた PR。base へマージされた PR と、マージ先のブランチがその後に base へ届いた PR
*/
export function landedPullRequests(base: string, pullRequests: readonly PullRequestReadout[]): readonly PullRequestReadout[] {
  const merged = mergedPullRequests(pullRequests)
  const spread = (landed: readonly PullRequestReadout[]): readonly PullRequestReadout[] => {
    const next = merged.filter(candidate => landed.includes(candidate) || landed.some(following => following.headRefName === candidate.baseRefName && isMergedByThen(candidate, following)))
    return next.length === landed.length ? landed : spread(next)
  }
  return spread(merged.filter(({ baseRefName }) => baseRefName === base))
}

/**
最後にマージされた PR。無ければ undefined
*/
export function latestMerged(pullRequests: readonly PullRequestReadout[]): PullRequestReadout | undefined {
  return pullRequests.toSorted((left, right) => Date.parse(right.mergedAt ?? '') - Date.parse(left.mergedAt ?? '') || right.number - left.number)[0]
}
