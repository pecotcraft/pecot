// 導入先のリポの pecot-github-ops.yml の operation を REST API で起動し、実行の完了を待って、job のログの PECOT_RESULT を読む
import { randomInt } from 'node:crypto'

import { jsonField, tryParseJsonText } from '@pecot/workflow-core/domain/json.js'
import type { JsonObject } from '@pecot/workflow-core/domain/json.js'
import type { JsonValue } from '@pecot/workflow-core/domain/python-format.js'
import { GitHubNotFoundError } from '@pecot/workflow-core/infra/github/errors.js'
import type { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { asArray, asObject } from '@pecot/workflow-core/infra/github/payload.js'
import { repositoryPath } from '@pecot/workflow-core/infra/github/rest-path.js'
import { cancelledBy } from '@pecot/workflow-core/infra/process-run.js'

export const WORKFLOW_FILE = 'pecot-github-ops.yml'
const RESULT_PREFIX = 'PECOT_RESULT '
const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'
const ID_LENGTH = 8
const RUNS_PER_PAGE = 30
// 開始していない実行の名前は、run-name ではなくワークフローの名前になる
const UNSTARTED_RUN_NAME = 'pecot github-ops'
const LOG_TIMEOUT_MILLISECONDS = 30_000
// この版から、起動の応答が実行の ID を含む。GitHub Enterprise Server の 3.20 までは対応していない
const RUN_ID_API_VERSION = '2026-03-10'
const DISPATCH_LIMIT = 3

export type OpsOperation = 'pr-attach' | 'markdown-render'

export interface OpsRepository {
  readonly owner: string
  readonly repository: string
}

export interface OpsTiming {
  /**
  実行の一覧と状態を読み直す間隔
  */
  readonly pollMilliseconds: number
  /**
  実行に job が作成されるまで待つ時間。過ぎると、GitHub が開始しない実行とみなして起動し直す
  */
  readonly startMilliseconds: number
  /**
  最初の起動から実行の完了までの上限
  */
  readonly limitMilliseconds: number
}

export const DEFAULT_OPS_TIMING: OpsTiming = { pollMilliseconds: 5000, startMilliseconds: 60 * 1000, limitMilliseconds: 10 * 60 * 1000 }

/**
operation の結果。stopped は先へ進めない理由で、message は英語の文、errorKind は operation が返した失敗の種類
*/
export type OpsOutcome
  = | { readonly kind: 'ok', readonly result: JsonObject, readonly runUrl: string }
    | { readonly kind: 'stopped', readonly code: 'workflow-missing' | 'operation-unknown' | 'run-not-found' | 'run-not-started' | 'timeout' | 'operation-failed' | 'result-missing', readonly message: string, readonly runUrl?: string, readonly errorKind?: string }

type Client = Readonly<GitHubClient>

/**
一時ブランチと request_id に使う、短い一意の値
*/
export function newOpsId(): string {
  return Array.from({ length: ID_LENGTH }, () => ID_ALPHABET.charAt(randomInt(ID_ALPHABET.length))).join('')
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
job のログから PECOT_RESULT の行の JSON を読む。行の先頭の時刻は読み飛ばす。無ければ undefined
*/
export function parseOpsResult(log: string): JsonObject | undefined {
  for (const line of log.split('\n')) {
    const start = line.indexOf(RESULT_PREFIX)
    if (start === -1) continue
    const parsed = tryParseJsonText(line.slice(start + RESULT_PREFIX.length).trim())
    if (parsed !== undefined && typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) return asObject(parsed)
  }
  return undefined
}

interface Dispatch {
  readonly operation: OpsOperation
  readonly requestId: string
  readonly params: JsonObject
}

function workflowPath(repository: Readonly<OpsRepository>): string {
  return `${repositoryPath(repository.owner, repository.repository)}/actions/workflows/${WORKFLOW_FILE}`
}

// REST の値のうち、文字列と数だけを文にする
function textOf(value: JsonValue | undefined): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}

function runNameOf({ operation, requestId }: Readonly<Dispatch>): string {
  return `${UNSTARTED_RUN_NAME} ${operation} ${requestId}`
}

function isNamed(run: JsonObject, name: string): boolean {
  return run['name'] === name || run['display_title'] === name
}

function isUnnamed(run: JsonObject): boolean {
  return (run['display_title'] ?? run['name']) === UNSTARTED_RUN_NAME
}

async function listRuns(client: Client, repository: Readonly<OpsRepository>): Promise<readonly JsonObject[]> {
  const listed = await client.restObject('GET', `${workflowPath(repository)}/runs`, { params: { event: 'workflow_dispatch', per_page: RUNS_PER_PAGE } })
  return asArray(listed['workflow_runs']).map(run => asObject(run))
}

// GitHub は job のログを、署名付きの URL への 302 で返す。client はリダイレクトをたどらないので、Location を認証なしで読む
async function readJobLog(client: Client, target: string, signal: Readonly<AbortSignal> | undefined): Promise<string | undefined> {
  const response = await client.restRequest('GET', target)
  if (response.isSuccess) return response.text
  const location = response.header('location')
  if (location === undefined || response.statusCode !== 302) return undefined
  const timeout = AbortSignal.timeout(LOG_TIMEOUT_MILLISECONDS)
  const followed = await fetch(location, { signal: signal === undefined ? timeout : AbortSignal.any([timeout, signal]) })
  return followed.ok ? await followed.text() : undefined
}

async function readResult(client: Client, repository: Readonly<OpsRepository>, runId: JsonValue | undefined, signal: Readonly<AbortSignal> | undefined): Promise<JsonObject | undefined> {
  const base = repositoryPath(repository.owner, repository.repository)
  const jobs = await client.restObject('GET', `${base}/actions/runs/${textOf(runId)}/jobs`, { params: { per_page: RUNS_PER_PAGE } })
  const executed = asArray(jobs['jobs']).filter(job => jsonField(job, 'conclusion') !== 'skipped')
  for (const job of executed) {
    const log = await readJobLog(client, `${base}/actions/jobs/${textOf(jsonField(job, 'id'))}/logs`, signal)
    const result = log === undefined ? undefined : parseOpsResult(log)
    if (result !== undefined) return result
  }
  return undefined
}

function stoppedBy(result: JsonObject | undefined, runUrl: string): OpsOutcome {
  if (result === undefined) return { kind: 'stopped', code: 'result-missing', message: `the run finished without a ${RESULT_PREFIX.trim()} line in its job logs: ${runUrl}`, runUrl }
  const error = asObject(result['error'])
  const errorKind = textOf(error['kind']) || 'other'
  return { kind: 'stopped', code: 'operation-failed', message: `${errorKind}: ${textOf(error['message']) || 'the operation failed'} (${runUrl})`, runUrl, errorKind }
}

type Stopped = Extract<OpsOutcome, { readonly kind: 'stopped' }>

interface Waiting {
  readonly client: Client
  readonly repository: Readonly<OpsRepository>
  readonly dispatch: Readonly<Dispatch>
  readonly timing: Readonly<OpsTiming>
  readonly signal: Readonly<AbortSignal> | undefined
  /**
  起動するブランチ
  */
  readonly reference: string
}

function runPath(repository: Readonly<OpsRepository>, id: string): string {
  return `${repositoryPath(repository.owner, repository.repository)}/actions/runs/${id}`
}

function timedOut({ timing, dispatch }: Readonly<Waiting>, runUrl: string): Stopped {
  const message = `the run did not finish within ${String(timing.limitMilliseconds / 1000)} seconds: ${runUrl}`
  const note = dispatch.operation === 'pr-attach' ? '\nthe run is still in progress, and the images can still be attached later' : ''
  return { kind: 'stopped', code: 'timeout', message: `${message}${note}`, runUrl }
}

async function outcomeOf(waiting: Readonly<Waiting>, run: JsonObject): Promise<OpsOutcome> {
  const runUrl = textOf(run['html_url'])
  const result = await readResult(waiting.client, waiting.repository, run['id'], waiting.signal)
  return result?.['ok'] === true ? { kind: 'ok', result: asObject(result['result']), runUrl } : stoppedBy(result, runUrl)
}

async function findRun(client: Client, repository: Readonly<OpsRepository>, name: string): Promise<JsonObject | undefined> {
  const runs = await listRuns(client, repository)
  return runs.find(run => isNamed(run, name))
}

// 起動の要求が作成した可能性のある実行。開始していない実行は名前で区別できないので、要求の後に作成されたものをすべて返す
async function findDispatched({ client, repository, dispatch }: Readonly<Waiting>, sentAfter: number): Promise<readonly JsonObject[]> {
  const runs = await listRuns(client, repository)
  const named = runs.filter(run => isNamed(run, runNameOf(dispatch)))
  return named.length > 0 ? named : runs.filter(run => isUnnamed(run) && Date.parse(textOf(run['created_at'])) >= sentAfter)
}

// 実行は遅れて一覧に現れることがあるので、無ければ時間を空けてもう一度読み取る
async function findCompletedDispatch(waiting: Readonly<Waiting>, sentAfter: number): Promise<readonly JsonObject[] | undefined> {
  let runs = await findDispatched(waiting, sentAfter)
  if (runs.length === 0) {
    await sleep(waiting.timing.startMilliseconds, waiting.signal)
    runs = await findDispatched(waiting, sentAfter)
  }
  return runs.length === 0 ? undefined : runs
}

interface Started {
  readonly kind: 'started'
  /**
  起動の応答の本文。起動の要求が一時的なエラーになり、一覧で実行を見つけたときは無い
  */
  readonly text?: string
  /**
  一覧で見つけた実行
  */
  readonly found: readonly JsonObject[]
}

// GitHub が起動を受け付けなければ、止まる理由を返す
async function start(waiting: Readonly<Waiting>, apiVersion?: string): Promise<Stopped | Started> {
  const { client, repository, dispatch } = waiting
  const fullName = `${repository.owner}/${repository.repository}`
  const inputs = { operation: dispatch.operation, request_id: dispatch.requestId, params: JSON.stringify(dispatch.params) }
  const started = await client.mutateOnce<Awaited<ReturnType<Client['restRequest']>> | readonly JsonObject[]>(
    async beforeRetry => await client.restRequest('POST', `${workflowPath(repository)}/dispatches`, { json: { ref: waiting.reference, inputs }, apiVersion, beforeRetry }),
    async sentAfter => await findCompletedDispatch(waiting, sentAfter),
  )
  if (!('statusCode' in started)) return { kind: 'started', found: started }
  if (started.statusCode === 404) return { kind: 'stopped', code: 'workflow-missing', message: `${fullName} has no ${WORKFLOW_FILE} on its default branch` }
  if (started.statusCode === 422) return { kind: 'stopped', code: 'operation-unknown', message: `the ${WORKFLOW_FILE} of ${fullName} did not accept the operation ${dispatch.operation} (${started.text.trim()})` }
  if (!started.isSuccess) client.handleHttpError(started)
  return { kind: 'started', text: started.text, found: [] }
}

// 起動の応答が実行の ID を含まない GitHub Enterprise Server では、実行を名前で探す
async function runByName(waiting: Readonly<Waiting>): Promise<OpsOutcome> {
  const { client, repository, dispatch, timing } = waiting
  const deadline = Date.now() + timing.limitMilliseconds
  client.limitRetriesUntil(performance.now() + timing.limitMilliseconds)
  const started = await start(waiting)
  if (started.kind === 'stopped') return started
  const name = runNameOf(dispatch)
  let run: JsonObject | undefined
  for (;;) {
    run = run === undefined ? await findRun(client, repository, name) : await client.restObject('GET', runPath(repository, textOf(run['id'])))
    if (run?.['status'] === 'completed') return await outcomeOf(waiting, run)
    if (Date.now() >= deadline) {
      return run === undefined
        ? { kind: 'stopped', code: 'run-not-found', message: `no run named "${name}" appeared in ${repository.owner}/${repository.repository} within ${String(timing.limitMilliseconds / 1000)} seconds` }
        : timedOut(waiting, textOf(run['html_url']))
    }
    await sleep(timing.pollMilliseconds, waiting.signal)
  }
}

interface DispatchedRun {
  readonly id: string
  readonly url: string
  readonly dispatchedAt: number
  /**
  false なら、別の起動で作成された可能性がある。開始した後に、実行の名前で確認する
  */
  isIdentified: boolean
  isForeign: boolean
  hasStarted: boolean
  failure: Stopped | undefined
}

async function hasJobs(waiting: Readonly<Waiting>, target: string): Promise<boolean> {
  const listed = await waiting.client.restObject('GET', `${target}/jobs`, { params: { per_page: 1 } })
  return asArray(listed['jobs']).length > 0
}

async function dispatchRun(waiting: Readonly<Waiting>): Promise<readonly DispatchedRun[] | Stopped> {
  const started = await start(waiting, RUN_ID_API_VERSION)
  if (started.kind === 'stopped') return started
  const dispatchedAt = Date.now()
  if (started.text === undefined) {
    return started.found.map(run => ({
      id: textOf(run['id']),
      url: textOf(run['html_url']),
      dispatchedAt,
      isIdentified: isNamed(run, runNameOf(waiting.dispatch)),
      isForeign: false,
      hasStarted: false,
      failure: undefined,
    }))
  }
  const body = tryParseJsonText(started.text)
  const id = body === undefined ? '' : textOf(jsonField(body, 'workflow_run_id'))
  return id === ''
    ? { kind: 'stopped', code: 'run-not-found', message: `GitHub accepted the ${waiting.dispatch.operation} operation but returned no run id` }
    : [{ id, url: textOf(jsonField(body, 'html_url')), dispatchedAt, isIdentified: true, isForeign: false, hasStarted: false, failure: undefined }]
}

// 開始した実行の名前で、この起動が作成した実行かを判定する。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- 判定の結果を書き込む
function identify(dispatched: DispatchedRun, run: JsonObject, name: string): void {
  if (dispatched.isIdentified) return
  dispatched.isIdentified = isNamed(run, name)
  dispatched.isForeign = !dispatched.isIdentified && (run['status'] === 'completed' || !isUnnamed(run))
}

// 起動の直後は 404 になることがあるので、開始を確かめる前の 404 は、開始されていない実行として扱う。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- 開始を確かめた結果を書き込む
async function readRun(waiting: Readonly<Waiting>, dispatched: DispatchedRun): Promise<JsonObject | undefined> {
  const target = runPath(waiting.repository, dispatched.id)
  try {
    const run = await waiting.client.restObject('GET', target)
    identify(dispatched, run, runNameOf(waiting.dispatch))
    if (dispatched.isForeign) return undefined
    // runner を待つ実行も queued だが、job がある
    dispatched.hasStarted ||= run['status'] !== 'queued' || await hasJobs(waiting, target)
    return run
  }
  catch (error: unknown) {
    if (error instanceof GitHubNotFoundError && !dispatched.hasStarted) return undefined
    throw error
  }
}

// 成功した実行があれば、その結果を返す。失敗した実行は failure に残す。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- 失敗した結果を書き込む
async function firstSuccess(waiting: Readonly<Waiting>, runs: readonly DispatchedRun[]): Promise<OpsOutcome | undefined> {
  for (const dispatched of runs) {
    if (dispatched.failure !== undefined || dispatched.isForeign) continue
    const run = await readRun(waiting, dispatched)
    if (run?.['status'] !== 'completed') continue
    const outcome = await outcomeOf(waiting, run)
    if (outcome.kind === 'ok') return outcome
    dispatched.failure = outcome
  }
  return undefined
}

function neverStarted(timing: Readonly<OpsTiming>, runs: readonly Readonly<DispatchedRun>[]): Stopped {
  const reason = `GitHub did not start any of the ${String(runs.length)} runs of ${WORKFLOW_FILE}`
  const waited = `no job appeared within ${String(timing.startMilliseconds / 1000)} seconds of each dispatch`
  const urls = runs.map(run => run.url).join(', ')
  return { kind: 'stopped', code: 'run-not-started', message: `${reason}: ${waited}. GitHub can still start them later: ${urls}` }
}

// GitHub は、作成した実行を長い時間開始しないことがある。開始されなければ起動し直し、起動したすべての実行を読む
async function runById(waiting: Readonly<Waiting>): Promise<OpsOutcome> {
  const { timing } = waiting
  const deadline = Date.now() + timing.limitMilliseconds
  waiting.client.limitRetriesUntil(performance.now() + timing.limitMilliseconds)
  const found: DispatchedRun[] = []
  let dispatchCount = 0
  for (;;) {
    const success = await firstSuccess(waiting, found)
    if (success !== undefined) return success
    const runs = found.filter(run => !run.isForeign)
    const started = runs.filter(run => run.hasStarted)
    const [failure] = started.map(run => run.failure)
    if (failure !== undefined && started.every(run => run.failure !== undefined)) return failure
    const isOverdue = Date.now() - (runs.at(-1)?.dispatchedAt ?? 0) >= timing.startMilliseconds
    if (isOverdue && started.length === 0) {
      if (dispatchCount === DISPATCH_LIMIT) return neverStarted(timing, runs)
      const dispatched = await dispatchRun(waiting)
      if ('kind' in dispatched) return dispatched
      dispatchCount += 1
      found.push(...dispatched.filter(run => found.every(known => known.id !== run.id)))
      continue
    }
    if (Date.now() >= deadline) return started[0] === undefined ? neverStarted(timing, runs) : timedOut(waiting, started[0].url)
    await sleep(timing.pollMilliseconds, waiting.signal)
  }
}

/**
operation を既定のブランチで起動し、完了を待って結果を返す。GitHub の失敗は handleHttpError の例外、取り消しは CancelledError
*/
export async function runOpsOperation(client: Client, repository: Readonly<OpsRepository>, dispatch: Readonly<Dispatch>, timing: Readonly<OpsTiming>, signal?: Readonly<AbortSignal>): Promise<OpsOutcome> {
  const described = await client.restObject('GET', repositoryPath(repository.owner, repository.repository))
  const reference = described['default_branch']
  const waiting: Waiting = { client, repository, dispatch, timing, signal, reference: typeof reference === 'string' ? reference : 'main' }
  return client.host === 'github.com' || client.host.endsWith('.ghe.com') ? await runById(waiting) : await runByName(waiting)
}
