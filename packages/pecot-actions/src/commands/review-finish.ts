/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- GitHubClient は内部の状態を持つ */
// review-finish の本体。自動レビューが止まったときと、指摘の一覧を投稿せずに終了したときだけ、PR にコメントを 1 つ書く。
import { z } from 'zod'

import { isJsonObject, jsonField } from '@pecot/workflow-core/domain/json.js'
import { stripFrontmatter, stripLeadingHtmlComment } from '@pecot/workflow-core/domain/frontmatter.js'
import { decideReviewFinish, hasNotPostedMarker, hasPostedFindings, hasStoppedMarker, notPostedMarker, renderReviewNotPosted, renderReviewStopped, stoppedMarker, stopLocationOf, willReviewOnPush } from '@pecot/workflow-core/domain/review-finish.js'
import { isWritePermission } from '@pecot/workflow-core/domain/write-permission.js'
import type { ExecutionReading, FinishDecision, FinishInput, IssueCommentRecord, ReviewCommentReading, RunIdentity, StopLocation, StoppedLocation } from '@pecot/workflow-core/domain/review-finish.js'
import type { JsonObject } from '@pecot/workflow-core/domain/json.js'
import type { JsonValue } from '@pecot/workflow-core/domain/python-format.js'
import type { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { GitHubAPIError } from '@pecot/workflow-core/infra/github/errors.js'
import type { CommandIo } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { hinted, inputNameHint } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { kindOfFailure } from '@pecot/workflow-core/commands-shared/failure.js'
import { createGitHubClient, requireRemainingRequests } from '@pecot/workflow-core/commands-shared/github-client.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Operation, Output } from '@pecot/workflow-core/commands-shared/output.js'
import { parseReference } from '@pecot/workflow-core/commands-shared/pr-reference.js'
import { serverHost } from '../infra/server-host.js'
import { nonEmpty, readExecutionFile } from './execution-file.js'
import REVIEW_NOT_POSTED_TEMPLATE from '../templates/review-not-posted.md?raw'
import REVIEW_STOPPED_TEMPLATE from '../templates/review-stopped.md?raw'

const PATH = ['review', 'finish']
const DEFAULT_TRIGGER_PHRASE = '@pecotbot review'

type SkipReason = 'job-succeeded' | 'workflow-mismatch' | 'findings-posted' | 'closed' | 'already-written' | 'actor-without-write'

function skipText(reason: SkipReason): string {
  switch (reason) {
    case 'job-succeeded': { return 'the job succeeded' }
    case 'workflow-mismatch': { return 'the workflow file differs from the default branch, so the action skipped the review; a review started by a comment does not run on this PR either' }
    case 'findings-posted': { return 'the review posted its list of findings' }
    case 'closed': { return 'the PR is closed' }
    case 'already-written': { return 'this run already posted one' }
    case 'actor-without-write': { return 'the actor has no write permission' }
  }
}

/**
review-finish の action の入力。キーは action の input の名前の - を _ にしたもの
*/
export const REVIEW_FINISH_INPUT = z.strictObject({
  pr_ref: z.string(),
  job_status: z.enum(['success', 'failure', 'cancelled']),
  execution_file: z.string().optional(),
  since: z.string().optional(),
  review_outcome: z.enum(['success', 'failure', 'cancelled', 'skipped']),
  // Claude Code が動かなかった run では空
  review_conclusion: z.string(),
  review_has_token: z.enum(['true', 'false']),
})

type Input = z.output<typeof REVIEW_FINISH_INPUT>
type FinishOutput = Output

interface Target {
  readonly owner: string
  readonly repository: string
  readonly number: number
}

function displayOf(target: Readonly<Target>): string {
  return `PR ${target.owner}/${target.repository}#${String(target.number)}`
}

function parseSince(out: FinishOutput, since: string | undefined): Date | undefined {
  // ワークフローの出力が空のときも、指摘の一覧を不明として書く
  const value = nonEmpty(since)
  if (value === undefined) return undefined
  const time = Date.parse(value)
  if (Number.isNaN(time)) stopWith(out, hinted`${inputNameHint(PATH, 'since')} is not an ISO 8601 time: ${value}`, 'invalid-input')
  return new Date(time)
}

function finishInputOf(input: Readonly<Input>): FinishInput {
  const absent: ExecutionReading = { kind: 'absent' }
  return {
    jobStatus: input.job_status,
    reviewOutcome: input.review_outcome,
    reviewConclusion: input.review_conclusion.trim(),
    hasToken: input.review_has_token === 'true',
    execution: input.job_status === 'failure' ? readExecutionFile(input.execution_file) : absent,
  }
}

function runIdentity(): RunIdentity | undefined {
  const runId = nonEmpty(process.env['GITHUB_RUN_ID'])
  return runId === undefined ? undefined : { runId, attempt: nonEmpty(process.env['GITHUB_RUN_ATTEMPT']) ?? '1' }
}

type CommentKind = 'stopped-review' | 'missing-findings'

function skip(out: FinishOutput, target: Readonly<Target>, reason: SkipReason, kind: CommentKind = 'stopped-review'): void {
  const line: Operation = { verb: 'skip', target: `${kind} comment on ${displayOf(target)} (${skipText(reason)})` }
  out.done(line)
}

async function readOrStop<T>(out: FinishOutput, what: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  }
  catch (error: unknown) {
    if (!(error instanceof GitHubAPIError)) throw error
    return stopWith(out, `could not read ${what}: ${error.message}`, kindOfFailure(error))
  }
}

