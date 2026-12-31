// 別の PR の上にスタックしたブランチの前提と、スタックし直した結果の確認。ブランチは、origin につないだ一時の git リポに作成する
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時のリポだけ */
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When, type World } from '@cucumber/cucumber'

import type { FakeGit, GitResponse } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import { baseEnvironment } from '../../../cli/tests/parity/setup.js'
import type { Sandbox } from '../../../cli/tests/parity/setup.js'

import { problemsOf } from './check-problems.js'
import { callTools, configFiles, connect, git, sandboxOf, stateOf, writeTree } from './common-tools-world.js'
import type { Result } from './common-tools-world.js'
import { doublesOf, hasDoubles } from './doubles.js'
import { addPullRequest, cloneOf, commitAt, listedPullRequests, listedWithout, RECORDED_SHA, remoteHeadResponse, setParent, setParentPullRequest, useBuiltServer } from './work-branches.js'

const LOWER = 'feat/demo/11'
const UPPER = 'feat/demo/12'
const RECORD = '.pecot/state/.pecot-base'
const SHORT_PUSH_TIMEOUT = path.resolve(import.meta.dirname, '../../preload/short-push-timeout.mjs')

// git のテストダブルが返す commit
const SHA = {
  main: '0'.repeat(39) + '1',
  lowerAtStack: RECORDED_SHA,
  advanced: '2'.repeat(40),
  upper: '3'.repeat(40),
  integration: '4'.repeat(40),
  upperRewritten: '5'.repeat(40),
  merged: '6'.repeat(40),
}

interface Snapshot {
  readonly local: string | undefined
  readonly remote: string | undefined
  readonly rebase: string
  readonly file: string | undefined
}

interface Stack {
  readonly sandbox: Sandbox
  isStacked: boolean
  /**
  スタックし直す前の、手元の子のブランチの先頭
  */
  origin: string | undefined
  before: Snapshot | undefined
  /**
  子の PR の、公式の MCP の pull_request_read の結果
  */
  child: Readonly<Record<string, unknown>> | undefined
  /**
  git のテストダブルで、子の commit の移動先になる commit
  */
  onto: string | undefined
}

const STACKS = new WeakMap<World, Stack>()

function repositoryOf(world: World): Stack {
  const found = STACKS.get(world)
  if (found !== undefined) return found
  const clone = cloneOf(world)
  const sandbox = clone ?? sandboxOf(world, 'ghes.example.com')
  if (clone === undefined) writeTree(sandbox.repositoryDirectory, configFiles())
  else useBuiltServer(world)
  const created: Stack = { sandbox, isStacked: false, origin: undefined, before: undefined, child: undefined, onto: undefined }
  STACKS.set(world, created)
  return created
}

function run(world: World, ...arguments_: readonly string[]): string {
  const { sandbox } = repositoryOf(world)
  return git(sandbox.repositoryDirectory, arguments_, baseEnvironment(sandbox)).trim()
}

function bareOf(world: World): string {
  return path.join(repositoryOf(world).sandbox.root, 'remotes', 'acme', 'demo.git')
}

function remote(world: World, ...arguments_: readonly string[]): string {
  const { sandbox } = repositoryOf(world)
  return git(bareOf(world), arguments_, baseEnvironment(sandbox)).trim()
}

function attempt(action: () => string): string | undefined {
  try {
    return action()
  }
  catch {
    return undefined
  }
}

