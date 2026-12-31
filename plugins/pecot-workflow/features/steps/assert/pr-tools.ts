/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World と SDK の型は mutable */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario が作った一時のディレクトリの中 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { After, Given, Then, When, type World } from '@cucumber/cucumber'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { TasksClientExtension } from '@modelcontextprotocol/client/ext/tasks'
import type { CallToolOutcome } from '@modelcontextprotocol/client/ext/tasks'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { z } from 'zod'

import { repeatOnTemporaryError, toolErrorOf } from '../../../../../libs/scenario-runs/src/infra/operation-error.js'
import { getEnvironmentVariableName } from '../../../../../libs/workflow-core/src/infra/github/auth.js'
import { createGheRelay, GHE_HOST, requireRequestsTo } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/ghe-relay.js'
import type { GheRelay } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/ghe-relay.js'
import { overlappedPositions } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/request-order.js'
import { API_PLACEHOLDER, startFakeGithub } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, RecordedRequest, ResponseRule } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { TOOLS } from '../../../cli/src/commands/registry.js'
import { compareStrings } from '../../../../../libs/workflow-core/src/domain/python-format.js'
import { createMcpServer } from '../../../cli/src/mcp/server.js'
import { baseEnvironment } from '../../../cli/tests/parity/setup.js'
import type { Sandbox } from '../../../cli/tests/parity/setup.js'

import { fakeGit, RESULT as COMMON_RESULT, stateOf as commonStateOf } from './common-tools-world.js'
import { createDoubleSandbox, doublesOf } from './doubles.js'
import { callWithOpsRuns, hasOpsRuns } from './ops-runs.js'

const MINUTE = 60 * 1000
// 添付のツールでは、すべての呼び出しの合計の上限。step の上限（25 分）より短くする
const TOOL_TIMEOUT = 20 * MINUTE
const HEAD_SHA = '1111111111111111111111111111111111111111'
// 並列に送信された要求を、GitHub のテストダブルが応答の前に受信するための時間
const RESPONSE_DELAY_MILLISECONDS = 20

const STRUCTURED = z.looseObject({ outcome: z.string().optional(), pages: z.array(z.string()).optional(), attached: z.array(z.string()).optional(), run_url: z.string().optional() })
const TEXT = z.looseObject({ text: z.string().optional() })
const RESULT = z.looseObject({ isError: z.boolean().optional(), structuredContent: STRUCTURED.optional(), content: z.array(TEXT).optional() })

type Result = z.infer<typeof RESULT>

interface PrToolsState {
  /**
  git のテストダブルで用意した作業リポ。無ければ、実物の git を使う
  */
  sandbox: Sandbox | undefined
  // ツールに渡す入力。無ければ、テスト環境のリポの PR とファイルを渡す
  input: Readonly<Record<string, unknown>> | undefined
  rules: ResponseRule[]
  declaresTasks: boolean
  hidesGh: boolean
  isGhe: boolean
  github: FakeGithub | undefined
  relay: GheRelay | undefined
  result: Result | undefined
  outcome: CallToolOutcome | undefined
  tasks: TasksClientExtension | undefined
  clone: { readonly directory: string, readonly snapshot: string } | undefined
  temporary: string[]
  closers: (() => Promise<void>)[]
  restore: (() => void) | undefined
}

// World は scenario-runs の AssertWorld を共有するので、この step の状態は World ごとの WeakMap で持つ
const STATES = new WeakMap<World, PrToolsState>()

function stateOf(world: World): PrToolsState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: PrToolsState = { sandbox: undefined, input: undefined, rules: [], declaresTasks: false, hidesGh: false, isGhe: false, github: undefined, relay: undefined, result: undefined, outcome: undefined, tasks: undefined, clone: undefined, temporary: [], closers: [], restore: undefined }
  STATES.set(world, created)
  return created
}

