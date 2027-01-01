/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World と SDK の型は mutable */
// PR の状態とチェックを待つツールの step
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'

import { Given, Then, When, type World } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../tools/scenario-runs/src/cucumber/assert/world.js'
import { createWorkflowPull, unfinishedJobs } from '../../../../../tools/scenario-runs/src/cucumber-github/workflows.js'

import { createDoubleSandbox, hasDoubles } from './doubles.js'
import { startGithubReadRelay } from './github-relay.js'
import { callTool, resultOf, stateOf } from './pr-tools.js'
import { addRun, changePull, createPullRequestDouble, findPullRequestDouble, setPullRequestDouble, singleCheck } from './pull-request-double.js'
import type { JobState, Moment, PullRequestDouble, WorkflowRun } from './pull-request-double.js'

const SECOND = 1000
const MINUTE = 60 * SECOND
const INTERVAL_SECONDS = 0.2
// 待ちが終わらない不具合を、step の時間切れの前に検出する上限
const LIMIT_SECONDS = 10
const CI_MILLISECONDS = 2 * SECOND
// GitHub Actions の job が、次の job の作成の前に完了する時間を含めて読み取る間隔
const GITHUB_INTERVAL_SECONDS = 1
const REPOSITORY = 'acme/app'

function doubleOf(world: World): PullRequestDouble {
  const found = findPullRequestDouble(world)
  if (found !== undefined) return found
  const double = createPullRequestDouble(REPOSITORY, 7)
  setPullRequestDouble(world, double)
  const state = stateOf(world)
  if (hasDoubles(world)) state.sandbox = createDoubleSandbox(world, 'github.com')
  state.rules.push(...double.rules)
  state.input = { pr_ref: `https://github.com/${REPOSITORY}/pull/7`, interval_seconds: INTERVAL_SECONDS, limit_seconds: LIMIT_SECONDS }
  return double
}

// 経過時間で完了する CI
function runningCi({ elapsed }: Moment): WorkflowRun {
  return singleCheck('ci', 'ci-result', elapsed < CI_MILLISECONDS ? 'running' : 'success')
}

Given('GitHub に、CI が実行中の PR がある', function (this: World) {
  doubleOf(this).changes.push(addRun(runningCi))
})

Given('PR の CI が、実行中になっている', function (this: World) {
  doubleOf(this).changes.push(addRun(runningCi))
})

Given('PR の CI が、成功している', function (this: World) {
  doubleOf(this).changes.push(addRun(singleCheck('ci', 'ci-result', 'success')))
})

Given('PR の CI が、失敗している', function (this: World) {
  doubleOf(this).changes.push(addRun(singleCheck('ci', 'ci-result', 'failure')))
})

const CHECK_STATES = new Map<string, JobState>([['失敗している', 'failure'], ['実行中になっている', 'running'], ['成功している', 'success']])

function checkState(text: string): JobState {
  const state = CHECK_STATES.get(text)
  if (state === undefined) throw new Error(`チェックの状態がありません: ${text}`)
  return state
}

Given(/^PR のチェック `(\w+)` が、(失敗している|実行中になっている|成功している)$/u, function (this: World, name: string, state: string) {
  const run = singleCheck(name, name, checkState(state))
  doubleOf(this).changes.push(addRun(run))
})

Given('PR のチェック `test` が、マージの待ちの間に失敗する', function (this: World) {
  doubleOf(this).changes.push(addRun(({ read }) => singleCheck('test', 'test', read === 1 ? 'running' : 'failure')))
})

Given('PR のチェック `sync` が取り消され、再び実行されていない', function (this: World) {
  doubleOf(this).changes.push(addRun(singleCheck('board-sync', 'sync', 'cancelled')))
})

Given('PR の `deploy` のワークフローが、開始に失敗している', function (this: World) {
  doubleOf(this).changes.push(addRun({ workflow: 'deploy', event: 'pull_request', attempt: 1, state: 'startup_failure', jobs: [] }))
})

Given('`main` への PR が、マージの待ちの間に `main` とコンフリクトする', function (this: World) {
  doubleOf(this).changes.push(changePull(2, { mergeable: false }))
})

Given('`main` への PR が、`main` とコンフリクトしている', function (this: World) {
  doubleOf(this).changes.push(changePull(1, { mergeable: false }))
})

Given('merge queue にある PR が、マージの待ちの間に merge queue から外れる', function (this: World) {
  doubleOf(this).changes.push(changePull(1, {}, ['added_to_merge_queue']), changePull(2, {}, ['removed_from_merge_queue']))
})

Given('PR が、待ちの開始の前に merge queue から外れている', function (this: World) {
  doubleOf(this).changes.push(changePull(1, {}, ['added_to_merge_queue', 'removed_from_merge_queue']))
})

