// pr_check・pr_restack が使う、手元の git の読み取り。GitHub を読まない
import { getDevelopBranch } from '@pecot/workflow-core/domain/config.js'
import type { ProjectConfig } from '@pecot/workflow-core/domain/config.js'
import { InvalidValueError } from '@pecot/workflow-core/domain/errors.js'
import { parseRemoteUrl } from '@pecot/workflow-core/domain/git-url.js'
import type { RemoteLocation } from '@pecot/workflow-core/domain/git-url.js'
import type { PullRequestReadout } from '@pecot/workflow-core/domain/issue-readout.js'
import { collectPreflightWarnings, describeBaseStop, describePushStatus, DIVERGED_FIX_HINT, forkPushFixHint, pushFixHintOf } from '@pecot/workflow-core/domain/pull-request.js'
import type { HeadReference, PreflightWarning, PushStatus } from '@pecot/workflow-core/domain/pull-request.js'
import { parsePythonInteger, pythonStrip } from '@pecot/workflow-core/domain/python-format.js'
import type { RepositoryReference } from '@pecot/workflow-core/domain/repository-resolver.js'
import { PR_RESTACK_PATH } from '@pecot/workflow-core/domain/tool-hints/pr-restack.js'
import { baseRecordOf } from '@pecot/workflow-core/domain/state.js'
import type { BaseReading } from '@pecot/workflow-core/domain/state.js'
import { gitCurrentBranch, gitRemoteUrl, gitStdout, gitToplevel, isAncestor, primaryRemoteName, resolveCommit, runGit } from '@pecot/workflow-core/infra/git.js'
import { isFileNotFound } from '@pecot/workflow-core/infra/os-error.js'
import { commandHint, hinted, joinHinted } from '@pecot/workflow-core/commands-shared/command-hint.js'
import type { HintedText } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { readRemoteLocations } from '../infra/remote-config.js'
import { readBaseRecordAt, readSessionTitleNumberAt } from '../infra/state-store.js'
import { readRestackDecision } from './restack-reading.js'
import { pullRequestStartOf } from './work-start.js'

// 主の remote

export interface PrimaryRemote {
  readonly name: string
  readonly url: string
  /**
  URL が読めなければ undefined
  */
  readonly location: RemoteLocation | undefined
}

export function primaryRemote(directory: string): PrimaryRemote | undefined {
  const name = primaryRemoteName(directory)
  if (name === undefined) return undefined
  const url = gitRemoteUrl(directory, name)
  if (url === undefined) return undefined
  try {
    return { name, url, location: parseRemoteUrl(url) }
  }
  catch (error: unknown) {
    if (error instanceof InvalidValueError) return { name, url, location: undefined }
    throw error
  }
}

interface PullRequestContext {
  readonly toplevel: string
  readonly currentBranch: string
  readonly location: RemoteLocation
  readonly remoteName: string
}

/**
git のリポジトリ・主の remote・今のブランチを読む。どれかが無ければ git-unresolved で止める
*/
export function validatePullRequestContext(directory: string, out: Readonly<Output>): PullRequestContext {
  const toplevel = gitToplevel({ cwd: directory })
  if (toplevel === undefined) return stopWith(out, 'not a git repository', 'git-unresolved')
  const found = primaryRemote(directory)
  if (found === undefined) return stopWith(out, 'git remote not found', 'git-unresolved')
  const currentBranch = gitCurrentBranch(directory)
  if (currentBranch === undefined) return stopWith(out, 'cannot determine the current branch', 'git-unresolved')
  if (found.location === undefined) return stopWith(out, 'cannot read repository info from the remote URL\ncheck it with: git remote -v', 'git-unresolved')
  return { toplevel, currentBranch, location: found.location, remoteName: found.name }
}

export function stopOnMalformedRecord(reading: BaseReading, out: Readonly<Output>): void {
  if (reading.kind === 'malformed') stopWith(out, joinHinted(describeBaseStop({ kind: 'stop', reason: 'malformed', content: reading.content })), 'content-invalid')
}

