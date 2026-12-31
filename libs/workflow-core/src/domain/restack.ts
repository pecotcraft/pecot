// スタックしたブランチをスタックし直す先の判断と、その表示。git と GitHub の読み取りは commands が行う。

import type { PullRequestReadout } from './issue-readout.js'
import { pickLowerPullRequest } from './pull-request.js'
import type { RepositoryReference } from './repository-resolver.js'
import type { BaseReading } from './state.js'

export interface RestackInput {
  /**
  base の記録。形の誤りは呼び出し側が先に止める
  */
  readonly reading: Exclude<BaseReading, { kind: 'malformed' }>
  readonly developBranch: string
  /**
  親ブランチを head に持つ PR（pickLowerPullRequest で選んだもの）
  */
  readonly lowerPullRequest: Readonly<PullRequestReadout> | undefined
  /**
  親ブランチの、remote の先頭の SHA。remote に無ければ undefined
  */
  readonly lowerHead: string | undefined
}

export type RestackDecision
  = | { readonly kind: 'not-stacked', readonly base: string }
    | { readonly kind: 'up-to-date', readonly base: string }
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
  const { reading, developBranch, lowerPullRequest, lowerHead } = input
  if (reading.kind === 'development') return { kind: 'not-stacked', base: developBranch }
  const { branch, sha } = reading.record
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

/**
remote から削除されたブランチの PR のマージ先を求める。GitHub が、ブランチの削除のときに PR の base を変更する動作と同じ
*/
export function followDeletedBase(branch: string, pullRequests: readonly PullRequestReadout[], passed: readonly string[]): DeletedBaseStep {
  if (passed.includes(branch)) return { kind: 'cycle', branch }
  const pullRequest = pickLowerPullRequest(pullRequests.filter(candidate => candidate.headRefName === branch))
  if (pullRequest === undefined) return { kind: 'unread', branch }
  return pullRequest.state === 'MERGED' ? { kind: 'merged', base: pullRequest.baseRefName } : { kind: 'unmerged', branch, pullRequest: pullRequest.number }
}

/**
親の PR のマージ先を、たどった順に並べた文。最後を除くマージ先は、マージの後に削除されている
*/
export function describeMergePath(lower: string, bases: readonly string[]): string {
  return `the PR of ${lower} is merged into ${bases.join(', which is deleted after its PR was merged into ')}`
}

export interface MergePath {
  readonly lower: string
  readonly bases: readonly string[]
  readonly repository: RepositoryReference
}

/**
削除されたマージ先から base を決められないときの文（`error: ` の前置きを含まない）
*/
export function describeDeletedBase(stop: DeletedBaseStop, path: Readonly<MergePath>): string {
  const deleted = `${describeMergePath(path.lower, path.bases)}, which is deleted`
  switch (stop.kind) {
    case 'unread': {
      const { owner, repository } = path.repository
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
