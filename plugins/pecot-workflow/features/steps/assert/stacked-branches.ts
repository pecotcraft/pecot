// 別の PR の上にスタックしたブランチの前提と、スタックし直した結果の確認。ブランチは、origin につないだ一時の git リポに作成する
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時のリポだけ */
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import type { FakeGit, GitResponse } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import { baseEnvironment } from '../../../cli/tests/parity/setup.js'
import type { Sandbox } from '../../../cli/tests/parity/setup.js'

import { doublesOf, hasDoubles } from './doubles.js'
import { callLines, configFiles, connect, git, sandboxOf, stateOf, writeTree } from './common-tools-world.js'
import type { Result } from './common-tools-world.js'

const PROBLEMS = z.array(z.looseObject({ code: z.string(), message: z.string() }))

const BOTTOM = 'feat/demo/10'
const LOWER = 'feat/demo/11'
const UPPER = 'feat/demo/12'
const INTEGRATION = 'integration/demo'
const RECORD = '.pecot/state/.pecot-base'
const SHORT_PUSH_TIMEOUT = path.resolve(import.meta.dirname, '../../preload/short-push-timeout.mjs')

// git のテストダブルが返す commit
const SHA = {
  main: '0'.repeat(39) + '1',
  lowerAtStack: '1'.repeat(40),
  lowerRewritten: '2'.repeat(40),
  upper: '3'.repeat(40),
  integration: '4'.repeat(40),
  upperRewritten: '5'.repeat(40),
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
}

const STACKS = new WeakMap<World, Stack>()