function remoteHead(world: World, branch: string): string | undefined {
  return attempt(() => remote(world, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`))
}

function localHead(world: World): string | undefined {
  return attempt(() => run(world, 'rev-parse', '--verify', '--quiet', `refs/heads/${UPPER}`))
}

function workFile(world: World, file: string): string {
  return path.join(repositoryOf(world).sandbox.repositoryDirectory, file)
}

function commitFile(world: World, file: string, content: string, message: string): void {
  writeFileSync(workFile(world, file), content)
  run(world, 'add', file)
  run(world, 'commit', '-q', '-m', message)
}

// from の上に commit を 1 件作成し、origin の target へ push して、子のブランチに戻る
function pushCommit(world: World, from: string, target: string, file: string, content: string): void {
  run(world, 'checkout', '-q', '--detach', from)
  commitFile(world, file, content, `change ${file}`)
  run(world, 'push', '-q', '--force', 'origin', `HEAD:refs/heads/${target}`)
  run(world, 'checkout', '-q', UPPER)
}

function setChild(world: World, changes: { readonly base?: string, readonly body?: string }): void {
  const current = repositoryOf(world)
  const { base = 'main', body } = changes
  current.child = { number: 21, title: 'feat(demo): #12 見本の変更', state: 'open', draft: false, merged: false, html_url: 'https://ghes.example.com/acme/demo/pull/21', head: { ref: UPPER }, base: { ref: base }, ...current.child, ...body !== undefined && { body } }
}

function respond(world: World, responses: Parameters<FakeGit['respond']>[1]): void {
  doublesOf(world).git.respond(repositoryOf(world).sandbox.repositoryDirectory, responses)
}

// どのスタックし直しでも、pr_restack が読み取る手元の状態
function respondToRestack(world: World): void {
  respond(world, {
    'rev-parse --abbrev-ref HEAD': { stdout: `${UPPER}\n`, isOptional: true },
    'rev-parse --git-path rebase-merge --git-path rebase-apply': { stdout: '.git/rebase-merge\n.git/rebase-apply\n', isOptional: true },
    'status --porcelain --untracked-files=no': { isOptional: true },
    'fetch origin': {},
    ...commitAt('HEAD', SHA.upper),
    ...commitAt(`origin/${UPPER}`, SHA.upper),
    [`merge-base --is-ancestor ${SHA.lowerAtStack} HEAD`]: { isOptional: true },
  })
}

// 子の commit を base の先頭 onto へ移動する rebase と、その前後に pr_restack が読み取る差
function respondToRebase(world: World, base: string, onto: string, mergeBase: string): void {
  repositoryOf(world).onto = onto
  respond(world, {
    ...commitAt(`origin/${base}`, onto),
    [`merge-base --is-ancestor ${onto} HEAD`]: { status: 1, isOptional: true },
    [`rebase --no-update-refs --onto ${onto} ${SHA.lowerAtStack}`]: { stderr: `Rebasing (1/1)\r\r${' '.repeat(80)}\rSuccessfully rebased and updated refs/heads/${UPPER}.\n` },
    [`rev-list --right-only --cherry-pick --no-merges ${SHA.upper}...origin/${UPPER} ^${onto} ^${SHA.lowerAtStack} --`]: { isOptional: true },
    [`merge-base ${onto} origin/${UPPER}`]: { stdout: `${mergeBase}\n`, isOptional: true },
    [`merge-base HEAD origin/${base}`]: { stdout: `${onto}\n`, isOptional: true },
  })
}

// session_start がスタックしたブランチに書く記録と同じ内容を書く
function stack(world: World, options: { readonly isPushed?: boolean, readonly isRecorded?: boolean, readonly from?: string } = {}): void {
  const current = repositoryOf(world)
  if (current.isStacked) return
  setParent(world, 20, LOWER)
  setParentPullRequest(world, 'open')
  if (hasDoubles(world)) {
    respondToRestack(world)
    writeTree(current.sandbox.repositoryDirectory, { [RECORD]: `${LOWER} ${SHA.lowerAtStack} acme/demo#11\n` })
    current.isStacked = true
    return
  }
  run(world, 'checkout', '-q', '-b', LOWER, options.from ?? 'main')
  commitFile(world, 'lower.txt', '1\n', 'lower')
  run(world, 'push', '-q', '-u', 'origin', LOWER)
  run(world, 'checkout', '-q', '-b', UPPER)
  commitFile(world, 'upper.txt', 'upper\n', 'upper')
  if (options.isPushed !== false) run(world, 'push', '-q', '-u', 'origin', UPPER)
  if (options.isRecorded !== false) writeTree(current.sandbox.repositoryDirectory, { [RECORD]: `${LOWER} ${run(world, 'rev-parse', `origin/${LOWER}`)} acme/demo#11\n` })
  current.isStacked = true
  current.origin = localHead(world)
}

const FORCED_PUSH: Record<string, GitResponse> = {
  [`push --force-with-lease=${UPPER}:${SHA.upper} origin ${UPPER}`]: { stderr: `To github.com:acme/demo.git\n + ${SHA.upper.slice(0, 7)}...${SHA.upperRewritten.slice(0, 7)} ${UPPER} -> ${UPPER} (forced update)\n` },
}

// base のブランチの先頭が、記録と異なる commit になる
function respondToAdvancedBase(world: World, base: string): void {
  respondToRebase(world, base, SHA.advanced, SHA.main)
  respond(world, { ...remoteHeadResponse(base, SHA.advanced), ...FORCED_PUSH })
}

function deleteLower(world: World): void {
  remote(world, 'update-ref', '-d', `refs/heads/${LOWER}`)
}

function squash(world: World, branch: string, target: string): void {
  run(world, 'fetch', '-q', 'origin')
  run(world, 'checkout', '-q', '--detach', `origin/${target}`)
  run(world, 'merge', '-q', '--squash', `origin/${branch}`)
  run(world, 'commit', '-q', '-m', `squash ${branch}`)
  run(world, 'push', '-q', 'origin', `HEAD:refs/heads/${target}`)
  run(world, 'checkout', '-q', UPPER)
}

function squashLowerInto(world: World, target: string): void {
  if (hasDoubles(world)) respond(world, remoteHeadResponse(LOWER, SHA.lowerAtStack))
  else squash(world, LOWER, target)
  setParentPullRequest(world, 'merged', target)
}

// 親のブランチより下のブランチを、target にマージする
function squashInto(world: World, branch: string, target: string): void {
  if (hasDoubles(world)) {
    respondToRebase(world, target, SHA.merged, SHA.main)
    respond(world, { ...remoteHeadResponse(target, SHA.merged), ...FORCED_PUSH })
  }
  else squash(world, branch, target)
  addPullRequest(world, branch, 'merged', target)
}

// branches を下から順にスタックし、その上に親と子のブランチをスタックする
function stackOn(world: World, branches: readonly string[]): void {
  repositoryOf(world)
  const created = hasDoubles(world) ? [] : branches
  let from = 'main'
  for (const branch of created) {
    run(world, 'checkout', '-q', '-b', branch, from)
    commitFile(world, `${path.basename(branch)}.txt`, '0\n', branch)
    run(world, 'push', '-q', '-u', 'origin', branch)
    from = branch
  }
  stack(world, { from })
}

// GitHub がマージの後に行う書き換え。子の commit を、新しい main の上に作成し直す
function rewriteUpperOnRemote(world: World): void {
  run(world, 'fetch', '-q', 'origin')
  run(world, 'checkout', '-q', '--detach', 'origin/main')
  run(world, 'cherry-pick', UPPER)
  run(world, 'push', '-q', '--force', 'origin', `HEAD:refs/heads/${UPPER}`)
  run(world, 'checkout', '-q', UPPER)
}

function preReceive(world: World): string {
  return path.join(bareOf(world), 'hooks', 'pre-receive')
}

function writeHook(file: string, body: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `#!/bin/sh\n${body}\n`)
  chmodSync(file, 0o755)
}