function temporaryDirectory(state: PrToolsState, prefix: string): string {
  const directory = mkdtempSync(path.join(tmpdir(), prefix))
  state.temporary.push(directory)
  return directory
}

function get(path_: string, body: unknown, times = 100): ResponseRule {
  return { match: { method: 'GET', path: path_ }, respond: { status: 200, body }, times }
}

// open でコンフリクトの無い PR と、チェックの一覧。checkRuns は、読むたびに先頭から 1 つずつ返す
function pullRequestRules(reference: string, checkRuns: readonly (readonly unknown[])[]): readonly ResponseRule[] {
  const [repository = '', number = ''] = reference.split('#', 2)
  const last = checkRuns.at(-1) ?? []
  return [
    get(`/repos/${repository}/issues/${number}/timeline`, []),
    get(`/repos/${repository}/pulls/${number}`, { number: Number(number), state: 'open', merged: false, mergeable: true, head: { sha: HEAD_SHA } }),
    ...checkRuns.slice(0, -1).map(runs => get(`/repos/${repository}/commits/${HEAD_SHA}/check-runs`, { total_count: runs.length, check_runs: runs }, 1)),
    get(`/repos/${repository}/commits/${HEAD_SHA}/check-runs`, { total_count: last.length, check_runs: last }),
    get(`/repos/${repository}/commits/${HEAD_SHA}/status`, { state: 'pending', statuses: [] }),
  ]
}

const PASSED = [{ name: 'ci-result', status: 'completed', conclusion: 'success' }]
const RUNNING = [{ name: 'ci-result', status: 'in_progress' }]
const REVIEW_FAILED = [...PASSED, { name: 'review', status: 'completed', conclusion: 'failure' }]

// テスト環境のリポの Given が用意した PR・ファイル・clone
function preparedInTemporaryRepository(): { readonly pullRequest: string, readonly work: string, readonly directory: string } {
  const { CUJ_REPO: repository = '', CUJ_PR: number = '', CUJ_WORK: work = '', CUJ_CLONE: directory = '' } = process.env
  if (work === '' || directory === '') throw new Error('テスト環境のリポの Given が実行されていません')
  return { pullRequest: `${repository}/${number}`, work, directory }
}

function snapshotOf(directory: string): string {
  const git = (arguments_: readonly string[]): string => execFileSync('git', [...arguments_], { cwd: directory, encoding: 'utf8' })
  return JSON.stringify({ head: git(['rev-parse', 'HEAD']), index: git(['ls-files', '--stage']), status: git(['status', '--porcelain']) })
}

async function useFakeGithub(state: PrToolsState): Promise<void> {
  state.github = await startFakeGithub(state.rules, { responseDelayMilliseconds: RESPONSE_DELAY_MILLISECONDS })
  const tokenName = getEnvironmentVariableName('github.com')
  // eslint-disable-next-line security/detect-object-injection -- tokenName は製品が読む環境変数の名前
  const saved = { path: process.env['PATH'], api: process.env['PECOT_GITHUB_API_URL'], token: process.env[tokenName] }
  process.env['PECOT_GITHUB_API_URL'] = state.github.url
  Reflect.set(process.env, tokenName, 'ghs_faketoken')
  if (state.hidesGh) {
    // git だけがあり、gh の無い PATH にする
    const bin = temporaryDirectory(state, 'pecot-pr-tools-bin-')
    symlinkSync(execFileSync('which', ['git'], { encoding: 'utf8' }).trim(), path.join(bin, 'git'))
    process.env['PATH'] = bin
  }
  state.restore = () => {
    const values: readonly (readonly [string, string | undefined])[] = [['PATH', saved.path], ['PECOT_GITHUB_API_URL', saved.api], [tokenName, saved.token]]
    for (const [name, value] of values) {
      if (value === undefined) Reflect.deleteProperty(process.env, name)
      else Reflect.set(process.env, name, value)
    }
  }
}

