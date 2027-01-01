// pr restack。スタックしたブランチを、base にしたブランチの新しい位置へスタックし直す。
// 途中で抜ける箇所は CommandExit を投げ、defineTool が終了コードにする。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- 入力は zod の出力の型で、readonly にできない */
import { z } from 'zod'

import { extractIssueNumberFromBranch } from '@pecot/workflow-core/domain/branch-name.js'
import { getDevelopBranch } from '@pecot/workflow-core/domain/config.js'
import { extractClosingIssueNumbers, FORCE_PUSH_COMMAND, pickLowerPullRequest } from '@pecot/workflow-core/domain/pull-request.js'
import { createIssueReference } from '@pecot/workflow-core/domain/reference-parser.js'
import type { IssueReference } from '@pecot/workflow-core/domain/reference-parser.js'
import type { RepositoryReference } from '@pecot/workflow-core/domain/repository-resolver.js'
import { describeDeletedBase, describeGone } from '@pecot/workflow-core/domain/restack.js'
import { PR_RESTACK_PATH } from '@pecot/workflow-core/domain/tool-hints/pr-restack.js'
import type { RestackDecision } from '@pecot/workflow-core/domain/restack.js'
import type { PullRequestReadout } from '@pecot/workflow-core/domain/issue-readout.js'
import { FLAG_PECOT_RESTACK, formatRestackProgress, interpretRestackProgress } from '@pecot/workflow-core/domain/state.js'
import type { BaseRecord, RestackProgress } from '@pecot/workflow-core/domain/state.js'
import {
  abortRebase,
  conflictedFiles,
  continueRebase,
  fetchRemote,
  forkPoint,
  gitStdout,
  hasSameTree,
  isAncestor,
  mergeBase,
  PUSH_TIMEOUT_MILLISECONDS,
  pushWithLease,
  rebaseInProgress,
  rebaseOnto,
  remoteBranchHead,
  resetHardTo,
  resolveCommit,
} from '@pecot/workflow-core/infra/git.js'
import type { CommitSummary, PushResult, RebaseInProgress, RemoteHead } from '@pecot/workflow-core/infra/git.js'
import { findConfigFor } from '@pecot/workflow-core/infra/config-store.js'
import { readBaseRecord, readFlag, readSessionTitleNumber, removeFlag, writeBaseRecord, writeFlag } from '../infra/state-store.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { CommandIo } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { commandHint, hinted, joinHinted, RUN_COLON, runAgain } from '@pecot/workflow-core/commands-shared/command-hint.js'
import type { HintedText } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { gitFailureText } from '@pecot/workflow-core/domain/git-output.js'
import { PROJECT_INPUT, requireConfigFor, stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { missingDevelopBranchHint } from './check-reads.js'
import { parseOfficial, PULL_REQUEST_READ_GET } from './official-reads.js'
import { LISTED_PULL_REQUESTS, pullRequestReadoutsOf } from './official-reads-pr.js'
import { primaryRemote, stopOnMalformedRecord, validatePullRequestContext } from './pr-preflight.js'
import { followDeletedRecord, followMergedLower, readRestackDecision } from './restack-reading.js'
import type { MergedLower } from './restack-reading.js'
import { filesLostInRebase, filesOnlyInMerges, readDroppedCommits, remoteOnlyCommits } from './restack-losses.js'
import type { DroppedCommits } from './restack-losses.js'
import { pullRequestStartOf } from './work-start.js'
import { USAGE_EXIT_CODE } from '@pecot/workflow-core/commands-shared/usage-error.js'

const CONFLICT_EXIT_CODE = 3
const UNCOMMITTED_EXIT_CODE = 2
const MILLISECONDS_PER_SECOND = 1000
// 文の中にロングオプションを書けない（lint）ので、git の引数から組む
const SKIP_COMMAND = ['git', 'rebase', '--skip'].join(' ')
const REBASE_ONTO_COMMAND = ['git', 'rebase', '--onto'].join(' ')
const CONTINUE_COMMAND = ['git', 'rebase', '--continue'].join(' ')
const ABORT_COMMAND = ['git', 'rebase', '--abort'].join(' ')

const PR_RESTACK_OUTPUT = z.strictObject({
  branch: z.string().describe('Branch that is restacked'),
  base: z.string().describe('Base branch after the restack. When the lower PR is merged, the branch it was merged into; when that branch is deleted from the remote, the branch the PR of the deleted branch was merged into. When .pecot-base records a branch with no stacked Issue, that branch while it is on the remote, else the branch its PR was merged into'),
  outcome: z.enum(['up-to-date', 'restacked', 'synced', 'conflict', 'aborted']).describe('What happened'),
  pushed: z.boolean().optional().describe('Whether the branch was pushed (only when restacked)'),
  conflicts: z.array(z.string()).optional().describe('Files with conflicts (only on conflict)'),
  relink: z.strictObject({
    pullRequest: z.int().describe('Open PR of the branch whose body closes Issues'),
    reason: z.string().describe('What to write with update_pull_request, and why'),
  }).optional().describe('PR to save again with update_pull_request so that GitHub links its closing Issues (only after a restack onto the develop branch, with reads.pull_request)'),
})

type PrRestackData = z.input<typeof PR_RESTACK_OUTPUT>
type RestackOutput = Readonly<Output<PrRestackData>>

const RestackInputSchema = z.strictObject({
  continue: z.boolean().default(false).describe('Continue a restack that stopped on conflicts, after resolving them'),
  abort: z.boolean().default(false).describe('Abort a restack that stopped on conflicts and go back to the position before it'),
  project: PROJECT_INPUT,
  reads: z.object({
    pull_requests: z.unknown().optional().describe('For a branch stacked on the branch of a prerequisite Issue: the result of list_pull_requests (head owner:<base branch in .pecot-base>, state all, without fields because the restack needs head.sha) for the branch it is stacked on. When the branch the lower PR was merged into, or the recorded branch with no stacked Issue, is deleted from the remote, add the PRs of the deleted branch to the same array'),
    pull_request: z.unknown().optional().describe('The result of pull_request_read with method get for the open PR of the current branch; it decides relink'),
  }).optional().describe('Results of the official GitHub MCP reads the restack needs'),
})

type RestackInput = z.output<typeof RestackInputSchema>

// 古い版の途中の記録は、記録の位置を持たないので .pecot-base から読む
function recordShaOf(progress: Readonly<RestackProgress>): string | undefined {
  const reading = progress.recordSha === undefined ? readBaseRecord() : undefined
  return progress.recordSha ?? (reading?.kind === 'stacked' ? reading.record.sha : undefined)
}

function describeMergeOnly(files: readonly string[], originalSha: string): string {
  return `changes only in merge commits, which the restack does not keep: ${files.join(', ')}\nthese files before the restack are in commit ${originalSha}`
}

function commitLines(commits: readonly CommitSummary[]): readonly string[] {
  return commits.map(({ sha, subject }) => `${sha.slice(0, 7)} ${subject}`)
}

// スタックし直しの途中か前の停止で案内する、マージ済みかを確認できない commit
function describeUnconfirmed(commits: DroppedCommits['unconfirmed'], { branch, ontoBranch }: Readonly<RestackProgress>): readonly string[] {
  return commits.length === 0 ? [] : [`the restack removes these commits from ${branch}, and they cannot be confirmed as merged into ${ontoBranch}:`, ...commitLines(commits)]
}

// 衝突したファイルと、続行・取りやめの案内を出して、終了コード 3 で止まる。途中の記録は残す
function stopOnConflict(out: RestackOutput, cwd: string, progress: Readonly<RestackProgress>, unconfirmed: DroppedCommits['unconfirmed'] = []): never {
  const conflicts = conflictedFiles(cwd)
  const { originalSha, ontoSha } = progress
  const mergeOnly = filesOnlyInMerges(cwd, { originalSha, ontoSha, startSha: recordShaOf(progress) }).filter(file => !conflicts.includes(file))
  out.result({ branch: progress.branch, base: progress.ontoBranch, outcome: 'conflict', conflicts: [...conflicts] })
  // 衝突したファイルが無いのに止まるのは、解いた結果が空のコミットになったとき
  const message = conflicts.length === 0
    ? hinted`the rebase stopped without conflicted files (a commit may have become empty)\nskip the commit with: ${SKIP_COMMAND}, then ${RUN_COLON}${commandHint(PR_RESTACK_PATH, { continue: true })}\nor go back to the position before the restack: ${commandHint(PR_RESTACK_PATH, { abort: true })}`
    : hinted`conflict in ${conflicts.join(', ')}\nresolve the conflicts and git add the files, then ${RUN_COLON}${commandHint(PR_RESTACK_PATH, { continue: true })}\nor go back to the position before the restack: ${commandHint(PR_RESTACK_PATH, { abort: true })}`
  return stopWith(out, joinHinted([
    message,
    ...mergeOnly.length === 0 ? [] : [describeMergeOnly(mergeOnly, originalSha), 'commit their changes again after the restack'],
    ...describeUnconfirmed(unconfirmed, progress),
  ]), 'git-conflict', CONFLICT_EXIT_CODE)
}

function isRemoteAhead(cwd: string, progress: Readonly<RestackProgress>, remoteBranch: string): boolean {
  const { branch, originalSha, ontoSha } = progress
  const recordSha = recordShaOf(progress)
  return remoteOnlyCommits(cwd, { branch, originalSha, remoteBranch, excluded: [ontoSha, ...recordSha === undefined ? [] : [recordSha]] }).length > 0
}

// remote のブランチが新しい base の上にあり、木が手元と同じか。木が同じでも、remote が新しい base の上に無ければ古い履歴のままなので合わせない
function isSyncedWithRemote(cwd: string, progress: Readonly<RestackProgress>): boolean {
  const remoteBranch = `${progress.remote}/${progress.branch}`
  return progress.leaseSha !== undefined && mergeBase(cwd, progress.ontoSha, remoteBranch) === progress.ontoSha && hasSameTree(cwd, 'HEAD', remoteBranch)
}

// 時間切れは打ち直しても同じところで止まるので、手で push してから打つ道を示す
function describePushFailure(push: Readonly<Extract<PushResult, { pushed: false }>>, remote: string, branch: string): HintedText {
  const unchanged = `${branch} is restacked locally and the base record is unchanged`
  switch (push.reason) {
    case 'timed-out': {
      return hinted`push timed out after ${String(PUSH_TIMEOUT_MILLISECONDS / MILLISECONDS_PER_SECOND)} seconds\n${unchanged}\npush the branch yourself: ${FORCE_PUSH_COMMAND} ${remote} ${branch}\nthen ${RUN_COLON}${commandHint(PR_RESTACK_PATH)}`
    }
    case 'rejected': {
      return hinted`push was rejected: ${push.stderr.trim()}\n${unchanged}\n${runAgain(commandHint(PR_RESTACK_PATH))}`
    }
  }
}

// rebase が終わった後。remote がスタックし直し済みで木が同じなら合わせ、違えば push し、base の記録を書き直す
async function finishRestack(out: RestackOutput, cwd: string, progress: Readonly<RestackProgress>, signal: Readonly<AbortSignal> | undefined, unconfirmed: DroppedCommits['unconfirmed'] = []): Promise<void> {
  const { remote, branch, ontoBranch, leaseSha } = progress
  const remoteBranch = `${remote}/${branch}`
  if (leaseSha !== undefined && isRemoteAhead(cwd, progress, remoteBranch)) {
    resetHardTo(cwd, progress.originalSha)
    removeFlag(FLAG_PECOT_RESTACK)
    stopWith(out, hinted`${remoteBranch} has commits that are not in ${branch}\n${branch} is back at the position before the restack\nrebase or merge them into ${branch} first, then ${runAgain(commandHint(PR_RESTACK_PATH))}`, 'git-unresolved')
  }
  // push が失敗しても、手元の commit は削除したままなので、push の前に出す
  if (unconfirmed.length > 0) out.warning(`these commits, removed from ${branch} by the restack, cannot be confirmed as merged into ${ontoBranch}:\n${commitLines(unconfirmed).join('\n')}\nif the work needs one of them, restore it with git cherry-pick`)
  const isSynced = isSyncedWithRemote(cwd, progress)
  if (isSynced) resetHardTo(cwd, remoteBranch)
  else if (leaseSha !== undefined) {
    let push: PushResult
    try {
      push = await pushWithLease(cwd, remote, branch, leaseSha, { signal })
    }
    catch (error: unknown) {
      // 取り消しでも、記録を書かずに途中の記録を消して止める
      removeFlag(FLAG_PECOT_RESTACK)
      throw error
    }
    if (!push.pushed) {
      removeFlag(FLAG_PECOT_RESTACK)
      stopWith(out, describePushFailure(push, remote, branch), 'git-unresolved')
    }
  }
  const record: BaseRecord = { branch: ontoBranch, sha: mergeBase(cwd, 'HEAD', `${remote}/${ontoBranch}`) ?? progress.ontoSha, stackedOn: progress.stackedOn }
  writeBaseRecord(record)
  removeFlag(FLAG_PECOT_RESTACK)
  out.result({ branch, base: ontoBranch, outcome: isSynced ? 'synced' : 'restacked', ...!isSynced && { pushed: leaseSha !== undefined } })
  out.done({ verb: 'update', target: isSynced ? `${branch} synced with ${remoteBranch}` : `${branch} restacked on ${ontoBranch}` })
}

interface RelinkTarget {
  readonly location: RepositoryReference
  readonly developBranch: string
  readonly host: string
}

// 開発ブランチへスタックし直した PR の本文を、保存し直すよう返す。GitHub は base の付け替えでは Closes を読み直さず、Issue とリンクしない
function reportRelink(out: RestackOutput, target: Readonly<RelinkTarget>, progress: Readonly<RestackProgress>, read: unknown): void {
  const { location, developBranch, host } = target
  if (progress.ontoBranch !== developBranch) return
  if (read === undefined) {
    out.warning(`${progress.branch} is now on ${developBranch}: pass the open PR of the branch as reads.pull_request (pull_request_read, method get) to learn whether its body must be saved again to link its closing Issues`)
    return
  }
  const pullRequest = parseOfficial(out, 'pull_request_read', PULL_REQUEST_READ_GET, read, 'reads.pull_request')
  if (pullRequest.state !== 'open' || pullRequest.merged || pullRequest.head.ref !== progress.branch || (extractClosingIssueNumbers(pullRequest.body ?? '', location, host).length === 0)) return
  const name = `PR #${String(pullRequest.number)}`
  const rebase = pullRequest.base.ref === developBranch ? '' : ` with base ${developBranch}`
  const reason = `GitHub links the closing Issues of ${name} only when its body is saved while the PR goes to ${developBranch}: call update_pull_request for ${name}${rebase}, passing its body unchanged`
  out.result({ relink: { pullRequest: pullRequest.number, reason } })
}

// continue で終えた後の、保存し直しの判断の材料。rebase の間はブランチを読めないので、終えてから求める。求まらなければ判断しない
function relinkTargetOf(cwd: string, project: string | undefined): RelinkTarget | undefined {
  const location = primaryRemote(cwd)?.location
  if (location === undefined) return undefined
  const lookup = findConfigFor(location, project)
  if (lookup.kind !== 'found') return undefined
  const { config } = lookup.found
  const developBranch = getDevelopBranch(config, location.owner, location.repository)
  return developBranch === undefined || developBranch === '' ? undefined : { location, developBranch, host: config.host }
}

// 途中の rebase が、記録の pr_restack の rebase か。利用者が開始した rebase は、ブランチか移動先が記録と異なる
function isOwnRebase(rebasing: Readonly<RebaseInProgress>, progress: Readonly<RestackProgress>): boolean {
  return rebasing.branch === progress.branch && rebasing.onto === progress.ontoSha
}

function stopOnForeignRebase(out: RestackOutput): never {
  return stopWith(out, hinted`a rebase that pr_restack did not start is in progress\nfinish it with: ${CONTINUE_COMMAND}\nor go back to the position before it: ${ABORT_COMMAND}\nthen ${RUN_COLON}${commandHint(PR_RESTACK_PATH)}`, 'invalid-input', USAGE_EXIT_CODE)
}

// continue と abort。途中の記録の rebase だけを続行・中止する。利用者が開始した rebase は変更せずに停止する
async function resumeRestack(out: RestackOutput, cwd: string, mode: 'continue' | 'abort', signal: Readonly<AbortSignal> | undefined): Promise<RestackProgress | undefined> {
  const reading = interpretRestackProgress(readFlag(FLAG_PECOT_RESTACK))
  if (reading.kind === 'malformed') stopWith(out, `.pecot-restack is malformed: ${reading.content}`, 'content-invalid')
  const rebasing = rebaseInProgress(cwd)
  const isRebasing = rebasing !== undefined
  if (isRebasing && (reading.kind !== 'progress' || !isOwnRebase(rebasing, reading.progress))) {
    removeFlag(FLAG_PECOT_RESTACK)
    return stopOnForeignRebase(out)
  }
  // 利用者が自分で rebase を終えていれば、続行は残りの手順（push と記録の書き直し）だけを行う
  const isRebased = reading.kind === 'progress' && !isRebasing && mode === 'continue'
    && currentBranch(cwd) === reading.progress.branch && mergeBase(cwd, 'HEAD', reading.progress.ontoSha) === reading.progress.ontoSha
  if (reading.kind === 'none' || (!isRebasing && !isRebased)) {
    removeFlag(FLAG_PECOT_RESTACK)
    return stopWith(out, hinted`no restack in progress\nto restack the branch, ${RUN_COLON}${commandHint(PR_RESTACK_PATH)}`, 'invalid-input', USAGE_EXIT_CODE)
  }
  const { progress } = reading
  if (mode === 'abort') {
    abortRebase(cwd)
    removeFlag(FLAG_PECOT_RESTACK)
    out.result({ branch: progress.branch, base: progress.ontoBranch, outcome: 'aborted' })
    out.done({ verb: 'unchanged', target: `${progress.branch} restack aborted` })
    return undefined
  }
  if (isRebasing && continueRebase(cwd) === 'conflict') stopOnConflict(out, cwd, progress)
  await finishRestack(out, cwd, progress, signal)
  return progress
}

function currentBranch(cwd: string): string | undefined {
  return gitStdout(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd })?.trim()
}