function rejectPushes(world: World): void {
  writeHook(preReceive(world), 'exit 1')
}

function allowPushes(world: World): void {
  rmSync(preReceive(world), { force: true })
}

function prePush(world: World): string {
  return workFile(world, '.git/hooks/pre-push')
}

// push の時間切れを 1 秒にしたサーバで、pre-push のフックが終了しない状態にする
function hangPushes(world: World): void {
  writeHook(prePush(world), 'exec sleep 30')
  const state = stateOf(world)
  if (state.server !== undefined) state.server = { cwd: state.server.cwd, environment: { ...state.server.environment, NODE_OPTIONS: `--import ${SHORT_PUSH_TIMEOUT}` } }
}

function rebaseDirectory(world: World): string | undefined {
  return ['rebase-merge', 'rebase-apply'].map(name => workFile(world, `.git/${name}`)).find(directory => existsSync(directory))
}

function rebaseState(world: World): string {
  const directory = rebaseDirectory(world)
  if (directory === undefined) return ''
  const files = ['head-name', 'onto', 'orig-head', 'msgnum', 'end'].map(name => attempt(() => readFileSync(path.join(directory, name), 'utf8')) ?? '')
  return [...files, run(world, 'rev-parse', 'HEAD'), run(world, 'status', '--porcelain')].join('\n')
}

function snapshot(world: World): Snapshot {
  return { local: localHead(world), remote: remoteHead(world, UPPER), rebase: rebaseState(world), file: attempt(() => readFileSync(workFile(world, 'upper.txt'), 'utf8')) }
}

function beforeOf(world: World): Snapshot {
  const { before } = repositoryOf(world)
  if (before === undefined) throw new Error('呼び出しの前の状態がありません')
  return before
}

