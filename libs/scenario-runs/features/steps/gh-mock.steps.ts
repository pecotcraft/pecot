/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { After, Given, Then, When } from '@cucumber/cucumber'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

import { GH_MOCK_BIN, ghMockFixture, startGithubMockServer } from '../../src/infra/gh-mock.js'
import { EVAL_PULL, evalLogOf, evalRunOf, isRealGhCalled, realGhStandIn } from './plugin-eval-run.js'
import { REPO_ROOT } from './world.js'
import type { FeatureRunWorld } from './world.js'

const REPOSITORY = 'repos/example-org/example-app'
const HEAD_SHA = 'c0ffee0000000000000000000000000000000021'

interface GhRun {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number
}

interface GhMockState {
  readonly runs: GhRun[]
  readonly closers: (() => Promise<void> | void)[]
  toolResult?: unknown
}

const states = new WeakMap<FeatureRunWorld, GhMockState>()

function stateOf(world: FeatureRunWorld): GhMockState {
  const found = states.get(world)
  if (found !== undefined) return found
  const created: GhMockState = { runs: [], closers: [] }
  states.set(world, created)
  return created
}

function githubMocks(world: FeatureRunWorld): string {
  return path.join(world.runDirectory, 'mocks', 'github')
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(value, undefined, 2)}\n`)
}

function pullRequest(state: 'open' | 'closed', isMerged: boolean): Record<string, unknown> {
  return {
    number: 21,
    state,
    merged: isMerged,
    // REST はマージの後の mergeable を null で返す
    // eslint-disable-next-line unicorn/no-null -- REST の応答の JSON の null
    mergeable: isMerged ? null : true,
    head: { ref: 'feat/greet/7', sha: HEAD_SHA },
    base: { ref: 'main' },
    html_url: 'https://github.com/example-org/example-app/pull/21',
  }
}

// 評価されるスキルが取得する PR の応答を用意し、eval の実行にも渡す
function writePullRequest(world: FeatureRunWorld): void {
  writeJson(ghMockFixture(githubMocks(world), EVAL_PULL), pullRequest('open', false))
  evalRunOf(world).ghMocks = githubMocks(world)
}

function writeChecks(world: FeatureRunWorld): void {
  writeJson(ghMockFixture(githubMocks(world), `${REPOSITORY}/commits/${HEAD_SHA}/check-runs`), {
    total_count: 1,
    check_runs: [{ id: 1, name: 'ci-result', head_sha: HEAD_SHA, status: 'completed', conclusion: 'success' }],
  })
  writeJson(ghMockFixture(githubMocks(world), `${REPOSITORY}/actions/runs`), { total_count: 0, workflow_runs: [] })
  writeJson(ghMockFixture(githubMocks(world), `${REPOSITORY}/commits/${HEAD_SHA}/status`), {
    state: 'pending', sha: HEAD_SHA, total_count: 0, statuses: [],
  })
}

// mock の gh が呼んだ回数を数えるファイルを、/tmp ではなく実行のディレクトリの下に置く
function mockTemporaryDirectory(world: FeatureRunWorld): string {
  const directory = path.join(world.runDirectory, 'tmp')
  mkdirSync(directory, { recursive: true })
  return directory
}

function mockEnvironment(world: FeatureRunWorld): NodeJS.ProcessEnv {
  return {
    ...process.env,
    PATH: [GH_MOCK_BIN, realGhStandIn(world), process.env['PATH'] ?? ''].join(path.delimiter),
    EVAL_GH_MOCKS: githubMocks(world),
    TMPDIR: mockTemporaryDirectory(world),
  }
}

function runBash(world: FeatureRunWorld, command: string): GhRun {
  const run = spawnSync('bash', ['-c', command], { cwd: REPO_ROOT, encoding: 'utf8', env: mockEnvironment(world) })
  const result = { stdout: run.stdout, stderr: run.stderr, exitCode: run.status ?? 1 }
  world.attach(JSON.stringify(result, undefined, 2), { mediaType: 'application/json', fileName: 'コマンドの結果' })
  return result
}

function lastRun(world: FeatureRunWorld): GhRun {
  const run = stateOf(world).runs.at(-1)
  if (run === undefined) throw new Error('コマンドを実行していません')
  return run
}

function parsed(run: GhRun): unknown {
  if (run.exitCode !== 0) throw new Error(`gh が終了コード ${String(run.exitCode)} で終了しました: ${run.stderr}`)
  return JSON.parse(run.stdout)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

Given('eval のシナリオに、PR の応答を用意している', function (this: FeatureRunWorld) {
  writePullRequest(this)
})

Given('eval のシナリオに、PR #21 の応答だけを用意している', function (this: FeatureRunWorld) {
  writePullRequest(this)
})

Given('eval のシナリオに、PR のチェックが成功した応答を用意している', function (this: FeatureRunWorld) {
  writeChecks(this)
})

Given('eval のシナリオに、PR の履歴が 1 件も無い応答を用意している', function (this: FeatureRunWorld) {
  writeJson(ghMockFixture(githubMocks(this), `${REPOSITORY}/issues/21/timeline`), [])
})

Given('eval のシナリオに、同じ PR の応答を 2 つ用意している', function (this: FeatureRunWorld) {
  for (const order of [1, 2]) writeJson(ghMockFixture(githubMocks(this), EVAL_PULL, order), pullRequest('open', false))
})

Given(/^([12]) つ目の応答では、PR が(開いている|マージされている)$/u, function (this: FeatureRunWorld, order: string, status: string) {
  const isMerged = status === 'マージされている'
  writeJson(ghMockFixture(githubMocks(this), EVAL_PULL, Number(order)), pullRequest(isMerged ? 'closed' : 'open', isMerged))
})

function ghApi(world: FeatureRunWorld, arguments_: string): void {
  stateOf(world).runs.push(runBash(world, `gh api --hostname github.com ${arguments_}`))
}

When('評価されるスキルが、gh で PR を取得する', function (this: FeatureRunWorld) {
  ghApi(this, EVAL_PULL)
})

When('評価されるスキルが、gh で PR #22 を取得する', function (this: FeatureRunWorld) {
  ghApi(this, `${REPOSITORY}/pulls/22`)
})

When('評価されるスキルが、gh で PR を 3 回取得する', function (this: FeatureRunWorld) {
  for (let count = 0; count < 3; count += 1) ghApi(this, EVAL_PULL)
})

When('評価されるスキルが、gh で PR のチェックをすべてのページから取得する', function (this: FeatureRunWorld) {
  ghApi(this, `--paginate --slurp "${REPOSITORY}/commits/${HEAD_SHA}/check-runs?filter=latest&per_page=100"`)
})

// git と node だけがあり、gh の無い PATH
function pathWithoutGh(world: FeatureRunWorld): string {
  const directory = path.join(world.runDirectory, 'bin-without-gh')
  mkdirSync(directory, { recursive: true })
  const git = spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim()
  symlinkSync(git, path.join(directory, 'git'))
  symlinkSync(process.execPath, path.join(directory, 'node'))
  return directory
}

// pecot-workflow の MCP サーバを起動し、gh の無い PATH と、用意した応答を返すサーバの接続先を渡す
When('評価されるスキルが、pecot-workflow の MCP ツールで、PR の CI の完了を待つ', async function (this: FeatureRunWorld) {
  const state = stateOf(this)
  const server = startGithubMockServer(githubMocks(this), mockTemporaryDirectory(this))
  state.closers.push(server.stop)
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', path.join(REPO_ROOT, 'plugins/pecot-workflow/cli/src/main.ts')],
    cwd: REPO_ROOT,
    env: { ...process.env, PATH: pathWithoutGh(this), PECOT_GITHUB_API_URL: server.url, PECOT_GITHUB_COM_TOKEN: 'mock-token' },
  })
  const client = new Client({ name: 'scenario-runs', version: '0.0.0' })
  state.closers.push(async () => {
    await client.close()
  })
  await client.connect(transport)
  state.toolResult = await client.callTool({ name: 'pr_wait', arguments: { mode: 'ci', pr_ref: 'https://github.com/example-org/example-app/pull/21' } })
  this.attach(JSON.stringify(state.toolResult, undefined, 2), { mediaType: 'application/json', fileName: 'pr_wait の結果' })
})

Then('応答に、PR の状態・マージの有無・マージの可否・先頭のコミットが含まれる', function (this: FeatureRunWorld) {
  const body = parsed(lastRun(this))
  if (!isRecord(body)) throw new Error(`応答が JSON のオブジェクトではありません: ${lastRun(this).stdout}`)
  const head = body['head']
  const missing = ['state', 'merged', 'mergeable'].filter(key => !Object.hasOwn(body, key))
  if (!isRecord(head) || typeof head['sha'] !== 'string') missing.push('head.sha')
  if (missing.length > 0) throw new Error(`応答に ${missing.join('・')} がありません: ${lastRun(this).stdout}`)
})

Then('応答が、ページごとの応答の一覧になる', function (this: FeatureRunWorld) {
  const body = parsed(lastRun(this))
  if (!Array.isArray(body) || body.length !== 1 || !isRecord(body[0]) || !Array.isArray(body[0]['check_runs'])) {
    throw new Error(`応答が、check-runs の 1 ページを要素とする配列ではありません: ${lastRun(this).stdout}`)
  }
})

function requirePullStatus(run: GhRun | undefined, status: string): void {
  if (run === undefined) throw new Error('PR を取得していません')
  const body = parsed(run)
  const isMerged = status === 'マージされている'
  if (!isRecord(body) || body['merged'] !== isMerged || body['state'] !== (isMerged ? 'closed' : 'open')) throw new Error(`応答の PR が${status}状態ではありません: ${run.stdout}`)
}

Then('1 回目の応答では、PR が開いている', function (this: FeatureRunWorld) {
  requirePullStatus(stateOf(this).runs[0], '開いている')
})

Then('2 回目と 3 回目の応答では、PR がマージされている', function (this: FeatureRunWorld) {
  const { runs } = stateOf(this)
  for (const index of [1, 2]) requirePullStatus(runs.at(index), 'マージされている')
})

Then('gh の要求が、GitHub に送信されない', function (this: FeatureRunWorld) {
  if (isRealGhCalled(this)) throw new Error('PATH の後ろの gh が呼び出されました')
})

Then('gh が、エラーメッセージを表示して失敗する', function (this: FeatureRunWorld) {
  const { exitCode, stderr } = lastRun(this)
  if (exitCode !== 1) throw new Error(`終了コードが 1 ではありません: ${String(exitCode)}`)
  if (!/^gh: /mu.test(stderr)) throw new Error(`標準エラー出力に gh: で始まる行がありません: ${stderr}`)
})

Then('CI が成功したことが返る', function (this: FeatureRunWorld) {
  const result = stateOf(this).toolResult
  const structured = isRecord(result) ? result['structuredContent'] : undefined
  if (!isRecord(structured) || structured['outcome'] !== 'CI_PASSED') throw new Error(`outcome が CI_PASSED ではありません: ${JSON.stringify(result)}`)
})

After(async function (this: FeatureRunWorld) {
  for (const close of stateOf(this).closers.toReversed()) await close()
})

Then('評価されるスキルの gh が、用意した PR の応答を返す', function (this: FeatureRunWorld) {
  const log = evalLogOf(this)
  if (!log.hasGh) throw new Error(`PATH の先頭 ${log.pathHead} に gh がありません`)
  const expected = readFileSync(ghMockFixture(githubMocks(this), EVAL_PULL), 'utf8')
  if (log.ghMocksFixture !== expected) throw new Error(`EVAL_GH_MOCKS のディレクトリに、用意した応答がありません: ${String(log.ghMocksFixture)}`)
  if (log.ghOutput === null || JSON.stringify(JSON.parse(log.ghOutput)) !== JSON.stringify(JSON.parse(expected))) throw new Error(`gh の応答が、用意した応答と違います: ${String(log.ghOutput)}`)
  if (isRealGhCalled(this)) throw new Error('PATH の後ろの gh が呼び出されました')
})