// base の記録

/**
directory の worktree に、session_start の書いた作業の記録があるか
*/
export function hasWorkRecord(directory: string): boolean {
  const toplevel = gitToplevel({ cwd: directory })
  const reading = toplevel === undefined ? undefined : readBaseRecordAt(toplevel)
  return reading !== undefined && (reading.kind !== 'development' || reading.record !== undefined)
}

/**
head の作業を開始したブランチの記録。今の作業の記録を確認できなければ、記録の案内
*/
export type HeadBase = { readonly kind: 'read', readonly reading: BaseReading } | { readonly kind: 'unknown', readonly guidance: HintedText }

const DEVELOP_START: HeadBase = { kind: 'read', reading: { kind: 'development', record: undefined } }

/**
head が今のブランチなら、その worktree の base の記録を読む。今のブランチでなければ undefined。
形が誤っているか、記録の位置が head の履歴に無ければ止める（手でスタックし直した後の古い記録）
*/
export function readHeadBase(directory: string, head: string, developBranch: string, location: RepositoryReference, out: Readonly<Output>): HeadBase | undefined {
  const toplevel = gitToplevel({ cwd: directory })
  if (toplevel === undefined || head !== gitCurrentBranch(directory)) return undefined
  const reading = readBaseRecordAt(toplevel)
  const start = pullRequestStartOf(head, developBranch, location, { reading, issueNumber: readSessionTitleNumberAt(toplevel) })
  if (start.kind === 'unknown') return start
  if (head === developBranch) return DEVELOP_START
  stopOnMalformedRecord(reading, out)
  const found: HeadBase = { kind: 'read', reading }
  if (reading.kind !== 'stacked') return found
  const { branch, sha } = reading.record
  // 手元が知らないコミットは、履歴に無いと決められないので止めない
  if (resolveCommit(directory, sha) === undefined || isAncestor(directory, sha, head)) return found
  return stopWith(out, joinHinted([
    `.pecot-base records ${branch} at ${sha.slice(0, 7)}, which is not in the history of ${head}`,
    hinted`if ${head} was restacked by hand, rewrite the record with: ${commandHint(PR_RESTACK_PATH)}`,
    'otherwise, check the PR in the work directory where session_start wrote .pecot/state/.pecot-base for the branch',
  ]), 'git-unresolved')
}

// preflight

function getGitStatus(cwd: string): string {
  return gitStdout(['status'], { cwd }) ?? '(git status failed)'
}

function getPushStatus(branch: string, cwd: string, remote: string): PushStatus {
  const failed: PushStatus = { isPushed: false, message: '(git rev-list failed)', isDiverged: false }
  try {
    if (runGit(['rev-parse', '--verify', `${remote}/${branch}`], { cwd }).exitCode !== 0) {
      return { isPushed: false, message: `${remote}/${branch} does not exist (not pushed)`, isDiverged: false }
    }
  }
  catch (error: unknown) {
    if (isFileNotFound(error)) return { isPushed: false, message: '(git rev-parse failed)', isDiverged: false }
    throw error
  }
  const ahead = gitStdout(['rev-list', '--count', `${remote}/${branch}..${branch}`], { cwd })
  const behind = ahead === undefined ? undefined : gitStdout(['rev-list', '--count', `${branch}..${remote}/${branch}`], { cwd })
  const aheadCount = ahead === undefined ? undefined : parsePythonInteger(pythonStrip(ahead))
  const behindCount = behind === undefined ? undefined : parsePythonInteger(pythonStrip(behind))
  return aheadCount === undefined || behindCount === undefined ? failed : describePushStatus(remote, branch, aheadCount, behindCount)
}

function isSameName(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase()
}

// owner のある head は、host と owner の合う remote。owner が作り先と同じなら、作り先そのものを指す remote だけ（同じ org の fork は head_repo が要るので扱わない）
function pushRemoteFor(head: Readonly<HeadReference>, target: RepositoryReference, host: string, directory: string, primary: string): string | undefined {
  const { owner } = head
  if (owner === undefined) return primary
  const isTargetOwner = isSameName(owner, target.owner)
  return readRemoteLocations(directory).find(({ location }) =>
    isSameName(location.host, host) && isSameName(location.owner, owner) && (!isTargetOwner || isSameName(location.repository, target.repository)),
  )?.remote
}

