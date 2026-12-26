/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは Scenario の一時のディレクトリと /proc の下 */
// Cucumber の step は 1 つの名前空間なので、呼び出しを取り消すシナリオの step だけをこのファイルに分ける
import { chmodSync, copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'

import { Given, Then, When, type World } from '@cucumber/cucumber'

import { baseEnvironment, writeFiles } from '../../../cli/tests/parity/setup.js'
import type { Sandbox } from '../../../cli/tests/parity/setup.js'

import { BRANCH, callTool, cleanupOf, connect, createRepository, git, mergedReads, writeProjectConfig } from './git-tools-sandbox.js'
import type { Connection } from './git-tools-sandbox.js'

const LOWER = 'feat/demo/11'
const WAIT_MILLISECONDS = 10_000
const GONE_MILLISECONDS = 2000

interface Pending {
  readonly controller: AbortController
  readonly settled: Promise<boolean>
  /**
  応答の無さを確かめる tools/call の要求の id
  */
  readonly id: number | string
  /**
  git のコマンドと、その子のプロセス
  */
  readonly pids: readonly number[]
  readonly before: string
}

interface State {
  sandbox: Sandbox | undefined
  connection: Connection | undefined
  pending: Pending | undefined
  isPinged: boolean
  isListed: boolean
  isServerGone: boolean
  readonly answered: (number | string)[]
}

const STATES = new WeakMap<World, State>()

function stateOf(world: World): State {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: State = { sandbox: undefined, connection: undefined, pending: undefined, isPinged: false, isListed: false, isServerGone: false, answered: [] }
  STATES.set(world, created)
  return created
}

function prepared(world: World): { readonly sandbox: Sandbox, readonly connection: Connection, readonly state: State } {
  const state = stateOf(world)
  const { sandbox, connection } = state
  if (sandbox === undefined || connection === undefined) throw new Error('サーバに接続していません')
  return { sandbox, connection, state }
}

function pendingOf(world: World): Pending {
  const { pending } = stateOf(world)
  if (pending === undefined) throw new Error('待っている呼び出しがありません')
  return pending
}

// ブランチの先頭と .pecot/state の中身
function snapshotOf(sandbox: Sandbox): string {
  const directory = path.join(sandbox.repositoryDirectory, '.pecot', 'state')
  const files = readdirSync(directory).toSorted((left, right) => left.localeCompare(right)).map(name => [name, readFileSync(path.join(directory, name), 'utf8')])
  return JSON.stringify({ branches: git(sandbox, ['for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads']), files })
}

// プロセスは、存在を確かめた直後にも終了する。/proc のファイルを開く前の終了は ENOENT、開いた後の終了と kill は ESRCH になる
function ifRunning<T>(operation: () => T): T | undefined {
  try {
    return operation()
  }
  catch (error: unknown) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ESRCH')) return undefined
    throw error
  }
}

function processStat(pid: number): { readonly state: string, readonly parent: number } | undefined {
  const stat = ifRunning(() => readFileSync(`/proc/${String(pid)}/stat`, 'utf8'))
  if (stat === undefined) return undefined
  const [state = '', parent = ''] = stat.replace(/^.*\) /su, '').split(' ', 2)
  return { state, parent: Number(parent) }
}

function isAlive(pid: number): boolean {
  const stat = processStat(pid)
  return stat !== undefined && stat.state !== 'Z'
}

function killIfAlive(pid: number): void {
  if (isAlive(pid)) ifRunning(() => process.kill(pid, 'SIGKILL'))
}

async function didBecome(isDone: () => boolean, milliseconds: number): Promise<boolean> {
  const deadline = Date.now() + milliseconds
  while (!isDone()) {
    if (Date.now() > deadline) return false
    await sleep(50)
  }
  return true
}

// 起動されると pid を書いて眠る ssh のテストダブル。準備の git は、控えた元の fake-ssh で remote につなぐ
function hangRemote(sandbox: Sandbox): void {
  const script = path.join(sandbox.stubDir, 'fake-ssh')
  copyFileSync(script, `${script}.original`)
  chmodSync(`${script}.original`, 0o755)
  writeFileSync(script, `#!/bin/sh\necho $$ > '${script}.pid'\nexec sleep 300\n`)
}

// ssh から server の直下までの、git のコマンドのプロセスの pid
function chainOf(ssh: number, server: number): readonly number[] {
  const pids: number[] = []
  for (let pid = ssh; pid !== server && pid > 1; pid = processStat(pid)?.parent ?? 0) pids.push(pid)
  return pids
}

function commandLine(pid: number): string {
  return readFileSync(`/proc/${String(pid)}/cmdline`, 'utf8').replaceAll('\0', ' ')
}

