// スタックしたブランチをスタックし直す先の判断と、その表示。git と GitHub の読み取りは commands が行う。

import type { PullRequestReadout } from './issue-readout.js'
import type { RepositoryReference } from './repository-resolver.js'
import type { BaseRecord } from './state.js'

export interface RestackInput {
  /**
  開発ブランチ以外の base の記録（baseRecordOf で求めたもの）
  */
  readonly record: Readonly<BaseRecord>
  /**
  親ブランチを head に持つ PR（pickLowerPullRequest で選んだもの）。スタック先の Issue の無い記録では undefined
  */
  readonly lowerPullRequest: Readonly<PullRequestReadout> | undefined
  /**
  親ブランチの、remote の先頭の SHA。remote に無ければ undefined
  */
  readonly lowerHead: string | undefined
}

export type RestackDecision
  = | { readonly kind: 'up-to-date', readonly base: string }
    | { readonly kind: 'moved', readonly base: string }
    | { readonly kind: 'merged', readonly base: string, readonly pullRequest: number }
    | { readonly kind: 'gone', readonly base: string, readonly pullRequest: number | undefined }
    /**
    ブランチは新しい base の上に載り終えていて、記録だけが古い。rebase は要らず、push と記録の書き直しだけが残る
    */
    | { readonly kind: 'rebased', readonly base: string }

/**
スタックし直す先を決める。base は、スタックし直した後の base のブランチ（merged なら親の PR のマージ先）
*/
export function decideRestack(input: Readonly<RestackInput>): RestackDecision {
  const { record: { branch, sha }, lowerPullRequest, lowerHead } = input
  if (lowerPullRequest?.state === 'MERGED') return { kind: 'merged', base: lowerPullRequest.baseRefName, pullRequest: lowerPullRequest.number }
  if (lowerHead === undefined) return { kind: 'gone', base: branch, pullRequest: lowerPullRequest?.number }
  return { kind: lowerHead === sha ? 'up-to-date' : 'moved', base: branch }
}

/**
削除されたブランチの PR から、base を決められない理由。
unread は一覧に PR が無い、unmerged はマージされていない、cycle は通過済みのブランチに戻った
*/
export type DeletedBaseStop
  = | { readonly kind: 'unread', readonly branch: string }
    | { readonly kind: 'unmerged', readonly branch: string, readonly pullRequest: number }
    | { readonly kind: 'cycle', readonly branch: string }

export type DeletedBaseStep = DeletedBaseStop | { readonly kind: 'merged', readonly base: string }

function isNewer(left: PullRequestReadout, right: PullRequestReadout): boolean {
  if (left.state === 'OPEN' || right.state === 'OPEN') return left.state === 'OPEN'
  if (left.closedAt === undefined || right.closedAt === undefined || left.closedAt === right.closedAt) return left.number > right.number
  return Date.parse(left.closedAt) > Date.parse(right.closedAt)
}

/**
削除されたブランチの、fork でない最新の PR。同じブランチを何度もマージするリポジトリでは、過去のマージ済みの PR の後に、マージされていない PR があるため、状態では選ばない
*/
export function pickLatestPullRequest(branch: string, pullRequests: readonly PullRequestReadout[]): PullRequestReadout | undefined {
  let latest: PullRequestReadout | undefined
  for (const pullRequest of pullRequests) {
    if (pullRequest.headRefName === branch && !pullRequest.isCrossRepository && (latest === undefined || isNewer(pullRequest, latest))) latest = pullRequest
  }
  return latest
}

/**
remote から削除されたブランチの PR のマージ先を求める。GitHub が、ブランチの削除のときに PR の base を変更する動作と同じ
*/
export function followDeletedBase(branch: string, pullRequests: readonly PullRequestReadout[], passed: readonly string[]): DeletedBaseStep {
  if (passed.includes(branch)) return { kind: 'cycle', branch }
  const pullRequest = pickLatestPullRequest(branch, pullRequests)
  if (pullRequest === undefined) return { kind: 'unread', branch }
  return pullRequest.state === 'MERGED' ? { kind: 'merged', base: pullRequest.baseRefName } : { kind: 'unmerged', branch, pullRequest: pullRequest.number }
}

export interface MergePath {
  /**
  記録のブランチ。スタック先の Issue のブランチか、スタック先の Issue の無い記録のブランチ
  */
  readonly lower: string
  /**
  スタック先の Issue の無い記録か。このときは、記録のブランチの削除から始まる
  */
  readonly isWithoutIssue: boolean
  /**
  マージ先を、たどった順に並べたもの
  */
  readonly bases: readonly string[]
}

/**
記録のブランチの PR のマージ先を、たどった順に並べた文。最後を除くマージ先は、マージの後に削除されている
*/
export function describeMergePath(path: Readonly<MergePath>): string {
  const { lower, isWithoutIssue, bases } = path
  const link = ', which is deleted after its PR was merged into '
  return isWithoutIssue ? `.pecot-base records ${[lower, ...bases].join(link)}` : `the PR of ${lower} is merged into ${bases.join(link)}`
}

/**
削除されたブランチから base を決められないときの文（`error: ` の前置きを含まない）
*/
export function describeDeletedBase(stop: DeletedBaseStop, path: Readonly<MergePath>, { owner, repository }: RepositoryReference): string {
  const deleted = `${describeMergePath(path)}, which is deleted`
  switch (stop.kind) {
    case 'unread': {
      return `${deleted}: read its PRs with list_pull_requests (owner ${owner}, repo ${repository}, head ${owner}:${stop.branch}, state all) and add them to the PRs in reads.pull_requests\nif it returns no PR, ask the user which branch to use as the base`
    }
    case 'unmerged': {
      return `${deleted} although its PR #${String(stop.pullRequest)} was not merged\nask the user how to handle the changes of ${stop.branch}, and which branch to use as the base`
    }
    case 'cycle': {
      return `${deleted}: the merged PRs form a loop\nask the user which branch to use as the base`
    }
  }
}

/**
親ブランチが消えていて、マージもされていないときの文（`error: ` の前置きを含まない）
*/
export function describeGone(decision: Extract<RestackDecision, { kind: 'gone' }>): string {
  const pullRequest = decision.pullRequest === undefined ? 'it has no merged PR' : `PR #${String(decision.pullRequest)} was not merged`
  return `base branch ${decision.base} is gone and ${pullRequest}`
}
