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
import { doublesOf, hasDoubles, isComponentIntegration } from './doubles.js'
import { addPullRequest, cloneOf, commitAt, connectRemote, createPushedBranch, deleteRemoteBranch, hasBranch, listedPullRequests, listedWithout, RECORDED_SHA, recordStart, remoteHeadResponse, setParent, setParentPullRequest, useBuiltServer } from './work-branches.js'

const LOWER = 'feat/demo/11'
const INTEGRATION = 'integration/demo'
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
  added: '7'.repeat(40),
  lowerRewritten: '8'.repeat(40),
  remoteOnly: '9'.repeat(40),
}

const ONLY_IN_MERGE = 'only-in-merge.txt'
// 1 件目の PR のマージより後の日時
const AFTER_MERGE = '2026-11-03T00:00:00Z'
const PARENT_PULL_REQUEST = 20
const SECOND_PULL_REQUEST = 22
const INTEGRATION_PULL_REQUEST = 11

interface Commit {
  readonly sha: string
  readonly subject: string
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
  /**
  スタックし直すと子のブランチから無くなる、親のブランチの commit
  */
  dropped: Commit | undefined
  /**
  スタックし直す前の、手元のブランチごとの先頭
  */
  heads: ReadonlyMap<string, string>
}

const STACKS = new WeakMap<World, Stack>()

