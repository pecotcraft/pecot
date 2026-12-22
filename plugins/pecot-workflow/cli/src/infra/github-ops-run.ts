// 導入先のリポの pecot-github-ops.yml の operation を REST API で起動し、実行の完了を待って、job のログの PECOT_RESULT を読む
import { randomInt } from 'node:crypto'

import { jsonField, tryParseJsonText } from '@pecot/workflow-core/domain/json.js'
import type { JsonObject } from '@pecot/workflow-core/domain/json.js'
import type { JsonValue } from '@pecot/workflow-core/domain/python-format.js'
import type { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { asArray, asObject } from '@pecot/workflow-core/infra/github/payload.js'
import { repositoryPath } from '@pecot/workflow-core/infra/github/rest-path.js'
import { cancelledBy } from '@pecot/workflow-core/infra/process-run.js'

const WORKFLOW_FILE = 'pecot-github-ops.yml'
const RESULT_PREFIX = 'PECOT_RESULT '
const ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'
const ID_LENGTH = 8
const RUNS_PER_PAGE = 30
const LOG_TIMEOUT_MILLISECONDS = 30_000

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
  起動から実行の完了までの上限
  */
  readonly limitMilliseconds: number
}

export const DEFAULT_OPS_TIMING: OpsTiming = { pollMilliseconds: 5000, limitMilliseconds: 10 * 60 * 1000 }

/**
operation の結果。stopped は先へ進めない理由で、message は英語の文
*/
export type OpsOutcome
  = | { readonly kind: 'ok', readonly result: JsonObject, readonly runUrl: string }
    | { readonly kind: 'stopped', readonly code: 'workflow-missing' | 'operation-unknown' | 'run-not-found' | 'timeout' | 'operation-failed' | 'result-missing', readonly message: string, readonly runUrl?: string }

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

async function findRun(client: Client, repository: Readonly<OpsRepository>, name: string): Promise<JsonObject | undefined> {
  const listed = await client.restObject('GET', `${workflowPath(repository)}/runs`, { params: { event: 'workflow_dispatch', per_page: RUNS_PER_PAGE } })
  const run = asArray(listed['workflow_runs']).find(candidate => jsonField(candidate, 'name') === name || jsonField(candidate, 'display_title') === name)
  return run === undefined ? undefined : asObject(run)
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
  return { kind: 'stopped', code: 'operation-failed', message: `${textOf(error['kind']) || 'other'}: ${textOf(error['message']) || 'the operation failed'} (${runUrl})`, runUrl }
}

/**
operation を既定のブランチで起動し、完了を待って結果を返す。GitHub の失敗は handleHttpError の例外、取り消しは CancelledError
*/
export async function runOpsOperation(client: Client, repository: Readonly<OpsRepository>, dispatch: Readonly<Dispatch>, timing: Readonly<OpsTiming>, signal?: Readonly<AbortSignal>): Promise<OpsOutcome> {
  const fullName = `${repository.owner}/${repository.repository}`
  const described = await client.restObject('GET', repositoryPath(repository.owner, repository.repository))
  const reference = described['default_branch']
  const inputs = { operation: dispatch.operation, request_id: dispatch.requestId, params: JSON.stringify(dispatch.params) }
  const started = await client.restRequest('POST', `${workflowPath(repository)}/dispatches`, { json: { ref: typeof reference === 'string' ? reference : 'main', inputs } })
  if (started.statusCode === 404) return { kind: 'stopped', code: 'workflow-missing', message: `${fullName} has no ${WORKFLOW_FILE} on its default branch` }
  if (started.statusCode === 422) return { kind: 'stopped', code: 'operation-unknown', message: `the ${WORKFLOW_FILE} of ${fullName} did not accept the operation ${dispatch.operation} (${started.text.trim()})` }
  if (!started.isSuccess) client.handleHttpError(started)

  const name = `pecot github-ops ${dispatch.operation} ${dispatch.requestId}`
  const deadline = Date.now() + timing.limitMilliseconds
  let run: JsonObject | undefined
  for (;;) {
    run = run === undefined ? await findRun(client, repository, name) : await client.restObject('GET', `${repositoryPath(repository.owner, repository.repository)}/actions/runs/${textOf(run['id'])}`)
    if (run?.['status'] === 'completed') break
    if (Date.now() >= deadline) {
      const runUrl = run === undefined ? undefined : textOf(run['html_url'])
      return runUrl === undefined
        ? { kind: 'stopped', code: 'run-not-found', message: `no run named "${name}" appeared in ${fullName} within ${String(timing.limitMilliseconds / 1000)} seconds` }
        : { kind: 'stopped', code: 'timeout', message: `the run did not finish within ${String(timing.limitMilliseconds / 1000)} seconds: ${runUrl}`, runUrl }
    }
    await sleep(timing.pollMilliseconds, signal)
  }
  const runUrl = textOf(run['html_url'])
  const result = await readResult(client, repository, run['id'], signal)
  return result?.['ok'] === true ? { kind: 'ok', result: asObject(result['result']), runUrl } : stoppedBy(result, runUrl)
}