function repositoryOf(world: World): Stack {
  const found = STACKS.get(world)
  if (found !== undefined) return found
  const sandbox = sandboxOf(world, 'ghes.example.com')
  writeTree(sandbox.repositoryDirectory, configFiles())
  const created: Stack = { sandbox, isStacked: false, origin: undefined, before: undefined }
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

function branchEnd(reference: string): Record<string, unknown> {
  return { ref: reference, repo: { full_name: 'acme/demo' } }
}

// list_pull_requests（head acme:feat/demo/11、state all）の結果
function setLower(world: World, status: 'open' | 'merged' | 'closed', base = 'main'): void {
  const state = status === 'open' ? { state: 'open' } : { state: 'closed', ...status === 'merged' && { merged_at: '2026-11-01T00:00:00Z' } }
  const pullRequest = { number: 20, ...state, html_url: 'https://ghes.example.com/acme/demo/pull/20', head: branchEnd(LOWER), base: branchEnd(base) }
  stateOf(world).names.set('<#20 の読み取りの結果>', [pullRequest])
}

// pull_request_read（method get）の結果
function setUpper(world: World, base: string, body: string): void {
  const pullRequest = { number: 21, title: 'feat(demo): #12 見本の変更', body, state: 'open', draft: false, merged: false, html_url: 'https://ghes.example.com/acme/demo/pull/21', head: { ref: UPPER }, base: { ref: base } }
  stateOf(world).names.set('<#21 の読み取りの結果>', pullRequest)
}

function respond(world: World, responses: Parameters<FakeGit['respond']>[1]): void {
  doublesOf(world).git.respond(repositoryOf(world).sandbox.repositoryDirectory, responses)
}

const PEEL_TO_COMMIT = '^{commit}'

function commitAt(reference: string, sha: string): Record<string, GitResponse> {
  return { [`rev-parse --verify --quiet ${reference}${PEEL_TO_COMMIT}`]: { stdout: `${sha}\n`, isOptional: true } }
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
  setLower(world, 'open')
  stateOf(world).names.set('<0 件の PR の読み取りの結果>', [])
}

function advanceLower(world: World): void {
  pushCommit(world, `origin/${LOWER}`, LOWER, 'lower-2.txt', '2\n')
}

function deleteLower(world: World): void {
  remote(world, 'update-ref', '-d', `refs/heads/${LOWER}`)
}

// 親のブランチを squash で target にマージし、親のブランチを削除する
function squashLowerInto(world: World, target: string): void {
  run(world, 'fetch', '-q', 'origin')
  run(world, 'checkout', '-q', '--detach', `origin/${target}`)
  run(world, 'merge', '-q', '--squash', `origin/${LOWER}`)
  run(world, 'commit', '-q', '-m', 'squash lower')
  run(world, 'push', '-q', 'origin', `HEAD:refs/heads/${target}`)
  run(world, 'checkout', '-q', UPPER)
  deleteLower(world)
  setLower(world, 'merged', target)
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
  const pullRequests = stateOf(world).names.get('<#20 の読み取りの結果>')
  const { structuredContent } = await client.callTool({ name: 'pr_restack', arguments: { reads: { pull_requests: pullRequests }, ...arguments_ } })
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

Given('`acme\\/demo` の開発ブランチが `main` になっている', function (this: World) {
  repositoryOf(this)
})

Given(/^`acme\/demo` で、ブランチ `feat\/demo\/12` を、`session_start` で `feat\/demo\/11` の上にスタックして(?:ある| push してある)$/u, function (this: World) {
  stack(this)
})

Given('`acme\\/demo` で、ブランチ `feat\\/demo\\/12` を、`session_start` で `feat\\/demo\\/11` の上にスタックしてあり、push していない', function (this: World) {
  stack(this, { isPushed: false })
})

Given('`acme\\/demo` で、`session_start` を呼び出さずに、git のコマンドでブランチ `feat\\/demo\\/12` を `feat\\/demo\\/11` の上に作成してある', function (this: World) {
  stack(this, { isPushed: false, isRecorded: false })
})

Given('`acme\\/demo` の開発ブランチが `main` で、ブランチ `feat\\/demo\\/12` を `main` から作成して push してある', function (this: World) {
  const current = repositoryOf(this)
  writeTree(current.sandbox.repositoryDirectory, { [RECORD]: `main ${run(this, 'rev-parse', 'origin/main')}\n` })
  run(this, 'checkout', '-q', '-b', UPPER, 'main')
  commitFile(this, 'upper.txt', 'upper\n', 'upper')
  run(this, 'push', '-q', '-u', 'origin', UPPER)
})

Given('`feat\\/demo\\/10`・`feat\\/demo\\/11`・`feat\\/demo\\/12` を、この順に 3 段でスタックして push してある', function (this: World) {
  repositoryOf(this)
  run(this, 'checkout', '-q', '-b', BOTTOM, 'main')
  commitFile(this, 'bottom.txt', '0\n', 'bottom')
  run(this, 'push', '-q', '-u', 'origin', BOTTOM)
  stack(this, { from: BOTTOM })
})

Given(/^`feat\/demo\/11` の PR `#20` が開いていて、remote の `feat\/demo\/11` (に commit が 1 件追加されている|が、スタックしたときから変化していない)$/u, function (this: World, change: string) {
  stack(this)
  setLower(this, 'open')
  if (change.startsWith('に')) advanceLower(this)
})

Given('`feat\\/demo\\/11` の PR `#20` が開いていて、remote の `feat\\/demo\\/11` が強制 push で別の commit に書き換えられている', function (this: World) {
  setLower(this, 'open')
  respondToRebase(this, LOWER, SHA.lowerRewritten, SHA.main)
  respond(this, {
    [`ls-remote --exit-code origin refs/heads/${LOWER}`]: { stdout: `${SHA.lowerRewritten}\trefs/heads/${LOWER}\n`, isOptional: true },
    [`push --force-with-lease=${UPPER}:${SHA.upper} origin ${UPPER}`]: { stderr: `To github.com:acme/demo.git\n + ${SHA.upper.slice(0, 7)}...${SHA.upperRewritten.slice(0, 7)} ${UPPER} -> ${UPPER} (forced update)\n` },
  })
})

Given('`feat\\/demo\\/11` の PR `#20` が `integration\\/demo` にマージされ、GitHub が `feat\\/demo\\/12` をその上に書き換えている', function (this: World) {
  setLower(this, 'merged', INTEGRATION)
  respondToRebase(this, INTEGRATION, SHA.integration, SHA.integration)
  respond(this, {
    [`ls-remote --exit-code origin refs/heads/${LOWER}`]: { status: 2, isOptional: true },
    ...commitAt(`origin/${UPPER}`, SHA.upperRewritten),
    [`diff --quiet HEAD origin/${UPPER} --`]: { isOptional: true },
    [`reset --quiet --hard origin/${UPPER}`]: {},
  })
})

Given('remote の `feat\\/demo\\/11` に commit が 1 件追加されている', function (this: World) {
  advanceLower(this)
})

Given('remote の `main` に commit が 1 件追加されている', function (this: World) {
  pushCommit(this, 'origin/main', 'main', 'main.txt', 'main\n')
})

Given(/^`feat\/demo\/11` の PR `#20` が squash で `([\w/-]+)` にマージされ、remote の `feat\/demo\/11` が削除されている$/u, function (this: World, target: string) {
  squashLowerInto(this, target)
})

Given('その後に、`feat\\/demo\\/11` の PR `#20` が squash で `main` にマージされている', function (this: World) {
  squashLowerInto(this, 'main')
})

Given('`feat\\/demo\\/11` の PR `#20` が `main` にマージされ、`feat\\/demo\\/12` のスタックし直しが要る状態になっている', function (this: World) {
  stack(this)
  squashLowerInto(this, 'main')
})

Given('`feat\\/demo\\/11` の PR `#20` がマージされ、GitHub が remote の `feat\\/demo\\/12` を `main` の上に書き換えている', function (this: World) {
  stack(this)
  squashLowerInto(this, 'main')
  rewriteUpperOnRemote(this)
})

Given('`feat\\/demo\\/11` の PR `#20` がマージされずに閉じられ、remote の `feat\\/demo\\/11` が削除されている', function (this: World) {
  deleteLower(this)
  setLower(this, 'closed')
})

Given('`feat\\/demo\\/11` の PR が 1 件も無く、remote の `feat\\/demo\\/11` が削除されている', function (this: World) {
  deleteLower(this)
})

Given('remote の `feat\\/demo\\/11` に commit が追加された後、`pr_restack` でスタックし直して push してある', async function (this: World) {
  advanceLower(this)
  const result = await restack(this, {})
  assert.equal(result['outcome'], 'restacked', JSON.stringify(result))
})

Given('remote の `feat\\/demo\\/12` に、手元に無い commit が 1 件追加されている', function (this: World) {
  const local = localHead(this) ?? ''
  pushCommit(this, `origin/${UPPER}`, UPPER, 'remote-only.txt', 'remote\n')
  run(this, 'update-ref', `refs/remotes/origin/${UPPER}`, local)
})

Given('手元と remote の `feat\\/demo\\/12` に、互いに無い commit があり、remote の `feat\\/demo\\/11` が削除されている', function (this: World) {
  pushCommit(this, `origin/${UPPER}`, UPPER, 'remote-only.txt', 'remote\n')
  commitFile(this, 'local-only.txt', 'local\n', 'local only')
  deleteLower(this)
  setLower(this, 'closed')
})

Given('作業ツリーの `upper.txt` に、commit していない変更がある', function (this: World) {
  writeFileSync(workFile(this, 'upper.txt'), 'uncommitted\n')
})

Given('`feat\\/demo\\/12` の `pr_restack` が、`upper.txt` のコンフリクトで停止している', async function (this: World) {
  stack(this)
  pushCommit(this, `origin/${LOWER}`, LOWER, 'upper.txt', 'lower\n')
  await stopOnConflict(this)
})

Given('`feat\\/demo\\/11` の PR `#20` が `main` にマージされた後の `pr_restack` が、コンフリクトで停止している', async function (this: World) {
  stack(this)
  pushCommit(this, 'origin/main', 'main', 'upper.txt', 'main\n')
  squashLowerInto(this, 'main')
  await stopOnConflict(this)
})

Given(/^利用者が(?: `upper.txt` の)?コンフリクトを解消して、`git add(?: upper.txt)?` を実行している$/u, function (this: World) {
  resolveConflict(this)
})

Given('利用者がコンフリクトを解消して、git のコマンドで rebase を完了している', function (this: World) {
  resolveConflict(this)
  run(this, '-c', 'core.editor=true', 'rebase', '--continue')
})

Given('`feat\\/demo\\/12` の `pr_restack` がコンフリクトで停止した後に、利用者が git のコマンドで rebase を中止している', async function (this: World) {
  stack(this)
  pushCommit(this, `origin/${LOWER}`, LOWER, 'upper.txt', 'lower\n')
  await stopOnConflict(this)
  run(this, 'rebase', '--abort')
})

Given(/^利用者が git のコマンドで開始した(?:別の)? rebase が、コンフリクトで停止している$/u, function (this: World) {
  startUserRebase(this)
})

Given('remote が push を拒否する', function (this: World) {
  rejectPushes(this)
})

Given('remote が push を受け付ける', function (this: World) {
  allowPushes(this)
})

Given(/^(`feat\/demo\/11` の PR `#20` が `main` にマージされた後|remote の `feat\/demo\/11` に commit が追加された後)の `pr_restack` で、push が拒否されている$/u, async function (this: World, cause: string) {
  stack(this)
  if (cause.startsWith('remote')) advanceLower(this)
  else squashLowerInto(this, 'main')
  rejectPushes(this)
  const result = await restack(this, {})
  assert.equal(result['kind'], 'git-unresolved', JSON.stringify(result))
  allowPushes(this)
})

Given('`feat\\/demo\\/12` のスタックし直しが要る状態で、pre-push のフックが終了しない', function (this: World) {
  stack(this)
  advanceLower(this)
  hangPushes(this)
})

Given('前回の `pr_restack` の push が時間切れになり、手元の `feat\\/demo\\/12` だけがスタックし直されている', async function (this: World) {
  stack(this)
  advanceLower(this)
  hangPushes(this)
  const result = await restack(this, {})
  assert.match(String(result['detail']), /^push timed out/u)
  rmSync(prePush(this))
})

Given('利用者が、案内されたコマンドで `feat\\/demo\\/12` を push している', function (this: World) {
  run(this, 'push', '-q', '--force-with-lease', 'origin', UPPER)
})

Given(/^`feat\/demo\/12` の PR `#21` が開いていて、マージ先が `([\w/-]+)` で、本文に `Closes #12` がある$/u, function (this: World, base: string) {
  setUpper(this, base, '見本の変更です。\n\nCloses #12\n')
})

Given('`feat\\/demo\\/12` の PR `#21` が開いていて、本文に `Closes` が無い', function (this: World) {
  setUpper(this, 'main', '見本の変更です。\n')
})

// 呼び出し

When(/^エージェントが、.*`pr_restack` を呼び出す$/u, async function (this: World, input: string) {
  const current = repositoryOf(this)
  if (!hasDoubles(this)) current.before = snapshot(this)
  await callLines(this, input)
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
  assert.deepEqual({ parent: run(world, 'rev-parse', `${head}~1`), subjects: run(world, 'log', '--format=%s', `${baseHead}..${head}`) }, { parent: baseHead, subjects: 'upper' })
}

// eslint-disable-next-line security/detect-unsafe-regex -- step の文だけと比べる
Then(/^結果の `outcome` が `([a-z-]+)`(?:、`base` が `([\w/-]+)`)?(?:、`pushed` が `(true|false)`)? になる$/u, function (this: World, outcome: string, base: string | null, pushed: string | null) {
  const content = succeeded(this)
  const expected = { outcome, ...base !== null && { base }, ...pushed !== null && { pushed: pushed === 'true' } }
  const actual = { outcome: content['outcome'], ...base !== null && { base: content['base'] }, ...pushed !== null && { pushed: content['pushed'] } }
  assert.deepEqual(actual, expected)
})

Then(/^結果の `outcome` が `([a-z-]+)` になり、`relink` (と `warnings` )?が無い$/u, function (this: World, outcome: string, warnings: string | null) {
  const content = succeeded(this)
  assert.deepEqual({ outcome: content['outcome'], relink: content['relink'] }, { outcome, relink: undefined })
  if (warnings !== null) assert.deepEqual(content['warnings'] ?? [], [])
})

// eslint-disable-next-line security/detect-unsafe-regex -- step の文だけと比べる
Then(/^結果の (?:`outcome` が `([a-z-]+)` で、)?`relink` の `pullRequest` が `21` になる$/u, function (this: World, outcome: string | null) {
  if (outcome !== null) assert.equal(succeeded(this)['outcome'], outcome)
  assert.equal(relinkOf(this)['pullRequest'], 21)
})

Then('`relink` の `reason` が、`update_pull_request` で本文を変更せずに保存し直すように案内する', function (this: World) {
  assert.match(String(relinkOf(this)['reason']), /call update_pull_request for PR #21, passing its body unchanged$/u)
})

Then('`relink` の `reason` が、`base` に `main` を指定して保存し直すように案内する', function (this: World) {
  assert.match(String(relinkOf(this)['reason']), /call update_pull_request for PR #21 with base main, passing its body unchanged$/u)
})

Then('`warnings` が、`pull_request_read` の結果を `reads.pull_request` に指定するように案内する', function (this: World) {
  const warnings = valueOf(this, 'warnings')
  assert.ok(Array.isArray(warnings) && warnings.length === 1, JSON.stringify(warnings))
  assert.match(String(warnings[0]), /reads\.pull_request \(pull_request_read, method get\)/u)
})

Then(/^結果の `kind` が `([a-z-]+)` になる$/u, function (this: World, kind: string) {
  assert.deepEqual({ isError: resultOf(this).isError, kind: valueOf(this, 'kind') }, { isError: true, kind })
})

Then(/^`isError` が `true` で、`kind` が `([a-z-]+)` になる$/u, function (this: World, kind: string) {
  assert.deepEqual({ isError: resultOf(this).isError, kind: valueOf(this, 'kind') }, { isError: true, kind })
})

Then(/^結果の `kind` が `([a-z-]+)`、`detail` (の 1 行目)?が `([^`]+)` になる$/u, function (this: World, kind: string, first: string | null, expected: string) {
  const detail = detailOf(this)
  assert.deepEqual({ kind: valueOf(this, 'kind'), detail: first === null ? detail : firstLine(detail) }, { kind, detail: expected })
})

Then('結果の `kind` が `git-unresolved` になり、`detail` が `push was rejected:` で始まる', function (this: World) {
  assert.equal(valueOf(this, 'kind'), 'git-unresolved')
  assert.match(detailOf(this), /^push was rejected:/u)
})

Then('結果の `kind` が `git-conflict`、`conflicts` が `["upper.txt"]` になる', function (this: World) {
  assert.deepEqual({ kind: valueOf(this, 'kind'), conflicts: valueOf(this, 'conflicts') }, { kind: 'git-conflict', conflicts: ['upper.txt'] })
})

Then('10 分が経過すると、結果の `kind` が `git-unresolved` になる', function (this: World) {
  assert.deepEqual({ isError: resultOf(this).isError, kind: valueOf(this, 'kind') }, { isError: true, kind: 'git-unresolved' })
})

Then(/^`detail` (の 1 行目)?が `([^`]+)` になる$/u, function (this: World, first: string | null, expected: string) {
  const detail = detailOf(this)
  assert.equal(first === null ? detail : firstLine(detail), expected)
})

Then('`detail` の 1 行目が `push timed out after 600 seconds` になり、手動で push するコマンドを案内する', function (this: World) {
  const detail = detailOf(this)
  assert.equal(firstLine(detail), 'push timed out after 600 seconds')
  assert.ok(detail.includes(`push the branch yourself: git push --force-with-lease origin ${UPPER}`), detail)
})

Then('`detail` が、`continue` に `true` を指定する呼び出しと、`abort` に `true` を指定する呼び出しを案内する', function (this: World) {
  const detail = detailOf(this)
  assert.ok(detail.includes('pr_restack with continue: true') && detail.includes('pr_restack with abort: true'), detail)
})

Then('`detail` が、git のコマンドで rebase を続行するか中止するように案内する', function (this: World) {
  const detail = detailOf(this)
  assert.ok(detail.includes('git rebase --continue') && detail.includes('git rebase --abort'), detail)
})

Then('`detail` が、`list_pull_requests` を `head` が `acme:feat\\/demo\\/11`、`state` が `all` で呼び出すように案内する', function (this: World) {
  assert.ok(detailOf(this).includes(`list_pull_requests (owner acme, repo demo, head acme:${LOWER}, state all)`), detailOf(this))
})

Then('`code` が `unpushed-commits` の問題の `message` が、入力を指定しない `pr_restack` の呼び出しを案内する', function (this: World) {
  const problems = valueOf(this, 'problems')
  const messages = PROBLEMS.parse(problems).filter(problem => problem.code === 'unpushed-commits').map(problem => problem.message)
  assert.equal(messages.length, 1, JSON.stringify(problems))
  assert.match(messages[0] ?? '', /\(fix: pr_restack\)$/u)
})

Then(/^(手元と remote の |remote の )?`feat\/demo\/12` の先頭が、呼び出しの前から変化しない$/u, function (this: World, where: string | null) {
  const before = beforeOf(this)
  const now = snapshot(this)
  if (where === 'remote の ') assert.equal(now.remote, before.remote)
  else if (where === null) assert.equal(now.local, before.local)
  else assert.deepEqual({ local: now.local, remote: now.remote }, { local: before.local, remote: before.remote })
})

Then('`upper.txt` の変更と、`feat\\/demo\\/12` の先頭が、呼び出しの前から変化しない', function (this: World) {
  const before = beforeOf(this)
  const now = snapshot(this)
  assert.deepEqual({ file: now.file, local: now.local }, { file: 'uncommitted\n', local: before.local })
})

Then(/^rebase の途中の状態(と、remote の `feat\/demo\/12` の先頭)?が、呼び出しの前から変化しない$/u, function (this: World, withRemote: string | null) {
  const before = beforeOf(this)
  const now = snapshot(this)
  assert.notEqual(before.rebase, '')
  assert.equal(now.rebase, before.rebase)
  if (withRemote !== null) assert.equal(now.remote, before.remote)
})

Then('rebase の途中の状態が残っていない', function (this: World) {
  assert.equal(rebaseDirectory(this), undefined)
})

Then(/^手元の `feat\/demo\/12` の先頭が、(?:スタックし直す前|呼び出しの前)の位置に戻っている$/u, function (this: World) {
  assert.equal(localHead(this), repositoryOf(this).origin)
  assert.equal(run(this, 'rev-parse', '--abbrev-ref', 'HEAD'), UPPER)
})

Then('手元の `feat\\/demo\\/12` の先頭が、remote の `feat\\/demo\\/12` の先頭と一致する', function (this: World) {
  if (hasDoubles(this)) {
    assert.deepEqual(changesOf(this).at(-1), ['reset', '--quiet', '--hard', `origin/${UPPER}`])
    return
  }
  assert.equal(localHead(this), remoteHead(this, UPPER))
})

// git のテストダブルの記録のうち、手元か remote のブランチを変更する呼び出し
function changesOf(world: World): readonly (readonly string[])[] {
  return doublesOf(world).git.calls().map(call => call.arguments).filter(([command = '']) => ['rebase', 'reset', 'push'].includes(command))
}

Then('ブランチをスタックしたときの `feat\\/demo\\/11` の先頭より後の commit だけが、`feat\\/demo\\/11` の新しい先頭に移動する', function (this: World) {
  assert.deepEqual(changesOf(this)[0], ['rebase', '--no-update-refs', '--onto', SHA.lowerRewritten, SHA.lowerAtStack])
})

Then('`feat\\/demo\\/12` が push されない', function (this: World) {
  assert.deepEqual(changesOf(this).filter(([command]) => command === 'push'), [])
})

Then('remote に `feat\\/demo\\/12` が作成されない', function (this: World) {
  assert.equal(remoteHead(this, UPPER), undefined)
})

Then(/^(remote |手元)の `feat\/demo\/12` で、`([\w/-]+)` の(?:新しい)?先頭の上に、子の commit だけがある$/u, function (this: World, where: string, base: string) {
  assertOnlyChild(this, where === 'remote ' ? remoteHead(this, UPPER) : localHead(this), base)
})