const BUILT_SERVER = fileURLToPath(new URL('../../../cli/dist/main.js', import.meta.url))
const MARKDOWN_CSS = fileURLToPath(new URL('../../../cli/assets/github-markdown-light.css', import.meta.url))

function definedEnvironment(): Record<string, string> {
  return Object.fromEntries(Object.entries(process.env).flatMap(([name, value]) => value === undefined ? [] : [[name, value]]))
}

// GITHUB_API_URL の無い端末のサーバ。GHE.com への要求を、GitHub のテストダブルに転送する
async function connectOnTerminal(world: World, client: Client): Promise<void> {
  const state = stateOf(world)
  state.github = await startFakeGithub(state.rules)
  const directory = temporaryDirectory(state, 'pecot-pr-tools-ghe-')
  state.relay = createGheRelay(state.github.url, directory)
  const inherited = Object.entries(definedEnvironment()).filter(([name]) => !['PECOT_GITHUB_API_URL', 'GITHUB_API_URL', 'GITHUB_GRAPHQL_URL', 'GITHUB_SERVER_URL'].includes(name))
  const environment = { ...Object.fromEntries(inherited), [getEnvironmentVariableName(GHE_HOST)]: 'ghe_faketoken', PATH: fakeGit(world, directory), NODE_OPTIONS: state.relay.nodeOptions }
  state.closers.push(async () => {
    await client.close()
  })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [BUILT_SERVER], env: environment, cwd: directory, stderr: 'inherit' }))
}

// GitHub のテストダブルを使う Scenario は同じプロセスのサーバに、テスト環境に書き込む Scenario は build したサーバの子プロセスにつなぐ。
// Cucumber の worker は process.chdir() を使えないので、directory を渡すツールは子プロセスで動かす
async function connect(state: PrToolsState, client: Client, directory: string | undefined): Promise<void> {
  if (state.sandbox !== undefined && state.github !== undefined) {
    const environment = { ...baseEnvironment(state.sandbox), PECOT_GITHUB_API_URL: state.github.url, [getEnvironmentVariableName('github.com')]: 'ghs_faketoken' }
    state.closers.push(async () => {
      await client.close()
    })
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [BUILT_SERVER], env: environment, cwd: state.sandbox.repositoryDirectory, stderr: 'inherit' }))
    return
  }
  if (directory === undefined || state.rules.length > 0) {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    const handle = serveStdio(() => createMcpServer(TOOLS), { transport: serverTransport })
    state.closers.push(async () => {
      await client.close()
      await handle.close()
    })
    await client.connect(clientTransport)
    return
  }
  state.closers.push(async () => {
    await client.close()
  })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [BUILT_SERVER], env: { ...definedEnvironment(), NODE_USE_ENV_PROXY: '1' }, cwd: directory, stderr: 'inherit' }))
}

async function callTool(world: World, name: string, input: Readonly<Record<string, unknown>>): Promise<void> {
  const state = stateOf(world)
  if (state.sandbox !== undefined) state.github = await startFakeGithub(state.rules)
  else if (state.rules.length > 0 && !state.isGhe) await useFakeGithub(state)
  const { directory } = input
  if (typeof directory === 'string') state.clone = { directory, snapshot: snapshotOf(directory) }
  const tasks = state.declaresTasks ? new TasksClientExtension() : undefined
  const client = new Client({ name: 'test-client', version: '0.0.0' }, { ...tasks !== undefined && { extensions: [tasks] }, versionNegotiation: { mode: { pin: '2026-07-28' } } })
  await (state.isGhe ? connectOnTerminal(world, client) : connect(state, client, typeof directory === 'string' ? directory : undefined))
  if (tasks === undefined) {
    const call = async (timeout: number): Promise<Result> => {
      const raw = await client.callTool({ name, arguments: input }, { timeout })
      world.attach(JSON.stringify(raw, undefined, 2), { mediaType: 'application/json', fileName: `${name} の結果` })
      return RESULT.parse(raw)
    }
    // 添付のツールは、呼び出しごとに新しい一時ブランチを作成する
    state.result = await (name.startsWith('pr_attachment_') ? repeatOnTemporaryError(call, toolErrorOf, TOOL_TIMEOUT) : call(TOOL_TIMEOUT))
    commonStateOf(world).results.push(COMMON_RESULT.parse(state.result))
    return
  }
  state.tasks = tasks
  state.outcome = await tasks.callTool({ name, arguments: input })
  world.attach(JSON.stringify(state.outcome, undefined, 2), { mediaType: 'application/json', fileName: `${name} の呼び出しの結果` })
}

