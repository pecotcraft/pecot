// pr_attachment_render と pr_attachment_create が使う、ファイルの push と github-ops の operation の起動・待ち。
// push・起動・結果の取得を 1 回の呼び出しにするため、ツールの中で GitHub に読み書きする（.claude/rules/pecot-workflow-tools.md の例外）
import path from 'node:path'

import { GitHubAPIError } from '@pecot/workflow-core/infra/github/errors.js'
import type { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import type { CommandIo } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { commandHint } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { hinted } from '@pecot/workflow-core/domain/command-hint.js'
import { kindOfFailure } from '@pecot/workflow-core/commands-shared/failure.js'
import { apiFailureMessage } from '@pecot/workflow-core/commands-shared/github-client.js'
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

function stopOnOutcome(out: Readonly<Output>, operation: OpsOperation, outcome: Extract<OpsOutcome, { readonly kind: 'stopped' }>, fullName: string): never {
  const install = commandHint(['workflow', 'install'], { name: 'github-ops', repo: fullName })
  if (outcome.code === 'workflow-missing') return stopWith(out, hinted`${outcome.message}\nput it there: ${install}`, 'repo-setting-missing')
  if (outcome.code === 'operation-unknown') return stopWith(out, hinted`${outcome.message}\nthe workflow file is older than this operation; put the current one there: ${install}`, 'repo-setting-missing')
  return stopWith(out, `${operation} stopped: ${outcome.message}`, 'github-api')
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
  const outcome = io.background === undefined ? await run() : await io.background(run)
  return outcome.kind === 'stopped' ? stopOnOutcome(out, request.operation, outcome, `${request.repository.owner}/${request.repository.repository}`) : { branch, outcome }
}

export function stopOnApiFailure(out: Readonly<Output>, operation: OpsOperation, error: unknown): never {
  const message = apiFailureMessage(error)
  return stopWith(out, `${operation} stopped: ${message}`, error instanceof GitHubAPIError ? kindOfFailure(error) : 'github-api')
}
