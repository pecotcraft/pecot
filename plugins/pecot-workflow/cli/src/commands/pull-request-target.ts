// PR を指す入力（pr_ref）を、GitHub を読むツールの対象にする。参照の形に加えて、PR の URL も受ける
import { PR_REFERENCE_DESCRIPTION, parseReference } from '@pecot/workflow-core/commands-shared/pr-reference.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { primaryRemote } from './pr-preflight.js'
import type { PullRequestTarget } from '../infra/pr-status.js'

const PULL_REQUEST_URL = /^https?:\/\/(?<host>[^/]+)\/(?<owner>[^/]+)\/(?<repository>[^/]+)\/pull\/(?<number>\d+)\/?$/u

export const PULL_REQUEST_DESCRIPTION = `${PR_REFERENCE_DESCRIPTION}, or the URL of the pull request`

export interface HostedPullRequest extends PullRequestTarget {
  /**
  PR の URL の host。参照の形で受けたときは、作業ディレクトリの remote の host。どちらも無ければ undefined（github.com）
  */
  readonly host: string | undefined
}

export function parsePullRequestTarget(reference: string, globalRepository: string | undefined, out: Readonly<Output>): HostedPullRequest {
  const groups = PULL_REQUEST_URL.exec(reference)?.groups
  if (groups === undefined) return { ...parseReference(reference, globalRepository, out), host: primaryRemote(process.cwd())?.location?.host }
  const parsed = parseReference(`${groups['owner'] ?? ''}/${groups['repository'] ?? ''}/${groups['number'] ?? ''}`, globalRepository, out)
  return { ...parsed, host: groups['host'] }
}