function resultOf(world: World): Result {
  const { result } = stateOf(world)
  if (result === undefined) throw new Error('ツールの結果がありません')
  if (result.isError === true) throw new Error(`ツールが失敗しました: ${JSON.stringify(result)}`)
  return result
}

function savedPage(): string {
  return path.join(process.env['CUJ_WORK'] ?? '', 'pages', 'render.html')
}

const PULL_REQUEST = 'acme/app#7'
const PULL_REQUEST_URL = 'https://github.com/acme/app/pull/7'

Given('PR の CI が、成功している', function (this: World) {
  const state = stateOf(this)
  state.rules.push(...pullRequestRules(PULL_REQUEST, [PASSED]))
  state.input = { mode: 'ci', pr_ref: PULL_REQUEST_URL }
})

Given('PR の CI が、実行中になっている', function (this: World) {
  const state = stateOf(this)
  state.rules.push(...pullRequestRules(PULL_REQUEST, [RUNNING, RUNNING, PASSED]))
  state.input = { mode: 'ci', pr_ref: PULL_REQUEST_URL, interval_seconds: 0.2 }
})

Given('PR の CI のうち、自動レビューだけが失敗している', function (this: World) {
  const state = stateOf(this)
  state.rules.push(...pullRequestRules(PULL_REQUEST, [REVIEW_FAILED]))
  state.input = { pr_ref: PULL_REQUEST_URL, interval_seconds: 0.2 }
})

// 1 回目の読み取りでは open の PR を、2 回目からはマージされた PR を返す
Given('PR が、待っている間にマージされる', function (this: World) {
  const pullRequest = { number: 7, state: 'open', merged: false, mergeable: true, head: { sha: HEAD_SHA } }
  stateOf(this).rules.unshift(get('/repos/acme/app/pulls/7', pullRequest, 1), get('/repos/acme/app/pulls/7', { ...pullRequest, state: 'closed', merged: true }))
})

Given('環境変数に GitHub のトークンがあり、`gh` は導入されていない', function (this: World) {
  stateOf(this).hidesGh = true
})

Given('GHE.com のリポジトリ `octocorp.ghe.com\\/acme\\/demo` に、CI が成功した PR がある', function (this: World) {
  const state = stateOf(this)
  state.isGhe = true
  state.rules.push(...pullRequestRules('acme/demo#21', [PASSED]))
  state.input = { mode: 'ci', pr_ref: 'https://octocorp.ghe.com/acme/demo/pull/21', limit_seconds: 10 }
})

Given('MCP のクライアントが、tasks に対応している', function (this: World) {
  stateOf(this).declaresTasks = true
})

// git のテストダブルが返す commit と tree
const TREE = '6'.repeat(40)
const PUSHED = '7'.repeat(40)
const RENDERED = '8'.repeat(40)
const PARAMS = z.looseObject({ branch: z.string(), pr: z.number().optional() })
const PARAMS_TEXT = z.string().transform((text): unknown => JSON.parse(text)).pipe(PARAMS)
const DISPATCH = z.looseObject({ operation: z.string(), request_id: z.string(), params: PARAMS_TEXT })
const DISPATCH_BODY = z.looseObject({ inputs: DISPATCH })
const WORKFLOW = '/repos/acme/demo/actions/workflows/pecot-github-ops.yml'
const RUN_URL = 'https://github.com/acme/demo/actions/runs/5'

