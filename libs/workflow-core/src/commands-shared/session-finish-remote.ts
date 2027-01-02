/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- GitHubClient は内部の状態を持つ */
// pecot-actions の session-finish の本体。マージされた PR の Issue を閉じる。
import { describeApiError } from '../domain/api-error-detail.js'
import { extractIssueNumberFromBranch } from '../domain/branch-name.js'
import { isEpicIssue } from '../domain/issue-kind.js'
import { extractClosingIssueNumbers } from '../domain/pull-request.js'
import { isSameRepository } from '../domain/repository-resolver.js'
import type { RepositoryReference } from '../domain/repository-resolver.js'
import type { GitHubClient } from '../infra/github/index.js'
import { TransportFailure } from '../infra/github/client.js'
import { GitHubAPIError, GitHubNotFoundError, isClosedByAnotherRequest } from '../infra/github/errors.js'
import type { PullRequestForFinish } from '../infra/github/pulls.js'
import { stopWith } from './command-stop.js'
import { kindOfFailure } from './failure.js'
import { createGitHubClient, requireRemainingRequests } from './github-client.js'
import { settle } from './output.js'
import type { Output } from './output.js'
import { isPositive } from './pr-reference.js'

/**
マージ済みの PR と、それを読んだクライアント
*/
export interface MergedPullRequest {
  readonly client: GitHubClient
  readonly pr: PullRequestForFinish
  readonly location: RepositoryReference
}

/**
PR を読み、マージ済みでなければ止める
*/
export async function requireMergedPullRequest(out: Readonly<Output>, host: string, location: Readonly<RepositoryReference & { readonly number: number }>): Promise<MergedPullRequest> {
  let client: GitHubClient
  let pr: PullRequestForFinish
  try {
    client = createGitHubClient(out, host)
    await requireRemainingRequests(client)
    pr = await client.getPullRequestForFinish(location.owner, location.repository, location.number)
  }
  catch (error: unknown) {
    if (error instanceof GitHubNotFoundError) return stopWith(out, `PR not found: ${location.owner}/${location.repository}/${String(location.number)}`, 'github-not-found')
    if (error instanceof GitHubAPIError) return stopWith(out, error.message, kindOfFailure(error))
    throw error
  }
  if (pr.state !== 'MERGED') stopWith(out, `PR #${String(location.number)} is not merged yet (state: ${pr.state}); merge it on GitHub first`, 'pr-state')
  return { client, pr, location: { owner: location.owner, repository: location.repository } }
}

/**
PR が閉じる Issue の番号。GitHub はキーワードを既定ブランチ宛ての PR でだけ解釈するので、そのときは closing issues だけを使う
*/
export function collectClosingIssueNumbers(pr: Readonly<PullRequestForFinish>, location: RepositoryReference, host: string): Set<number> {
  const numbers = new Set<number>(pr.closing_issues.filter(issue => isSameRepository(issue, location)).map(issue => issue.number))
  if (pr.base_ref !== pr.default_branch) {
    for (const number of extractClosingIssueNumbers(pr.body, location, host)) numbers.add(number)
  }
  const branchNumber = extractIssueNumberFromBranch(pr.head_ref)
  if (isPositive(branchNumber)) numbers.add(branchNumber)
  return numbers
}

type ClosingTarget = 'epic' | 'closed' | 'open' | 'not-found' | 'failed'

// GitHub のエラーと接続の失敗。レート制限（RateLimitStop）は含めず、残りの要求を送信せずに終了させる
function isRequestFailure(error: unknown): error is GitHubAPIError | TransportFailure {
  return error instanceof GitHubAPIError || error instanceof TransportFailure
}

// Issue の種類と状態を読み取る。番号が PR の番号のときも、GitHub は Issue が無いと応答する
async function readTarget(client: GitHubClient, location: RepositoryReference, number: number, out: Readonly<Output>): Promise<ClosingTarget> {
  try {
    const kind = await client.getIssueKind(location.owner, location.repository, number)
    if (isEpicIssue(kind)) return 'epic'
    return kind.state === 'CLOSED' ? 'closed' : 'open'
  }
  catch (error: unknown) {
    if (error instanceof GitHubNotFoundError) return 'not-found'
    if (!isRequestFailure(error)) throw error
    out.warning(`reading Issue #${String(number)} failed: ${describeApiError(error)}; not closed`)
    return 'failed'
  }
}

// 読み取った後の 404 は、権限の不足でも返るので、失敗にする
async function closeIssue(client: GitHubClient, location: RepositoryReference, number: number, out: Readonly<Output>): Promise<'closed' | 'failed'> {
  try {
    await client.closeIssue(location.owner, location.repository, number)
    out.done({ verb: 'close', target: `Issue #${String(number)}` })
    return 'closed'
  }
  catch (error: unknown) {
    if (!isRequestFailure(error)) throw error
    if (error instanceof GitHubAPIError && isClosedByAnotherRequest(error)) {
      out.done({ verb: 'unchanged', target: `Issue #${String(number)} (already closed)` })
      return 'closed'
    }
    out.warning(`closing Issue #${String(number)} failed: ${describeApiError(error)}`)
    return 'failed'
  }
}

// 閉じる要求を送信しない Issue の行
function reportUntouched(out: Readonly<Output>, number: number, target: 'epic' | 'closed' | 'not-found'): void {
  if (target === 'closed') settle(out, { verb: 'unchanged', target: `Issue #${String(number)} (already closed)` })
  else settle(out, { verb: 'skip', target: `closing Issue #${String(number)} (${target === 'epic' ? 'Epic' : 'not found'})` })
}

/**
マージされた PR の Issue を閉じ、GitHub のエラーで閉じられなかった Issue の番号を返す。host は、本文の URL のキーワードを読み取る GitHub のホスト
*/
export async function closeIssuesOfPullRequest(out: Readonly<Output>, host: string, merged: Readonly<MergedPullRequest>): Promise<readonly number[]> {
  const { client, pr, location } = merged
  const numbers = [...collectClosingIssueNumbers(pr, location, host)].toSorted((a, b) => a - b)
  const open: number[] = []
  const failed: number[] = []
  for (const number of numbers) {
    const target = await readTarget(client, location, number, out)
    if (target === 'open') open.push(number)
    else if (target === 'failed') failed.push(number)
    else reportUntouched(out, number, target)
  }
  out.count('Issues to close', open.length)
  for (const number of open) {
    if (await closeIssue(client, location, number, out) === 'failed') failed.push(number)
  }
  return failed.toSorted((a, b) => a - b)
}