function hasUncommittedChanges(cwd: string): boolean {
  return (gitStdout(['status', '--porcelain', '--untracked-files=no'], { cwd }) ?? '').trim() !== ''
}

interface StackedTarget {
  readonly remote: string
  readonly location: RepositoryReference
  /**
  開発ブランチ以外の base の記録
  */
  readonly record: BaseRecord
  /**
  スタック先の Issue の無い記録のブランチが、remote から削除されているか
  */
  readonly isRecordDeleted: boolean
  readonly developBranch: string
}

function stopOnUnreachable(out: RestackOutput, remote: string, branch: string): never {
  return stopWith(out, `cannot reach ${remote} to read the base branch ${branch}`, 'git-unresolved')
}

// スタック先の Issue の無い記録のブランチが、remote から削除されているか。追跡参照は、fetch の後も削除されずに残るので使わない
async function isRecordDeleted(out: RestackOutput, cwd: string, remote: string, record: BaseRecord): Promise<boolean> {
  if (record.stackedOn !== undefined) return false
  const head = await remoteBranchHead(cwd, remote, record.branch, out.signal)
  return head.isReachable ? head.sha === undefined : stopOnUnreachable(out, remote, record.branch)
}

interface LowerRead {
  readonly lowerPullRequest: PullRequestReadout | undefined
  /**
  読み取りの結果のすべての PR
  */
  readonly pullRequests: readonly PullRequestReadout[]
}