function dispatchesOf(requests: readonly RecordedRequest[]): readonly z.output<typeof DISPATCH>[] {
  return requests.flatMap(request => request.type === 'rest' && request.path === `${WORKFLOW}/dispatches` ? [DISPATCH_BODY.parse(request.body).inputs] : [])
}

function sandboxOf(state: PrToolsState): Sandbox {
  if (state.sandbox === undefined) throw new Error('作業リポジトリがありません')
  return state.sandbox
}

// 最後に受けた起動の operation の結果を、github-ops が job のログに書く形で返す
function resultLog(requests: readonly RecordedRequest[]): string {
  const dispatch = dispatchesOf(requests).at(-1)
  const branch = dispatch?.params.branch
  const result = dispatch?.operation === 'pr-attach'
    ? { pr: dispatch.params.pr, files: ['after.png', 'before.png'], deleted_branches: [branch] }
    : { branch, sha: RENDERED, files: ['body', 'plan'].map(name => ({ markdown: `${name}.md`, html: `${name}.html` })), deleted_branches: [] }
  return `2026-01-01T00:00:01.0000000Z PECOT_RESULT ${JSON.stringify({ operation: dispatch?.operation, request_id: dispatch?.request_id, ok: true, result })}\n`
}

// 最後に受けた起動と同じ operation と ID の名前の、完了した実行
function completedRun(requests: readonly RecordedRequest[]): Record<string, unknown> {
  const dispatch = dispatchesOf(requests).at(-1)
  const name = `pecot github-ops ${String(dispatch?.operation)} ${String(dispatch?.request_id)}`
  return { id: 5, name, display_title: name, status: 'completed', conclusion: 'success', html_url: RUN_URL }
}

Given('`acme\\/demo` の既定のブランチに、`pecot-github-ops.yml` がある', function (this: World) {
  const state = stateOf(this)
  state.sandbox = createDoubleSandbox(this, 'github.com')
  state.rules.push(
    get('/repos/acme/demo', { full_name: 'acme/demo', default_branch: 'main' }),
    { match: { method: 'POST', path: `${WORKFLOW}/dispatches`, apiVersion: '2026-03-10' }, respond: { status: 200, body: { workflow_run_id: 5, html_url: RUN_URL } }, times: 100 },
    { match: { method: 'GET', path: '/repos/acme/demo/actions/runs/5' }, respond: requests => ({ status: 200, body: completedRun(requests) }), times: 100 },
    get('/repos/acme/demo/actions/runs/5/jobs', { jobs: [{ id: 9, conclusion: 'success' }, { id: 10, conclusion: 'skipped' }] }),
    { match: { method: 'GET', path: '/repos/acme/demo/actions/jobs/9/logs' }, respond: { status: 302, text: '', headers: { location: `${API_PLACEHOLDER}/signed/9` } }, times: 100 },
    { match: { method: 'GET', path: '/signed/9' }, respond: requests => ({ status: 200, text: resultLog(requests), headers: { 'content-type': 'text/plain' } }), times: 100 },
  )
})

function blobOf(index: number): string {
  return String(index + 1).repeat(40)
}

// 作業ツリーのファイルと、それだけを含む一時ブランチを push する git の応答
function prepareFiles(world: World, operation: string, prefix: string, names: readonly string[]): void {
  const { repositoryDirectory } = sandboxOf(stateOf(world))
  const { git } = doublesOf(world)
  git.respond(repositoryDirectory, {
    'rev-parse --absolute-git-dir': { stdout: `${path.join(repositoryDirectory, '.git')}\n`, isOptional: true },
    'write-tree': { stdout: `${TREE}\n` },
    [`commit-tree ${TREE} -m ${operation} <ID> [skip ci]`]: { stdout: `${PUSHED}\n` },
    [`push origin ${PUSHED}:refs/heads/${prefix}/<ID>`]: {},
    [`update-ref -d refs/remotes/origin/${prefix}/<ID>`]: {},
  })
  for (const [index, name] of names.entries()) {
    const file = path.join(repositoryDirectory, name)
    writeFileSync(file, `${name}\n`)
    git.respond(repositoryDirectory, {
      [`hash-object -w --no-filters -- ${file}`]: { stdout: `${blobOf(index)}\n` },
      [`update-index --add --cacheinfo 100644,${blobOf(index)},${name}`]: {},
    })
  }
}