Given('PR が、マージの待ちの間にマージされる', function (this: World) {
  doubleOf(this).changes.push(changePull(2, { state: 'closed', merged: true }, ['merged']))
})

Given('PR が、CI の完了の待ちの間に、マージされずに閉じられる', function (this: World) {
  doubleOf(this).changes.push(changePull(2, { state: 'closed' }, ['closed']))
})

const PIPELINE: readonly WorkflowRun[] = [
  { ...singleCheck('ci', 'test', 'running') },
  { ...singleCheck('ci', 'test', 'success'), state: 'running' },
  { ...singleCheck('ci', 'test', 'success'), state: 'running', jobs: [{ name: 'test', state: 'success' }, { name: 'deploy', state: 'running' }] },
  { ...singleCheck('ci', 'test', 'success'), jobs: [{ name: 'test', state: 'success' }, { name: 'deploy', state: 'success' }] },
]

// first は、最初の読み取りで返す段階。読み取りごとに 1 段階進める
function pipelineFrom(first: number): (moment: Moment) => WorkflowRun {
  return ({ read }) => {
    const run = PIPELINE.at(Math.min(first + read - 1, PIPELINE.length - 1))
    if (run === undefined) throw new Error('CI の段階がありません')
    return run
  }
}

Given('PR の CI が、`test` の成功の後に `deploy` を実行する', function (this: World) {
  doubleOf(this).changes.push(addRun(pipelineFrom(0)))
})

Given('`test` が成功し、`deploy` のチェックがまだ作成されていない', function (this: World) {
  const { changes } = doubleOf(this)
  changes.splice(0, changes.length, addRun(pipelineFrom(1)))
})

// チェックが無い状態は、CI が無いと判定する 3 回より長く続ける
const QUEUED_READS = 4

Given('PR の CI の実行が作成され、チェックがまだ 1 つも作成されていない', function (this: World) {
  doubleOf(this).changes.push(addRun(({ read }) => read <= QUEUED_READS ? { ...singleCheck('ci', 'test', 'queued'), jobs: [] } : singleCheck('ci', 'test', read === QUEUED_READS + 1 ? 'running' : 'success')))
})

Given(/^PR のチェック `title` の 1 回目の実行が、PR の(?:本文の編集で(取り消されて)|題の誤りで失敗して)いる$/u, function (this: World, cancelled: string | null) {
  doubleOf(this).changes.push(addRun(singleCheck('pr-title', 'title', cancelled === null ? 'failure' : 'cancelled')))
})

Given('`title` の 2 回目の実行が、同じ commit で成功している', function (this: World) {
  doubleOf(this).changes.push(addRun(singleCheck('pr-title', 'title', 'success', 2)))
})

Given('`unit` のワークフローのチェック `test` が、失敗している', function (this: World) {
  doubleOf(this).changes.push(addRun(singleCheck('unit', 'test', 'failure')))
})

Given('`integration` のワークフローのチェック `test` が、`unit` の `test` の後に成功している', function (this: World) {
  doubleOf(this).changes.push(addRun(singleCheck('integration', 'test', 'success', 2)))
})

Given('PR の CI のうち、自動レビューだけが失敗している', function (this: World) {
  doubleOf(this).changes.push(addRun(singleCheck('ci', 'ci-result', 'success')), addRun(singleCheck('pecot-review', 'review', 'failure')))
})

Given('GitHub が、1 回目の読み取りだけにサーバのエラーを返す', function (this: World) {
  doubleOf(this).overrides.push(({ read }) => read === 1 ? { status: 500, body: { message: 'Server Error' } } : undefined)
})

Given('CI の無いリポジトリに、PR がある', function (this: World) {
  doubleOf(this)
})

Given('リポジトリに、PR が 1 件も無い', function (this: World) {
  doubleOf(this).overrides.push(() => ({ status: 404, body: { message: 'Not Found' } }))
})

Given('GHE.com のリポジトリ `octocorp.ghe.com\\/acme\\/demo` に、CI が成功した PR がある', function (this: World) {
  const double = createPullRequestDouble('acme/demo', 21)
  setPullRequestDouble(this, double)
  double.changes.push(addRun(singleCheck('ci', 'ci-result', 'success')))
  const state = stateOf(this)
  state.isGhe = true
  state.rules.push(...double.rules)
  state.input = { pr_ref: 'https://octocorp.ghe.com/acme/demo/pull/21', limit_seconds: 10 }
})

const RELEASES = new WeakMap<World, { at?: number }>()

// 最初の要求から seconds 秒以上後に解除されるレート制限。GitHub は、解除の時刻を秒の単位で返す
function limitRequests(world: World, seconds: number): void {
  const release: { at?: number } = {}
  RELEASES.set(world, release)
  doubleOf(world).overrides.push(() => {
    release.at ??= Math.ceil(Date.now() / SECOND + seconds) * SECOND
    const headers = { 'x-ratelimit-limit': '5000', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(release.at / SECOND) }
    return Date.now() < release.at ? { status: 403, headers, body: { message: 'API rate limit exceeded for user ID 1.' } } : undefined
  })
}