const PULL_REQUESTS_UNUSED: LowerRead = { lowerPullRequest: undefined, pullRequests: [] }

// 記録のブランチの PR。マージ済みなら、remote にあるマージ先まで base をたどる
async function lowerPullRequestOf(out: RestackOutput, cwd: string, target: Readonly<StackedTarget>, reads: RestackInput['reads']): Promise<LowerRead> {
  const { remote, location, developBranch, record: { branch, stackedOn } } = target
  const isWithoutIssue = stackedOn === undefined
  if (!isWithoutIssue && reads?.pull_requests === undefined) {
    return stopWith(out, `${currentBranch(cwd) ?? 'the branch'} is stacked on ${branch}: read its PRs with list_pull_requests (owner ${location.owner}, repo ${location.repository}, head ${location.owner}:${branch}, state all) and pass its result as reads.pull_requests`, 'invalid-input', USAGE_EXIT_CODE)
  }
  const listed = parseOfficial(out, 'list_pull_requests', LISTED_PULL_REQUESTS, reads?.pull_requests ?? [], 'reads.pull_requests')
  const pullRequests = pullRequestReadoutsOf(listed)
  const follow = { cwd, remote, developBranch, pullRequests, signal: out.signal }
  const merged: MergedLower = isWithoutIssue
    ? await followDeletedRecord({ ...follow, branch })
    : await followMergedLower({ ...follow, lowerPullRequest: pickLowerPullRequest(pullRequests.filter(pullRequest => pullRequest.headRefName === branch)) })
  const { lowerPullRequest, bases, stop } = merged
  if (stop !== undefined) {
    const message = describeDeletedBase(stop, { lower: branch, isWithoutIssue, bases }, location)
    return stop.kind === 'unread' ? stopWith(out, message, 'invalid-input', USAGE_EXIT_CODE) : stopWith(out, message, 'pr-state')
  }
  return { lowerPullRequest, pullRequests }
}