Given('リポジトリに、画像 `before.png` と `after.png` がある', function (this: World) {
  stateOf(this).input = { pr_ref: 'acme/demo/21', files: ['before.png', 'after.png'] }
  prepareFiles(this, 'pr-attach', 'pecot-attach', ['before.png', 'after.png'])
})

const RENDERED_BODIES = new Map([['plan.html', '<h1>計画</h1>'], ['body.html', '<h1>本文</h1>']])

Given('リポジトリに、Markdown のファイル `plan.md` と `body.md` がある', function (this: World) {
  stateOf(this).input = { files: ['plan.md', 'body.md'], destination: 'pages' }
  prepareFiles(this, 'markdown-render', 'pecot-render', ['plan.md', 'body.md'])
  const temporary = 'refs/pecot-tmp/pecot-render/<ID>'
  doublesOf(this).git.respond(sandboxOf(stateOf(this)).repositoryDirectory, {
    [`fetch --no-tags --refmap= origin +refs/heads/pecot-render/<ID>:${temporary}`]: {},
    [`rev-parse ${temporary}`]: { stdout: `${RENDERED}\n` },
    [`update-ref -d ${temporary}`]: {},
    [`ls-tree --name-only -z ${RENDERED}`]: { stdout: 'body.html\0body.md\0plan.html\0plan.md\0' },
    ...Object.fromEntries([...RENDERED_BODIES].map(([name, body]) => [`cat-file blob ${RENDERED}:${name}`, { stdout: `${body}\n` }])),
  })
})

When('エージェントが、PR の CI の完了を待つ', { timeout: MINUTE }, async function (this: World) {
  const { input } = stateOf(this)
  if (input === undefined) throw new Error('PR がありません')
  await callTool(this, 'pr_wait', input)
})

async function waitAllowingReviewFailure(world: World, mode: 'ci' | 'merge'): Promise<void> {
  const { input } = stateOf(world)
  if (input === undefined) throw new Error('PR がありません')
  await callTool(world, 'pr_wait', { ...input, mode, allowed_failures: ['review'] })
}

When('エージェントが、自動レビューの失敗を許可して、PR の CI の完了を待つ', { timeout: MINUTE }, async function (this: World) {
  await waitAllowingReviewFailure(this, 'ci')
})

When('エージェントが、自動レビューの失敗を許可して、PR のマージを待つ', { timeout: MINUTE }, async function (this: World) {
  await waitAllowingReviewFailure(this, 'merge')
})

When('エージェントが、PR に画像を添付する', { timeout: 25 * MINUTE }, async function (this: World) {
  const name = 'pr_attachment_create'
  if (hasOpsRuns(this)) {
    await callWithOpsRuns(this, name)
    return
  }
  let { input } = stateOf(this)
  if (input === undefined) {
    const { pullRequest, work, directory } = preparedInTemporaryRepository()
    input = { pr_ref: pullRequest, files: [`${work}/cuj-shot.png`], directory }
  }
  await callTool(this, name, input)
})

When('エージェントが、Markdown のファイルを HTML のページに変換する', { timeout: 25 * MINUTE }, async function (this: World) {
  const name = 'pr_attachment_render'
  if (hasOpsRuns(this)) {
    await callWithOpsRuns(this, name)
    return
  }
  let { input } = stateOf(this)
  if (input === undefined) {
    const { work, directory } = preparedInTemporaryRepository()
    input = { files: [`${work}/render.md`], destination: `${work}/pages`, directory }
  }
  await callTool(this, name, input)
})

