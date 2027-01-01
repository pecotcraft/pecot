/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World の型は mutable */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario が作った一時のディレクトリの中 */
// pecot-github-ops.yml の実行を GitHub が開始しない状態の Scenario。git と GitHub をテストダブルに替え、時刻を進めて待ちを終わらせる
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { mock } from 'node:test'

import { Given, Then, When, type World } from '@cucumber/cucumber'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { z } from 'zod'

import { getEnvironmentVariableName } from '../../../../../libs/workflow-core/src/infra/github/auth.js'
import { installFakeResponses, prependToPath, shellQuote } from '../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { startFakeGithub } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, ResponseRule } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { TOOLS } from '../../../cli/src/commands/registry.js'
import { createMcpServer } from '../../../cli/src/mcp/server.js'
import { RESULT, stateOf as commonStateOf, temporaryDirectory } from './common-tools-world.js'

const MINUTE = 60 * 1000
const SECOND = 1000
// 時間を進めても、クライアントの要求の期限を過ぎないようにする
const REQUEST_TIMEOUT = 24 * 60 * MINUTE
const POLL_LIMIT = 5 * SECOND
const REPOSITORY = '/repos/acme/app'
const WORKFLOW = `${REPOSITORY}/actions/workflows/pecot-github-ops.yml`
const FIRST_RUN = 101
const MAX_RUNS = 3
const CURRENT_WORKFLOW = path.resolve(import.meta.dirname, '../../../../../packages/pecot-actions/workflows/pecot-github-ops.yml')
const COMMIT = '1111111111111111111111111111111111111111'
const TOKEN_NAME = getEnvironmentVariableName('github.com')

const DISPATCHED = z.looseObject({ inputs: z.looseObject({ operation: z.string() }) })

interface OpsRunsState {
  // ツールに渡す入力
  input: Readonly<Record<string, unknown>>
  readonly files: string[]
  readonly rules: ResponseRule[]
  // 起動ごとの、最初の起動からの経過時間（ミリ秒）
  readonly dispatchedAt: number[]
  github: FakeGithub | undefined
}

const STATES = new WeakMap<World, OpsRunsState>()

function stateOf(world: World): OpsRunsState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: OpsRunsState = { input: {}, files: [], rules: [], dispatchedAt: [], github: undefined }
  STATES.set(world, created)
  return created
}

function get(path_: string, body: unknown): ResponseRule {
  return { match: { method: 'GET', path: path_ }, respond: typeof body === 'string' ? { status: 200, text: body } : { status: 200, body }, times: 1000 }
}

function runUrl(id: number): string {
  return `https://github.com/acme/app/actions/runs/${String(id)}`
}

function runRules(id: number, run: Readonly<Record<string, unknown>>, jobs: readonly unknown[]): readonly ResponseRule[] {
  return [
    get(`${REPOSITORY}/actions/runs/${String(id)}`, { id, html_url: runUrl(id), ...run }),
    get(`${REPOSITORY}/actions/runs/${String(id)}/jobs`, { total_count: jobs.length, jobs }),
  ]
}

// GitHub が開始しない実行は、名前が run-name の評価の前のままになる
const UNSTARTED = { name: 'pecot github-ops', display_title: 'pecot github-ops', status: 'queued', conclusion: undefined }

function unstartedRun(id: number): readonly ResponseRule[] {
  return runRules(id, UNSTARTED, [])
}

function succeededRun(id: number, operation: string): readonly ResponseRule[] {
  const job = id * 10
  return [
    ...runRules(id, { name: `pecot github-ops ${operation}`, status: 'completed', conclusion: 'success' }, [{ id: job, status: 'completed', conclusion: 'success' }]),
    get(`${REPOSITORY}/actions/jobs/${String(job)}/logs`, 'PECOT_RESULT {"ok":true,"result":{}}\n'),
  ]
}

// 起動の応答は、版 2026-03-10 では実行の ID、ほかの版では本文の無い 204 になる
function dispatchRules(): readonly ResponseRule[] {
  const match = { method: 'POST', path: `${WORKFLOW}/dispatches` }
  return [
    ...Array.from({ length: MAX_RUNS }, (_, index): ResponseRule => {
      const id = FIRST_RUN + index
      return { match: { ...match, apiVersion: '2026-03-10' }, respond: { status: 200, body: { workflow_run_id: id, run_url: `https://api.github.com${REPOSITORY}/actions/runs/${String(id)}`, html_url: runUrl(id) } }, times: 1 }
    }),
    { match: { ...match, apiVersion: '2022-11-28' }, respond: { status: 204 }, times: 1 },
    get(`${WORKFLOW}/runs`, { workflow_runs: [{ id: FIRST_RUN, html_url: runUrl(FIRST_RUN), ...UNSTARTED }] }),
  ]
}