// スタック先の Issue の無い記録のブランチの先頭。isRecordDeleted が remote を確認済みなので、fetch の結果から読む。スタックの記録では undefined
function recordHeadOf(cwd: string, target: Readonly<StackedTarget>): RemoteHead | undefined {
  const { remote, record } = target
  if (record.stackedOn !== undefined) return undefined
  if (target.isRecordDeleted) return { isReachable: true, sha: undefined }
  const sha = resolveCommit(cwd, `${remote}/${record.branch}`)
  return sha === undefined ? undefined : { isReachable: true, sha }
}

interface Decided {
  readonly decision: RestackDecision
  readonly pullRequests: readonly PullRequestReadout[]
}

// 読み取りの結果の PR と、remote の先頭から、スタックし直す先を決める。
// スタック先の Issue の無い記録のブランチが remote にあれば、PR を使わない
async function decideFor(out: RestackOutput, cwd: string, target: Readonly<StackedTarget>, reads: RestackInput['reads']): Promise<Decided> {
  const { remote, record } = target
  const isPullRequestUsed = record.stackedOn !== undefined || target.isRecordDeleted
  const { lowerPullRequest, pullRequests } = isPullRequestUsed ? await lowerPullRequestOf(out, cwd, target, reads) : PULL_REQUESTS_UNUSED
  const lowerHead = recordHeadOf(cwd, target)
  const read = await readRestackDecision({ cwd, remote, record, lowerPullRequest, lowerHead, signal: out.signal })
  return read.kind === 'decided' ? { decision: read.decision, pullRequests } : stopOnUnreachable(out, remote, record.branch)
}

