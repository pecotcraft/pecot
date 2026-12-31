// session_show。ブランチ・remote・作業の Issue・作業を開始したブランチの記録・比較するブランチを手元で読む。GitHub を読まない
import { z } from 'zod'

import { activeIssueFromBranch, extractIssueNumberFromBranch } from '@pecot/workflow-core/domain/branch-name.js'
import { getDevelopBranch } from '@pecot/workflow-core/domain/config.js'
import type { RemoteLocation } from '@pecot/workflow-core/domain/git-url.js'
import { issueReferenceToCliReference, issueReferenceToString } from '@pecot/workflow-core/domain/reference-parser.js'
import type { IssueReference } from '@pecot/workflow-core/domain/reference-parser.js'
import { baseRecordOf } from '@pecot/workflow-core/domain/state.js'
import type { BaseRecord } from '@pecot/workflow-core/domain/state.js'
import { configLookupFailure, findConfigFor } from '@pecot/workflow-core/infra/config-store.js'
import { gitCurrentBranch, primaryRemoteName, primaryRemoteRepository, rebaseInProgress, remoteBranchHead, runGit } from '@pecot/workflow-core/infra/git.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { CommandIo } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { commandHint, hinted, joinHinted, placeholder, RUN } from '@pecot/workflow-core/commands-shared/command-hint.js'
import type { HintedText } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { PROJECT_INPUT } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { readBaseRecord, readSessionTitleNumber } from '../infra/state-store.js'
import { missingDevelopBranchHint } from './check-reads.js'

const SHOW_PATH = ['session', 'show']
const START_PATH = ['session', 'start']
const RESTACK_PATH = ['pr', 'restack']
const UNDECIDED = 'baseBranch is not decided: '
const DETACHED = 'HEAD'

const ACTIVE_ISSUE_DATA = z.strictObject({
  reference: z.string().describe('Work Issue found from the git remote and the number that ends the branch name (owner/repo/N, the form issue_ref takes)'),
})

const STACK_DATA = z.strictObject({
  branch: z.string().describe('Branch of the prerequisite Issue that the work branch is stacked on'),
  stackedOn: z.string().describe('Prerequisite Issue (owner/repo/N)'),
})

const SESSION_SHOW_OUTPUT = z.strictObject({
  branch: z.string().optional().describe('Current branch; during a rebase, the branch being rebased (omitted when it cannot be read)'),
  repository: z.string().optional().describe('Repository of the git remote (owner/repo; omitted when it cannot be read)'),
  activeIssue: ACTIVE_ISSUE_DATA.optional().describe('Work Issue of the session (omitted when there is none)'),
  stack: STACK_DATA.optional().describe('Prerequisite Issue the work is stacked on, from .pecot-base (omitted when not stacked, or when .pecot-base is not a record of the current branch)'),
  baseBranch: z.string().optional().describe('Remote branch to compare the work against (remote/branch): the branch the work started from, recorded in .pecot-base, else the develop branch. Omitted when it cannot be decided; warnings then gives the reason and what to do'),
})

function hasBranch(branch: string): boolean {
  return runGit(['rev-parse', '--verify', branch]).exitCode === 0
}

// rebase の途中は HEAD が detached なので、rebase しているブランチを読む
function workingBranch(): string | undefined {
  const branch = gitCurrentBranch()
  return branch === DETACHED ? rebaseInProgress(process.cwd())?.branch ?? branch : branch
}

type Development = { readonly branch: string } | { readonly problem: string | HintedText }

function developmentOf(location: Readonly<RemoteLocation>, project: string | undefined): Development {
  const repository = { owner: location.owner, repository: location.repository }
  const lookup = findConfigFor(repository, project)
  if (lookup.kind !== 'found') return { problem: configLookupFailure(lookup, repository, SHOW_PATH).message }
  const { config } = lookup.found
  const branch = getDevelopBranch(config, location.owner, location.repository)
  return branch === undefined || branch === '' ? { problem: missingDevelopBranchHint(config, repository) } : { branch }
}

/**
作業を開始したブランチ。recorded は開発ブランチ以外の記録、unknown は、今のブランチの記録を読めないもの
*/
type Start
  = | { readonly kind: 'develop' }
    | { readonly kind: 'recorded', readonly record: BaseRecord }
    | { readonly kind: 'unknown', readonly reason: string }

function startOf(branch: string, development: Development | undefined): Start {
  const developBranch = development === undefined || 'problem' in development ? undefined : development.branch
  if (branch === developBranch) return { kind: 'develop' }
  const reading = readBaseRecord()
  if (reading.kind === 'malformed') return { kind: 'unknown', reason: `.pecot-base is malformed: ${reading.content}` }
  if (reading.record === undefined) return { kind: 'unknown', reason: '.pecot-base has no record' }
  const recordedNumber = readSessionTitleNumber()
  if (recordedNumber !== undefined && recordedNumber !== extractIssueNumberFromBranch(branch)) return { kind: 'unknown', reason: `.pecot-base records the work on #${String(recordedNumber)}` }
  const record = baseRecordOf(reading, developBranch)
  return record === undefined ? { kind: 'develop' } : { kind: 'recorded', record }
}

