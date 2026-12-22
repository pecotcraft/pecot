/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { After, Given, Then, When } from '@cucumber/cucumber'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

import { GH_MOCK_BIN, ghMockFixture, startGithubMockServer } from '../../../src/infra/gh-mock.js'
import { runPluginEval } from '../../../src/infra/plugin-eval.js'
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
  childLog?: ChildLog
}

interface ChildLog {
  readonly pathHead: string
  readonly hasGh: boolean
  readonly ghOutput: string
  readonly ghMocks: string | null
  readonly ghMocksFixture: string | null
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

function writePullRequest(world: FeatureRunWorld): void {
  writeJson(ghMockFixture(githubMocks(world), `${REPOSITORY}/pulls/21`), pullRequest('open', false))
}

function writeChecks(world: FeatureRunWorld): void {
  writeJson(ghMockFixture(githubMocks(world), `${REPOSITORY}/commits/${HEAD_SHA}/check-runs`), {
    total_count: 1,
    check_runs: [{ id: 1, name: 'ci-result', head_sha: HEAD_SHA, status: 'completed', conclusion: 'success' }],
  })
  writeJson(ghMockFixture(githubMocks(world), `${REPOSITORY}/commits/${HEAD_SHA}/status`), {
    state: 'pending', sha: HEAD_SHA, total_count: 0, statuses: [],
  })
}

// 本物の gh の代わりに PATH の後ろに置き、呼ばれたら記録する
function realGhStandIn(world: FeatureRunWorld): string {
  const directory = path.join(world.runDirectory, 'real-gh')
  mkdirSync(directory, { recursive: true })
  const log = path.join(directory, 'called')
  writeFileSync(path.join(directory, 'gh'), `#!/usr/bin/env bash\necho "$@" >> ${JSON.stringify(log)}\nexit 0\n`)
  chmodSync(path.join(directory, 'gh'), 0o755)
  return directory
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
  const script = path.join(world.runDirectory, 'command.sh')
  writeFileSync(script, command.replaceAll('<head の SHA>', () => '$1'))
  const run = spawnSync('bash', [script, HEAD_SHA], { cwd: REPO_ROOT, encoding: 'utf8', env: mockEnvironment(world) })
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

Given('Scenario の mock の github に、PR #21 の REST の形の fixture がある', function (this: FeatureRunWorld) {
  writePullRequest(this)
})

Given('Scenario の mock の github に、PR #21 の fixture だけがある', function (this: FeatureRunWorld) {
  writePullRequest(this)
})

Given('Scenario の mock の github に、PR #21 の head の commit で成功した check の fixture がある', function (this: FeatureRunWorld) {
  writeChecks(this)
})

Given('Scenario の mock の github に、PR #21 と、空の timeline の fixture がある', function (this: FeatureRunWorld) {
  writePullRequest(this)
  writeJson(ghMockFixture(githubMocks(this), `${REPOSITORY}/issues/21/timeline`), [])
})

Given('Scenario の mock の github に、PR #21 の fixture が 2 つある', function (this: FeatureRunWorld) {
  writeJson(ghMockFixture(githubMocks(this), `${REPOSITORY}/pulls/21`, 1), pullRequest('open', false))
  writeJson(ghMockFixture(githubMocks(this), `${REPOSITORY}/pulls/21`, 2), pullRequest('closed', true))
})

function readFixture(world: FeatureRunWorld, order: number): unknown {
  const file = ghMockFixture(githubMocks(world), `${REPOSITORY}/pulls/21`, order)
  return JSON.parse(readFileSync(file, 'utf8'))
}

Given('1 つ目の fixture の PR は open で、2 つ目の fixture の PR は merged になっている', function (this: FeatureRunWorld) {
  const first = readFixture(this, 1)
  const second = readFixture(this, 2)
  if (!isRecord(first) || first['state'] !== 'open' || !isRecord(second) || second['merged'] !== true) throw new Error('fixture の PR の状態が open と merged ではありません')
})

When('開発者が次のコマンドで gh api を実行する', function (this: FeatureRunWorld, command: string) {
  stateOf(this).runs.push(runBash(this, command))
})

When('開発者が次のコマンドで gh api を 3 回実行する', function (this: FeatureRunWorld, command: string) {
  for (let count = 0; count < 3; count += 1) stateOf(this).runs.push(runBash(this, command))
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

// pecot-workflow の MCP サーバを起動し、gh の無い PATH と mock の github の接続先を渡す
When('開発者が、GitHub の API の接続先を mock の github にして、pr_wait を次の入力で呼び出す', async function (this: FeatureRunWorld, input: string) {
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
  const parsedInput: unknown = JSON.parse(input)
  if (!isRecord(parsedInput)) throw new Error(`入力が JSON のオブジェクトではありません: ${input}`)
  state.toolResult = await client.callTool({ name: 'pr_wait', arguments: parsedInput })
  this.attach(JSON.stringify(state.toolResult, undefined, 2), { mediaType: 'application/json', fileName: 'pr_wait の結果' })
})

Then('応答は REST の pulls の項目 `state`・`merged`・`mergeable`・`head.sha` を含む', function (this: FeatureRunWorld) {
  const body = parsed(lastRun(this))
  if (!isRecord(body)) throw new Error(`応答が JSON のオブジェクトではありません: ${lastRun(this).stdout}`)
  const head = body['head']
  const missing = ['state', 'merged', 'mergeable'].filter(key => !Object.hasOwn(body, key))
  if (!isRecord(head) || typeof head['sha'] !== 'string') missing.push('head.sha')
  if (missing.length > 0) throw new Error(`応答に ${missing.join('・')} がありません: ${lastRun(this).stdout}`)
})

Then('応答は JSON の配列になり、配列の各要素は 1 ページの応答になる', function (this: FeatureRunWorld) {
  const body = parsed(lastRun(this))
  if (!Array.isArray(body) || body.length !== 1 || !isRecord(body[0]) || !Array.isArray(body[0]['check_runs'])) {
    throw new Error(`応答が、check-runs の 1 ページを要素とする配列ではありません: ${lastRun(this).stdout}`)
  }
})

Then('1 回目の応答は open で、2 回目と 3 回目の応答は merged になる', function (this: FeatureRunWorld) {
  const states_ = stateOf(this).runs.map((run) => {
    const body = parsed(run)
    return isRecord(body) && body['merged'] === true ? 'merged' : (isRecord(body) ? String(body['state']) : 'unknown')
  })
  if (states_.join(',') !== 'open,merged,merged') throw new Error(`応答の順が open・merged・merged ではありません: ${states_.join('・')}`)
})

Then('gh は GitHub に問い合わせず、終了コード 1 で終了する', function (this: FeatureRunWorld) {
  const run = lastRun(this)
  if (run.exitCode !== 1) throw new Error(`終了コードが 1 ではありません: ${String(run.exitCode)}`)
  if (existsSync(path.join(this.runDirectory, 'real-gh', 'called'))) throw new Error('PATH の後ろの gh が呼ばれました')
})

Then('stderr に、`gh:` で始まる行を出力する', function (this: FeatureRunWorld) {
  const { stderr } = lastRun(this)
  if (!/^gh: /mu.test(stderr)) throw new Error(`stderr に gh: で始まる行がありません: ${stderr}`)
})

Then('結果の `outcome` は `CI_PASSED` になる', function (this: FeatureRunWorld) {
  const result = stateOf(this).toolResult
  const structured = isRecord(result) ? result['structuredContent'] : undefined
  if (!isRecord(structured) || structured['outcome'] !== 'CI_PASSED') throw new Error(`outcome が CI_PASSED ではありません: ${JSON.stringify(result)}`)
})

After(async function (this: FeatureRunWorld) {
  for (const close of stateOf(this).closers.toReversed()) await close()
})

// 子の環境の PATH の先頭と EVAL_GH_MOCKS を記録し、子の中から gh api を実行する claude のテストダブル
const FAKE_CLAUDE = `#!/usr/bin/env node
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const head = (process.env.PATH ?? '').split(path.delimiter)[0]
const mocks = process.env.EVAL_GH_MOCKS ?? null
const fixture = mocks === null ? null : path.join(mocks, ${JSON.stringify(path.posix.join('fixtures', 'gh-api', REPOSITORY, 'pulls', '21.json'))})
let ghOutput = ''
try {
  ghOutput = execFileSync('gh', ['api', '--hostname', 'github.com', ${JSON.stringify(`${REPOSITORY}/pulls/21`)}], { encoding: 'utf8' })
}
catch (error) {
  ghOutput = String(error.stderr ?? error.message)
}
fs.writeFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({
  pathHead: head,
  hasGh: fs.existsSync(path.join(head, 'gh')),
  ghOutput,
  ghMocks: mocks,
  ghMocksFixture: fixture !== null && fs.existsSync(fixture) ? fs.readFileSync(fixture, 'utf8') : null,
}))
`

function isChildLog(value: unknown): value is ChildLog {
  return isRecord(value) && typeof value['pathHead'] === 'string' && typeof value['ghOutput'] === 'string'
}

Given('@eval の Scenario に、mock の github のディレクトリがある', function (this: FeatureRunWorld) {
  writePullRequest(this)
})

When('scenario-runs が次のケースで claude plugin eval を起動する', function (this: FeatureRunWorld, caseName: string) {
  const bin = path.join(this.runDirectory, 'fake-claude-bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(path.join(bin, 'claude'), FAKE_CLAUDE)
  chmodSync(path.join(bin, 'claude'), 0o755)
  const log = path.join(this.runDirectory, 'fake-claude.json')
  const saved = { PATH: process.env['PATH'], FAKE_CLAUDE_LOG: process.env['FAKE_CLAUDE_LOG'] }
  process.env['PATH'] = [bin, realGhStandIn(this), saved.PATH ?? ''].join(path.delimiter)
  process.env['FAKE_CLAUDE_LOG'] = log
  try {
    runPluginEval({
      pluginCopy: path.join(this.runDirectory, 'plugin'),
      evalDirectory: 'scenario-eval',
      caseName: caseName.trim(),
      allowedTools: [],
      scaffold: false,
      output: path.join(this.runDirectory, 'eval.json'),
      cwd: this.runDirectory,
      ghMocks: githubMocks(this),
    })
  }
  finally {
    process.env['PATH'] = saved.PATH
    if (saved.FAKE_CLAUDE_LOG === undefined) delete process.env['FAKE_CLAUDE_LOG']
    else process.env['FAKE_CLAUDE_LOG'] = saved.FAKE_CLAUDE_LOG
  }
  const parsedLog: unknown = existsSync(log) ? JSON.parse(readFileSync(log, 'utf8')) : undefined
  if (!isChildLog(parsedLog)) throw new Error('claude のテストダブルが子の環境を記録していません')
  stateOf(this).childLog = parsedLog
  this.attach(JSON.stringify(parsedLog, undefined, 2), { mediaType: 'application/json', fileName: '子の環境' })
})

function childLog(world: FeatureRunWorld): ChildLog {
  const log = stateOf(world).childLog
  if (log === undefined) throw new Error('子の環境を記録していません')
  return log
}

Then('子の環境の `PATH` の先頭が mock の gh のディレクトリになる', function (this: FeatureRunWorld) {
  const log = childLog(this)
  if (!log.hasGh) throw new Error(`PATH の先頭 ${log.pathHead} に gh がありません`)
  const expected = readFileSync(ghMockFixture(githubMocks(this), `${REPOSITORY}/pulls/21`), 'utf8')
  if (JSON.stringify(JSON.parse(log.ghOutput)) !== JSON.stringify(JSON.parse(expected))) throw new Error(`子の gh の応答が Scenario の fixture と違います: ${log.ghOutput}`)
  if (existsSync(path.join(this.runDirectory, 'real-gh', 'called'))) throw new Error('子の gh が PATH の後ろの gh を呼びました')
})

Then('子の環境の `EVAL_GH_MOCKS` が Scenario の mock の github のディレクトリを指す', function (this: FeatureRunWorld) {
  const log = childLog(this)
  if (log.ghMocks === null) throw new Error('子の環境に EVAL_GH_MOCKS がありません')
  const expected = readFileSync(ghMockFixture(githubMocks(this), `${REPOSITORY}/pulls/21`), 'utf8')
  if (log.ghMocksFixture !== expected) throw new Error(`EVAL_GH_MOCKS の ${log.ghMocks} に、Scenario の fixture がありません`)
})