function releaseOf(world: World): number {
  const at = RELEASES.get(world)?.at
  if (at === undefined) throw new Error('GitHub が、レート制限の応答を返していません')
  return at
}

Given('GitHub のレート制限に達していて、2 秒後に解除される', function (this: World) {
  limitRequests(this, 2)
})

Given('GitHub のレート制限に達していて、1 時間後に解除される', function (this: World) {
  limitRequests(this, 60 * 60)
})

Given('GitHub に、GitHub Actions が CI を実行中の PR がある', { timeout: 5 * MINUTE }, async function (this: AssertWorld) {
  await createWorkflowPull(this, ['test'])
})

Given('GitHub に、GitHub Actions の CI が 20 秒以上実行中になる PR がある', { timeout: 5 * MINUTE }, async function (this: AssertWorld) {
  await createWorkflowPull(this, ['test'])
  const state = stateOf(this)
  const { CUJ_REPO: repository = '' } = process.env
  state.readRelay = await startGithubReadRelay(repository)
  state.closers.push(state.readRelay.close)
})

Given('GitHub に、GitHub Actions が `test` の成功の後に `deploy` を実行する PR がある', { timeout: 5 * MINUTE }, async function (this: AssertWorld) {
  await createWorkflowPull(this, ['test', 'deploy'])
})

// テスト環境のリポの PR には、build したサーバを clone で実行して待つ
function inputOf(world: World): Readonly<Record<string, unknown>> {
  const { input } = stateOf(world)
  if (input !== undefined) return input
  const { CUJ_REPO: repository = '', CUJ_PR: number = '', CUJ_CLONE: directory = '' } = process.env
  if (number === '' || directory === '') throw new Error('PR がありません')
  return { pr_ref: `${repository}/${number}`, interval_seconds: GITHUB_INTERVAL_SECONDS, directory }
}

const WAIT_TIMEOUT = 25 * MINUTE

async function wait(world: World, mode: 'ci' | 'merge', input: Readonly<Record<string, unknown>> = {}): Promise<void> {
  await callTool(world, 'pr_wait', { ...inputOf(world), mode, ...input })
}

When(/^エージェントが、(?:存在しない )?PR の CI の完了を待つ$/u, { timeout: WAIT_TIMEOUT }, async function (this: World) {
  await wait(this, 'ci')
})

When('エージェントが、PR のマージを待つ', { timeout: MINUTE }, async function (this: World) {
  await wait(this, 'merge')
})

When('エージェントが、自動レビューの失敗を許可して、PR の CI の完了を待つ', { timeout: MINUTE }, async function (this: World) {
  await wait(this, 'ci', { allowed_failures: ['review'] })
})

When('エージェントが、自動レビューの失敗を許可して、PR のマージを待つ', { timeout: MINUTE }, async function (this: World) {
  await wait(this, 'merge', { allowed_failures: ['review'] })
})

When('エージェントが、`deploy` の失敗を許可して、PR のマージを待つ', { timeout: MINUTE }, async function (this: World) {
  await wait(this, 'merge', { allowed_failures: ['deploy'] })
})

const DURATIONS = new WeakMap<World, number>()

async function waitWithin(world: World, seconds: number): Promise<void> {
  const startedAt = performance.now()
  await wait(world, 'ci', { limit_seconds: seconds })
  DURATIONS.set(world, performance.now() - startedAt)
}

When('エージェントが、待つ時間の上限を 1 秒にして、PR の CI の完了を待つ', { timeout: MINUTE }, async function (this: World) {
  await waitWithin(this, 1)
})

When('エージェントが、待つ時間の上限を 25 分にして、PR の CI の完了を待つ', { timeout: MINUTE }, async function (this: World) {
  await waitWithin(this, 25 * 60)
})

function requireOutcome(world: World, expected: string): void {
  assert.equal(resultOf(world).structuredContent?.outcome, expected, JSON.stringify(stateOf(world).result))
}

// 最後に応答した状態の、すべての実行の状態
function lastStates(world: World): readonly string[] {
  return (findPullRequestDouble(world)?.last?.runs ?? []).flatMap(run => [run.state, ...run.jobs.map(({ state }) => state)])
}

Then(/^(CI|`deploy`) の完了の後に、CI の成功が返される$/u, function (this: AssertWorld, last: string) {
  requireOutcome(this, 'CI_PASSED')
  if (findPullRequestDouble(this) === undefined) assert.deepEqual(unfinishedJobs(this, last === 'CI' ? ['test'] : ['test', 'deploy']), [])
  else assert.deepEqual(lastStates(this).filter(state => state !== 'success'), [])
})

