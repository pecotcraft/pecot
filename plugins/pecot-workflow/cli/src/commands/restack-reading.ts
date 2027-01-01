// スタックしたブランチをスタックし直す先の判断を、読み取りの結果の親 PR と remote の先頭から求める。pr_restack・pr_check が共有する。
import type { PullRequestReadout } from '@pecot/workflow-core/domain/issue-readout.js'
import { decideRestack, followDeletedBase, pickLatestPullRequest } from '@pecot/workflow-core/domain/restack.js'
import type { DeletedBaseStop, RestackDecision } from '@pecot/workflow-core/domain/restack.js'
import type { BaseRecord } from '@pecot/workflow-core/domain/state.js'
import { isAncestor, remoteBranchHead, resolveCommit } from '@pecot/workflow-core/infra/git.js'
import type { RemoteHead } from '@pecot/workflow-core/infra/git.js'

export interface RestackTarget {
  readonly cwd: string
  /**
  remote が無ければ undefined。そのときは remote に届かないのと同じに扱う
  */
  readonly remote: string | undefined
  /**
  開発ブランチ以外の base の記録（baseRecordOf で求めたもの）
  */
  readonly record: BaseRecord
  /**
  記録のブランチを head に持つ PR。無いか、スタック先の Issue の無い記録のブランチが remote にあれば undefined
  */
  readonly lowerPullRequest: PullRequestReadout | undefined
  /**
  記録のブランチの、読み取り済みの先頭。undefined なら remote に尋ねる
  */
  readonly lowerHead?: RemoteHead | undefined
  /**
  MCP の要求の取り消し。ls-remote に渡す
  */
  readonly signal: Readonly<AbortSignal> | undefined
}

export type RestackReading
  = | { readonly kind: 'decided', readonly decision: RestackDecision }
    | { readonly kind: 'remote-unreachable' }

interface FollowTarget {
  readonly cwd: string
  readonly remote: string | undefined
  readonly developBranch: string
  /**
  読み取りの結果のすべての PR。削除されたブランチの PR を選ぶ
  */
  readonly pullRequests: readonly PullRequestReadout[]
  readonly signal: Readonly<AbortSignal> | undefined
}

export interface MergedLowerTarget extends FollowTarget {
  /**
  親ブランチを head に持つ PR（pickLowerPullRequest で選んだもの）。無ければ undefined
  */
  readonly lowerPullRequest: PullRequestReadout | undefined
}

export interface DeletedRecordTarget extends FollowTarget {
  /**
  スタック先の Issue の無い記録のブランチ。remote から削除されている
  */
  readonly branch: string
}

export interface MergedLower {
  /**
  記録のブランチの PR。マージ先が削除されていれば、base をたどった先に替えたもの
  */
  readonly lowerPullRequest: PullRequestReadout | undefined
  /**
  たどったマージ先。記録のブランチの PR がマージ済みでなければ空
  */
  readonly bases: readonly string[]
  /**
  base を決められない理由。決まれば undefined
  */
  readonly stop: DeletedBaseStop | undefined
}

/**
ブランチが remote から削除されているか。remote に届かなければ false
*/
export async function isDeletedFromRemote(cwd: string, remote: string, branch: string, signal: Readonly<AbortSignal> | undefined): Promise<boolean> {
  const head = await remoteBranchHead(cwd, remote, branch, signal)
  return head.isReachable && head.sha === undefined
}

/**
マージ済みの親の PR のマージ先が remote から削除されていれば、remote にあるブランチまで PR のマージ先をたどる。remote に届かなければ、そこで止める
*/
export async function followMergedLower(target: Readonly<MergedLowerTarget>): Promise<MergedLower> {
  const { cwd, remote, developBranch, lowerPullRequest, pullRequests, signal } = target
  if (lowerPullRequest?.state !== 'MERGED') return { lowerPullRequest, bases: [], stop: undefined }
  const follow = async (bases: readonly string[], base: string): Promise<MergedLower> => {
    const reached = [...bases, base]
    const found: MergedLower = { lowerPullRequest: { ...lowerPullRequest, baseRefName: base }, bases: reached, stop: undefined }
    if (remote === undefined || base === developBranch || !await isDeletedFromRemote(cwd, remote, base, signal)) return found
    const step = followDeletedBase(base, pullRequests, [lowerPullRequest.headRefName, ...bases])
    return step.kind === 'merged' ? follow(reached, step.base) : { lowerPullRequest, bases: reached, stop: step }
  }
  return follow([], lowerPullRequest.baseRefName)
}

/**
スタック先の Issue の無い記録のブランチが remote から削除されているときに、その PR のマージ先を、remote にあるブランチまでたどる
*/
export async function followDeletedRecord(target: Readonly<DeletedRecordTarget>): Promise<MergedLower> {
  const { branch, pullRequests } = target
  const lowerPullRequest = pickLatestPullRequest(branch, pullRequests)
  const step = followDeletedBase(branch, pullRequests, [])
  return step.kind === 'merged' ? followMergedLower({ ...target, lowerPullRequest }) : { lowerPullRequest, bases: [], stop: step }
}

/**
remote の先頭を尋ねて、スタックし直す先を決める。remote に届かなければ、その種類を返す
*/
export async function readRestackDecision(target: Readonly<RestackTarget>): Promise<RestackReading> {
  const { record, remote, lowerPullRequest } = target
  if (remote === undefined) return { kind: 'remote-unreachable' }
  const lowerHead = target.lowerHead ?? await remoteBranchHead(target.cwd, remote, record.branch, target.signal)
  if (!lowerHead.isReachable) return { kind: 'remote-unreachable' }
  const decision = decideRestack({ record, lowerPullRequest, lowerHead: lowerHead.sha })
  return { kind: 'decided', decision: withRebased(target.cwd, remote, record, decision, lowerHead.sha) }
}

// 新しい base の上に載り終えていれば rebased に替える。記録の位置が HEAD にあれば、それが新しい base の祖先であることも求める。
// merge で base を取り込んだブランチと、親ブランチが古い位置へ戻されたブランチを、スタックし直し済みと見ないため
function withRebased(cwd: string, remote: string, record: Readonly<BaseRecord>, decision: RestackDecision, lowerHead: string | undefined): RestackDecision {
  if (decision.kind !== 'moved' && decision.kind !== 'merged') return decision
  // moved は ls-remote の先頭を使う。fetch しない呼び出し元では、追跡参照が古い位置を指しうるため
  const newBase = decision.kind === 'moved' ? lowerHead : resolveCommit(cwd, `${remote}/${decision.base}`)
  if (newBase === undefined || !isAncestor(cwd, newBase, 'HEAD')) return decision
  const { sha } = record
  const isRecordLeftBehind = isAncestor(cwd, sha, 'HEAD') && !isAncestor(cwd, sha, newBase)
  return isRecordLeftBehind ? decision : { kind: 'rebased', base: decision.base }
}