function argumentsOf(sandbox: Sandbox, tool: string): Record<string, unknown> {
  if (tool === 'session_finish') return { pr_ref: 'acme/demo/21', reads: mergedReads() }
  if (tool === 'pr_restack') return {}
  // pr_check は、remote とずれたスタックのブランチの直し方を決めるときに ls-remote を実行する
  const original = { GIT_SSH: path.join(sandbox.stubDir, 'fake-ssh.original') }
  git(sandbox, ['commit', '-q', '--allow-empty', '-m', 'pushed'])
  git(sandbox, ['push', '-q', '-u', 'origin', BRANCH], sandbox.repositoryDirectory, original)
  git(sandbox, ['commit', '-q', '--amend', '--allow-empty', '-m', 'rewritten'])
  const lower = { number: 11, state: 'open', html_url: 'https://github.com/acme/demo/pull/11', head: { ref: LOWER }, base: { ref: 'main' } }
  return { method: 'create', owner: 'acme', repo: 'demo', title: 'feat: #12 変更', head: BRANCH, base: LOWER, body: 'Closes #12\n', reads: { pull_requests: [lower] } }
}

async function didSucceed(request: Promise<unknown>): Promise<boolean> {
  try {
    await request
    return true
  }
  catch {
    return false
  }
}

async function startCall(world: World, tool: string): Promise<void> {
  const { sandbox, connection, state } = prepared(world)
  const arguments_ = argumentsOf(sandbox, tool)
  const before = snapshotOf(sandbox)
  const { client, transport } = connection
  const sent: (number | string)[] = []
  const send = transport.send.bind(transport)
  transport.send = async (message) => {
    if ('id' in message && 'method' in message && message.method === 'tools/call') sent.push(message.id)
    await send(message)
  }
  const receive = transport.onmessage
  // eslint-disable-next-line unicorn/prefer-add-event-listener -- SDK の Transport は onmessage だけを持つ
  transport.onmessage = (message) => {
    if ('id' in message && ('result' in message || 'error' in message) && message.id !== undefined) state.answered.push(message.id)
    receive?.(message)
  }
  const controller = new AbortController()
  const settled = didSucceed(client.callTool({ name: tool, arguments: arguments_ }, { signal: controller.signal }))
  const pidFile = path.join(sandbox.stubDir, 'fake-ssh.pid')
  const isWaiting = await didBecome(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8').endsWith('\n'), WAIT_MILLISECONDS)
  if (!isWaiting || transport.pid === null) throw new Error(`${tool} が remote に接続していない`)
  const pids = chainOf(Number(readFileSync(pidFile, 'utf8')), transport.pid)
  cleanupOf(world).closers.push(() => {
    for (const pid of pids) killIfAlive(pid)
  })
  const [id] = sent
  if (id === undefined) throw new Error('tools/call を送っていない')
  state.pending = { controller, settled, id, pids, before }
}

Given('MCP のクライアントが protocolVersion が {int}-{int}-{int} の接続で、サーバに接続している', async function (this: World, year: number, month: number, day: number) {
  const sandbox = createRepository(this, { branches: [{ name: LOWER, commits: [{ message: 'lower', files: { 'lower.txt': '1\n' } }] }] })
  writeProjectConfig(sandbox)
  git(sandbox, ['checkout', '-q', '-b', BRANCH, `origin/${LOWER}`])
  writeFiles(sandbox.repositoryDirectory, {
    '.pecot/state/.pecot-base': `${LOWER} ${git(sandbox, ['rev-parse', `origin/${LOWER}`])} acme/demo#11\n`,
    '.pecot/state/.pecot-session-title': '#12 変更\n',
  })
  const state = stateOf(this)
  state.sandbox = sandbox
  const expected = [year, String(month).padStart(2, '0'), String(Math.abs(day)).padStart(2, '0')].join('-')
  // ping のある 2025-11-25 は、古い版の交渉でつなぐ
  state.connection = await connect(this, sandbox, sandbox.repositoryDirectory, { versionNegotiation: { mode: expected === '2025-11-25' ? 'legacy' : { pin: expected } } })
  const negotiated = state.connection.client.getNegotiatedProtocolVersion()
  if (negotiated !== expected) throw new Error(`protocolVersion が ${expected} でない: ${String(negotiated)}`)
})

Given('git の remote への接続が応答を返さず、終了もしない', function (this: World) {
  const { sandbox } = prepared(this)
  if (baseEnvironment(sandbox)['GIT_SSH'] !== path.join(sandbox.stubDir, 'fake-ssh')) throw new Error('GIT_SSH がテストダブルでない')
  hangRemote(sandbox)
})

Given(/^クライアントが呼び出した `(pr_restack|pr_check|session_finish)` が、`(git [\w-]+)` の終了を待っている$/u, async function (this: World, tool: string, command: string) {
  await startCall(this, tool)
  const { pids } = pendingOf(this)
  const [, subcommand = ''] = command.split(' ', 2)
  const lines = pids.map(pid => commandLine(pid))
  if (lines.every(line => !line.split(' ').includes(subcommand))) throw new Error(`${command} を待っていない: ${JSON.stringify(lines)}`)
})

Given(/^クライアントが呼び出した `(pr_restack|pr_check|session_finish)` が、git のコマンドの終了を待っている$/u, async function (this: World, tool: string) {
  await startCall(this, tool)
})

When('クライアントが同じ接続で ping を送る', async function (this: World, input: string) {
  const { connection, state } = prepared(this)
  if (input.trim() !== '{"method": "ping"}') throw new Error(`ping でない入力: ${input}`)
  state.isPinged = await didSucceed(connection.client.ping({ timeout: GONE_MILLISECONDS }))
})

When('クライアントが同じ接続で `tools\\/list` を送る', async function (this: World, input: string) {
  const { connection, state } = prepared(this)
  if (input.trim() !== '{"method": "tools/list"}') throw new Error(`tools/list でない入力: ${input}`)
  state.isListed = await didSucceed(connection.client.listTools(undefined, { timeout: GONE_MILLISECONDS }))
})

When('ホストが、サーバとの接続を閉じる', async function (this: World, input: string) {
  const { connection, state } = prepared(this)
  this.attach(input, 'text/plain')
  const { pid } = connection.transport
  if (pid === null) throw new Error('サーバのプロセスが無い')
  await connection.transport.close()
  state.isServerGone = await didBecome(() => !isAlive(pid), GONE_MILLISECONDS)
})

When('クライアントがその呼び出しをキャンセルする', async function (this: World, input: string) {
  if (input.trim() !== '{"method": "notifications/cancelled"}') throw new Error(`取り消しでない入力: ${input}`)
  const { controller, settled } = pendingOf(this)
  controller.abort('cancelled by the scenario')
  if (await settled) throw new Error('取り消した呼び出しが結果を返した')
})

Then('サーバが git のコマンドの終了を待たずに、ping に応答する', function (this: World) {
  const actual = [stateOf(this).isPinged, pendingOf(this).pids.every(pid => isAlive(pid))]
  if (!isDeepStrictEqual(actual, [true, true])) throw new Error(`ping の応答と git のプロセスの実行中が違う: ${JSON.stringify(actual)}`)
})

Then('サーバが `git fetch` の終了を待たずに、ツールの一覧を返す', function (this: World) {
  const actual = [stateOf(this).isListed, pendingOf(this).pids.every(pid => isAlive(pid))]
  if (!isDeepStrictEqual(actual, [true, true])) throw new Error(`tools/list の応答と git のプロセスの実行中が違う: ${JSON.stringify(actual)}`)
})

Then('サーバのプロセスが終了する', function (this: World) {
  if (!stateOf(this).isServerGone) throw new Error('サーバのプロセスが残っている')
})

Then('git のコマンドのプロセスと、その子プロセスが終了する', async function (this: World) {
  const { pids } = pendingOf(this)
  const isGone = await didBecome(() => pids.every(pid => !isAlive(pid)), GONE_MILLISECONDS)
  if (!isGone) throw new Error(`プロセスが残っている: ${JSON.stringify(pids.filter(pid => isAlive(pid)))}`)
})

Then('サーバがキャンセルされた呼び出しに応答を返さない', async function (this: World) {
  const { connection, state } = prepared(this)
  await connection.client.ping({ timeout: GONE_MILLISECONDS })
  // ping の応答が記録されていないと、応答の無さを確かめたことにならない
  if (state.answered.length === 0) throw new Error('応答を記録できていない')
  if (state.answered.includes(pendingOf(this).id)) throw new Error('取り消した呼び出しに応答した')
})

Then('ブランチと、pecot の状態のファイルが、呼び出しの前から変化しない', function (this: World) {
  const { sandbox } = prepared(this)
  const { before } = pendingOf(this)
  const after = snapshotOf(sandbox)
  if (after !== before) throw new Error(`変化した: ${before} → ${after}`)
})

Then('同じ接続で `session_show` を `\\{"directory": "."}` で呼び出すと、結果を返す', async function (this: World) {
  const { connection, state } = prepared(this)
  const result = await callTool(this, connection.client, 'session_show', { directory: '.' })
  const actual = [result.isError === true, state.answered.includes(pendingOf(this).id)]
  if (!isDeepStrictEqual(actual, [false, false])) throw new Error(`session_show が失敗したか、取り消した呼び出しに応答した: ${JSON.stringify(result)}`)
})