// スタックし直した後のスタック先の Issue。開発ブランチなら無く、親のブランチなら記録のまま、親の PR のマージ先のブランチならその名前の末尾の番号（番号が無ければ無い）
function stackedOnOf(target: Readonly<StackedTarget>, base: string): IssueReference | undefined {
  const { record } = target
  if (base === target.developBranch) return undefined
  if (base === record.branch) return record.stackedOn
  const number = extractIssueNumberFromBranch(base)
  return number !== undefined && number > 0 ? createIssueReference(target.location, number) : undefined
}

// スタックし直す先の ref と SHA
function progressOf(out: RestackOutput, cwd: string, branch: string, target: Readonly<StackedTarget>, decision: Extract<RestackDecision, { kind: 'moved' | 'merged' | 'rebased' }>): RestackProgress {
  const { remote, record } = target
  const ontoSha = resolveCommit(cwd, `${remote}/${decision.base}`)
  const originalSha = resolveCommit(cwd, 'HEAD')
  return ontoSha === undefined || originalSha === undefined ? stopWith(out, `branch ${remote}/${decision.base} does not exist\ncheck the remote branches with: git branch -r`, 'git-unresolved') : { remote, branch, originalSha, ontoBranch: decision.base, ontoSha, leaseSha: resolveCommit(cwd, `${remote}/${branch}`), stackedOn: stackedOnOf(target, decision.base), recordSha: record.sha }
}