function hasLocalBranch(directory: string, branch: string): boolean {
  return gitStdout(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: directory }) !== undefined
}

export interface PreflightQuery {
  readonly config: ProjectConfig
  readonly location: RepositoryReference
  readonly directory: string
  readonly head: HeadReference
  /**
  head の base の記録。今のブランチでないか、今の作業の記録を確認できなければ undefined
  */
  readonly reading: BaseReading | undefined
  /**
  読み取りの結果の、記録のブランチの PR。マージ先が削除されていれば、base をたどった先に替えたもの。
  開発ブランチの上の作業か、スタック先の Issue の無い記録のブランチが remote にあれば undefined
  */
  readonly lowerPullRequest: PullRequestReadout | undefined
}

// diverged のときの Push Status の直し方。開発ブランチ以外の base の上なら、スタックし直しが要るかを、記録のブランチの PR と remote の先頭で決める。
// スタック先の Issue の無い記録のブランチが削除され、その PR を読み取っていなければ、読み取りを案内する pr_restack にする
async function pushFixHintFor(push: PushStatus, query: Readonly<PreflightQuery>, remote: string, signal: Readonly<AbortSignal> | undefined): Promise<HintedText | undefined> {
  if (!push.isDiverged) return undefined
  const { reading, config, location, directory, lowerPullRequest } = query
  const record = reading === undefined ? undefined : baseRecordOf(reading, getDevelopBranch(config, location.owner, location.repository))
  if (record === undefined) return DIVERGED_FIX_HINT
  const read = await readRestackDecision({ cwd: directory, remote, record, lowerPullRequest, signal })
  if (read.kind !== 'decided') return pushFixHintOf(undefined)
  const { decision } = read
  const isUnread = decision.kind === 'gone' && record.stackedOn === undefined && lowerPullRequest === undefined
  return pushFixHintOf(isUnread ? undefined : decision)
}

interface PushCheck {
  readonly push: PushStatus
  readonly fixHint: HintedText | undefined
}

async function checkHeadPush(query: Readonly<PreflightQuery>, primary: string, out: Readonly<Output>): Promise<PushCheck> {
  const { head, location, config, directory } = query
  const remote = pushRemoteFor(head, location, config.host, directory, primary)
  if (remote === undefined) {
    const owner = head.owner ?? ''
    return { push: { isPushed: false, message: `no git remote points to a repository of ${owner} on ${config.host}`, isDiverged: false }, fixHint: hinted`git remote add fork https://${config.host}/${owner}/${location.repository}.git` }
  }
  if (!hasLocalBranch(directory, head.branch)) {
    return { push: { isPushed: false, message: `local branch ${head.branch} does not exist`, isDiverged: false }, fixHint: hinted`git fetch ${remote} ${head.branch}:${head.branch}` }
  }
  const push = getPushStatus(head.branch, directory, remote)
  if (push.isPushed) return { push, fixHint: undefined }
  if (head.owner !== undefined) return { push, fixHint: forkPushFixHint(remote, head.branch, push.isDiverged) }
  return { push, fixHint: await pushFixHintFor(push, query, remote, out.signal) }
}

/**
PR を作る前の手元の引っかかり。push していないか remote とずれたブランチ・変更したファイルの順
*/
export async function preflightWarnings(query: Readonly<PreflightQuery>, out: Readonly<Output>): Promise<readonly PreflightWarning[]> {
  const context = validatePullRequestContext(query.directory, out)
  const { push, fixHint } = await checkHeadPush(query, context.remoteName, out)
  return collectPreflightWarnings({ gitStatus: getGitStatus(query.directory), isPushed: push.isPushed, pushMessage: push.message, pushFixHint: fixHint })
}
