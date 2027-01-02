/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- record は結果を積む入れ物。入力は zod の出力の型 */
// session_finish。マージ済みの PR の手元の後片付け。手元の変更を失う操作と、ほかの作業を変える操作は行わずに、理由を warning で返す
import { z } from 'zod'

import { extractIssueNumberFromBranch } from '@pecot/workflow-core/domain/branch-name.js'
import { getDevelopBranch, getReleaseBranch, homeRepositoryOf } from '@pecot/workflow-core/domain/config.js'
import type { ProjectConfig } from '@pecot/workflow-core/domain/config.js'
import { InvalidValueError } from '@pecot/workflow-core/domain/errors.js'
import { parseRemoteUrl } from '@pecot/workflow-core/domain/git-url.js'
import type { PullRequestReadout } from '@pecot/workflow-core/domain/issue-readout.js'
import { extractClosingIssueNumbers } from '@pecot/workflow-core/domain/pull-request.js'
import { displayReference } from '@pecot/workflow-core/domain/readiness.js'
import type { IssuePullRequest } from '@pecot/workflow-core/domain/readiness.js'
import { createIssueReference } from '@pecot/workflow-core/domain/reference-parser.js'
import { isSameRepository, repositoryFullName } from '@pecot/workflow-core/domain/repository-resolver.js'
import type { RepositoryReference } from '@pecot/workflow-core/domain/repository-resolver.js'
import { PR_RESTACK_PATH } from '@pecot/workflow-core/domain/tool-hints/pr-restack.js'
import { FLAG_PECOT_BASE, FLAG_PECOT_SESSION_TITLE } from '@pecot/workflow-core/domain/state.js'
import {
  commitsReachableOnlyFrom, commitSummaries, fetchPullRequestHeads, GIT_TIMED_OUT, gitCurrentBranch, GitCommandError, gitRemoteUrl, gitStdout, isAncestor,
  NON_INTERACTIVE_GIT, primaryRemoteName, REMOTE_TIMEOUT_MILLISECONDS, resolveCommit, runGit, runGitAsync,
} from '@pecot/workflow-core/infra/git.js'
import { readSessionTitleNumber, removeFlag } from '../infra/state-store.js'
import { claudeWorktreeBranch, isWorktreeEnvironment } from '../infra/claude-worktree.js'
import { commandHint, hinted, placeholder, RUN, runAgain } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { PROJECT_INPUT, requireConfigFor, stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { createOutput, settle } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { CommandIo, GlobalInput } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { isPositive, parseReference, PR_REFERENCE_DESCRIPTION } from '@pecot/workflow-core/commands-shared/pr-reference.js'
import { otherRepository } from '@pecot/workflow-core/commands-shared/repository-match.js'
import { USAGE_EXIT_CODE } from '@pecot/workflow-core/commands-shared/usage-error.js'
import { parseOfficial, PULL_REQUEST_READ_GET, readPullRequestOf } from './official-reads.js'
import { LISTED_PULL_REQUESTS, pullRequestReadoutsOf } from './official-reads-pr.js'

const FINISH_PATH = ['session', 'finish']
const FINISH = commandHint(FINISH_PATH)

const DELETED_BRANCH_DATA = z.strictObject({
  branch: z.string().describe('Name of the local branch deleted'),
  location: z.enum(['local']).describe('Always local: the remote branch is deleted on GitHub by the merge settings'),
})

const RESTACK_DATA = z.strictObject({
  issue: z.string().optional().describe('Issue of the branch (#N, or owner/repo#N in another repository; omitted when the branch name has no Issue number)'),
  branch: z.string().describe('Head branch of the open PR stacked on the merged PR, to restack in its working directory'),
})

const SESSION_FINISH_OUTPUT = z.strictObject({
  deletedBranches: z.array(DELETED_BRANCH_DATA).describe('Local branches deleted'),
  restack: z.array(RESTACK_DATA).describe('Branches stacked on the merged PR, to restack with pr_restack in their working directories'),
  currentBranch: z.string().optional().describe('Current branch after the local cleanup (omitted when no branch is checked out or the local cleanup was skipped)'),
})

type FinishData = z.input<typeof SESSION_FINISH_OUTPUT>

interface FinishRecord {
  readonly deletedBranches: FinishData['deletedBranches']
  readonly restack: FinishData['restack']
  currentBranch?: string
  // PR を確かめる前に止まったときは、空の項目を失敗の data に載せない
  hasStarted: boolean
}

const READS_INPUT = z.object({
  pull_request: z.unknown().describe('Result of pull_request_read with method get for the PR; it must be merged'),
  open_pull_requests: z.array(z.unknown()).optional().describe('Results of list_pull_requests with state open and perPage 100, one per page (every page): to find the PRs stacked on the merged PR'),
}).describe('Results of the official GitHub MCP reads')

const FinishInputSchema = z.strictObject({
  pr_ref: z.string().describe(PR_REFERENCE_DESCRIPTION),
  project: PROJECT_INPUT,
  reads: READS_INPUT,
})

type FinishInput = Readonly<z.output<typeof FinishInputSchema> & GlobalInput>

interface MergedPullRequest {
  readonly pullRequest: IssuePullRequest
  readonly headSha: string | undefined
  readonly body: string
}

// 取得した commit か、取得できなかった理由
type Fetched = { readonly sha: string } | { readonly failure: string }

interface FinishContext {
  readonly out: Output
  readonly record: FinishRecord
  readonly cwd: string
  readonly remote: string
  readonly config: ProjectConfig
  readonly merged: MergedPullRequest
  /**
  開発ブランチとリリースブランチ。マージされた PR のブランチでも、削除しない
  */
  readonly permanentBranches: ReadonlySet<string>
  /**
  remote のブランチの最新の commit。ブランチごとに 1 回だけ取得する
  */
  readonly tips: Map<string, Fetched>
  /**
  マージされた PR の head の commit
  */
  head: Fetched | undefined
}

// git が出力したエラーの内容。無ければ、終了コードの文
function reasonOf(error: unknown): string {
  if (error instanceof GitCommandError && error.stderr.trim() !== '') return error.stderr.trim()
  return error instanceof Error ? error.message : String(error)
}

// fetch の失敗の理由。時間切れでは git が理由を出力しない。fetch の成功の後も、取得した参照に commit の無いことがある
function fetchFailure({ exitCode, stderr }: Readonly<{ exitCode: number, stderr: string }>): string {
  if (exitCode === GIT_TIMED_OUT) return `timed out after ${String(REMOTE_TIMEOUT_MILLISECONDS / 1000)} seconds`
  return exitCode === 0 ? 'the commit is not in the fetched refs' : stderr.trim()
}

function requireMerged(out: Readonly<Output>, raw: unknown, reference: Readonly<RepositoryReference & { readonly number: number }>): MergedPullRequest {
  const where = 'reads.pull_request'
  const read = parseOfficial(out, 'pull_request_read', PULL_REQUEST_READ_GET, raw, where)
  const pullRequest = readPullRequestOf(out, read, where)
  const name = `${reference.owner}/${reference.repository}/${String(reference.number)}`
  if (pullRequest.number !== reference.number || !isSameRepository(pullRequest.repository, reference)) {
    return stopWith(out, `${where} is not the PR ${name}: pass the result of pull_request_read (method get) for it`, 'invalid-input', USAGE_EXIT_CODE)
  }
  if (pullRequest.state !== 'merged') stopWith(out, `PR #${String(reference.number)} is not merged yet (state: ${pullRequest.state}); merge it on GitHub first`, 'pr-state')
  return { pullRequest, headSha: read.head.sha, body: read.body ?? '' }
}

function stopOnOtherRepository(out: Readonly<Output>, cwd: string, target: RepositoryReference): void {
  const other = otherRepository(cwd, target)
  if (other === undefined) return
  const name = repositoryFullName(target)
  stopWith(out, hinted`pr_ref: the repository of the PR (${name}) differs from the git remote of the directory (${repositoryFullName(other)})\n${RUN} ${commandHint(FINISH_PATH, { directory: placeholder(`path of a clone of ${name}`) })}`, 'invalid-input', USAGE_EXIT_CODE)
}

// 主の remote の名前。URL からリポジトリを読めなければ、PR のリポジトリの clone かを確認できないので undefined
function readableRemote(out: Readonly<Output>, cwd: string): string | undefined {
  const skipped = 'skipped local cleanup'
  const name = primaryRemoteName(cwd)
  const url = name === undefined ? undefined : gitRemoteUrl(cwd, name)
  if (name === undefined || url === undefined) {
    out.warning(`cannot read the remote URL; ${skipped}`)
    return undefined
  }
  try {
    parseRemoteUrl(url)
    return name
  }
  catch (error: unknown) {
    if (!(error instanceof InvalidValueError)) throw error
    out.warning(`cannot read the repository from the remote URL; ${skipped}`)
    return undefined
  }
}

// --- remote からの取得。手元を変更する前に実行する ---

async function fetchTip(context: Readonly<FinishContext>, branch: string): Promise<Fetched> {
  const { out, cwd, remote, tips } = context
  const found = tips.get(branch)
  if (found !== undefined) return found
  // 同じ名前のタグを取得しないように、refs/heads/ から指定する
  const result = await runGitAsync(['fetch', remote, `refs/heads/${branch}`], { cwd, env: NON_INTERACTIVE_GIT, timeoutMilliseconds: REMOTE_TIMEOUT_MILLISECONDS, signal: out.signal })
  // --single-branch の clone には追跡参照が無いので、FETCH_HEAD から読む
  const sha = result.exitCode === 0 ? resolveCommit(cwd, 'FETCH_HEAD') : undefined
  const fetched: Fetched = sha === undefined ? { failure: `fetching ${branch} from ${remote} failed: ${fetchFailure(result)}` } : { sha }
  tips.set(branch, fetched)
  return fetched
}

// マージされた PR の head。手元に無ければ、PR の番号の参照から取得する
async function fetchMergedHead(context: FinishContext): Promise<Fetched> {
  const { out, cwd, remote, merged } = context
  if (context.head !== undefined) return context.head
  const { headSha, pullRequest } = merged
  const { number } = pullRequest
  if (headSha !== undefined && resolveCommit(cwd, headSha) !== undefined) {
    context.head = { sha: headSha }
    return context.head
  }
  const fetched = await fetchPullRequestHeads(cwd, remote, [number], out.signal)
  const sha = fetched.succeeded ? resolveCommit(cwd, headSha ?? 'FETCH_HEAD') : undefined
  context.head = sha === undefined ? { failure: `fetching the commits of PR #${String(number)} from ${remote} failed: ${fetchFailure(fetched)}` } : { sha }
  return context.head
}

// --- マージされた PR の上にスタックした PR ---

type Stacking = { readonly kind: 'stacked', readonly branches: readonly string[] } | { readonly kind: 'undecided', readonly stacked: readonly string[], readonly branches: readonly string[], readonly reason: string }

// 2 つの commit の両方から届き、base から届かない commit があるか
function hasSharedCommit(cwd: string, a: string, b: string, base: string): boolean {
  const bases = (gitStdout(['merge-base', '--all', a, b], { cwd }) ?? '').split('\n').filter(line => line !== '')
  return bases.length > 0 && commitsReachableOnlyFrom(cwd, bases, [base]).length > 0
}

// マージ先が別のブランチの PR のうち、マージされた PR の commit を含むもの。head のブランチを削除すると GitHub がマージ先を変更するので、マージ先だけでは分からない
async function judgeRetargeted(context: FinishContext, pullRequests: readonly PullRequestReadout[]): Promise<Stacking> {
  const { out, cwd, remote, merged } = context
  const undecided = (reason: string, unread = pullRequests, stacked: readonly string[] = []): Stacking => ({ kind: 'undecided', stacked, branches: unread.map(({ headRefName }) => headRefName), reason })
  const base = await fetchTip(context, merged.pullRequest.baseRefName)
  if ('failure' in base) return undecided(base.failure)
  const head = await fetchMergedHead(context)
  if ('failure' in head) return undecided(head.failure)
  // マージコミットでマージした PR の commit は、すべてマージ先に含まれる
  if (commitsReachableOnlyFrom(cwd, [head.sha], [base.sha]).length === 0) return { kind: 'stacked', branches: [] }
  const isMissing = ({ headSha }: PullRequestReadout): boolean => headSha === undefined || resolveCommit(cwd, headSha) === undefined
  const missing = pullRequests.filter(pullRequest => isMissing(pullRequest))
  const fetched = missing.length === 0 ? undefined : await fetchPullRequestHeads(cwd, remote, missing.map(({ number }) => number), out.signal)
  const unread = missing.filter(pullRequest => isMissing(pullRequest))
  const stacked = pullRequests
    .filter(pullRequest => !unread.includes(pullRequest) && pullRequest.headSha !== undefined && hasSharedCommit(cwd, pullRequest.headSha, head.sha, base.sha))
    .map(({ headRefName }) => headRefName)
  return fetched === undefined || unread.length === 0 ? { kind: 'stacked', branches: stacked } : undecided(`fetching their commits from ${remote} failed: ${fetchFailure(fetched)}`, unread, stacked)
}

async function recordStacked(context: FinishContext, pages: readonly unknown[] | undefined): Promise<void> {
  const { out, record, config, merged: { pullRequest: merged }, permanentBranches } = context
  const { headRefName } = merged
  // 開発ブランチをマージ先にした PR は、リリースの PR の上にスタックした PR ではない
  if (permanentBranches.has(headRefName)) return
  if (pages === undefined) {
    out.warning(`the PRs stacked on ${headRefName} are not checked: pass the results of list_pull_requests (state open, every page) in reads.open_pull_requests`)
    return
  }
  const open = pages.flatMap((page, index) => pullRequestReadoutsOf(parseOfficial(out, 'list_pull_requests', LISTED_PULL_REQUESTS, page, `reads.open_pull_requests[${String(index)}]`)))
    .filter(pullRequest => pullRequest.state === 'OPEN' && !pullRequest.isCrossRepository && isSameRepository(pullRequest.repository, merged.repository))
  const direct = open.filter(pullRequest => pullRequest.baseRefName === headRefName).map(pullRequest => pullRequest.headRefName)
  const others = open.filter(pullRequest => pullRequest.baseRefName !== headRefName)
  const judged: Stacking = others.length === 0 ? { kind: 'stacked', branches: [] } : await judgeRetargeted(context, others)
  if (judged.kind === 'undecided') out.warning(hinted`cannot judge whether to restack ${judged.branches.join(', ')}: ${judged.reason}\nafter fixing it, ${runAgain(FINISH)}`)
  const stacked = new Set([...direct, ...judged.kind === 'undecided' ? judged.stacked : judged.branches])
  for (const branch of stacked) {
    const number = extractIssueNumberFromBranch(branch)
    record.restack.push({ ...isPositive(number) && { issue: displayReference(createIssueReference(merged.repository, number), homeRepositoryOf(config)) }, branch })
    out.warning(hinted`${branch} is stacked on ${headRefName}; ${RUN} ${commandHint(PR_RESTACK_PATH)} in the working directory of ${branch}`)
  }
}

// --- 手元の片付け ---

// Claude Code の worktree では worktree-<name>、メインの worktree では開発ブランチ。ほかの worktree では決めない
function checkoutTargetOf(cwd: string, developBranch: string): string | undefined {
  return isWorktreeEnvironment(cwd) ? claudeWorktreeBranch(cwd) : developBranch
}

// 手元のブランチの commit のうち、マージされた PR と開発ブランチのどちらにも無いもの。PR の commit を取得できず、有無を確認できなければ理由を返す
async function unmergedCommits(context: FinishContext, branch: string, developTip: Fetched): Promise<{ readonly commits: readonly string[], readonly unknown?: string }> {
  const { cwd } = context
  const head = await fetchMergedHead(context)
  const known = [head, developTip].filter(fetched => 'sha' in fetched).map(({ sha }) => sha)
  const commits = commitsReachableOnlyFrom(cwd, [`refs/heads/${branch}`], known)
  return { commits, ...commits.length > 0 && 'failure' in head && { unknown: head.failure } }
}

// 作業ツリーとインデックスの、commit していない変更のファイル。-z は、日本語のファイル名を変換させないために指定する
function uncommittedFiles(cwd: string): readonly string[] {
  const entries = runGit(['status', '--porcelain', '-z', '--untracked-files=no', '--no-renames'], { cwd, check: true }).stdout.split('\0')
  return entries.filter(entry => entry !== '').map(entry => entry.slice(3))
}

// ブランチを削除すると失われる変更を warning にする。無ければ false
async function hasChangesToKeep(context: FinishContext, branch: string, developTip: Fetched, isLocal: boolean): Promise<boolean> {
  const { out, cwd, record, permanentBranches } = context
  const { number } = context.merged.pullRequest
  const kept = `${branch} is not deleted`
  const files = record.currentBranch === branch ? uncommittedFiles(cwd) : []
  if (files.length > 0) out.warning(hinted`${branch} stays checked out: these files have uncommitted changes\n${files.map(file => `- ${file}`).join('\n')}\ncommit them on another branch or discard them, then ${runAgain(FINISH)}`)
  if (!isLocal || permanentBranches.has(branch)) return files.length > 0
  const { commits, unknown } = await unmergedCommits(context, branch, developTip)
  if (unknown !== undefined) {
    out.warning(hinted`${kept}: cannot confirm whether it has commits that are not in PR #${String(number)}\n${unknown}\nafter fixing it, ${runAgain(FINISH)}`)
    return true
  }
  if (commits.length > 0) {
    const lines = commitSummaries(cwd, commits).map(({ sha, subject }) => `- ${sha.slice(0, 7)} ${subject}`)
    out.warning(hinted`${kept}: it has commits that are not in PR #${String(number)}\n${lines.join('\n')}\nmove them to another branch, or delete the branch with git branch -D if they are not needed, then ${runAgain(FINISH)}`)
  }
  return files.length > 0 || commits.length > 0
}

// 手元の git の操作。失敗したら、git が出力した理由を warning にする
function didRun(context: Readonly<FinishContext>, arguments_: readonly string[], failure: string): boolean {
  const { out, cwd } = context
  try {
    runGit(arguments_, { cwd, check: true })
    return true
  }
  catch (error: unknown) {
    if (!(error instanceof GitCommandError)) throw error
    out.warning(`${failure} failed: ${reasonOf(error)}`)
    return false
  }
}

// チェックアウトしているブランチに、取得した開発ブランチを取り込む
function updateCheckedOut(context: Readonly<FinishContext>, target: string, developBranch: string, tip: Fetched): void {
  const { out, cwd, remote } = context
  const source = `${remote}/${developBranch}`
  const stale = `${target} does not have the latest changes of ${source}`
  if ('failure' in tip) {
    out.warning(`${stale}: ${tip.failure}`)
    return
  }
  if (isAncestor(cwd, tip.sha, 'HEAD')) {
    settle(out, { verb: 'unchanged', target: `${target} (it has the latest changes of ${source})` })
    return
  }
  if (!isAncestor(cwd, 'HEAD', tip.sha)) {
    out.warning(`${stale}: ${target} and ${source} have diverged\nmerge ${source} into ${target}, or move the local commits of ${target} to another branch`)
    return
  }
  // git pull には --no-overwrite-ignore が無く、git の設定で rebase することもある
  if (didRun(context, ['merge', '--ff-only', '--no-overwrite-ignore', tip.sha], `${stale}: merging it`)) out.done({ verb: 'update', target: `${target} from ${source}` })
}

// マージされた PR のブランチから、次の作業を開始するブランチに切り替える。切り替えられなければ false
function didLeaveHead(context: Readonly<FinishContext>, target: string): boolean {
  const { out, record } = context
  // git の既定では、無視するファイルを警告せずに上書きする
  if (!didRun(context, ['checkout', '--no-overwrite-ignore', target], `checking out ${target}`)) return false
  out.done({ verb: 'set', target: `current branch to ${target}` })
  record.currentBranch = target
  return true
}

function didDeleteHead(context: Readonly<FinishContext>, branch: string): boolean {
  const { out, record } = context
  if (!didRun(context, ['branch', '-D', branch], `deleting local branch ${branch}`)) return false
  out.done({ verb: 'delete', target: `local branch ${branch}` })
  record.deletedBranches.push({ branch, location: 'local' })
  return true
}

// マージされた PR の手元のブランチの片付けが終われば true
async function didCleanUp(context: FinishContext, developBranch: string): Promise<boolean> {
  const { out, cwd, record, permanentBranches } = context
  const branch = context.merged.pullRequest.headRefName
  const current = gitCurrentBranch(cwd)
  if (current !== undefined && current !== 'HEAD') record.currentBranch = current
  const isOnHead = current === branch
  const target = checkoutTargetOf(cwd, developBranch)
  const isLocal = resolveCommit(cwd, `refs/heads/${branch}`) !== undefined
  const isPermanent = permanentBranches.has(branch)
  const tip = await fetchTip(context, developBranch)
  if (isOnHead && target === undefined) {
    out.warning(hinted`cannot determine the branch to return to in this worktree; skipped local cleanup\ncheck out the branch to start the next work from, then ${runAgain(FINISH)}`)
    return false
  }
  const isKept = await hasChangesToKeep(context, branch, tip, isLocal)
  const shouldLeave = isOnHead && target !== undefined && target !== branch
  if (shouldLeave && (isKept || !didLeaveHead(context, target))) return false
  if (target !== undefined && record.currentBranch === target) updateCheckedOut(context, target, developBranch, tip)
  if (isPermanent) {
    settle(out, { verb: 'skip', target: `deleting local branch ${branch} (it is the develop or release branch)` })
    return false
  }
  // worktree-<name> から作成した PR では、次の作業もこのブランチから開始する
  if (isLocal && branch === target) {
    settle(out, { verb: 'skip', target: `deleting local branch ${branch} (it is the branch to start the next work from)` })
    return !isKept
  }
  return !isLocal || (!isKept && didDeleteHead(context, branch))
}

// 片付けた PR の Issue の記録だけを削除する。ほかの作業が、同じ worktree で記録を書き換えていることがある
function removeWorkRecords(context: Readonly<FinishContext>): void {
  const { out, record, config, merged: { pullRequest, body } } = context
  const closed = new Set(extractClosingIssueNumbers(body, pullRequest.repository, config.host))
  const branchNumber = extractIssueNumberFromBranch(pullRequest.headRefName)
  if (isPositive(branchNumber)) closed.add(branchNumber)
  try {
    const titleNumber = readSessionTitleNumber()
    const currentNumber = record.currentBranch === undefined ? undefined : extractIssueNumberFromBranch(record.currentBranch)
    // 1 つの Issue に 2 つ以上の PR があると、次の PR の作業の記録も同じ番号になる
    const isCurrentWork = isPositive(currentNumber) && (titleNumber === undefined || titleNumber === currentNumber)
    if (isCurrentWork || (titleNumber !== undefined && !closed.has(titleNumber))) {
      settle(out, { verb: 'skip', target: `removing the work target records (they belong to #${String(isCurrentWork ? currentNumber : titleNumber)})` })
      return
    }
    for (const flag of [FLAG_PECOT_BASE, FLAG_PECOT_SESSION_TITLE]) removeFlag(flag)
  }
  catch (error: unknown) {
    out.warning(`removing flag files failed: ${reasonOf(error)}`)
  }
}

async function finish(input: FinishInput, out: Output, record: FinishRecord): Promise<void> {
  const cwd = process.cwd()
  const reference = parseReference(input.pr_ref, input.repo, out)
  const location: RepositoryReference = { owner: reference.owner, repository: reference.repository }
  const merged = requireMerged(out, input.reads.pull_request, reference)
  stopOnOtherRepository(out, cwd, location)
  const { config } = requireConfigFor(out, location, input.project, FINISH_PATH)
  record.hasStarted = true
  const remote = readableRemote(out, cwd)
  if (remote === undefined) return
  const developBranch = getDevelopBranch(config, location.owner, location.repository)
  const permanentBranches = new Set([developBranch, getReleaseBranch(config, location.owner, location.repository)].filter(branch => branch !== undefined))
  const context: FinishContext = { out, record, cwd, remote, config, merged, permanentBranches, tips: new Map(), head: undefined }
  await recordStacked(context, input.reads.open_pull_requests)
  if (developBranch === undefined || developBranch === '') {
    out.warning('develop_branch is not set; skipped local cleanup')
    return
  }
  if (await didCleanUp(context, developBranch)) removeWorkRecords(context)
}

async function runFinish(input: FinishInput, io: Readonly<CommandIo>): Promise<void> {
  const out = createOutput<FinishData>(false, io)
  const record: FinishRecord = { deletedBranches: [], restack: [], hasStarted: false }
  try {
    await finish(input, out, record)
  }
  finally {
    const { deletedBranches, restack, currentBranch } = record
    if (record.hasStarted) out.result({ deletedBranches, restack, ...currentBranch !== undefined && { currentBranch } })
  }
}

export const order = 90

export const tool = defineTool({
  name: 'session_finish',
  title: 'Clean up after merge',
  writes: { destructive: true, idempotent: true },
  description: 'Clean up the local side after a merged PR: check out the develop branch (or worktree-<name> in a Claude Code worktree), bring in the latest develop branch, delete the local head branch and remove the work records. Keeps the branch, its checkout and the records, and says why in warnings, when they have changes that are not in the PR. Leaves another work in the same directory as it is. Also returns the branches stacked on the merged PR to restack. It closes no Issue and moves no card. Reads nothing on GitHub; pass the results of the official reads in reads.',
  input: FinishInputSchema,
  output: SESSION_FINISH_OUTPUT,
  run: async (input, io) => {
    await runFinish(input, io)
    return 0
  },
})