// rebase の起点。記録の位置が HEAD に無いとき（push が拒まれた後に base が進んだときなど）は、別の点から求める。
// 親ブランチの追跡参照からの fork-point を先に使い、求まらなければ新しい base との merge-base にする。古い親ブランチのコミットを当て直さない
function rebaseStartOf(out: RestackOutput, cwd: string, target: Readonly<StackedTarget>, ontoSha: string): string {
  const { sha, branch } = target.record
  if (isAncestor(cwd, sha, 'HEAD')) return sha
  const start = forkPoint(cwd, `${target.remote}/${branch}`, 'HEAD') ?? mergeBase(cwd, 'HEAD', ontoSha)
  return start ?? stopWith(out, `cannot find where HEAD forked from ${branch}`, 'git-unresolved')
}

interface RebasePlan {
  readonly target: Readonly<StackedTarget>
  readonly progress: Readonly<RestackProgress>
  readonly startSha: string
}

// スタックし直しで未マージの commit が失われるなら、ブランチを変更せずに停止する。マージ済みかを特定できない commit は返す
async function unconfirmedCommitsOf(out: RestackOutput, cwd: string, { target, progress, startSha }: Readonly<RebasePlan>, pullRequests: readonly PullRequestReadout[]): Promise<DroppedCommits['unconfirmed']> {
  const { remote, location, record } = target
  const { branch, ontoBranch, ontoSha } = progress
  const read = await readDroppedCommits({ cwd, remote, recordBranch: record.branch, base: ontoBranch, ontoSha, startSha, pullRequests, signal: out.signal })
  switch (read.kind) {
    case 'head-missing': {
      const names = read.pullRequests.map(number => `#${String(number)}`).join(', ')
      return stopWith(out, `reads.pull_requests has no head.sha for the merged PRs ${names}: read them again with list_pull_requests (owner ${location.owner}, repo ${location.repository}, head ${location.owner}:<branch of the PR>, state all) without fields, and pass the results as reads.pull_requests`, 'invalid-input', USAGE_EXIT_CODE)
    }
    case 'fetch-failed': {
      return stopWith(out, gitFailureText(`cannot fetch the heads of the merged PRs from ${remote}: `, read.stderr.trim()), 'git-unresolved')
    }
    case 'read': {
      const { unmerged, unconfirmed, keepFrom } = read.dropped
      if (unmerged.length === 0) return unconfirmed
      return stopWith(out, joinHinted([
        `restacking ${branch} onto ${ontoBranch} would remove commits that are not merged into ${ontoBranch}:`,
        ...commitLines(unmerged),
        ...unconfirmed.length === 0 ? [] : ['and commits that cannot be confirmed as merged:', ...commitLines(unconfirmed)],
        `ask the user whether to keep these commits in ${branch}`,
        ...keepFrom === undefined ? [] : [`to keep them: ${REBASE_ONTO_COMMAND} ${ontoSha} ${keepFrom}`],
        `to remove them: ${REBASE_ONTO_COMMAND} ${ontoSha} ${startSha}`,
        hinted`then ${RUN_COLON}${commandHint(PR_RESTACK_PATH)}`,
      ]), 'pr-state')
    }
  }
}