// 前提の中の pr_restack の呼び出し。結果は Scenario の結果に数えない
async function restack(world: World, arguments_: Readonly<Record<string, unknown>>): Promise<Record<string, unknown>> {
  const client = await connect(world)
  const { structuredContent } = await client.callTool({ name: 'pr_restack', arguments: { reads: { pull_requests: listedPullRequests(world) }, ...arguments_ } })
  return typeof structuredContent === 'object' && structuredContent !== null ? { ...structuredContent } : {}
}

async function stopOnConflict(world: World): Promise<void> {
  const result = await restack(world, {})
  assert.equal(result['kind'], 'git-conflict', JSON.stringify(result))
}

function resolveConflict(world: World): void {
  writeFileSync(workFile(world, 'upper.txt'), 'resolved\n')
  run(world, 'add', 'upper.txt')
}

function startUserRebase(world: World): void {
  run(world, 'checkout', '-q', '--detach', 'main')
  commitFile(world, 'upper.txt', 'other\n', 'other')
  run(world, 'branch', '-f', 'other', 'HEAD')
  run(world, 'checkout', '-q', UPPER)
  assert.equal(attempt(() => run(world, 'rebase', 'other')), undefined, 'rebase がコンフリクトしなかった')
  assert.notEqual(rebaseDirectory(world), undefined)
}

// 前提

Given(/^`feat\/demo\/11` の上にスタックしたブランチ `feat\/demo\/12` が、remote に push されて(いる|いない)$/u, function (this: World, pushed: string) {
  stack(this, { isPushed: pushed === 'いる' })
})

Given('ブランチ `feat\\/demo\\/12` が、作業の開始を記録せずに、`feat\\/demo\\/11` から作成されている', function (this: World) {
  stack(this, { isPushed: false, isRecorded: false })
})

Given('ブランチ `feat\\/demo\\/12` が、開発ブランチの `main` から作成され、remote に push されている', function (this: World) {
  const current = repositoryOf(this)
  writeTree(current.sandbox.repositoryDirectory, { [RECORD]: `main ${run(this, 'rev-parse', 'origin/main')}\n` })
  run(this, 'checkout', '-q', '-b', UPPER, 'main')
  commitFile(this, 'upper.txt', 'upper\n', 'upper')
  run(this, 'push', '-q', '-u', 'origin', UPPER)
})

Given(/^(.+)・`feat\/demo\/11`・`feat\/demo\/12` が、この順に \d 段でスタックされ、remote に push されている$/u, function (this: World, lowers: string) {
  stackOn(this, lowers.split('・').map(name => name.replaceAll('`', '')))
})

Given(/^remote の `([\w/-]+)` に(?:、| )commit が 1 件追加されている$/u, function (this: World, branch: string) {
  if (hasDoubles(this)) respondToAdvancedBase(this, branch)
  else pushCommit(this, `origin/${branch}`, branch, `${path.basename(branch)}-added.txt`, 'added\n')
})

Given('remote の `feat\\/demo\\/11` が、スタックしたときから変化していない', function (this: World) {
  assert.equal(remoteHead(this, LOWER), run(this, 'rev-parse', `origin/${LOWER}`))
})

Given('remote の `feat\\/demo\\/11` が、強制 push で別の commit に書き換えられている', function (this: World) {
  respondToAdvancedBase(this, LOWER)
})

Given(/^remote の `([\w/-]+)` に、`upper\.txt` の別の変更が追加されている$/u, function (this: World, branch: string) {
  pushCommit(this, `origin/${branch}`, branch, 'upper.txt', branch === LOWER ? 'lower\n' : 'main\n')
})

Given(/^親の PR が、squash で `([\w/-]+)` にマージされている$/u, function (this: World, target: string) {
  squashLowerInto(this, target)
})

Given(/^`([\w/-]+)` の PR が、squash で `([\w/-]+)` にマージされている$/u, function (this: World, branch: string, target: string) {
  squashInto(this, branch, target)
})

Given('親のブランチ `feat\\/demo\\/11` が、remote から削除されている', function (this: World) {
  deleteLower(this)
})

Given(/^GitHub が、remote の `feat\/demo\/12` を `([\w/-]+)` の上に書き換えている$/u, function (this: World, base: string) {
  if (!hasDoubles(this)) {
    rewriteUpperOnRemote(this)
    return
  }
  respondToRebase(this, base, SHA.integration, SHA.integration)
  respond(this, {
    ...remoteHeadResponse(LOWER),
    ...remoteHeadResponse(base, SHA.integration),
    ...commitAt(`origin/${UPPER}`, SHA.upperRewritten),
    [`diff --quiet HEAD origin/${UPPER} --`]: { isOptional: true },
    [`reset --quiet --hard origin/${UPPER}`]: {},
  })
})

