// pr_wait が PR の状態を REST で読み、待ちを終える語を決める。クラウドのプロキシが GraphQL を遮断するので、REST だけで読む
import { jsonField } from '@pecot/workflow-core/domain/json.js'
import type { JsonObject } from '@pecot/workflow-core/domain/json.js'
import type { JsonValue } from '@pecot/workflow-core/domain/python-format.js'
import type { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { asArray, asObject } from '@pecot/workflow-core/infra/github/payload.js'
import { encodePathSegment, repositoryPath } from '@pecot/workflow-core/infra/github/rest-path.js'

// eslint-disable-next-line no-restricted-syntax -- 配列から型を作るための as const
export const WAIT_OUTCOMES = ['MERGED', 'CLOSED', 'CONFLICTING', 'DEQUEUED', 'CI_FAILED', 'CI_PASSED', 'NO_CHECKS', 'TIMEOUT'] as const
export type WaitOutcome = typeof WAIT_OUTCOMES[number]
export type WaitMode = 'ci' | 'merge'

export interface PullRequestTarget {
  readonly owner: string
  readonly repository: string
  readonly number: number
}

/**
head の commit のチェックを 1 つにまとめた状態。NONE は、チェックが 1 つも報告されていない
*/
export type ChecksState = 'NONE' | 'FAILURE' | 'PENDING' | 'SUCCESS'

/**
merge queue の出入り。removed は、queue から外れた回数
*/
export interface QueueState {
  readonly removed: number
  readonly last: string | undefined
  readonly isMerged: boolean
}

const PASSING_CONCLUSIONS = new Set<JsonValue | undefined>(['success', 'neutral', 'skipped'])
const FAILED_STATUS_STATES = new Set<JsonValue | undefined>(['failure', 'error'])
// head にチェックの無い回がこの数だけ続いたら、CI の無いリポとみなす
const MAX_EMPTY_READS = 3
const PAGE_SIZE = 100

type Client = Readonly<GitHubClient>

// Link ヘッダの rel="next" をたどって全ページを読み、ページの中身をつなぐ
async function readPages(client: Client, target: string, contentOf: (page: JsonValue) => JsonValue | undefined, parameters: Readonly<Record<string, string>> = {}): Promise<readonly JsonValue[]> {
  const items: JsonValue[] = []
  let response = await client.restRequest('GET', target, { params: { ...parameters, per_page: PAGE_SIZE } })
  for (;;) {
    if (!response.isSuccess) client.handleHttpError(response)
    const page = contentOf(response.json())
    items.push(...asArray(page))
    const next = response.links.get('next')
    if (next === undefined) return items
    response = await client.restRequest('GET', next.url)
  }
}

/**
head の commit の、GitHub Actions の実行・check run・commit status の一覧
*/
export interface CheckLists {
  readonly workflowRuns: readonly JsonValue[]
  readonly checkRuns: readonly JsonValue[]
  readonly statuses: readonly JsonValue[]
}

export interface Checks {
  readonly state: ChecksState
  /**
  開始に失敗し、失敗を許可されていない workflow の名前
  */
  readonly workflowsFailedToStart: readonly string[]
}

function isCompleted(run: JsonValue): boolean {
  return jsonField(run, 'status') === 'completed'
}

// 承認を待つ実行は、status が completed になる
function isWaitingRun(workflowRun: JsonValue): boolean {
  return !isCompleted(workflowRun) || jsonField(workflowRun, 'conclusion') === 'action_required'
}

// 開始の時刻の無い実行はまだ開始していないので、最も新しいものとして扱う
function startOf(run: JsonValue, name: string): number {
  const time = jsonField(run, name)
  return typeof time === 'string' ? Date.parse(time) : Infinity
}

// 同じキーのうち、開始の時刻が最も後のものだけを残す
function latestOf(items: readonly JsonValue[], startName: string, keyOf: (item: JsonValue) => string): readonly JsonValue[] {
  const latest = new Map<string, JsonValue>()
  for (const item of items) {
    const key = keyOf(item)
    const found = latest.get(key)
    if (found === undefined || startOf(item, startName) >= startOf(found, startName)) latest.set(key, item)
  }
  return [...latest].map(([, item]) => item)
}

function workflowKeyOf(workflowRun: JsonValue): string {
  return JSON.stringify([jsonField(workflowRun, 'workflow_id'), jsonField(workflowRun, 'event')])
}

/**
チェックの一覧から、まとめた状態を決める。combined status の state は、status が 0 件でも pending なので使わない。
同じ commit で再び実行したチェックは、gh pr checks と同じく、workflow・event・名前ごとに後の実行だけを使う
*/
export function checksOf({ workflowRuns, checkRuns, statuses }: CheckLists, allowedFailures: readonly string[] = []): Checks {
  const isFailure = (name: JsonValue | undefined): boolean => typeof name !== 'string' || !allowedFailures.includes(name)
  const runBySuite = new Map(workflowRuns.map(run => [jsonField(run, 'check_suite_id'), run]))
  const runOf = (checkRun: JsonValue): JsonValue | undefined => runBySuite.get(jsonField(jsonField(checkRun, 'check_suite'), 'id'))
  const latestRuns = latestOf(workflowRuns, 'run_started_at', workflowKeyOf)
  const waitingWorkflows = new Set(latestRuns.filter(run => isWaitingRun(run)).map(run => workflowKeyOf(run)))
  // GitHub Actions 以外の App の check run には実行が無いので、すべて残す
  const latestChecks = [
    ...checkRuns.filter(checkRun => runOf(checkRun) === undefined),
    ...latestOf(checkRuns.filter(checkRun => runOf(checkRun) !== undefined), 'started_at', checkRun => JSON.stringify([workflowKeyOf(runOf(checkRun) ?? ''), jsonField(checkRun, 'name')])),
  ]
  // 後の実行が残っている workflow では、前の実行の失敗を数えない
  const isReplaced = (checkRun: JsonValue): boolean => {
    const run = runOf(checkRun)
    return run !== undefined && waitingWorkflows.has(workflowKeyOf(run)) && !latestRuns.includes(run)
  }
  const workflowsFailedToStart = latestRuns.filter(run => jsonField(run, 'conclusion') === 'startup_failure').map(run => jsonField(run, 'name')).filter(name => isFailure(name)).map(String)
  const hasFailedCheck = latestChecks.some(checkRun => isCompleted(checkRun) && !PASSING_CONCLUSIONS.has(jsonField(checkRun, 'conclusion')) && isFailure(jsonField(checkRun, 'name')) && !isReplaced(checkRun))
  const hasFailedStatus = statuses.some(status => FAILED_STATUS_STATES.has(jsonField(status, 'state')) && isFailure(jsonField(status, 'context')))
  if (hasFailedCheck || hasFailedStatus || workflowsFailedToStart.length > 0) return { state: 'FAILURE', workflowsFailedToStart }
  const isWaiting = workflowRuns.some(run => !isCompleted(run))
    || waitingWorkflows.size > 0
    || latestChecks.some(checkRun => !isCompleted(checkRun))
    || statuses.some(status => jsonField(status, 'state') === 'pending')
  if (isWaiting) return { state: 'PENDING', workflowsFailedToStart }
  return { state: checkRuns.length === 0 && statuses.length === 0 ? 'NONE' : 'SUCCESS', workflowsFailedToStart }
}

/**
timeline の出来事から、merge queue の出入りを読む。REST の PR には queue の欄が無い
*/
export function queueStateOf(timeline: readonly JsonValue[]): QueueState {
  const names = timeline.map(item => jsonField(item, 'event'))
  const events = names.filter(name => name === 'added_to_merge_queue' || name === 'removed_from_merge_queue')
  const last = events.at(-1)
  return {
    removed: events.filter(name => name === 'removed_from_merge_queue').length,
    last: typeof last === 'string' ? last : undefined,
    isMerged: names.includes('merged'),
  }
}

/**
PR の状態で待ちを終える語。同じ回に複数が当てはまるときは、上から先に返す。
コンフリクトを直すと CI は動き直すので、CI の失敗より先にする。timeline と PR は別の endpoint なので、PR が open でも timeline の merged をマージとみなす
*/
export function outcomeOfState(pullRequest: JsonObject, queue: Readonly<QueueState>, baseline: number): WaitOutcome | undefined {
  if (queue.isMerged || pullRequest['merged'] === true) return 'MERGED'
  if (pullRequest['state'] === 'closed') return 'CLOSED'
  if (pullRequest['mergeable'] === false) return 'CONFLICTING'
  if (queue.removed > baseline && queue.last === 'removed_from_merge_queue') return 'DEQUEUED'
  return undefined
}

/**
チェックの状態で待ちを終える語。merge の待ちは、CI の失敗だけで終える
*/
export function outcomeOfChecks(mode: WaitMode, state: ChecksState, emptyReads: number): WaitOutcome | undefined {
  if (state === 'FAILURE') return 'CI_FAILED'
  if (mode !== 'ci') return undefined
  if (state === 'SUCCESS') return 'CI_PASSED'
  return emptyReads >= MAX_EMPTY_READS ? 'NO_CHECKS' : undefined
}

export interface PullRequestReading {
  readonly pullRequest: JsonObject
  readonly queue: QueueState
}

/**
timeline と PR を読む。マージでは merged の後に removed_from_merge_queue が並ぶので、timeline を先に読み、マージを queue からの外れと取り違えない
*/
export async function readPullRequest(client: Client, target: Readonly<PullRequestTarget>): Promise<PullRequestReading> {
  const base = repositoryPath(target.owner, target.repository)
  const queue = queueStateOf(await readPages(client, `${base}/issues/${String(target.number)}/timeline`, page => page))
  const pullRequest = await client.restObject('GET', `${base}/pulls/${String(target.number)}`)
  return { pullRequest, queue }
}

/**
head の commit のチェックを読む。workflow の実行を後に読むと、2 つの読み取りの間に完了した job の失敗を見落とすので、先に読む
*/
export async function readChecks(client: Client, target: Readonly<PullRequestTarget>, pullRequest: JsonObject, allowedFailures: readonly string[]): Promise<Checks> {
  const sha = jsonField(pullRequest['head'], 'sha')
  if (typeof sha !== 'string') return { state: 'NONE', workflowsFailedToStart: [] }
  const base = repositoryPath(target.owner, target.repository)
  const commit = `${base}/commits/${encodePathSegment(sha)}`
  const workflowRuns = await readPages(client, `${base}/actions/runs`, page => asObject(page)['workflow_runs'], { head_sha: sha })
  const checkRuns = await readPages(client, `${commit}/check-runs`, page => asObject(page)['check_runs'], { filter: 'latest' })
  const statuses = await readPages(client, `${commit}/status`, page => asObject(page)['statuses'])
  return checksOf({ workflowRuns, checkRuns, statuses }, allowedFailures)
}
