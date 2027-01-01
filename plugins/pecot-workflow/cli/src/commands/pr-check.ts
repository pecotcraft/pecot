// pr_check。create_pull_request・update_pull_request に渡す前の引数を確認する。
// 確認する項目は、本文が閉じる Issue・スタックしたブランチの base・head の末尾の Issue の番号・push していない変更。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- 入力は zod の出力の型で、readonly にできない */
import { z } from 'zod'

import { extractIssueNumberFromBranch } from '@pecot/workflow-core/domain/branch-name.js'
import { formatHinted } from '@pecot/workflow-core/domain/command-hint.js'
import { getDevelopBranch, getReleaseBranch } from '@pecot/workflow-core/domain/config.js'
import type { ProjectConfig } from '@pecot/workflow-core/domain/config.js'
import { isEpicIssue } from '@pecot/workflow-core/domain/issue-kind.js'
import type { PullRequestReadout } from '@pecot/workflow-core/domain/issue-readout.js'
import { decidePullRequestBase, describeBaseStop, extractClosingIssueNumbers, formatPreflightWarning, isReleasePullRequest, parseHeadReference, pickLowerPullRequest } from '@pecot/workflow-core/domain/pull-request.js'
import type { HeadReference } from '@pecot/workflow-core/domain/pull-request.js'
import { createRepositoryReference, isSameRepository } from '@pecot/workflow-core/domain/repository-resolver.js'
import { describeDeletedBase, describeMergePath } from '@pecot/workflow-core/domain/restack.js'
import { baseRecordOf } from '@pecot/workflow-core/domain/state.js'
import type { BaseReading } from '@pecot/workflow-core/domain/state.js'
import { joinHinted } from '@pecot/workflow-core/commands-shared/command-hint.js'
import type { HintedText } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { PROJECT_INPUT, stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { configFor, missingDevelopBranchHint, unreadProblem } from './check-reads.js'
import { CHECK_RESULT_SHAPE } from './check-result.js'
import type { CheckProblem } from './check-result.js'
import { parseOfficial, PULL_REQUEST_READ_GET } from './official-reads.js'
import type { PullRequestReadGet } from './official-reads.js'
import { ISSUE_KIND_READ, issueKindOf, LISTED_PULL_REQUESTS, pullRequestReadoutsOf } from './official-reads-pr.js'
import { hasWorkRecord, preflightWarnings, primaryRemote, readHeadBase } from './pr-preflight.js'
import { readRemoteLocations } from '../infra/remote-config.js'
import { followDeletedRecord, followMergedLower, isDeletedFromRemote } from './restack-reading.js'
import type { MergedLower } from './restack-reading.js'

const CHECK_PATH = ['pr', 'check']

const PR_CHECK_INPUT = z.object({
  method: z.enum(['create', 'update']).describe('create before create_pull_request, update before update_pull_request'),
  owner: z.string().min(1).describe('Owner of the repository of the PR'),
  repo: z.string().min(1).describe('Name of the repository of the PR'),
  title: z.string().optional().describe('With create and update: title of the PR, as passed to the write tool'),
  head: z.string().optional().describe('With create: branch of the PR (owner:branch for a branch of a fork)'),
  base: z.string().optional().describe('With create and update: base branch of the PR. When the PR of the branch the head is stacked on is merged, the branch it was merged into. When .pecot-base records a branch with no stacked Issue, that branch. When either branch is deleted from the remote, the branch the PR of the deleted branch was merged into'),
  draft: z.boolean().optional().describe('With create: whether the PR is a draft'),
  body: z.string().optional().describe('With create and update: body of the PR, as passed to the write tool'),
  pullNumber: z.number().int().min(1).optional().describe('With update: number of the PR'),
  project: PROJECT_INPUT,
  reads: z.object({
    pull_request: z.unknown().optional().describe('With update: the result of pull_request_read with method get for the PR'),
    pull_requests: z.unknown().optional().describe('The result of list_pull_requests (head owner:<branch>) for the branch the PR is stacked on, which is the base recorded for the head (state all). When the branch its PR was merged into, or the recorded branch with no stacked Issue, is deleted from the remote, add the PRs of the deleted branch to the same array'),
    issue: z.unknown().optional().describe('With create and update: the result of issue_read with method get for the Issue in the head branch name'),
  }).optional().describe('Results of the official GitHub MCP reads the check needs'),
})

type PrCheckInput = z.output<typeof PR_CHECK_INPUT>

const PR_CHECK_OUTPUT = z.strictObject(CHECK_RESULT_SHAPE)

// 読み取りの結果

function pullRequestOf(output: Readonly<Output>, input: Readonly<PrCheckInput>, pullNumber: number): PullRequestReadGet | CheckProblem {
  const name = `${input.owner}/${input.repo}#${String(pullNumber)}`
  const read = input.reads?.pull_request
  if (read === undefined) return unreadProblem('reads.pull_request', `read ${name} with pull_request_read (method get) and pass its result as reads.pull_request`)
  const pullRequest = parseOfficial(output, 'pull_request_read', PULL_REQUEST_READ_GET, read, 'reads.pull_request')
  return pullRequest.number === pullNumber ? pullRequest : { field: 'pullNumber', code: 'not-found', message: `reads.pull_request is PR #${String(pullRequest.number)}, not ${name}: read ${name} with pull_request_read (method get)` }
}

function isProblem(value: unknown): value is CheckProblem {
  return typeof value === 'object' && value !== null && 'code' in value && 'field' in value
}

interface Settings {
  readonly config: ProjectConfig
  readonly developBranch: string | undefined
  readonly releaseBranch: string | undefined
}

function settingsOf(input: Readonly<PrCheckInput>): Settings | CheckProblem {
  const chosen = configFor({ owner: input.owner, repository: input.repo }, input.project, CHECK_PATH)
  if (chosen.kind === 'problem') return { field: 'repo', code: 'not-in-project', message: chosen.message }
  const { config } = chosen
  return { config, developBranch: getDevelopBranch(config, input.owner, input.repo), releaseBranch: getReleaseBranch(config, input.owner, input.repo) }
}

function requireDevelopBranch({ config, developBranch }: Settings, input: Readonly<PrCheckInput>, out: Readonly<Output>): string {
  return developBranch === undefined || developBranch === '' ? stopWith(out, missingDevelopBranchHint(config, { owner: input.owner, repository: input.repo }), 'repo-setting-missing') : developBranch
}

// create・update

interface WriteTarget {
  readonly head: HeadReference
  readonly base: string
  /**
  head のブランチがある fork の owner。PR のリポのブランチなら undefined
  */
  readonly forkOwner: string | undefined
}

// head.repo は、fork が削除されていると無い。そのときは PR のリポのブランチとして扱う
function forkOwnerOf(input: Readonly<PrCheckInput>, pullRequest: PullRequestReadGet): string | undefined {
  const [owner = '', repository = ''] = pullRequest.head.repo?.full_name.split('/', 2) ?? []
  return owner === '' || isSameRepository({ owner, repository }, { owner: input.owner, repository: input.repo }) ? undefined : owner
}

function writeTargetOf(output: Readonly<Output>, input: Readonly<PrCheckInput>): WriteTarget | { readonly problems: readonly CheckProblem[] } {
  if (input.method === 'create') {
    const given = { title: input.title, head: input.head, base: input.base }
    const missing = Object.entries(given).filter(([, value]) => value === undefined || value === '').map(([key]) => key)
    const problems: CheckProblem[] = missing.map(key => ({ field: key, code: 'required', message: `create needs ${key}` }))
    if (input.pullNumber !== undefined) problems.push({ field: 'pullNumber', code: 'unexpected', message: 'create_pull_request creates a new PR and takes no pullNumber; use method update to rewrite a PR' })
    const head = parseHeadReference(input.head ?? '')
    if (head === undefined && input.head !== undefined && input.head !== '') problems.push({ field: 'head', code: 'value', message: `invalid head: ${input.head} (expected: branch or owner:branch)` })
    if (head === undefined || problems.length > 0) return { problems }
    // owner が PR のリポと同じ owner:branch は、branch だけの head と同じブランチを指す
    const forkOwner = head.owner === undefined || isSameName(head.owner, input.owner) ? undefined : head.owner
    return { head: { owner: forkOwner, branch: head.branch }, base: input.base ?? '', forkOwner }
  }
  if (input.pullNumber === undefined) return { problems: [{ field: 'pullNumber', code: 'required', message: 'update needs pullNumber, the number of the PR to rewrite' }] }
  const pullRequest = pullRequestOf(output, input, input.pullNumber)
  return isProblem(pullRequest) ? { problems: [pullRequest] } : { head: { owner: undefined, branch: pullRequest.head.ref }, base: input.base ?? pullRequest.base.ref, forkOwner: forkOwnerOf(input, pullRequest) }
}

function isSameName(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase()
}

// URL を読める remote が無ければ、後の git の読み取りが git-unresolved で止める
function repositoryMismatch(input: Readonly<PrCheckInput>, forkOwner: string | undefined, directory: string): CheckProblem | undefined {
  const target = { owner: input.owner, repository: input.repo }
  const remotes = readRemoteLocations(directory).map(({ location }) => location)
  const isFork = forkOwner !== undefined && !isSameName(forkOwner, target.owner)
  if (remotes.length === 0 || remotes.some(remote => isSameRepository(remote, target) || (isFork && isSameName(remote.owner, forkOwner)))) return undefined
  const name = `${target.owner}/${target.repository}`
  const found = remotes.map(remote => `${remote.owner}/${remote.repository}`).join(', ')
  return { field: 'repo', code: 'repository-mismatch', message: `the repository of the PR (${name}) differs from the git remotes of the directory (${found})\ncall pr_check with directory: <path of a clone of ${name}>` }
}

function closesProblems(output: Readonly<Output>, input: Readonly<PrCheckInput>, head: HeadReference, host: string): readonly CheckProblem[] {
  const issueNumber = extractIssueNumberFromBranch(head.branch)
  // update で省いた本文は変更されないので、確認しない
  const body = input.method === 'create' ? input.body ?? '' : input.body
  if (issueNumber === undefined || issueNumber === 0 || body === undefined || extractClosingIssueNumbers(body, { owner: input.owner, repository: input.repo }, host).includes(issueNumber)) return []
  const name = `${input.owner}/${input.repo}#${String(issueNumber)}`
  const read = input.reads?.issue
  if (read === undefined) return [unreadProblem('reads.issue', `the body does not close #${String(issueNumber)}: read ${name} with issue_read (method get) and pass its result as reads.issue; it decides whether the body must close it`)]
  const issue = parseOfficial(output, 'issue_read', ISSUE_KIND_READ, read, 'reads.issue').issue
  if (issue.number !== issueNumber) return [{ field: 'reads.issue', code: 'not-found', message: `reads.issue is Issue #${String(issue.number)}, not ${name}: read ${name} with issue_read (method get)` }]
  if (isEpicIssue(issueKindOf({ issue }))) return []
  const line = `Closes #${String(issueNumber)}`
  return [{ field: 'body', code: 'missing-closes', message: `the body does not close #${String(issueNumber)}: add ${line} at the end, so that the merge closes the Issue of the branch`, candidates: [line] }]
}

// session_start の記録の無い作業は、番号の無い head でも止めない
function headIssueProblems(input: Readonly<PrCheckInput>, head: HeadReference, directory: string): readonly CheckProblem[] {
  if (input.method !== 'create' || head.owner !== undefined) return []
  const issueNumber = extractIssueNumberFromBranch(head.branch)
  if (issueNumber !== undefined && issueNumber > 0) return []
  return hasWorkRecord(directory) ? [{ field: 'head', code: 'head-issue', message: `the head ${head.branch} does not end with /<Issue number>: push the commits to the branch linked to the Issue, whose name ends with /<Issue number>, and use it as head` }] : []
}

// base の記録は、head をチェックアウトした worktree にだけある
function notCheckedOut(branch: string): CheckProblem {
  return { field: 'head', code: 'head-not-checked-out', message: `${branch} is not checked out in the directory, so its base cannot be checked: check out ${branch}, or call pr_check with directory: <path of the worktree where ${branch} is checked out>` }
}

function unknownStart(guidance: HintedText): CheckProblem {
  return { field: 'base', code: 'start-unknown', message: formatHinted(guidance) }
}

interface HeadRecord {
  /**
  head の base の記録。今のブランチでないか、今の作業の記録を確認できなければ undefined
  */
  readonly reading: BaseReading | undefined
  readonly directory: string
  readonly developBranch: string
}

interface BaseCheck {
  readonly problems: readonly CheckProblem[]
  readonly lowerPullRequest: PullRequestReadout | undefined
}

function baseMismatch(base: string, expected: string, why: string): CheckProblem {
  return { field: 'base', code: 'base-mismatch', message: `base must be ${expected} (given: ${base}): ${why}`, candidates: [expected] }
}

// 読み取りの結果のすべての PR。reads.pull_requests が無ければ、親ブランチの PR の読み取りを案内する problem
function readPullRequestsOf(output: Readonly<Output>, input: Readonly<PrCheckInput>, branch: string): readonly PullRequestReadout[] | CheckProblem {
  const read = input.reads?.pull_requests
  return read === undefined ? unreadProblem('reads.pull_requests', `the head is stacked on ${branch}: read its PRs with list_pull_requests (owner ${input.owner}, repo ${input.repo}, head ${input.owner}:${branch}, state all) and pass its result as reads.pull_requests`) : pullRequestReadoutsOf(parseOfficial(output, 'list_pull_requests', LISTED_PULL_REQUESTS, read, 'reads.pull_requests'))
}

// base が expected になる理由
function baseReason(reading: BaseReading, bases: readonly string[], expected: string, developBranch: string): string {
  if (reading.kind === 'stacked') {
    const { branch } = reading.record
    return bases.length > 0 ? describeMergePath({ lower: branch, isWithoutIssue: false, bases }) : `the head is stacked on ${branch}, whose PR is open`
  }
  if (reading.kind === 'development' && reading.record !== undefined && bases.length > 0) return describeMergePath({ lower: reading.record.branch, isWithoutIssue: true, bases })
  return expected === developBranch ? '.pecot-base records no stacked base for the head, so the PR goes to the develop branch' : `.pecot-base records ${expected} as the branch the work started from, with no stacked Issue`
}

const BASE_ON_REMOTE: MergedLower = { lowerPullRequest: undefined, bases: [], stop: undefined }

// スタックの記録の親の PR と、そのマージ先
async function stackedLowerOf(output: Readonly<Output>, input: Readonly<PrCheckInput>, head: Readonly<HeadRecord>, branch: string): Promise<MergedLower | CheckProblem> {
  const { directory, developBranch } = head
  const pullRequests = readPullRequestsOf(output, input, branch)
  if (isProblem(pullRequests)) return pullRequests
  const lowerPullRequest = pickLowerPullRequest(pullRequests.filter(pullRequest => pullRequest.headRefName === branch))
  return followMergedLower({ cwd: directory, remote: primaryRemote(directory)?.name, developBranch, lowerPullRequest, pullRequests, signal: output.signal })
}

// スタック先の Issue の無い記録のブランチの PR と、そのマージ先。ブランチが remote にあるか、remote に届かなければ、PR を読まない
async function recordedLowerOf(output: Readonly<Output>, input: Readonly<PrCheckInput>, head: Readonly<HeadRecord>, branch: string): Promise<MergedLower> {
  const { directory, developBranch } = head
  const remote = primaryRemote(directory)?.name
  if (remote === undefined || !await isDeletedFromRemote(directory, remote, branch, output.signal)) return BASE_ON_REMOTE
  const pullRequests = pullRequestReadoutsOf(parseOfficial(output, 'list_pull_requests', LISTED_PULL_REQUESTS, input.reads?.pull_requests ?? [], 'reads.pull_requests'))
  return followDeletedRecord({ cwd: directory, remote, developBranch, branch, pullRequests, signal: output.signal })
}

// 記録のブランチの PR と、そのマージ先。読み取りが足りないか、base を決められなければ problem
async function mergedLowerOf(output: Readonly<Output>, input: Readonly<PrCheckInput>, head: Readonly<HeadRecord>): Promise<MergedLower | BaseCheck> {
  const { reading, developBranch } = head
  const record = reading === undefined ? undefined : baseRecordOf(reading, developBranch)
  if (record === undefined) return BASE_ON_REMOTE
  const { branch } = record
  const isWithoutIssue = record.stackedOn === undefined
  const merged = isWithoutIssue ? await recordedLowerOf(output, input, head, branch) : await stackedLowerOf(output, input, head, branch)
  if (isProblem(merged)) return { problems: [merged], lowerPullRequest: undefined }
  const { stop, bases, lowerPullRequest } = merged
  if (stop === undefined) return merged
  const message = describeDeletedBase(stop, { lower: branch, isWithoutIssue, bases }, createRepositoryReference(input.owner, input.repo))
  const problem: CheckProblem = stop.kind === 'unread' ? unreadProblem('reads.pull_requests', message) : { field: 'base', code: 'base-mismatch', message }
  return { problems: [problem], lowerPullRequest }
}

// head が今のブランチでなければ、記録を読めないので base を決めない
async function stackedBaseCheck(output: Readonly<Output>, input: Readonly<PrCheckInput>, target: WriteTarget, head: Readonly<HeadRecord>): Promise<BaseCheck> {
  const { base } = target
  const { reading, developBranch } = head
  if (reading === undefined) return { problems: [], lowerPullRequest: undefined }
  const merged = await mergedLowerOf(output, input, head)
  if ('problems' in merged) return merged
  const { lowerPullRequest, bases } = merged
  const decision = decidePullRequestBase({ reading, base, developBranch, lowerPullRequest })
  if (decision.kind === 'stop') {
    const message = formatHinted(joinHinted(describeBaseStop(decision)))
    const candidates = decision.reason === 'lower-open' ? [decision.branch] : undefined
    return { problems: [{ field: 'base', code: 'base-mismatch', message, ...candidates !== undefined && { candidates } }], lowerPullRequest }
  }
  const expected = decision.base
  return { problems: base === expected ? [] : [baseMismatch(base, expected, baseReason(reading, bases, expected, developBranch))], lowerPullRequest }
}

interface FeatureCheck {
  readonly problems: readonly CheckProblem[]
  readonly reading: BaseReading | undefined
  readonly lowerPullRequest: PullRequestReadout | undefined
}

interface CheckoutSettings {
  readonly directory: string
  readonly developBranch: string
  readonly host: string
}

// Issue・スタックの決まり。リリース PR には当てない
async function featureProblems(output: Readonly<Output>, input: Readonly<PrCheckInput>, target: WriteTarget, checkout: Readonly<CheckoutSettings>): Promise<FeatureCheck> {
  const { head } = target
  const { directory, developBranch, host } = checkout
  const headBase = target.forkOwner === undefined ? readHeadBase(directory, head.branch, developBranch, createRepositoryReference(input.owner, input.repo), output) : undefined
  const headProblems = headIssueProblems(input, head, directory)
  const reading = headBase?.kind === 'read' ? headBase.reading : undefined
  const baseCheck = await stackedBaseCheck(output, input, target, { reading, directory, developBranch })
  const isBaseUnchecked = reading === undefined && target.forkOwner === undefined && (input.method === 'create' || input.base !== undefined)
  const unchecked = isBaseUnchecked && headProblems.length === 0 ? [headBase?.kind === 'unknown' ? unknownStart(headBase.guidance) : notCheckedOut(head.branch)] : []
  const problems = [...headProblems, ...unchecked, ...closesProblems(output, input, head, host), ...baseCheck.problems]
  return { problems, reading, lowerPullRequest: baseCheck.lowerPullRequest }
}

// リリース PR は開発ブランチから release_branch への PR なので、base は決まっていて食い違わない
const RELEASE_CHECK: FeatureCheck = { problems: [], reading: undefined, lowerPullRequest: undefined }

async function writeProblems(output: Readonly<Output>, input: Readonly<PrCheckInput>): Promise<readonly CheckProblem[]> {
  const target = writeTargetOf(output, input)
  if ('problems' in target) return target.problems
  const { head, base } = target
  const settings = settingsOf(input)
  if (isProblem(settings)) return [settings]
  const { config, releaseBranch } = settings
  const directory = process.cwd()
  const isRelease = isReleasePullRequest(base, head.branch, settings.developBranch, releaseBranch)
  const mismatch = repositoryMismatch(input, target.forkOwner, directory)
  if (mismatch !== undefined) return [mismatch, ...isRelease ? [] : closesProblems(output, input, head, config.host)]
  const checked = isRelease
    ? RELEASE_CHECK
    : await featureProblems(output, input, target, { directory, developBranch: requireDevelopBranch(settings, input, output), host: config.host })
  const location = { owner: input.owner, repository: input.repo }
  const warnings = input.method === 'create' ? await preflightWarnings({ config, location, directory, head, reading: checked.reading, lowerPullRequest: checked.lowerPullRequest }, output) : []
  return [
    ...checked.problems,
    ...warnings.map(warning => ({ field: 'head', code: PREFLIGHT_CODES[warning.label] ?? 'preflight', message: formatHinted(formatPreflightWarning(warning)) })),
  ]
}

const PREFLIGHT_CODES: Readonly<Partial<Record<string, string>>> = {
  'Push Status': 'unpushed-commits',
  'Git Status': 'uncommitted-changes',
}

export const order = 100

export const tool = defineTool({
  name: 'pr_check',
  title: 'Check pull request',
  description: 'Check the arguments for create_pull_request or update_pull_request against the pecot rules before writing: the body closes the Issue of the branch, the base is the branch the work must be merged into, the head branch ends with the Issue number (create), and all the work is committed and pushed (create). Run it in a clone of the repository of the PR, or of its fork, with the head branch checked out. Reads and writes nothing on GitHub; pass the results of the official reads in reads.',
  hasOwnRepo: true,
  ignoresGlobalRepo: true,
  input: PR_CHECK_INPUT,
  output: PR_CHECK_OUTPUT,
  run: async (input, io) => {
    const output = createOutput<z.input<typeof PR_CHECK_OUTPUT>>(false, io)
    const problems = await writeProblems(output, input)
    output.result({ problems: [...problems] })
    output.data(problems.length === 0 ? 'ok' : problems.map(problem => `${problem.field}: ${problem.message}`).join('\n'))
    return 0
  },
})