Given('子のブランチが、親のブランチの新しい先頭にスタックし直されている', async function (this: World) {
  const result = await restack(this, {})
  assert.equal(result['outcome'], 'restacked', JSON.stringify(result))
})

Given('remote の `feat\\/demo\\/12` に、手元に無い commit が 1 件追加されている', function (this: World) {
  const local = localHead(this) ?? ''
  pushCommit(this, `origin/${UPPER}`, UPPER, 'remote-only.txt', 'remote\n')
  run(this, 'update-ref', `refs/remotes/origin/${UPPER}`, local)
})

Given('手元と remote の `feat\\/demo\\/12` に、互いに無い commit がある', function (this: World) {
  pushCommit(this, `origin/${UPPER}`, UPPER, 'remote-only.txt', 'remote\n')
  commitFile(this, 'local-only.txt', 'local\n', 'local only')
})

Given('作業ツリーの `upper.txt` に、commit していない変更がある', function (this: World) {
  writeFileSync(workFile(this, 'upper.txt'), 'uncommitted\n')
})

Given('前回のスタックし直しが、`upper.txt` のコンフリクトで停止している', async function (this: World) {
  await stopOnConflict(this)
})

Given('利用者が、`upper.txt` のコンフリクトを解消した', function (this: World) {
  resolveConflict(this)
})

Given('利用者が、停止した rebase を完了した', function (this: World) {
  run(this, '-c', 'core.editor=true', 'rebase', '--continue')
})

Given('利用者が、停止した rebase を中止した', function (this: World) {
  run(this, 'rebase', '--abort')
})

Given('利用者が開始した rebase が、コンフリクトで停止している', function (this: World) {
  startUserRebase(this)
})

Given('remote が、push を拒否する状態になっている', function (this: World) {
  rejectPushes(this)
})

Given('前回のスタックし直しの push が、remote に拒否されている', async function (this: World) {
  rejectPushes(this)
  const result = await restack(this, {})
  assert.equal(result['kind'], 'git-unresolved', JSON.stringify(result))
})

Given('remote が、push を受け付ける状態に戻っている', function (this: World) {
  allowPushes(this)
})

Given('push の前に実行される Git のフックが、終了しない状態になっている', function (this: World) {
  hangPushes(this)
})

Given('前回のスタックし直しの push が、時間切れになっている', async function (this: World) {
  hangPushes(this)
  const result = await restack(this, {})
  assert.match(String(result['detail']), /^push timed out/u)
  rmSync(prePush(this))
})

Given('利用者が、案内されたコマンドで `feat\\/demo\\/12` を push した', function (this: World) {
  run(this, 'push', '-q', '--force-with-lease', 'origin', UPPER)
})

Given(/^子の PR が開いていて、マージ先が `([\w/-]+)` になっている$/u, function (this: World, base: string) {
  setChild(this, { base })
})

Given('子の PR の本文に、`Closes` がある', function (this: World) {
  setChild(this, { body: '見本の変更です。\n\nCloses #12\n' })
})

Given('子の PR の本文に、`Closes` が無い', function (this: World) {
  setChild(this, { body: '見本の変更です。\n' })
})

// 呼び出し

async function callRestack(world: World, arguments_: Readonly<Record<string, unknown>>): Promise<void> {
  const current = repositoryOf(world)
  if (!hasDoubles(world)) current.before = snapshot(world)
  else if (!current.isStacked) respondToRestack(world)
  await callTools(world, [{ name: 'pr_restack', arguments: arguments_ }])
}

function childRead(world: World): Record<string, unknown> {
  const { child } = repositoryOf(world)
  return child === undefined ? {} : { pull_request: child }
}

When('エージェントが、子のブランチをスタックし直す', async function (this: World) {
  await callRestack(this, { reads: { pull_requests: listedPullRequests(this), ...childRead(this) } })
})

When(/^エージェントが、`([\w/-]+)` の PR を読み取らずに、子のブランチをスタックし直す$/u, async function (this: World, branch: string) {
  await callRestack(this, { reads: { pull_requests: listedWithout(this, branch) } })
})