function repositoryOf(world: World): Stack {
  const found = STACKS.get(world)
  if (found !== undefined) return found
  const clone = cloneOf(world)
  const sandbox = clone ?? sandboxOf(world, 'ghes.example.com')
  if (clone === undefined) writeTree(sandbox.repositoryDirectory, configFiles())
  else useBuiltServer(world)
  if (isComponentIntegration(world)) connectRemote(world, sandbox)
  const created: Stack = { sandbox, isStacked: false, origin: undefined, before: undefined, child: undefined, onto: undefined, dropped: undefined, heads: new Map() }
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

// ほかの作業者の clone。手元の clone に無い commit を、remote に push する
function otherOf(world: World): string {
  return path.join(repositoryOf(world).sandbox.root, 'other')
}

function runInOther(world: World, ...arguments_: readonly string[]): string {
  const directory = otherOf(world)
  mkdirSync(directory, { recursive: true })
  return git(directory, arguments_, baseEnvironment(repositoryOf(world).sandbox)).trim()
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
function respondToRebase(world: World, base: string, onto: string, mergeBase: string, start: string = SHA.lowerAtStack): void {
  repositoryOf(world).onto = onto
  respond(world, {
    [`rev-list --right-only --cherry-pick --no-merges ${onto}...${start} --`]: { isOptional: true },
    [`rev-list --merges ${start} ^${onto} --`]: { isOptional: true },
    [`rev-list --merges ${SHA.upper} ^${onto} ^${start} --`]: { isOptional: true },
    [`rev-list --merges origin/${UPPER} ^${SHA.upper} ^${onto} ^${start} --`]: { isOptional: true },
    ...commitAt(`origin/${base}`, onto),
    [`merge-base --is-ancestor ${onto} HEAD`]: { status: 1, isOptional: true },
    [`rebase --no-update-refs --onto ${onto} ${start}`]: { stderr: `Rebasing (1/1)\r\r${' '.repeat(80)}\rSuccessfully rebased and updated refs/heads/${UPPER}.\n` },
    [`rev-list --right-only --cherry-pick --no-merges ${SHA.upper}...origin/${UPPER} ^${onto} ^${start} --`]: { isOptional: true },
    [`merge-base ${onto} origin/${UPPER}`]: { stdout: `${mergeBase}\n`, isOptional: true },
    [`merge-base HEAD origin/${base}`]: { stdout: `${onto}\n`, isOptional: true },
  })
}

// session_start がスタックしたブランチに書く記録と同じ内容を書く
function stack(world: World, options: { readonly isPushed?: boolean, readonly isRecorded?: boolean, readonly from?: string } = {}): void {
  const current = repositoryOf(world)
  if (current.isStacked) return
  setParent(world, PARENT_PULL_REQUEST, LOWER)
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

const OPTIONAL_PUSH: Readonly<Record<string, GitResponse>> = Object.fromEntries(Object.entries(FORCED_PUSH).map(([line, response]) => [line, { ...response, isOptional: true }]))

// base のブランチの先頭が、記録と異なる commit になる
function respondToAdvancedBase(world: World, base: string): void {
  respondToRebase(world, base, SHA.advanced, SHA.main)
  respond(world, { ...remoteHeadResponse(base, SHA.advanced), ...FORCED_PUSH })
}

function deleteLower(world: World): void {
  remote(world, 'update-ref', '-d', `refs/heads/${LOWER}`)
}

function squash(world: World, branch: string, target: string, next = UPPER): void {
  run(world, 'fetch', '-q', 'origin')
  run(world, 'checkout', '-q', '--detach', `origin/${target}`)
  run(world, 'merge', '-q', '--squash', `origin/${branch}`)
  run(world, 'commit', '-q', '-m', `squash ${branch}`)
  run(world, 'push', '-q', 'origin', `HEAD:refs/heads/${target}`)
  run(world, 'checkout', '-q', next)
}

function squashLowerInto(world: World, target: string): void {
  if (hasDoubles(world)) respond(world, remoteHeadResponse(LOWER, SHA.lowerAtStack))
  const headSha = hasDoubles(world) ? SHA.lowerAtStack : remoteHead(world, LOWER)
  if (!hasDoubles(world)) squash(world, LOWER, target)
  setParentPullRequest(world, 'merged', target, headSha)
}

// 親のブランチより下のブランチを、target にマージする
function squashInto(world: World, branch: string, target: string): void {
  if (!existsSync(workFile(world, RECORD))) {
    squashBeforeStack(world, branch, target)
    return
  }
  const headSha = hasDoubles(world) ? undefined : remoteHead(world, branch)
  if (hasDoubles(world)) {
    respondToRebase(world, target, SHA.merged, SHA.main)
    respond(world, { ...remoteHeadResponse(target, SHA.merged), ...FORCED_PUSH })
  }
  else squash(world, branch, target)
  addPullRequest(world, branch, 'merged', target, { headSha })
}

// スタックする前に、branch を作成して target にマージする
function squashBeforeStack(world: World, branch: string, target: string): void {
  if (branch === LOWER) setParent(world, PARENT_PULL_REQUEST, branch)
  if (!hasDoubles(world)) {
    if (!hasBranch(world, branch)) createPushedBranch(world, branch, 'main')
    squash(world, branch, target, branch)
  }
  const headSha = hasDoubles(world) ? SHA.lowerAtStack : remoteHead(world, branch)
  addPullRequest(world, branch, 'merged', target, { headSha, ...branch === LOWER && { number: PARENT_PULL_REQUEST } })
}

function lastCommit(world: World, reference: string): Commit {
  return { sha: run(world, 'rev-parse', reference), subject: run(world, 'log', '-1', '--format=%s', reference) }
}

// マージの後に追加した commit か、書き換えた commit を、pr_restack が読み取る応答にする
function respondToDropped(world: World, commit: Commit, options: { readonly mergedHead: string, readonly isAfterMergedHead: boolean, readonly committedAt: string }): void {
  const isOptional = true
  const { mergedHead, isAfterMergedHead, committedAt } = options
  respond(world, {
    ...commitAt(mergedHead, mergedHead),
    [`rev-list --right-only --cherry-pick --no-merges ${SHA.merged}...${commit.sha} --`]: { stdout: `${commit.sha}\n`, isOptional },
    [`rev-list --merges ${commit.sha} ^${SHA.merged} --`]: { isOptional },
    [`rev-list ${commit.sha} ^${SHA.merged} ^${mergedHead} --`]: { stdout: `${commit.sha}\n`, isOptional },
    [`merge-base --is-ancestor ${mergedHead} ${commit.sha}`]: { status: isAfterMergedHead ? 0 : 1, isOptional },
    [`log --no-walk=unsorted --format=%H%x09%cI%x09%s ${commit.sha} --`]: { stdout: `${commit.sha}\t${committedAt}\t${commit.subject}\n`, isOptional },
  })
}

// PR のマージの後に、branch に commit を 1 件追加する
function addAfterMerge(world: World, branch: string): void {
  const current = repositoryOf(world)
  if (hasDoubles(world)) {
    current.dropped = { sha: SHA.added, subject: 'added' }
    return
  }
  run(world, 'checkout', '-q', branch)
  commitFile(world, 'added.txt', 'added\n', 'added')
  run(world, 'push', '-q', 'origin', branch)
  current.dropped = lastCommit(world, branch)
}

// マージの後の commit の上に、子のブランチを作成する
function stackOnDropped(world: World, base: string): void {
  const current = repositoryOf(world)
  const { dropped } = current
  if (dropped === undefined) throw new Error('マージの後の commit がありません')
  current.isStacked = true
  recordStart(world, { base, ...base === LOWER && { stackedOn: 11 } }, dropped.sha)
  if (hasDoubles(world)) {
    respondToRestack(world)
    respondToRebase(world, 'main', SHA.merged, SHA.main, dropped.sha)
    respondToDropped(world, dropped, { mergedHead: SHA.lowerAtStack, isAfterMergedHead: true, committedAt: AFTER_MERGE })
    respond(world, {
      [`merge-base --is-ancestor ${dropped.sha} HEAD`]: { isOptional: true },
      // commit が失われる誤りを、rebase と push の実行として検出する
      [`rebase --no-update-refs --onto ${SHA.merged} ${dropped.sha}`]: { isOptional: true },
      ...OPTIONAL_PUSH,
    })
    return
  }
  run(world, 'checkout', '-q', '-b', UPPER, dropped.sha)
  commitFile(world, 'upper.txt', 'upper\n', 'upper')
  run(world, 'push', '-q', '-u', 'origin', UPPER)
  current.origin = localHead(world)
}

// main をマージしたマージコミットを、子のブランチに作成する
function mergeMain(world: World): void {
  stack(world)
  if (hasDoubles(world)) return
  pushCommit(world, 'origin/main', 'main', 'main.txt', 'main\n')
  run(world, 'merge', '-q', '--no-edit', 'origin/main')
  repositoryOf(world).origin = localHead(world)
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

function localHeads(world: World): ReadonlyMap<string, string> {
  const lines = run(world, 'for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/heads').split('\n')
  return new Map(lines.map((line): [string, string] => {
    const [branch = '', sha = ''] = line.split(' ', 2)
    return [branch, sha]
  }))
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
  if (hasDoubles(this)) {
    const merges = `rev-list --merges ${SHA.upper} ^${SHA.advanced} ^${SHA.lowerAtStack} --`
    respondToRebase(this, branch, SHA.advanced, SHA.main)
    respond(this, {
      ...remoteHeadResponse(branch, SHA.advanced),
      [merges]: { stdout: `${SHA.upper}\n`, isOptional: true },
      [`rebase --no-update-refs --onto ${SHA.advanced} ${SHA.lowerAtStack}`]: { status: 1, stderr: 'CONFLICT (add/add): Merge conflict in upper.txt\n', createdDirectory: workFile(this, '.git/rebase-merge') },
      'diff --name-only --diff-filter=U': { stdout: 'upper.txt\n' },
    })
    return
  }
  pushCommit(this, `origin/${branch}`, branch, 'upper.txt', branch === LOWER ? 'lower\n' : 'main\n')
})

Given(/^親の PR が、squash で `([\w/-]+)` にマージされている$/u, function (this: World, target: string) {
  squashLowerInto(this, target)
})

// 片付けるブランチの `feat/demo/12` は、merged-branches.ts がマージする
Given(/^`(?!feat\/demo\/12`)([\w/-]+)` の PR が、squash で `([\w/-]+)` にマージされている$/u, function (this: World, branch: string, target: string) {
  squashInto(this, branch, target)
})

Given(/^`([\w/-]+)` の 1 件目の PR が、squash で `([\w/-]+)` にマージされている$/u, function (this: World, branch: string, target: string) {
  squashInto(this, branch, target)
})

Given(/^(?:1 件目の )?PR のマージの後に、`([\w/-]+)` に commit が 1 件追加されている$/u, function (this: World, branch: string) {
  addAfterMerge(this, branch)
})

Given('PR のマージの後に、`feat\\/demo\\/11` が、強制 push で `main` の上の新しい commit に書き換えられている', function (this: World) {
  const { sandbox } = repositoryOf(this)
  run(this, 'checkout', '-q', '-B', LOWER, 'origin/main')
  writeFileSync(workFile(this, 'new.txt'), 'new\n')
  run(this, 'add', 'new.txt')
  git(sandbox.repositoryDirectory, ['commit', '-q', '-m', 'new'], { ...baseEnvironment(sandbox), GIT_COMMITTER_DATE: AFTER_MERGE })
  run(this, 'push', '-q', '--force', 'origin', LOWER)
  repositoryOf(this).dropped = lastCommit(this, LOWER)
})

Given(/^(?:追加された|新しい) commit の上にスタックしたブランチ `feat\/demo\/12` が、remote に push されている$/u, function (this: World) {
  stackOnDropped(this, LOWER)
})

Given('ブランチ `feat\\/demo\\/12` の作業が、追加された commit の上から開始され、remote に push されている', function (this: World) {
  stackOnDropped(this, INTEGRATION)
})

Given('`feat\\/demo\\/11` の 2 件目の PR が、マージされずに閉じている', function (this: World) {
  addPullRequest(this, LOWER, 'closed', 'main', { number: SECOND_PULL_REQUEST, time: AFTER_MERGE, headSha: repositoryOf(this).dropped?.sha })
})

Given('`feat\\/demo\\/10` の PR のマージの後に、`feat\\/demo\\/11` の PR が、`feat\\/demo\\/10` にマージされている', function (this: World) {
  const headSha = remoteHead(this, LOWER)
  squash(this, LOWER, 'feat/demo/10')
  addPullRequest(this, LOWER, 'merged', 'feat/demo/10', { number: PARENT_PULL_REQUEST, time: AFTER_MERGE, headSha })
  repositoryOf(this).dropped = lastCommit(this, LOWER)
})

Given('ブランチ `feat\\/demo\\/10` とブランチ `feat\\/demo\\/11` が、remote から削除されている', function (this: World) {
  for (const branch of ['feat/demo/10', LOWER]) remote(this, 'update-ref', '-d', `refs/heads/${branch}`)
})

Given('ブランチ `feat\\/demo\\/12` の作業が、`integration\\/demo` から開始され、remote に push されている', function (this: World) {
  const current = repositoryOf(this)
  createPushedBranch(this, INTEGRATION, 'main')
  recordStart(this, { base: INTEGRATION }, run(this, 'rev-parse', INTEGRATION))
  run(this, 'checkout', '-q', '-b', UPPER)
  commitFile(this, 'upper.txt', 'upper\n', 'upper')
  run(this, 'push', '-q', '-u', 'origin', UPPER)
  current.isStacked = true
  current.origin = localHead(this)
})

Given(/^`([\w/-]+)` の commit が、強制 push で書き換えられている$/u, function (this: World, branch: string) {
  const current = repositoryOf(this)
  if (hasDoubles(this)) {
    current.dropped = { sha: SHA.lowerAtStack, subject: 'lower' }
    return
  }
  current.dropped = lastCommit(this, branch)
  runInOther(this, 'clone', '-q', '--branch', branch, bareOf(this), '.')
  writeFileSync(path.join(otherOf(this), 'rewritten.txt'), 'rewritten\n')
  runInOther(this, 'add', 'rewritten.txt')
  runInOther(this, 'commit', '-q', '--amend', '-m', 'rewritten')
  runInOther(this, 'push', '-q', '--force', 'origin', branch)
})

Given(/^書き換えの後に、`([\w/-]+)` の PR が、squash で `main` にマージされている$/u, function (this: World, branch: string) {
  const { dropped } = repositoryOf(this)
  if (dropped === undefined) throw new Error('書き換えの前の commit がありません')
  if (!hasDoubles(this)) {
    const headSha = remoteHead(this, branch)
    runInOther(this, 'checkout', '-q', '--detach', 'origin/main')
    runInOther(this, 'merge', '-q', '--squash', `origin/${branch}`)
    runInOther(this, 'commit', '-q', '-m', `squash ${branch}`)
    runInOther(this, 'push', '-q', 'origin', 'HEAD:refs/heads/main')
    // GitHub は、ブランチの削除の後も、PR の head を refs/pull に残す
    remote(this, 'update-ref', `refs/pull/${String(INTEGRATION_PULL_REQUEST)}/head`, headSha ?? '')
    addPullRequest(this, branch, 'merged', 'main', { number: INTEGRATION_PULL_REQUEST, headSha })
    return
  }
  respondToRebase(this, 'main', SHA.merged, SHA.main)
  respondToDropped(this, dropped, { mergedHead: SHA.lowerRewritten, isAfterMergedHead: false, committedAt: '2026-01-01T00:00:00Z' })
  respond(this, FORCED_PUSH)
  setParentPullRequest(this, 'merged', 'main', SHA.lowerRewritten)
})

Given('`feat\\/demo\\/11` の上にスタックしたブランチ `feat\\/demo\\/12` で、`main` をマージしたマージコミットが作成されている', function (this: World) {
  mergeMain(this)
})

Given('マージコミットだけに、`only-in-merge.txt` の変更がある', function (this: World) {
  if (hasDoubles(this)) {
    respond(this, { [`show --remerge-diff --format= --name-only -z ${SHA.upper} --`]: { stdout: `${ONLY_IN_MERGE}\0`, isOptional: true } })
    return
  }
  writeFileSync(workFile(this, ONLY_IN_MERGE), 'merge\n')
  run(this, 'add', ONLY_IN_MERGE)
  run(this, 'commit', '-q', '--amend', '--no-edit')
  run(this, 'push', '-q', 'origin', UPPER)
  repositoryOf(this).origin = localHead(this)
})

// main の新しい commit を含めると、通常の commit だけで停止するので、main の今の先頭を第 2 の親にする
function mergeOnRemote(world: World): void {
  const local = localHead(world) ?? ''
  const sha = run(world, 'commit-tree', '-m', 'merge main', '-p', local, '-p', 'origin/main', run(world, 'write-tree'))
  run(world, 'push', '-q', '--force', 'origin', `${sha}:refs/heads/${UPPER}`)
  run(world, 'update-ref', `refs/remotes/origin/${UPPER}`, local)
}

Given('remote の `feat\\/demo\\/12` に、`main` をマージしたマージコミットが追加されている', function (this: World) {
  mergeOnRemote(this)
})

Given('追加されたマージコミットだけに、`only-in-merge.txt` の変更がある', function (this: World) {
  writeFileSync(workFile(this, ONLY_IN_MERGE), 'merge\n')
  run(this, 'add', ONLY_IN_MERGE)
  mergeOnRemote(this)
  run(this, 'reset', '-q', '--hard')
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
  if (hasDoubles(this)) {
    const isOptional = true
    const excluded = `^${SHA.advanced} ^${SHA.lowerAtStack} --`
    respond(this, {
      ...commitAt(`origin/${UPPER}`, SHA.remoteOnly),
      ...OPTIONAL_PUSH,
      [`rev-list --right-only --cherry-pick --no-merges ${SHA.upper}...origin/${UPPER} ${excluded}`]: { stdout: `${SHA.remoteOnly}\n`, isOptional },
      [`rev-list --right-only --cherry-pick --no-merges HEAD...origin/${UPPER} ${excluded}`]: { stdout: `${SHA.remoteOnly}\n`, isOptional },
      [`reflog show --format=%H refs/heads/${UPPER}`]: { stdout: `${SHA.upper}\n`, isOptional },
      [`rev-list ${SHA.remoteOnly} ^${SHA.upper} --`]: { stdout: `${SHA.remoteOnly}\n`, isOptional },
      [`reset --quiet --hard ${SHA.upper}`]: {},
    })
    return
  }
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
  if (!hasDoubles(world)) {
    current.before = snapshot(world)
    current.heads = localHeads(world)
  }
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

// 作業の開始の後の、マージと削除

When(/^利用者が、`([\w/-]+)` の PR を `([\w/-]+)` に squash でマージする$/u, function (this: World, branch: string, target: string) {
  const headSha = remoteHead(this, branch)
  squash(this, branch, target)
  addPullRequest(this, branch, 'merged', target, { headSha })
})

When(/^GitHub が、remote の `([\w/-]+)` を削除する$/u, function (this: World, branch: string) {
  deleteRemoteBranch(this, branch)
})

When(/^エージェントが、`([\w/-]+)` をスタックし直す$/u, async function (this: World, branch: string) {
  assert.equal(run(this, 'branch', '--show-current'), branch)
  await callRestack(this, { reads: { pull_requests: listedPullRequests(this) } })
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

function droppedLine(world: World): string {
  const { dropped } = repositoryOf(world)
  if (dropped === undefined) throw new Error('親のブランチの commit がありません')
  return `${dropped.sha.slice(0, 7)} ${dropped.subject}`
}

function assertUnmerged(world: World): void {
  assert.deepEqual({ isError: resultOf(world).isError, kind: valueOf(world, 'kind') }, { isError: true, kind: 'pr-state' }, JSON.stringify(resultOf(world).structuredContent))
  assert.ok(detailOf(world).includes(droppedLine(world)), detailOf(world))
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

Then(/^`feat\/demo\/12` の commit が、`([\w/-]+)` の先頭の上の 1 件だけになる$/u, function (this: World, base: string) {
  succeeded(this)
  assertOnlyChild(this, localHead(this), base)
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

Then(/^手元の `([\w/-]+)` が、変化しない$/u, function (this: World, branch: string) {
  const before = repositoryOf(this).heads.get(branch)
  assert.ok(before !== undefined, `${branch} がありません`)
  assert.equal(localHeads(this).get(branch), before)
})

Then('未マージの commit として、追加された commit が案内される', function (this: World) {
  assertUnmerged(this)
})

Then('未マージの commit として、新しい commit が案内される', function (this: World) {
  assertUnmerged(this)
})

Then('未マージの commit として、`feat\\/demo\\/11` の commit が案内される', function (this: World) {
  assertUnmerged(this)
})

Then('未マージの commit の扱いを、利用者に確認するように案内される', function (this: World) {
  assert.match(detailOf(this), /ask the user whether to keep these commits/u)
})

Then('子のブランチから削除した commit として、書き換えの前の commit が、警告に表示される', function (this: World) {
  const warnings = succeeded(this)['warnings']
  assert.ok(Array.isArray(warnings), 'warnings が無い')
  const found = warnings.map(String).filter(warning => warning.includes('removed from'))
  assert.equal(found.length, 1, JSON.stringify(warnings))
  assert.ok(found[0]?.includes(droppedLine(this)), found[0])
})

Then('マージコミットだけに変更があるファイルとして、`only-in-merge.txt` が案内される', function (this: World) {
  assert.ok(detailOf(this).includes(`changes only in merge commits, which the restack does not keep: ${ONLY_IN_MERGE}`), detailOf(this))
})

Then('手動でスタックし直し、`only-in-merge.txt` の変更を commit してから、もう一度スタックし直すように案内される', function (this: World) {
  assert.equal(valueOf(this, 'kind'), 'git-unresolved')
  assert.match(detailOf(this), /git rebase --onto [\da-f]+ [\da-f]+\n.*commit.*\n.*call pr_restack/u)
})

Then('remote の子のブランチが、変化しない', function (this: World) {
  if (hasDoubles(this)) {
    assert.deepEqual(changesOf(this).filter(([command]) => command === 'push'), [])
    return
  }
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
  if (hasDoubles(this)) {
    assert.deepEqual(changesOf(this).at(-1), ['reset', '--quiet', '--hard', SHA.upper])
    return
  }
  assert.equal(localHead(this), repositoryOf(this).origin)
  assert.equal(run(this, 'rev-parse', '--abbrev-ref', 'HEAD'), UPPER)
})

Then('手元の子のブランチが、`main` の先頭にスタックし直された状態で残る', function (this: World) {
  assertOnlyChild(this, localHead(this), 'main')
})