// 読めないときは書く側に倒す。止まったことが PR に残らないほうが困る
async function canActorWrite(out: FinishOutput, client: GitHubClient, target: Readonly<Target>): Promise<boolean> {
  const actor = nonEmpty(process.env['GITHUB_ACTOR'])
  // claude-code-action の checkWritePermissions と同じく、名前が [bot] で終わる起動者は API を読まずに書ける側とみなす
  if (actor === undefined || actor.endsWith('[bot]')) return true
  try {
    return isWritePermission(await client.getCollaboratorPermission(target.owner, target.repository, actor))
  }
  catch (error: unknown) {
    if (!(error instanceof GitHubAPIError)) throw error
    out.warning(`could not read the permission of ${actor}: ${error.message}`)
    return true
  }
}

function reviewCommentOf(value: JsonValue): ReviewCommentReading {
  const body = jsonField(value, 'body')
  const createdAt = jsonField(value, 'created_at')
  return { body: typeof body === 'string' ? body : '', createdAt: typeof createdAt === 'string' ? createdAt : '' }
}

async function stopLocation(out: FinishOutput, client: GitHubClient, target: Readonly<Target>, since: Date | undefined): Promise<StopLocation> {
  if (since === undefined) return 'unknown'
  const comments = await readOrStop(out, `the review comments of ${displayOf(target)}`, async () => await client.listPullRequestReviewComments(target.owner, target.repository, target.number))
  return stopLocationOf(comments.filter(comment => isJsonObject(comment)).map(comment => reviewCommentOf(comment)), since)
}

async function stoppedLocation(out: FinishOutput, client: GitHubClient, target: Readonly<Target>, since: Date | undefined, comments: readonly Readonly<IssueCommentRecord>[]): Promise<StoppedLocation> {
  const isListPosted = since !== undefined && hasPostedFindings(comments, since)
  return isListPosted ? 'after-findings' : await stopLocation(out, client, target, since)
}

async function readComments(out: FinishOutput, client: GitHubClient, target: Readonly<Target>): Promise<readonly IssueCommentRecord[]> {
  return await readOrStop(out, `the comments of ${displayOf(target)}`, async () => await client.listIssueCommentRecords(target.owner, target.repository, target.number))
}

function triggerPhrase(): string {
  return nonEmpty(process.env['PECOT_REVIEW_TRIGGER_PHRASE']) ?? DEFAULT_TRIGGER_PHRASE
}

function renderBody(decision: Extract<FinishDecision, { action: 'write' }>, location: StoppedLocation, run: RunIdentity | undefined): string {
  const templateBody = stripLeadingHtmlComment(stripFrontmatter(REVIEW_STOPPED_TEMPLATE))
  const body = renderReviewStopped(templateBody, {
    next: decision.next,
    location,
    triggerPhrase: triggerPhrase(),
    ...run !== undefined && { run },
  })
  return body
}