When('エージェントが、子の PR を読み取らずに、子のブランチをスタックし直す', async function (this: World) {
  await callRestack(this, { reads: { pull_requests: listedPullRequests(this) } })
})

// 前提の Issue の無い作業では、base のブランチの PR を読み取ったときだけ渡す
When('エージェントが、ブランチをスタックし直す', async function (this: World) {
  const pullRequests = listedPullRequests(this)
  await callRestack(this, pullRequests === undefined ? {} : { reads: { pull_requests: pullRequests } })
})

When('エージェントが、親の PR を読み取らずに、子のブランチをスタックし直す', async function (this: World) {
  await callRestack(this, {})
})

When('エージェントが、定義に無い入力 `check` を指定して、子のブランチをスタックし直す', async function (this: World) {
  await callRestack(this, { check: true, reads: { pull_requests: listedPullRequests(this) } })
})

When('エージェントが、停止しているスタックし直しを続行する', async function (this: World) {
  const reads = childRead(this)
  await callRestack(this, { continue: true, ...Object.keys(reads).length > 0 && { reads } })
})

When('エージェントが、停止しているスタックし直しを中止する', async function (this: World) {
  await callRestack(this, { abort: true })
})

// 確認

function resultOf(world: World): Result {
  const result = stateOf(world).results.at(-1)
  if (result === undefined) throw new Error('ツールの結果がありません')
  return result
}

function valueOf(world: World, key: string): unknown {
  // eslint-disable-next-line security/detect-object-injection -- step 定義が渡す決まった名前
  return resultOf(world).structuredContent[key]
}

function detailOf(world: World): string {
  return String(valueOf(world, 'detail'))
}

function firstLine(text: string): string {
  return text.split('\n', 1)[0] ?? ''
}

function relinkOf(world: World): Record<string, unknown> {
  const relink = valueOf(world, 'relink')
  assert.ok(typeof relink === 'object' && relink !== null, `relink が無い: ${JSON.stringify(resultOf(world).structuredContent)}`)
  return { ...relink }
}

function succeeded(world: World): Record<string, unknown> {
  const result = resultOf(world)
  assert.notEqual(result.isError, true, JSON.stringify(result.structuredContent))
  return result.structuredContent
}

// 子の commit だけが、base の先頭の上にあることを確かめる
function assertOnlyChild(world: World, head: string | undefined, base: string): void {
  const baseHead = remoteHead(world, base)
  assert.ok(head !== undefined && baseHead !== undefined, 'ブランチがありません')
  run(world, 'fetch', '-q', 'origin')
  assert.deepEqual({ parent: run(world, 'rev-parse', `${head}~1`), subjects: run(world, 'log', '--format=%s', `${baseHead}..${head}`) }, { parent: baseHead, subjects: run(world, 'log', '-1', '--format=%s', beforeOf(world).local ?? '') })
}

// git のテストダブルの記録のうち、手元か remote のブランチを変更する呼び出し
function changesOf(world: World): readonly (readonly string[])[] {
  return doublesOf(world).git.calls().map(call => call.arguments).filter(([command = '']) => ['rebase', 'reset', 'push'].includes(command))
}

Then(/^子のブランチが、`([\w/-]+)` の新しい先頭にスタックし直される$/u, function (this: World, base: string) {
  const { outcome, base: actual } = succeeded(this)
  assert.deepEqual({ outcome, base: actual }, { outcome: 'restacked', base })
  if (hasDoubles(this)) assert.deepEqual(changesOf(this)[0], ['rebase', '--no-update-refs', '--onto', repositoryOf(this).onto, SHA.lowerAtStack])
  else assertOnlyChild(this, localHead(this), base)
})

Then('スタックし直したブランチが、remote に push される', function (this: World) {
  assert.equal(succeeded(this)['pushed'], true)
  if (!hasDoubles(this)) assert.equal(remoteHead(this, UPPER), localHead(this))
})

Then('子のブランチが、remote に作成されない', function (this: World) {
  assert.deepEqual([succeeded(this)['pushed'], remoteHead(this, UPPER)], [false, undefined])
})

Then('手元の子のブランチが、remote の子のブランチに一致する', function (this: World) {
  assert.equal(succeeded(this)['outcome'], 'synced')
  if (hasDoubles(this)) assert.deepEqual(changesOf(this).at(-1), ['reset', '--quiet', '--hard', `origin/${UPPER}`])
  else assert.equal(localHead(this), remoteHead(this, UPPER))
})

