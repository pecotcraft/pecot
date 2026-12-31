/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は mutable */
// GitHub のテストダブルが返す、PR と GitHub Actions の実行の状態。読み取りの回と経過時間で状態を進める
import type { World } from '@cucumber/cucumber'

import type { RecordedRequest, ResponseRule, ResponseSpec } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'

const HEAD_SHA = '1111111111111111111111111111111111111111'
const SECOND = 1000
const FIRST_START = Date.parse('2026-01-01T00:00:00Z')
const READS = 1000

export type JobState = 'queued' | 'running' | 'success' | 'failure' | 'cancelled'

export interface WorkflowRun {
  readonly workflow: string
  readonly event: string
  // 同じワークフローの何回目の実行か
  readonly attempt: number
  readonly state: JobState | 'startup_failure'
  readonly jobs: readonly { readonly name: string, readonly state: JobState }[]
}

export interface Snapshot {
  readonly pull: Readonly<Record<string, unknown>>
  readonly events: readonly string[]
  readonly runs: readonly WorkflowRun[]
}

/**
read は 1 から始まる読み取りの回、elapsed は最初の要求からの経過時間（ミリ秒）
*/
export interface Moment {
  readonly read: number
  readonly elapsed: number
}

type Change = (snapshot: Snapshot, moment: Moment) => Snapshot

export interface PullRequestDouble {
  readonly changes: Change[]
  readonly rules: readonly ResponseRule[]
  /**
  応答を差し替える処理。undefined を返すと、PR の状態の応答を返す
  */
  readonly overrides: ((moment: Moment) => ResponseSpec | undefined)[]
  // 最後に応答した状態
  last: Snapshot | undefined
}

const OPEN: Snapshot = { pull: { state: 'open', merged: false, mergeable: true }, events: [], runs: [] }

function statusOf(state: WorkflowRun['state']): { readonly status: string, readonly conclusion?: string } {
  if (state === 'queued') return { status: 'queued' }
  return state === 'running' ? { status: 'in_progress' } : { status: 'completed', conclusion: state }
}

function startOf(run: WorkflowRun): string {
  return new Date(FIRST_START + run.attempt * SECOND).toISOString().replace('.000Z', 'Z')
}

function workflowIdOf(runs: readonly WorkflowRun[], run: WorkflowRun): number {
  return 100 + runs.findIndex(({ workflow }) => workflow === run.workflow)
}

function runsBody(runs: readonly WorkflowRun[]): Record<string, unknown> {
  const listed = runs.map((run, index) => ({
    id: 1000 + index, name: run.workflow, path: `.github/workflows/${run.workflow}.yml`, head_sha: HEAD_SHA, event: run.event,
    workflow_id: workflowIdOf(runs, run), check_suite_id: 2000 + index, ...statusOf(run.state), run_started_at: startOf(run),
  }))
  return { total_count: listed.length, workflow_runs: listed }
}

function checksBody(runs: readonly WorkflowRun[]): Record<string, unknown> {
  const listed = runs.flatMap((run, index) => run.jobs.map(({ name, state }) => ({
    name, head_sha: HEAD_SHA, ...statusOf(state), started_at: startOf(run), check_suite: { id: 2000 + index }, app: { slug: 'github-actions' },
  })))
  return { total_count: listed.length, check_runs: listed }
}

/**
PR の状態を応答する。1 回の読み取りは、timeline の要求で始まる
*/
export function createPullRequestDouble(repository: string, number: number): PullRequestDouble {
  const timeline = `/repos/${repository}/issues/${String(number)}/timeline`
  let startedAt: number | undefined
  const momentOf = (requests: readonly RecordedRequest[]): Moment => {
    startedAt ??= Date.now()
    return { read: requests.filter(request => request.type === 'rest' && request.path === timeline).length, elapsed: Date.now() - startedAt }
  }
  const answer = (path: string, bodyOf: (snapshot: Snapshot) => unknown): ResponseRule => ({
    match: { method: 'GET', path },
    respond: (requests) => {
      const moment = momentOf(requests)
      const replaced = double.overrides.map(override => override(moment)).find(spec => spec !== undefined)
      if (replaced !== undefined) return replaced
      let snapshot = OPEN
      for (const change of double.changes) snapshot = change(snapshot, moment)
      double.last = snapshot
      return { status: 200, body: bodyOf(snapshot) }
    },
    times: READS,
  })
  const commit = `/repos/${repository}/commits/${HEAD_SHA}`
  const double: PullRequestDouble = {
    changes: [],
    rules: [
      answer(timeline, ({ events }) => events.map(event => ({ event }))),
      answer(`/repos/${repository}/pulls/${String(number)}`, ({ pull }) => ({ number, head: { sha: HEAD_SHA }, ...pull })),
      answer(`/repos/${repository}/actions/runs`, ({ runs }) => runsBody(runs)),
      answer(`${commit}/check-runs`, ({ runs }) => checksBody(runs)),
      answer(`${commit}/status`, () => ({ state: 'pending', statuses: [] })),
    ],
    overrides: [],
    last: undefined,
  }
  return double
}

/**
チェックが 1 つの実行。チェックの状態を、実行の状態にする
*/
export function singleCheck(workflow: string, name: string, state: JobState, attempt = 1): WorkflowRun {
  return { workflow, event: 'pull_request', attempt, state, jobs: [{ name, state }] }
}

export function addRun(run: WorkflowRun | ((moment: Moment) => WorkflowRun)): Change {
  return (snapshot, moment) => ({ ...snapshot, runs: [...snapshot.runs, typeof run === 'function' ? run(moment) : run] })
}

/**
read 回目の読み取りから、PR の値と timeline の出来事を変更する
*/
export function changePull(read: number, pull: Readonly<Record<string, unknown>>, events: readonly string[] = []): Change {
  return (snapshot, moment) => moment.read < read ? snapshot : { ...snapshot, pull: { ...snapshot.pull, ...pull }, events: [...snapshot.events, ...events] }
}

const DOUBLES = new WeakMap<World, PullRequestDouble>()

export function findPullRequestDouble(world: World): PullRequestDouble | undefined {
  return DOUBLES.get(world)
}

export function setPullRequestDouble(world: World, double: PullRequestDouble): void {
  DOUBLES.set(world, double)
}