// プロジェクトの設定を読まない。ホストはワークフローの動く GitHub
function makeDefaultClient(out: FinishOutput): GitHubClient {
  try {
    return createGitHubClient(out, serverHost())
  }
  catch (error: unknown) {
    if (!(error instanceof GitHubAPIError)) throw error
    return stopWith(out, error.message, kindOfFailure(error))
  }
}

interface Comment {
  readonly label: string
  readonly body: string
  /**
  投稿が完了したかを判定する、本文の中の文字列
  */
  readonly marker: string
}

async function findPosted(client: GitHubClient, target: Readonly<Target>, marker: string): Promise<JsonObject | undefined> {
  const comments = await client.listIssueComments(target.owner, target.repository, target.number)
  return comments.filter(comment => isJsonObject(comment)).find((comment) => {
    const body = comment['body']
    return typeof body === 'string' && body.includes(marker)
  })
}

async function post(out: FinishOutput, client: GitHubClient, target: Readonly<Target>, { label, body, marker }: Readonly<Comment>): Promise<void> {
  let comment
  try {
    comment = await client.addIssueComment(target.owner, target.repository, target.number, body, async () => await findPosted(client, target, marker))
  }
  catch (error: unknown) {
    if (!(error instanceof GitHubAPIError)) throw error
    return stopWith(out, `could not create a comment on ${displayOf(target)}: ${error.message}`, kindOfFailure(error))
  }
  out.done({ verb: 'create', target: `${label} on ${displayOf(target)}` })
  const url = jsonField(comment, 'html_url')
  if (typeof url === 'string') out.data(url)
}

// レビューは成功で終了した。今回の指摘の一覧が PR に無ければ、無いことを知らせるコメントを書く
async function reportMissingFindings(out: FinishOutput, client: GitHubClient, target: Readonly<Target>, since: Date | undefined): Promise<void> {
  const comments = await readComments(out, client, target)
  if (hasPostedFindings(comments, since)) {
    skip(out, target, 'findings-posted', 'missing-findings')
    return
  }
  const run = runIdentity()
  if (run !== undefined && hasNotPostedMarker(comments, run)) {
    skip(out, target, 'already-written', 'missing-findings')
    return
  }
  const body = renderReviewNotPosted(stripLeadingHtmlComment(stripFrontmatter(REVIEW_NOT_POSTED_TEMPLATE)), {
    location: await stopLocation(out, client, target, since),
    isReviewedOnPush: willReviewOnPush(comments),
    triggerPhrase: triggerPhrase(),
    ...run !== undefined && { run },
  })
  await post(out, client, target, { label: 'missing-findings comment', body, marker: run === undefined ? body.trim() : notPostedMarker(run) })
}

async function finish(out: FinishOutput, input: Readonly<Input>): Promise<void> {
  const since = parseSince(out, input.since)
  const target = parseReference(input.pr_ref, undefined, out)
  const decision = decideReviewFinish(finishInputOf(input))
  if (decision.action === 'skip') {
    skip(out, target, decision.reason)
    return
  }

  const client = makeDefaultClient(out)
  await requireRemainingRequests(client)
  const state = await readOrStop(out, displayOf(target), async () => await client.getPullRequestState(target.owner, target.repository, target.number))
  if (state !== 'open') {
    skip(out, target, 'closed', decision.action === 'check-findings' ? 'missing-findings' : 'stopped-review')
    return
  }
  if (decision.action === 'check-findings') {
    await reportMissingFindings(out, client, target, since)
    return
  }
  if (decision.shouldCheckActor && !await canActorWrite(out, client, target)) {
    skip(out, target, 'actor-without-write')
    return
  }
  const run = runIdentity()
  const comments = await readComments(out, client, target)
  if (run !== undefined && hasStoppedMarker(comments, run)) {
    skip(out, target, 'already-written')
    return
  }
  const location = await stoppedLocation(out, client, target, since, comments)
  const body = renderBody(decision, location, run)
  await post(out, client, target, { label: `stopped-review comment (${decision.result})`, body, marker: run === undefined ? body.trim() : stoppedMarker(run) })
}

/**
自動レビューの後始末。レビューが止まったか、指摘の一覧を投稿せずに終了したら、PR にコメントを 1 つ書く
*/
export async function runReviewFinish(input: Readonly<Input>, io: CommandIo): Promise<number> {
  await finish(createOutput(false, io), input)
  return 0
}
