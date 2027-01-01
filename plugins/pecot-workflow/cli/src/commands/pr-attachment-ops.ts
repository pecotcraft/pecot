// pr_attachment_render と pr_attachment_create が使う、ファイルの push と github-ops の operation の起動・待ち。
// push・起動・結果の取得を 1 回の呼び出しにするため、ツールの中で GitHub に読み書きする（.claude/rules/pecot-workflow-tools.md の例外）
import path from 'node:path'

import { GitHubAPIError, RateLimitStop } from '@pecot/workflow-core/infra/github/errors.js'
import type { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import type { CommandIo } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { commandHint } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { hinted } from '@pecot/workflow-core/domain/command-hint.js'
import { CancelledError } from '@pecot/workflow-core/domain/errors.js'
import type { FailureKind } from '@pecot/workflow-core/commands-shared/failure-kind.js'
import { kindOfFailure } from '@pecot/workflow-core/commands-shared/failure.js'
import { toolFailureMessage } from '@pecot/workflow-core/commands-shared/github-client.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { USAGE_EXIT_CODE } from '@pecot/workflow-core/commands-shared/usage-error.js'
import { AttachmentFilesError, namedFiles, pushOpsBranch } from '../infra/attachment-files.js'
import { newOpsId, runOpsOperation } from '../infra/github-ops-run.js'
import type { OpsOperation, OpsOutcome, OpsTiming } from '../infra/github-ops-run.js'

export const FILES_DESCRIPTION = 'Paths of the files (absolute, or relative to the target Git repository). Each file goes by its file name, so two files cannot share one'

interface OpsRequest {
  readonly operation: OpsOperation
  readonly cwd: string
  readonly remote: string
  readonly repository: { readonly owner: string, readonly repository: string }
  readonly files: ReadonlyMap<string, string>
  /**
  一時ブランチの名前から、operation の params を作る
  */
  readonly paramsOf: (branch: string) => Readonly<Record<string, string | number>>
  /**
  push の後に失敗したとき、失敗の結果に途中までの状態を足す。取り消しでは呼ばない
  */
  readonly reportFailure?: (branch: string, error?: unknown) => Promise<void>
}

interface OpsDone {
  readonly branch: string
  readonly outcome: Extract<OpsOutcome, { readonly kind: 'ok' }>
}

function stopOnFiles(out: Readonly<Output>, error: unknown): never {
  if (!(error instanceof AttachmentFilesError)) throw error
  return stopWith(out, error.message, 'invalid-input', USAGE_EXIT_CODE)
}

export function absoluteFiles(out: Readonly<Output>, operation: OpsOperation, cwd: string, files: readonly string[]): ReadonlyMap<string, string> {
  try {
    return namedFiles(operation, files.map(file => path.resolve(cwd, file)))
  }
  catch (error: unknown) {
    return stopOnFiles(out, error)
  }
}

/**
導入先のリポの pecot-github-ops.yml が無いか古いときに、workflow_install を案内して止める
*/
export function stopOnWorkflow(out: Readonly<Output>, code: 'workflow-missing' | 'operation-unknown', message: string, fullName: string): never {
  const install = commandHint(['workflow', 'install'], { name: 'github-ops', repo: fullName })
  return stopWith(out, code === 'workflow-missing' ? hinted`${message}\nput it there: ${install}` : hinted`${message}\nthe workflow file is older than this operation; put the current one there: ${install}`, 'repo-setting-missing')
}

function outcomeKind(operation: OpsOperation, errorKind: string | undefined): FailureKind {
  if (errorKind === 'github-rate-limit') return errorKind
  return operation === 'pr-attach' && errorKind === 'github-auth' ? errorKind : 'github-api'
}

function stopOnOutcome(out: Readonly<Output>, operation: OpsOperation, outcome: Extract<OpsOutcome, { readonly kind: 'stopped' }>, fullName: string): never {
  return outcome.code === 'workflow-missing' || outcome.code === 'operation-unknown' ? stopOnWorkflow(out, outcome.code, outcome.message, fullName) : stopWith(out, `${operation} stopped: ${outcome.message}`, outcomeKind(operation, outcome.errorKind))
}

/**
ファイルを push し、operation を起動して完了まで待つ。push の後の待ちは、作業ディレクトリと呼び出しの順番を手放して行う
*/
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- GitHubClient は状態を持つ
export async function pushAndRun(out: Readonly<Output>, io: CommandIo, client: GitHubClient, request: Readonly<OpsRequest>, timing: Readonly<OpsTiming>): Promise<OpsDone> {
  const id = newOpsId()
  let branch: string
  try {
    ({ branch } = await pushOpsBranch(request.cwd, request.remote, request.operation, id, request.files, io.signal))
  }
  catch (error: unknown) {
    if (!(error instanceof AttachmentFilesError)) throw error
    return stopWith(out, error.message, 'git-unresolved')
  }
  const run = async (): Promise<OpsOutcome> => await runOpsOperation(client, request.repository, { operation: request.operation, requestId: id, params: request.paramsOf(branch) }, timing, io.signal)
  let outcome: OpsOutcome
  try {
    outcome = io.background === undefined ? await run() : await io.background(run)
  }
  catch (error: unknown) {
    if (!(error instanceof CancelledError)) await request.reportFailure?.(branch, error)
    throw error
  }
  if (outcome.kind === 'ok') return { branch, outcome }
  await request.reportFailure?.(branch)
  return stopOnOutcome(out, request.operation, outcome, `${request.repository.owner}/${request.repository.repository}`)
}

export function stopOnApiFailure(out: Readonly<Output>, operation: OpsOperation, error: unknown): never {
  const message = toolFailureMessage(error)
  return stopWith(out, `${operation} stopped: ${message}`, error instanceof GitHubAPIError || error instanceof RateLimitStop ? kindOfFailure(error) : 'github-api')
}