// 起動の前のワークフローの確認と、失敗の後の一時的なブランチの確認に答える
function attachmentReads(): readonly ResponseRule[] {
  return [
    get(`${REPOSITORY}/contents/.github/workflows/pecot-github-ops.yml`, { type: 'file', encoding: 'base64', content: readFileSync(CURRENT_WORKFLOW).toString('base64') }),
    get(`${REPOSITORY}/git/matching-refs/heads/pecot-attach/`, []),
  ]
}

function installFakeGit(world: World, directory: string): void {
  const bin = temporaryDirectory(world)
  const output = (text: string): string => String.raw`printf '%s\n' ${shellQuote(text)}`
  installFakeResponses(bin, 'git', [
    { pattern: shellQuote('rev-parse --show-toplevel'), body: output(directory) },
    { pattern: shellQuote('rev-parse --abbrev-ref HEAD'), body: output('feat/7') },
    { pattern: shellQuote('rev-parse --absolute-git-dir'), body: output(path.join(directory, '.git')) },
    { pattern: 'remote', body: output('origin') },
    { pattern: shellQuote('remote get-url origin'), body: output('git@github.com:acme/app.git') },
    { pattern: `${shellQuote('hash-object -w ')}*`, body: output(COMMIT) },
    { pattern: `${shellQuote('update-index --add ')}*`, body: ':' },
    { pattern: 'write-tree', body: output(COMMIT) },
    { pattern: `${shellQuote('commit-tree ')}*`, body: output(COMMIT) },
    { pattern: `${shellQuote('push origin ')}*`, body: ':' },
    { pattern: `${shellQuote('update-ref -d ')}*`, body: ':' },
  ])
  prependToPath(bin)
}

// Cucumber の worker は process.chdir() を使えないので、process.cwd() の値だけを対象のリポにする
async function openRepository(world: World): Promise<FakeGithub> {
  const state = stateOf(world)
  const { closers } = commonStateOf(world)
  const directory = temporaryDirectory(world)
  for (const file of state.files) writeFileSync(path.join(directory, file), file)
  const github = await startFakeGithub([get(REPOSITORY, { full_name: 'acme/app', default_branch: 'main' }), ...attachmentReads(), ...dispatchRules(), ...state.rules])
  state.github = github
  const names = ['PATH', 'PECOT_GITHUB_API_URL', TOKEN_NAME]
  const saved = new Map<string, unknown>(names.map(name => [name, Reflect.get(process.env, name)]))
  const moved = mock.method(process, 'cwd', () => directory)
  closers.push(async () => {
    moved.mock.restore()
    for (const [name, value] of saved) {
      if (value === undefined) Reflect.deleteProperty(process.env, name)
      else Reflect.set(process.env, name, value)
    }
    await github.close()
  })
  installFakeGit(world, directory)
  Reflect.set(process.env, 'PECOT_GITHUB_API_URL', github.url)
  Reflect.set(process.env, TOKEN_NAME, 'ghs_faketoken')
  return github
}

function dispatchesOf(github: FakeGithub): readonly string[] {
  return github.requests()
    .filter(request => request.type === 'rest' && request.method === 'POST' && request.path === `${WORKFLOW}/dispatches`)
    .map(request => DISPATCHED.parse(request.type === 'rest' ? request.body : undefined).inputs.operation)
}

// 時刻を止めた後も、実際の時間で通信を待つ
const realSetTimeout = setTimeout

// 要求が新しく届かなくなり、ツールが待ちに入るまで待つ
async function settle(github: FakeGithub): Promise<void> {
  let seen = -1
  while (seen !== github.requests().length) {
    seen = github.requests().length
    await new Promise<void>((resolve) => {
      realSetTimeout(resolve, 10)
    })
  }
}