// マージコミットだけにある変更が rebase で失われたら、push の前に、スタックし直す前の位置へ戻して停止する
function stopOnLostMergeChanges(out: RestackOutput, cwd: string, { progress, startSha }: Readonly<RebasePlan>, unconfirmed: DroppedCommits['unconfirmed']): void {
  const { branch, originalSha, ontoSha } = progress
  let files: readonly string[]
  try {
    files = filesLostInRebase(cwd, { ontoSha, startSha, originalSha })
  }
  catch (error: unknown) {
    // 確認できないまま残すと、次の呼び出しが、失われた変更を確認せずに push する
    resetHardTo(cwd, originalSha)
    throw error
  }
  if (files.length === 0) return
  resetHardTo(cwd, originalSha)
  stopWith(out, joinHinted([
    describeMergeOnly(files, originalSha),
    `${branch} is back at the position before the restack`,
    `restack it by hand: ${REBASE_ONTO_COMMAND} ${ontoSha} ${startSha}`,
    'then commit the changes of these files again',
    ...describeUnconfirmed(unconfirmed, progress),
    hinted`then ${RUN_COLON}${commandHint(PR_RESTACK_PATH)}`,
  ]), 'git-unresolved')
}

async function runRestack(input: Readonly<RestackInput>, io: Readonly<CommandIo>): Promise<void> {
  const out = createOutput<PrRestackData>(false, io)
  if (input.continue && input.abort) stopWith(out, 'give only one of continue and abort', 'invalid-input', USAGE_EXIT_CODE)
  const cwd = '.'
  if (input.continue || input.abort) {
    const finished = await resumeRestack(out, cwd, input.abort ? 'abort' : 'continue', io.signal)
    const relinkTarget = finished === undefined ? undefined : relinkTargetOf(cwd, input.project)
    if (finished !== undefined && relinkTarget !== undefined) reportRelink(out, relinkTarget, finished, input.reads?.pull_request)
    return
  }

  const { currentBranch: branch, remoteName: remote, location } = validatePullRequestContext(cwd, out)
  const rebasing = rebaseInProgress(cwd)
  if (rebasing !== undefined) {
    const stopped = interpretRestackProgress(readFlag(FLAG_PECOT_RESTACK))
    if (stopped.kind !== 'progress' || !isOwnRebase(rebasing, stopped.progress)) stopOnForeignRebase(out)
    stopWith(out, hinted`a rebase is in progress\ncontinue the restack: ${commandHint(PR_RESTACK_PATH, { continue: true })}\nor abort it: ${commandHint(PR_RESTACK_PATH, { abort: true })}`, 'invalid-input', USAGE_EXIT_CODE)
  }
  const config = requireConfigFor(out, location, input.project, PR_RESTACK_PATH).config
  const reading = readBaseRecord()
  const developBranch = getDevelopBranch(config, location.owner, location.repository)
  const start = pullRequestStartOf(branch, developBranch, location, { reading, issueNumber: readSessionTitleNumber() })
  if (start.kind === 'unknown') return stopWith(out, start.guidance, 'not-ready')
  if (start.kind === 'malformed') stopOnMalformedRecord(reading, out)
  if (developBranch === undefined || developBranch === '') return stopWith(out, missingDevelopBranchHint(config, { owner: location.owner, repository: location.repository }), 'repo-setting-missing')

  const record = start.kind === 'recorded' ? start.record : undefined
  if (record === undefined) {
    out.result({ branch, base: developBranch, outcome: 'up-to-date' })
    out.done({ verb: 'unchanged', target: `${branch} is up to date` })
    return
  }
  const isDeleted = await isRecordDeleted(out, cwd, remote, record)
  if (hasUncommittedChanges(cwd)) stopWith(out, 'working tree has uncommitted changes', 'preflight-failed', UNCOMMITTED_EXIT_CODE)
  const fetchResult = await fetchRemote(cwd, remote, out.signal)
  if (!fetchResult.succeeded) {
    out.log(fetchResult.stderr)
    stopWith(out, gitFailureText(`cannot fetch ${remote}: `, fetchResult.stderr.trim()), 'git-unresolved')
  }

  const target: StackedTarget = { remote, location, record, isRecordDeleted: isDeleted, developBranch }
  const relinkTarget: RelinkTarget = { location, developBranch, host: config.host }
  const { decision, pullRequests } = await decideFor(out, cwd, target, input.reads)
  if (decision.kind === 'gone') return stopWith(out, describeGone(decision), 'pr-state')
  if (decision.kind === 'rebased') {
    // スタックし直し済みなので rebase をせず、push と記録の書き直しだけを行う
    const progress = progressOf(out, cwd, branch, target, decision)
    await finishRestack(out, cwd, progress, io.signal)
    reportRelink(out, relinkTarget, progress, input.reads?.pull_request)
    return
  }
  if (decision.kind !== 'moved' && decision.kind !== 'merged') {
    out.result({ branch, base: decision.base, outcome: 'up-to-date' })
    out.done({ verb: 'unchanged', target: `${branch} is up to date` })
    return
  }

  const progress = progressOf(out, cwd, branch, target, decision)
  const plan: RebasePlan = { target, progress, startSha: rebaseStartOf(out, cwd, target, progress.ontoSha) }
  const unconfirmed = decision.kind === 'merged' ? await unconfirmedCommitsOf(out, cwd, plan, pullRequests) : []
  const outcome = rebaseOnto(cwd, progress.ontoSha, plan.startSha)
  if (outcome === 'conflict') {
    writeFlag(FLAG_PECOT_RESTACK, formatRestackProgress(progress))
    stopOnConflict(out, cwd, progress, unconfirmed)
  }
  stopOnLostMergeChanges(out, cwd, plan, unconfirmed)
  await finishRestack(out, cwd, progress, io.signal, unconfirmed)
  reportRelink(out, relinkTarget, progress, input.reads?.pull_request)
}

export const order = 110

export const tool = defineTool({
  name: 'pr_restack',
  title: 'Restack branch',
  writes: { destructive: true, idempotent: true },
  description: 'Restack the current branch onto the new position of its base branch. Reads nothing on GitHub; pass the results of the official reads in reads',
  input: RestackInputSchema,
  output: PR_RESTACK_OUTPUT,
  run: async (input, io) => {
    await runRestack(input, io)
    return 0
  },
})