Then('すべての要求が、`https:\\/\\/api.octocorp.ghe.com` に届く', function (this: World) {
  const { relay } = stateOf(this)
  if (relay === undefined) throw new Error('ツールをまだ呼び出していません')
  requireRequestsTo('https://api.octocorp.ghe.com', relay.urls(), 'all')
})

Then('CI の成功が返される', function (this: World) {
  const outcome = resultOf(this).structuredContent?.outcome
  if (outcome !== 'CI_PASSED') throw new Error(`outcome が CI_PASSED でない: ${JSON.stringify(stateOf(this).result)}`)
})

function receivedPaths(world: World): readonly string[] {
  const requests = stateOf(world).github?.requests() ?? []
  return requests.map(request => request.type === 'rest' ? `${request.method} ${request.path}` : request.operation)
}

Then('GitHub が、チェックの読み取りと commit の status の読み取りの要求を受信する', function (this: World) {
  resultOf(this)
  const paths = receivedPaths(this)
  const missing = ['check-runs', 'status'].map(kind => `GET /repos/acme/app/commits/${HEAD_SHA}/${kind}`).filter(expected => !paths.includes(expected))
  if (missing.length > 0) throw new Error(`GitHub が受信していない要求があります: ${missing.join(' / ')}、実際: ${paths.join(' / ')}`)
})

Then('GitHub が、各要求を、前の要求への応答の後に受信する', function (this: World) {
  const paths = receivedPaths(this)
  const overlapped = overlappedPositions(stateOf(this).github?.timings() ?? []).map(position => paths.at(position))
  if (overlapped.length > 0) throw new Error(`前の要求への応答より前に受信した要求が ${String(overlapped.length)} 件あります: ${overlapped.join(' / ')}`)
})

Then('PR のマージが返される', function (this: World) {
  assert.equal(resultOf(this).structuredContent?.outcome, 'MERGED')
})

Then('CI の完了の前に、task が返される', function (this: World) {
  const { outcome } = stateOf(this)
  if (outcome?.kind !== 'task') throw new Error(`task が返っていない: ${JSON.stringify(outcome)}`)
})

Then('完了した task の結果として、CI の成功が返される', { timeout: MINUTE }, async function (this: World) {
  const { outcome, tasks } = stateOf(this)
  if (tasks === undefined || outcome?.kind !== 'task') throw new Error(`task が返っていない: ${JSON.stringify(outcome)}`)
  const finished = await tasks.waitFor(outcome.task.taskId, { pollIntervalMs: 100 })
  this.attach(JSON.stringify(finished, undefined, 2), { mediaType: 'application/json', fileName: 'task の結果' })
  const result = finished.status === 'completed' ? RESULT.parse(finished.result) : undefined
  if (result?.structuredContent?.outcome !== 'CI_PASSED') throw new Error(`task の結果の outcome が CI_PASSED でない: ${JSON.stringify(finished)}`)
})

Then('2 つの画像だけがある一時的なブランチが、push される', function (this: World) {
  const state = stateOf(this)
  const branch = dispatchesOf(state.github?.requests() ?? []).at(0)?.params.branch ?? ''
  const index = path.join(sandboxOf(state).repositoryDirectory, '.git', `${branch.replace('/', '-')}.index`)
  const calls = doublesOf(this).git.calls().filter(call => ['update-index', 'write-tree', 'push'].includes(call.arguments[0] ?? ''))
  assert.deepEqual(calls.map(call => [...call.arguments, call.indexFile]), [
    ['update-index', '--add', '--cacheinfo', `100644,${blobOf(0)},before.png`, index],
    ['update-index', '--add', '--cacheinfo', `100644,${blobOf(1)},after.png`, index],
    ['write-tree', index],
    ['push', 'origin', `${PUSHED}:refs/heads/${branch}`, ''],
  ])
})

