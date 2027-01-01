// pr_wait。PR の CI の完了か状態の変化を、GitHub の REST API で読みながら待つ。
// 待ちを 1 回の呼び出しにするため、ツールの中で GitHub を読む（.claude/rules/pecot-workflow-tools.md の例外）
import { z } from 'zod'

import { GitHubAPIError, RateLimitStop, secondsText } from '@pecot/workflow-core/infra/github/errors.js'
import type { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { cancelledBy } from '@pecot/workflow-core/infra/process-run.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { CommandIo } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { commandHint, hinted, RUN_COLON } from '@pecot/workflow-core/commands-shared/command-hint.js'
import type { HintedText } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { kindOfFailure } from '@pecot/workflow-core/commands-shared/failure.js'
import { apiFailureMessage, createAuthenticatedGitHubClient } from '@pecot/workflow-core/commands-shared/github-client.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { WAIT_OUTCOMES, outcomeOfChecks, outcomeOfState, readChecks, readPullRequest } from '../infra/pr-status.js'
import type { Checks, PullRequestTarget, WaitMode, WaitOutcome } from '../infra/pr-status.js'
import { PULL_REQUEST_DESCRIPTION, parsePullRequestTarget } from './pull-request-target.js'

const DEFAULT_INTERVAL_SECONDS = 60
// tasks に対応するクライアントでは、待ちは task として続く
const TASK_LIMIT_SECONDS = 1500
// tasks に対応しないクライアントでは、.mcp.json の呼び出しの上限（900 秒）より前に TIMEOUT を返す
const BLOCKING_LIMIT_SECONDS = 840
const MAX_FAILURES = 3
// GitHub の公式の文書の「Rate limits for the REST API」に従い、解除の時刻が応答に無いときは、1 分から始めて 2 倍ずつ長く待つ
const FIRST_BACKOFF_MILLISECONDS = 60_000
const PR_WAIT_PATH = ['pr', 'wait']

const PR_WAIT_INPUT = z.strictObject({
  pr_ref: z.string().describe(PULL_REQUEST_DESCRIPTION),
  mode: z.enum(['ci', 'merge']).describe('ci: wait until the checks of the head commit finish. merge: wait until the pull request is merged or closed. Both also end on a conflict with the base, a removal from the merge queue and a failed check, or a workflow that failed to start, that is not in allowed_failures. A check that ran again on the same commit is judged by its last run'),
  allowed_failures: z.array(z.string()).optional().describe('Names of the checks whose failure does not end the wait, such as review. Pass the name of a check run, the context of a commit status, or the name of a workflow that can fail to start. A running check is still waited for'),
  interval_seconds: z.number().min(0.1).optional().describe(`Seconds between reads (default: ${String(DEFAULT_INTERVAL_SECONDS)})`),
  limit_seconds: z.number().min(0.1).optional().describe(`Seconds to wait before the outcome becomes TIMEOUT (default: ${String(TASK_LIMIT_SECONDS)} when the client supports MCP tasks, ${String(BLOCKING_LIMIT_SECONDS)} otherwise)`),
})

const PR_WAIT_OUTPUT = z.strictObject({
  outcome: z.enum(WAIT_OUTCOMES).describe('What ended the wait. MERGED, CLOSED, CONFLICTING (conflict with the base), DEQUEUED (removed from the merge queue), CI_FAILED (a check failed or was cancelled, or a workflow failed to start), CI_PASSED, NO_CHECKS (the head commit has no checks) or TIMEOUT'),
  pull_request: z.string().describe('The pull request that was read (owner/repo/N)'),
  workflows_failed_to_start: z.array(z.string()).optional().describe('Names of the workflows that GitHub could not start, without those in allowed_failures. Only with CI_FAILED'),
})

type WaitInput = z.output<typeof PR_WAIT_INPUT> & { readonly repo?: string | undefined }

interface WaitResult {
  readonly outcome: WaitOutcome
  readonly workflowsFailedToStart: readonly string[]
}

interface WaitPlan {
  readonly mode: WaitMode
  readonly allowedFailures: readonly string[]
  readonly intervalMilliseconds: number
  readonly limitMilliseconds: number
}

async function sleep(milliseconds: number, signal: Readonly<AbortSignal> | undefined): Promise<void> {
  if (signal?.aborted === true) throw cancelledBy(signal)
  const waiting = Promise.withResolvers<undefined>()
  const timer = setTimeout(() => {
    waiting.resolve(undefined)
  }, milliseconds)
  const onAbort = (): void => {
    if (signal !== undefined) waiting.reject(cancelledBy(signal))
  }
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    await waiting.promise
  }
  finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

/**
待ちを終える語が決まるか、上限に達するまで読み直す。GitHub の失敗が MAX_FAILURES 回続いたら、その失敗を投げる
*/
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- GitHubClient は状態を持つ
async function waitForOutcome(client: GitHubClient, target: Readonly<PullRequestTarget>, plan: Readonly<WaitPlan>, signal: Readonly<AbortSignal> | undefined): Promise<WaitResult> {
  const deadline = Date.now() + plan.limitMilliseconds
  client.limitRetriesUntil(performance.now() + plan.limitMilliseconds)
  let failures = 0
  let unknownLimits = 0
  let emptyReads = 0
  let baseline: number | undefined
  for (;;) {
    let resumeAt = Date.now() + plan.intervalMilliseconds
    try {
      const { pullRequest, queue } = await readPullRequest(client, target)
      baseline ??= queue.removed
      let outcome = outcomeOfState(pullRequest, queue, baseline)
      let checks: Checks | undefined
      if (outcome === undefined) {
        checks = await readChecks(client, target, pullRequest, plan.allowedFailures)
        emptyReads = checks.state === 'NONE' ? emptyReads + 1 : 0
        outcome = outcomeOfChecks(plan.mode, checks.state, emptyReads)
      }
      failures = 0
      unknownLimits = 0
      if (outcome !== undefined) return { outcome, workflowsFailedToStart: checks?.workflowsFailedToStart ?? [] }
      if (queue.last === 'added_to_merge_queue') baseline = queue.removed
    }
    catch (error: unknown) {
      if (error instanceof RateLimitStop) {
        unknownLimits = error.isRetryAtFromResponse ? 0 : unknownLimits + 1
        const releasedAt = error.isRetryAtFromResponse ? error.retryAt : Date.now() + FIRST_BACKOFF_MILLISECONDS * 2 ** (unknownLimits - 1)
        if (releasedAt > deadline || unknownLimits >= MAX_FAILURES) throw new RateLimitStop(releasedAt, error.isRetryAtFromResponse)
        resumeAt = Math.max(resumeAt, releasedAt)
      }
      else {
        apiFailureMessage(error)
        failures += 1
        if (failures >= MAX_FAILURES) throw error
      }
    }
    const now = Date.now()
    if (now >= deadline) return { outcome: 'TIMEOUT', workflowsFailedToStart: [] }
    await sleep(Math.min(resumeAt, deadline) - now, signal)
  }
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- zod の型を変えられない
function rateLimitText(stop: RateLimitStop, reference: string, input: WaitInput): HintedText {
  const retryAt = secondsText(stop.retryAt)
  const limit = stop.isRetryAtFromResponse
    ? `no request can be sent before ${retryAt}\nafter that time`
    : `GitHub did not return the time when it ends\nafter ${retryAt}`
  const again = commandHint(PR_WAIT_PATH, {
    pr_ref: input.pr_ref,
    mode: input.mode,
    ...input.allowed_failures !== undefined && { allowed_failures: input.allowed_failures },
    ...input.interval_seconds !== undefined && { interval_seconds: input.interval_seconds },
    ...input.limit_seconds !== undefined && { limit_seconds: input.limit_seconds },
    ...input.repo !== undefined && { repo: input.repo },
  })
  return hinted`cannot keep waiting for ${reference}: GitHub API rate limit reached; ${limit}, ${RUN_COLON}${again}`
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- zod の型を変えられない
async function runWait(input: WaitInput, io: CommandIo): Promise<0> {
  const out: Output<z.input<typeof PR_WAIT_OUTPUT>> = createOutput(false, io)
  const target = parsePullRequestTarget(input.pr_ref, input.repo, out)
  const reference = `${target.owner}/${target.repository}/${String(target.number)}`
  const limitSeconds = input.limit_seconds ?? (io.supportsTasks === true ? TASK_LIMIT_SECONDS : BLOCKING_LIMIT_SECONDS)
  const plan: WaitPlan = { mode: input.mode, allowedFailures: input.allowed_failures ?? [], intervalMilliseconds: (input.interval_seconds ?? DEFAULT_INTERVAL_SECONDS) * 1000, limitMilliseconds: limitSeconds * 1000 }
  try {
    // .env のトークンは作業ディレクトリから読むので、待つ前に読み終える
    const client = await createAuthenticatedGitHubClient(out, target.host, { usesConditionalRequests: true })
    const wait = async (): Promise<WaitResult> => await waitForOutcome(client, target, plan, io.signal)
    const { outcome, workflowsFailedToStart: workflows } = io.background === undefined ? await wait() : await io.background(wait)
    out.result({ outcome, pull_request: reference, ...workflows.length > 0 && { workflows_failed_to_start: [...workflows] } })
    out.data(workflows.length === 0 ? outcome : `${outcome}\nworkflows that failed to start: ${workflows.join(', ')}\nread their runs with actions_list of the official GitHub MCP server`)
    return 0
  }
  catch (error: unknown) {
    if (error instanceof RateLimitStop) {
      return stopWith(out, rateLimitText(error, reference, input), kindOfFailure(error))
    }
    const message = apiFailureMessage(error)
    return stopWith(out, `cannot keep waiting for ${reference}: ${message}`, error instanceof GitHubAPIError ? kindOfFailure(error) : 'github-api')
  }
}

export const order = 120

export const tool = defineTool({
  name: 'pr_wait',
  title: 'Wait for PR',
  description: 'Wait until the checks of a pull request finish (mode ci) or the pull request is merged or closed (mode merge), and return what ended the wait. Reads the pull request, its timeline and the checks of its head commit with the GitHub REST API. '
    + 'A client that supports MCP tasks gets a task at once and the outcome when the wait ends',
  input: PR_WAIT_INPUT,
  output: PR_WAIT_OUTPUT,
  run: runWait,
})
