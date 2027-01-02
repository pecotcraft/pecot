// session_start。作業の Issue と、ブランチの作成元（.pecot-base）を手元に記録し、作業ディレクトリを作る。GitHub を読まず書かない
import { z } from 'zod'

import { ReferenceParseError, parseIssueReference } from '@pecot/workflow-core/domain/reference-parser.js'
import type { IssueReference } from '@pecot/workflow-core/domain/reference-parser.js'
import { repositoryFullName } from '@pecot/workflow-core/domain/repository-resolver.js'
import type { RepositoryReference } from '@pecot/workflow-core/domain/repository-resolver.js'
import { FLAG_PECOT_BASE } from '@pecot/workflow-core/domain/state.js'
import { listRemotes, preferredRemotes, resolveCommit } from '@pecot/workflow-core/infra/git.js'
import { OsError, toOsError } from '@pecot/workflow-core/infra/os-error.js'
import { WORK_DIR } from '@pecot/workflow-core/infra/paths.js'
import { issuePath } from '@pecot/workflow-core/commands-shared/issue-shared.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { commandHint, hinted, placeholder, RUN } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { otherRepository } from '@pecot/workflow-core/commands-shared/repository-match.js'
import { USAGE_EXIT_CODE } from '@pecot/workflow-core/commands-shared/usage-error.js'
import { ensureWorkDirectory, removeFlag, writeBaseRecord, writeSessionTitle } from '../infra/state-store.js'

const START_PATH = ['session', 'start']

const SESSION_START_OUTPUT = z.strictObject({
  repository: z.string().describe('Repository of the work Issue (owner/repo)'),
  base: z.string().describe('Base branch the branch starts from'),
  stackedOn: z.int().optional().describe('Issue number whose branch this one is stacked on (omitted when not stacked)'),
  issue: z.string().describe('Work Issue (owner/repo/N)'),
  workDirectory: z.string().describe('Absolute path of the directory for the check results of the Issue'),
})

const SESSION_START_INPUT = z.strictObject({
  issue_ref: z.string().describe('Work Issue (owner/repo/123)'),
  base: z.string().min(1).describe('Base branch the branch was created from, without the remote name (base in the link-branch result)'),
  sha: z.string().refine(value => /^(?:[\da-f]{40}|[\da-f]{64})$/u.test(value), 'a full commit SHA').describe('Commit the branch was created from (sha in the link-branch result)'),
  stacked_on: z.string().optional().describe('Prerequisite Issue the branch stacks on (owner/repo/N, stacked_on in the branch_check result; omitted when not stacked)'),
})

function parseReference(out: Readonly<Output>, value: string, field: string): IssueReference {
  try {
    return parseIssueReference(value)
  }
  catch (error: unknown) {
    if (!(error instanceof ReferenceParseError)) throw error
    return stopWith(out, `${field}: ${error.message}`, 'invalid-input', USAGE_EXIT_CODE)
  }
}

function stopOnOtherRepository(out: Readonly<Output>, target: RepositoryReference): void {
  const other = otherRepository(process.cwd(), target)
  if (other === undefined) return
  const name = repositoryFullName(target)
  stopWith(out, hinted`issue_ref: the repository of the work Issue (${name}) differs from the git remote of the directory (${repositoryFullName(other)})\n${RUN} ${commandHint(START_PATH, { directory: placeholder(`path of a clone of ${name}`) })}`, 'invalid-input', USAGE_EXIT_CODE)
}

// `origin/main` という名前のブランチも作れるので、主の remote から取得したブランチにその名前があれば止めない
function stopOnRemoteName(out: Readonly<Output>, base: string): void {
  const remotes = listRemotes() ?? []
  const [primary] = preferredRemotes(remotes)
  const named = remotes.find(remote => base.startsWith(`${remote}/`))
  if (primary === undefined || named === undefined || resolveCommit(process.cwd(), `refs/remotes/${primary}/${base}`) !== undefined) return
  stopWith(out, hinted`base: ${base} has the name of the remote ${named}; give only the branch name\n${RUN} ${commandHint(START_PATH, { base: base.slice(named.length + 1) })}`, 'invalid-input', USAGE_EXIT_CODE)
}

function saveOrStop<T>(out: Readonly<Output>, action: string, save: () => T): T {
  try {
    return save()
  }
  catch (error: unknown) {
    const failure = toOsError(error)
    if (!(failure instanceof OsError)) throw error
    return stopWith(out, `could not ${action}: ${failure.message}`, 'other')
  }
}

export const order = 70

export const tool = defineTool({
  name: 'session_start',
  title: 'Record Issue branch',
  openWorld: false,
  writes: { destructive: true, idempotent: true },
  description: 'Record the start of the work on an Issue: the Issue, and the branch and commit the work branch was created from. Replaces the previous record in the worktree, and creates the directory for the check results of the Issue (.pecot/work/<N>)',
  input: SESSION_START_INPUT,
  output: SESSION_START_OUTPUT,
  run: (input, io) => {
    const out = createOutput<z.input<typeof SESSION_START_OUTPUT>>(false, io)
    const issue = parseReference(out, input.issue_ref, 'issue_ref')
    const stackedOn = input.stacked_on === undefined ? undefined : parseReference(out, input.stacked_on, 'stacked_on')
    const { owner, repository } = issue.repository
    stopOnOtherRepository(out, issue.repository)
    stopOnRemoteName(out, input.base)
    // 途中で失敗したときに、前の作業の作成元が新しい Issue の記録として残らないよう、先に消す
    saveOrStop(out, 'record the work Issue', () => {
      removeFlag(FLAG_PECOT_BASE)
      writeSessionTitle(issue.number)
    })
    out.result({ repository: repositoryFullName(issue.repository), issue: issuePath(owner, repository, issue.number) })
    saveOrStop(out, 'record the base', () => {
      writeBaseRecord({ branch: input.base, sha: input.sha, stackedOn })
    })
    out.result({ base: input.base, ...stackedOn !== undefined && { stackedOn: stackedOn.number } })
    const workDirectory = saveOrStop(out, 'create the work directory', () => ensureWorkDirectory(issue.number))
    out.done({ verb: 'create', target: `work directory ${WORK_DIR}/${String(issue.number)}/` })
    out.result({ workDirectory })
    return Promise.resolve(0)
  },
})