Then('`pr-attach` が、1 回起動される', function (this: World) {
  const dispatches = dispatchesOf(stateOf(this).github?.requests() ?? [])
  assert.deepEqual(dispatches.map(({ operation, params }) => ({ operation, pr: params.pr })), [{ operation: 'pr-attach', pr: 21 }])
})

// PR に添付した画像は、どちらのテストダブルとテスト環境でも、共通の結果から読む
Then(/^添付した画像として、(`[\w.-]+`|`before\.png` と `after\.png`) が返される$/u, function (this: World, names: string) {
  const [result] = commonStateOf(this).results
  assert.deepEqual(result?.structuredContent['attached'], names.replaceAll('`', '').split(' と '), JSON.stringify(result))
})

Then('`pr-attach` の実行の URL が返される', function (this: World) {
  assert.equal(resultOf(this).structuredContent?.run_url, RUN_URL)
})

function pagesDirectory(world: World): string {
  return path.join(sandboxOf(stateOf(world)).repositoryDirectory, 'pages')
}

Then('保存先に、`plan.html` と `body.html` が作成される', function (this: World) {
  assert.deepEqual(readdirSync(pagesDirectory(this)).toSorted(compareStrings), ['body.html', 'plan.html'])
})

const MISSING_STYLE = 'ページに github-markdown-css が無い'

function hasStyle(file: string): boolean {
  return readFileSync(file, 'utf8').includes(readFileSync(MARKDOWN_CSS, 'utf8').trimEnd())
}

Then('どちらのページにも、GitHub が描画した本文がある', function (this: World) {
  const missing = [...RENDERED_BODIES].filter(([name, body]) => !readFileSync(path.join(pagesDirectory(this), name), 'utf8').includes(body))
  assert.deepEqual(missing, [])
})

Then('どちらのページにも、github-markdown-css のスタイルがある', function (this: World) {
  const missing = [...RENDERED_BODIES].filter(([name]) => !hasStyle(path.join(pagesDirectory(this), name)))
  assert.deepEqual(missing, [], MISSING_STYLE)
})

Then('2 つのページの絶対パスが返される', function (this: World) {
  assert.deepEqual(resultOf(this).structuredContent?.pages?.toSorted(compareStrings), ['body.html', 'plan.html'].map(name => path.join(pagesDirectory(this), name)))
})

Then('保存先に、`render.html` が作成される', function (this: World) {
  assert.ok(existsSync(savedPage()), JSON.stringify(stateOf(this).result))
})

Then('作成したページの絶対パスが返される', function (this: World) {
  const pages = resultOf(this).structuredContent?.pages ?? []
  assert.ok(pages.includes(savedPage()), JSON.stringify(pages))
})

Then('`render.html` に、GitHub が描画した本文がある', function () {
  const html = readFileSync(savedPage(), 'utf8')
  assert.match(html, /<h1[^>]*>.*描かせる文書/su)
})

Then('`render.html` に、github-markdown-css のスタイルがある', function () {
  assert.ok(hasStyle(savedPage()), MISSING_STYLE)
})

Then('手元の clone のファイル・index・HEAD が、変化しない', function (this: World) {
  const { clone } = stateOf(this)
  if (clone === undefined) throw new Error('入力に directory がありません')
  const after = snapshotOf(clone.directory)
  if (after !== clone.snapshot) throw new Error(`clone が変わった: ${clone.snapshot} → ${after}`)
})

After(async function (this: World) {
  const state = stateOf(this)
  for (const close of state.closers) await close()
  state.restore?.()
  await state.github?.close()
  const problems = state.sandbox === undefined ? [] : state.github?.problems() ?? []
  for (const directory of state.temporary) rmSync(directory, { recursive: true, force: true })
  assert.deepEqual(problems, [])
})