Then(/^スタックし直した先として、`([\w/-]+)` が返される$/u, function (this: World, base: string) {
  assert.equal(succeeded(this)['base'], base)
})

Then('子のブランチが、push されない', function (this: World) {
  assert.deepEqual(changesOf(this).filter(([command]) => command === 'push'), [])
})

Then('`up-to-date` が返される', function (this: World) {
  assert.equal(succeeded(this)['outcome'], 'up-to-date')
})

Then('スタックし直しが中止される', function (this: World) {
  assert.equal(succeeded(this)['outcome'], 'aborted')
})

// 失敗の理由を、detail の 1 行目と比べる
function assertFailure(world: World, kind: string, reason: Readonly<RegExp> | string): void {
  const detail = firstLine(detailOf(world))
  assert.deepEqual({ isError: resultOf(world).isError, kind: valueOf(world, 'kind') }, { isError: true, kind })
  if (typeof reason === 'string') assert.equal(detail, reason)
  else assert.match(detail, reason)
}

const REASONS: Readonly<Record<string, { readonly kind: string, readonly reason: RegExp | string }>> = {
  'commit していない変更があること': { kind: 'preflight-failed', reason: 'working tree has uncommitted changes' },
  'remote の子のブランチに、手元に無い commit があること': { kind: 'git-unresolved', reason: `origin/${UPPER} has commits that are not in ${UPPER}` },
  '停止しているスタックし直しがあること': { kind: 'invalid-input', reason: 'a rebase is in progress' },
  '停止しているスタックし直しが無いこと': { kind: 'invalid-input', reason: 'no restack in progress' },
  '利用者が開始した rebase が終了していないこと': { kind: 'invalid-input', reason: 'a rebase that pr_restack did not start is in progress' },
  'push が拒否されたこと': { kind: 'git-unresolved', reason: /^push was rejected:/u },
  'push が 10 分で終了しないこと': { kind: 'git-unresolved', reason: 'push timed out after 600 seconds' },
  '親の PR がマージされずに、親のブランチが削除されたこと': { kind: 'pr-state', reason: `base branch ${LOWER} is gone and PR #20 was not merged` },
  '親のブランチが削除され、マージ済みの PR も無いこと': { kind: 'pr-state', reason: `base branch ${LOWER} is gone and it has no merged PR` },
}

// 削除された base の案内。pr_check は base の誤りの文、pr_restack は失敗の理由の文で返す
function deletedBaseGuidance(world: World): string {
  if (resultOf(world).isError === true) return detailOf(world)
  const [problem, ...others] = problemsOf(world).filter(({ code }) => code !== 'unpushed-commits')
  assert.ok(problem !== undefined && others.length === 0, JSON.stringify(problemsOf(world)))
  assert.equal(problem.candidates, undefined)
  return problem.message
}

Then(/^`([\w/-]+)` の PR を、`list_pull_requests` で読み取るように案内される$/u, function (this: World, branch: string) {
  const guidance = deletedBaseGuidance(this)
  assert.ok(guidance.includes(`list_pull_requests (owner acme, repo demo, head acme:${branch}, state all)`), guidance)
})

Then('読み取りの結果が空なら、利用者に確認するように案内される', function (this: World) {
  assert.match(deletedBaseGuidance(this), /if it returns no PR, ask the user/u)
})

Then(/^`([\w/-]+)` の PR がマージされずに、`[\w/-]+` が削除されたことが案内される$/u, function (this: World, branch: string) {
  assert.ok(deletedBaseGuidance(this).includes(`${branch}, which is deleted although its PR #11 was not merged`), deletedBaseGuidance(this))
})

Then(/^`([\w/-]+)` の PR がマージされずに、`[\w/-]+` が削除されたことを理由に、失敗する$/u, function (this: World, branch: string) {
  const route = repositoryOf(this).isStacked ? `the PR of ${LOWER} is merged into ${branch}` : `.pecot-base records ${branch}`
  assertFailure(this, 'pr-state', `${route}, which is deleted although its PR #11 was not merged`)
})

Then(/^`([\w/-]+)` の変更の扱いを、利用者に確認するように案内される$/u, function (this: World, branch: string) {
  assert.ok(deletedBaseGuidance(this).includes(`ask the user how to handle the changes of ${branch}`), deletedBaseGuidance(this))
})

for (const [text, { kind, reason }] of Object.entries(REASONS)) {
  Then(`${text}を理由に、失敗する`, function (this: World) {
    assertFailure(this, kind, reason)
  })
}