// 追跡参照は fetch --prune まで残るので、remote に尋ねてから使う
async function recordedBaseOf(branch: string, remote: string, out: Readonly<Output>): Promise<string | undefined> {
  const head = await remoteBranchHead(process.cwd(), remote, branch, out.signal)
  if (head.isReachable && head.sha === undefined) {
    out.warning(hinted`${UNDECIDED}${branch}, the branch the work started from, does not exist on ${remote}\nrestack the work: ${RUN} ${commandHint(RESTACK_PATH)}`)
    return undefined
  }
  const tracked = `${remote}/${branch}`
  if (!hasBranch(tracked)) {
    out.warning(`${UNDECIDED}${tracked}, the branch the work started from, is not fetched\nrun: git fetch ${remote} +refs/heads/${branch}:refs/remotes/${tracked}`)
    return undefined
  }
  if (!head.isReachable) out.warning(`cannot confirm that ${branch} still exists on ${remote}: the remote cannot be reached\ncompare with ${tracked}, fetched before`)
  return tracked
}

function developBaseOf(development: Development, remote: string, out: Readonly<Output>): string | undefined {
  if ('problem' in development) {
    out.warning(joinHinted([UNDECIDED, development.problem], ''))
    return undefined
  }
  const tracked = `${remote}/${development.branch}`
  if (hasBranch(tracked)) return tracked
  out.warning(`${UNDECIDED}branch ${tracked} does not exist\ncheck the remote branches with: git branch -r`)
  return undefined
}

function unknownStart(branch: string, issue: Readonly<IssueReference> | undefined, reason: string): HintedText {
  const start = commandHint(START_PATH, { issue_ref: issue === undefined ? placeholder('ISSUE') : issueReferenceToCliReference(issue), base: placeholder('BRANCH'), sha: placeholder('COMMIT'), title: placeholder('TITLE') })
  return hinted`cannot confirm the branch that the work on ${branch} started from: ${reason}\nbaseBranch is the develop branch; to record the branch the work started from, ${RUN} ${start}`
}

export const order = 80

export const tool = defineTool({
  name: 'session_show',
  title: 'Show session',
  description: 'Show the branch, repository, work Issue, prerequisite Issue and the base branch to compare the work against. Calls no GitHub API; when .pecot-base records a branch other than the develop branch, connects to the git remote to read the head of that branch. Read the Issue and the PRs stacked above with the official GitHub MCP',
  input: z.object({ project: PROJECT_INPUT }),
  output: SESSION_SHOW_OUTPUT,
  run: async (input, io: CommandIo) => {
    const output = createOutput<z.input<typeof SESSION_SHOW_OUTPUT>>(false, io)
    const branch = workingBranch()
    const origin = primaryRemoteRepository()
    const remote = primaryRemoteName()
    const active = activeIssueFromBranch(origin, branch)
    const development = origin === undefined ? undefined : developmentOf(origin, input.project)
    const start: Start = branch === undefined ? { kind: 'develop' } : startOf(branch, development)
    const record = start.kind === 'recorded' ? start.record : undefined
    const baseBranch = remote === undefined || development === undefined ? undefined : await (record === undefined ? developBaseOf(development, remote, output) : recordedBaseOf(record.branch, remote, output))
    if (branch !== undefined && baseBranch !== undefined && start.kind === 'unknown') output.warning(unknownStart(branch, active, start.reason))
    const stack = record?.stackedOn === undefined ? undefined : { branch: record.branch, stackedOn: issueReferenceToCliReference(record.stackedOn) }
    output.result({
      ...branch !== undefined && { branch },
      ...origin !== undefined && { repository: `${origin.owner}/${origin.repository}` },
      ...active !== undefined && { activeIssue: { reference: issueReferenceToCliReference(active) } },
      ...stack !== undefined && { stack },
      ...baseBranch !== undefined && { baseBranch },
    })

    const lines = [
      '# Session status',
      '',
      `- Branch: ${branch ?? 'unknown'}`,
      `- Repository: ${origin === undefined ? 'unknown' : `${origin.owner}/${origin.repository}`}`,
      `- Active Issue: ${active === undefined ? 'none' : issueReferenceToString(active)}`,
      `- Base branch: ${baseBranch ?? 'unknown'}`,
      ...stack === undefined ? [] : ['', '## Stack', `- branch: ${stack.branch}`, `- stacked on: ${stack.stackedOn}`],
    ]
    output.data(lines.join('\n'))
    return 0
  },
})