// 最初の起動の後、ツールが結果を返すまで、1 秒ずつ時刻を進める
async function advanceUntilDone(state: OpsRunsState, github: FakeGithub, call: Promise<unknown>): Promise<void> {
  const progress: { isDone: boolean, startedAt: number | undefined } = { isDone: false, startedAt: undefined }
  const finish = async (): Promise<void> => {
    try {
      await call
    }
    finally {
      progress.isDone = true
    }
  }
  const advance = async (): Promise<void> => {
    while (!progress.isDone) {
      await settle(github)
      const count = dispatchesOf(github).length
      if (count === 0) continue
      progress.startedAt ??= Date.now()
      while (state.dispatchedAt.length < count) state.dispatchedAt.push(Date.now() - progress.startedAt)
      mock.timers.tick(SECOND)
    }
  }
  await Promise.all([finish(), advance()])
}

/**
この Scenario が、github-ops の実行の状態を Given で決めているか
*/
export function hasOpsRuns(world: World): boolean {
  return STATES.has(world)
}

/**
git と GitHub のテストダブルにつないだサーバのツールを呼び出し、結果が返るまで時刻を進める
*/
export async function callWithOpsRuns(world: World, name: string): Promise<void> {
  const { input } = stateOf(world)
  const github = await openRepository(world)
  const client = new Client({ name: 'test-client', version: '0.0.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const handle = serveStdio(() => createMcpServer(TOOLS), { transport: serverTransport })
  await client.connect(clientTransport)
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  // 変更の要求の間隔は performance.now で測定するので、進めた時刻にそろえる
  const elapsed = mock.method(performance, 'now', () => Date.now())
  try {
    const call = client.callTool({ name, arguments: input }, { timeout: REQUEST_TIMEOUT })
    await advanceUntilDone(stateOf(world), github, call)
    const raw = await call
    world.attach(JSON.stringify(raw, undefined, 2), { mediaType: 'application/json', fileName: `${name} の結果` })
    commonStateOf(world).results.push(RESULT.parse(raw))
  }
  finally {
    elapsed.mock.restore()
    mock.timers.reset()
    await client.close()
    await handle.close()
  }
}

function structuredOf(world: World): Readonly<Record<string, unknown>> {
  const [result] = commonStateOf(world).results
  assert.ok(result, 'ツールの結果がありません')
  return result.structuredContent
}

function requireDispatches(world: World, expected: readonly string[]): void {
  const { github } = stateOf(world)
  assert.ok(github, 'ツールをまだ呼び出していません')
  assert.deepEqual(dispatchesOf(github), expected, `起動の回数が違う: ${JSON.stringify(structuredOf(world))}`)
}

function prepareImage(state: OpsRunsState): void {
  state.files.push('shot.png')
  state.rules.push(get(`${REPOSITORY}/pulls/7`, { number: 7, state: 'open', body: '![shot](./shot.png)' }))
  state.input = { pr_ref: 'acme/app/7', files: ['shot.png'] }
}

Given('PR の本文に、画像 `shot.png` への参照がある', function (this: World) {
  prepareImage(stateOf(this))
})

Given('画像を添付するワークフローの実行が、開始から 10 分が経過しても完了しない', function (this: World) {
  const state = stateOf(this)
  state.files.push('screen.png')
  state.rules.push(get(`${REPOSITORY}/pulls/7`, { number: 7, state: 'open', body: '![screen](./screen.png)' }), ...runRules(FIRST_RUN, { name: 'pecot github-ops pr-attach', status: 'in_progress' }, [{ id: 1, status: 'in_progress' }]))
  state.input = { pr_ref: 'acme/app/7', files: ['screen.png'] }
})

Given('リポジトリに、Markdown のファイル `body.md` がある', function (this: World) {
  const state = stateOf(this)
  state.files.push('body.md')
  state.input = { files: ['body.md'], destination: 'pages' }
})

Given('1 回目の `pr-attach` の実行が、開始されない', function (this: World) {
  stateOf(this).rules.push(...unstartedRun(FIRST_RUN))
})

Given('2 回目の `pr-attach` の実行が、成功する', function (this: World) {
  stateOf(this).rules.push(...succeededRun(FIRST_RUN + 1, 'pr-attach'))
})

Given('`markdown-render` の実行が、どれも開始されない', function (this: World) {
  stateOf(this).rules.push(...Array.from({ length: MAX_RUNS }, (_, index) => unstartedRun(FIRST_RUN + index)).flat())
})

Then('1 回目の起動の 1 分後に、`pr-attach` がもう一度起動される', function (this: World) {
  requireDispatches(this, ['pr-attach', 'pr-attach'])
  const [, second = 0] = stateOf(this).dispatchedAt
  assert.ok(second >= MINUTE && second <= MINUTE + POLL_LIMIT, `2 回目の起動が 1 分後でない: ${String(second)} ミリ秒`)
})

Then('`markdown-render` が、3 回起動される', function (this: World) {
  requireDispatches(this, Array.from({ length: MAX_RUNS }, () => 'markdown-render'))
})

Then('2 回目の実行の URL が返される', function (this: World) {
  assert.equal(structuredOf(this)['run_url'], runUrl(FIRST_RUN + 1))
})

Then('実行の URL が返される', function (this: World) {
  assert.ok(String(structuredOf(this)['detail']).includes(runUrl(FIRST_RUN)), JSON.stringify(structuredOf(this)))
})

Then('画像が後から添付されることもあると案内される', function (this: World) {
  assert.ok(String(structuredOf(this)['detail']).includes('the images can still be attached later'), JSON.stringify(structuredOf(this)))
})

Then('GitHub が 3 回の実行をどれも開始しなかったことが、理由として返される', function (this: World) {
  assert.ok(String(structuredOf(this)['detail']).includes('GitHub did not start any of the 3 runs'), JSON.stringify(structuredOf(this)))
})

Then('3 回の実行の URL が返される', function (this: World) {
  const detail = String(structuredOf(this)['detail'])
  for (let index = 0; index < MAX_RUNS; index += 1) assert.ok(detail.includes(runUrl(FIRST_RUN + index)), detail)
})

const CANCELLED_CALLS = new WeakMap<World, { readonly github: FakeGithub, readonly controller: AbortController, readonly call: Promise<unknown>, readsAtCancel: number }>()

function runReads(github: FakeGithub): number {
  return github.requests().filter(request => request.type === 'rest' && request.path === `${REPOSITORY}/actions/runs/${String(FIRST_RUN)}`).length
}

function cancelledCallOf(world: World): NonNullable<ReturnType<typeof CANCELLED_CALLS.get>> {
  const found = CANCELLED_CALLS.get(world)
  if (found === undefined) throw new Error('待っている呼び出しがありません')
  return found
}

Given('エージェントが、画像を PR に添付するワークフローの完了を待っている', async function (this: World) {
  const state = stateOf(this)
  prepareImage(state)
  state.rules.push(...runRules(FIRST_RUN, { name: 'pecot github-ops pr-attach', status: 'in_progress' }, []))
  const github = await openRepository(this)
  const client = new Client({ name: 'test-client', version: '0.0.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const handle = serveStdio(() => createMcpServer(TOOLS), { transport: serverTransport })
  await client.connect(clientTransport)
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const controller = new AbortController()
  const attach = async (): Promise<unknown> => {
    try {
      return await client.callTool({ name: 'pr_attachment_create', arguments: state.input }, { timeout: REQUEST_TIMEOUT, signal: controller.signal })
    }
    catch (error: unknown) {
      return error
    }
  }
  const call = attach()
  commonStateOf(this).closers.push(async () => {
    mock.timers.reset()
    await client.close()
    await handle.close()
  })
  CANCELLED_CALLS.set(this, { github, controller, call, readsAtCancel: 0 })
  while (runReads(github) === 0) {
    await settle(github)
    mock.timers.tick(SECOND)
  }
  await settle(github)
})

When('利用者が、画像の添付をキャンセルする', async function (this: World) {
  const cancelled = cancelledCallOf(this)
  cancelled.controller.abort()
  assert.ok(await cancelled.call instanceof Error, '呼び出しが、キャンセルの前に完了している')
  await settle(cancelled.github)
  cancelled.readsAtCancel = runReads(cancelled.github)
})

Then('GitHub が、キャンセルの後に、ワークフローの状態の読み取りの要求を受信しない', async function (this: World) {
  const { github, readsAtCancel } = cancelledCallOf(this)
  for (let elapsed = 0; elapsed < MINUTE; elapsed += POLL_LIMIT) {
    mock.timers.tick(POLL_LIMIT)
    await settle(github)
  }
  assert.equal(runReads(github), readsAtCancel)
})