Then('コンフリクトしたファイルとして、`upper.txt` が返される', function (this: World) {
  assert.deepEqual({ kind: valueOf(this, 'kind'), conflicts: valueOf(this, 'conflicts') }, { kind: 'git-conflict', conflicts: ['upper.txt'] })
})

Then('子のブランチを手動で push するコマンドが案内される', function (this: World) {
  const detail = detailOf(this)
  assert.ok(detail.includes(`push the branch yourself: git push --force-with-lease origin ${UPPER}`), detail)
})

Then('スタックし直しを続行するか中止するように案内される', function (this: World) {
  const detail = detailOf(this)
  assert.ok(detail.includes('pr_restack with continue: true') && detail.includes('pr_restack with abort: true'), detail)
})

Then('git のコマンドで、rebase を続行するか中止するように案内される', function (this: World) {
  const detail = detailOf(this)
  assert.ok(detail.includes('git rebase --continue') && detail.includes('git rebase --abort'), detail)
})

Then('親の PR を、`list_pull_requests` に親のブランチ `feat\\/demo\\/11` を指定して読み取るように案内される', function (this: World) {
  assert.deepEqual({ isError: resultOf(this).isError, kind: valueOf(this, 'kind') }, { isError: true, kind: 'invalid-input' })
  assert.ok(detailOf(this).includes(`list_pull_requests (owner acme, repo demo, head acme:${LOWER}, state all)`), detailOf(this))
})

Then('ブランチをスタックし直すように案内される', function (this: World) {
  const messages = problemsOf(this).filter(problem => problem.code === 'unpushed-commits').map(problem => problem.message)
  assert.equal(messages.length, 1, JSON.stringify(messages))
  assert.match(messages[0] ?? '', /\(fix: pr_restack\)$/u)
})

Then('子の PR の本文を、変更せずに保存し直すように案内される', function (this: World) {
  const relink = relinkOf(this)
  assert.equal(relink['pullRequest'], 21)
  assert.match(String(relink['reason']), /call update_pull_request for PR #21, passing its body unchanged$/u)
})

Then('子の PR のマージ先を `main` に変更し、本文を変更せずに保存し直すように案内される', function (this: World) {
  const relink = relinkOf(this)
  assert.equal(relink['pullRequest'], 21)
  assert.match(String(relink['reason']), /call update_pull_request for PR #21 with base main, passing its body unchanged$/u)
})

Then('子の PR の保存し直しが案内されない', function (this: World) {
  assert.equal(succeeded(this)['relink'], undefined)
})

Then('スタックし直しの警告が表示されない', function (this: World) {
  assert.deepEqual(succeeded(this)['warnings'] ?? [], [])
})

Then('子の PR を、公式の MCP のツール `pull_request_read` で読み取るように警告される', function (this: World) {
  const warnings = valueOf(this, 'warnings')
  assert.ok(Array.isArray(warnings) && warnings.length === 1, JSON.stringify(warnings))
  assert.match(String(warnings[0]), /reads\.pull_request \(pull_request_read, method get\)/u)
})

Then('手元の子のブランチが、変化しない', function (this: World) {
  if (hasDoubles(this)) assert.deepEqual(changesOf(this), [])
  else assert.equal(snapshot(this).local, beforeOf(this).local)
})

Then('remote の子のブランチが、変化しない', function (this: World) {
  assert.equal(snapshot(this).remote, beforeOf(this).remote)
})

Then('`upper.txt` の変更が残る', function (this: World) {
  assert.equal(snapshot(this).file, 'uncommitted\n')
})

Then('rebase の途中の状態が、変化しない', function (this: World) {
  const before = beforeOf(this)
  assert.notEqual(before.rebase, '')
  assert.equal(snapshot(this).rebase, before.rebase)
})

Then('rebase の途中の状態が残らない', function (this: World) {
  assert.equal(rebaseDirectory(this), undefined)
})

Then('手元の子のブランチが、スタックし直す前の位置に戻る', function (this: World) {
  assert.equal(localHead(this), repositoryOf(this).origin)
  assert.equal(run(this, 'rev-parse', '--abbrev-ref', 'HEAD'), UPPER)
})

Then('手元の子のブランチが、`main` の先頭にスタックし直された状態で残る', function (this: World) {
  assertOnlyChild(this, localHead(this), 'main')
})