Then('CI の成功が返される', function (this: World) {
  requireOutcome(this, 'CI_PASSED')
})

Then('CI の失敗が返される', function (this: World) {
  requireOutcome(this, 'CI_FAILED')
})

Then('`test` の完了の前に、CI の失敗が返される', function (this: World) {
  requireOutcome(this, 'CI_FAILED')
  assert.ok(lastStates(this).includes('running'), 'test が完了している')
})

Then('開始に失敗したワークフローとして、`deploy` が返される', function (this: World) {
  assert.deepEqual(resultOf(this).structuredContent?.workflows_failed_to_start, ['deploy'])
})

Then('コンフリクトが返される', function (this: World) {
  requireOutcome(this, 'CONFLICTING')
})

Then('merge queue から外れたことが返される', function (this: World) {
  requireOutcome(this, 'DEQUEUED')
})

Then('PR のマージが返される', function (this: World) {
  requireOutcome(this, 'MERGED')
})

Then('PR の状態として、マージされずに閉じられたことが返される', function (this: World) {
  requireOutcome(this, 'CLOSED')
})

Then('結果として、CI の無いことが返される', function (this: World) {
  requireOutcome(this, 'NO_CHECKS')
})

function durationOf(world: World): number {
  const duration = DURATIONS.get(world)
  if (duration === undefined) throw new Error('待つ時間の上限を指定していません')
  return duration
}

Then('1 秒後に、上限に達したことが返される', function (this: World) {
  requireOutcome(this, 'TIMEOUT')
  assert.ok(durationOf(this) >= SECOND, `1 秒より前に返された: ${String(durationOf(this))} ミリ秒`)
})

function failureOf(world: World): string {
  const { result } = stateOf(world)
  assert.equal(result?.isError, true, JSON.stringify(result))
  return JSON.stringify(result)
}

Then('理由として、PR の見つからないことが返される', function (this: World) {
  assert.match(failureOf(this), /resource not found: \S+\/repos\/acme\/app\/issues\/7/u)
})

Then('GitHub が、レート制限の解除の前に、次の要求を受信しない', function (this: World) {
  const release = releaseOf(this) - performance.timeOrigin
  const early = (stateOf(this).github?.timings() ?? []).slice(1).filter(({ receivedAt }) => receivedAt < release)
  assert.deepEqual(early, [])
})

Then('25 分を待たずに、レート制限の解除の時刻が返される', function (this: World) {
  const release = new Date(releaseOf(this)).toISOString().replace('.000Z', 'Z')
  assert.ok(failureOf(this).includes(release), `解除の時刻 ${release} が無い: ${failureOf(this)}`)
  assert.ok(durationOf(this) < MINUTE, `待ってから返された: ${String(durationOf(this))} ミリ秒`)
})

const CANCELLATIONS = new WeakMap<World, { readonly controller: AbortController, readonly call: Promise<string>, cancelledAt: number }>()

async function settled(call: Promise<void>): Promise<string> {
  try {
    await call
    return '完了した'
  }
  catch {
    return 'キャンセルされた'
  }
}

Given('エージェントが、実行中の CI の完了を待っている', { timeout: MINUTE }, async function (this: World) {
  const { changes } = doubleOf(this)
  changes.push(addRun(singleCheck('ci', 'ci-result', 'running')))
  const controller = new AbortController()
  const call = settled(callTool(this, 'pr_wait', { ...inputOf(this), mode: 'ci' }, controller.signal))
  CANCELLATIONS.set(this, { controller, call, cancelledAt: 0 })
  // 1 回目の読み取りの最後の要求まで応答し、次の読み取りを待っている状態にする
  const isWaiting = (): boolean => {
    const { github } = stateOf(this)
    const last = github?.requests().at(-1)
    return last?.type === 'rest' && last.path.endsWith('/status') && github?.timings().at(-1)?.respondedAt !== undefined
  }
  while (!isWaiting()) await sleep(10)
})

When('利用者が、待ちをキャンセルする', async function (this: World) {
  const cancellation = CANCELLATIONS.get(this)
  if (cancellation === undefined) throw new Error('待っている呼び出しがありません')
  cancellation.controller.abort()
  assert.equal(await cancellation.call, 'キャンセルされた')
  cancellation.cancelledAt = performance.now()
})

Then('GitHub が、キャンセルの後に、PR の読み取りの要求を受信しない', async function (this: World) {
  const cancelledAt = CANCELLATIONS.get(this)?.cancelledAt ?? 0
  await sleep(5 * INTERVAL_SECONDS * SECOND)
  const after = (stateOf(this).github?.timings() ?? []).filter(({ receivedAt }) => receivedAt > cancelledAt)
  assert.deepEqual(after, [])
})
