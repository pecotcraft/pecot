// マージされた PR のブランチと worktree の前提と、マージの後の片付けの結果の確認。ブランチは、origin につないだ一時の git リポに作成する
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時のリポだけ */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { repositoryReads } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import { baseEnvironment } from '../../../cli/tests/parity/setup.js'
import type { Sandbox } from '../../../cli/tests/parity/setup.js'

import { callTools, configFiles, configJson, git, PROJECTS, stateOf, writeTree } from './common-tools-world.js'
import type { Result } from './common-tools-world.js'
import { doublesOf, hasDoubles } from './doubles.js'
import { cloneOf, commitAt, connectRemote, createClone, hasBranch, recordStart, RECORDED_SHA, run as runInClone, useBuiltServer } from './work-branches.js'
import { assertWarning, statusOf } from './work-status.js'

const BRANCH = 'feat/demo/12'
const NUMBER = 21
const HOST = 'https://ghes.example.com'
const DEVELOP_CONFIG = 'develop'
// git のテストダブルが返す、remote の main の commit
const MAIN_SHA = '2'.repeat(40)
const DELETE_BRANCH = `branch -D ${BRANCH}`

interface OpenPullRequest {
  readonly number: number
  readonly branch: string
  readonly sha: string
  base: string
}

interface Cleanup {
  repository: string
  branch: string
  base: string
  state: 'closed' | 'merged' | 'open'
  /**
  PR の head の commit
  */
  headSha: string | undefined
  /**
  片付けを実行する worktree。メインの worktree なら undefined
  */
  worktree: string | undefined
  /**
  片付けるブランチか、切り替える先のブランチを使用している別の worktree
  */
  elsewhere: string | undefined
  /**
  片付けの前に、チェックアウトしていた commit と、手元の main の commit
  */
  before: { readonly head: string, readonly main: string } | undefined
  readonly openPullRequests: OpenPullRequest[]
  result: Result | undefined
}

const CLEANUPS = new WeakMap<World, Cleanup>()

function cleanupOf(world: World): Cleanup {
  const found = CLEANUPS.get(world)
  if (found !== undefined) return found
  const created: Cleanup = { repository: 'acme/demo', branch: BRANCH, base: 'main', state: 'open', headSha: undefined, worktree: undefined, elsewhere: undefined, before: undefined, openPullRequests: [], result: undefined }
  CLEANUPS.set(world, created)
  return created
}

function cloneFor(world: World, files?: Readonly<Record<string, string>>): Sandbox {
  const found = cloneOf(world)
  if (found !== undefined) {
    if (cleanupOf(world).worktree === undefined) useBuiltServer(world)
    return found
  }
  const sandbox = createClone(world, files)
  if (!hasDoubles(world)) connectRemote(world, sandbox)
  useBuiltServer(world)
  return sandbox
}

// メインの worktree で git を実行する
function run(world: World, ...arguments_: readonly string[]): string {
  cloneFor(world)
  return runInClone(world, ...arguments_)
}

// 片付けを実行する worktree で git を実行する
function runHere(world: World, ...arguments_: readonly string[]): string {
  const sandbox = cloneFor(world)
  return git(cleanupOf(world).worktree ?? sandbox.repositoryDirectory, arguments_, baseEnvironment(sandbox)).trim()
}

function bareOf(world: World): string {
  return path.join(cloneFor(world).root, 'remotes', 'acme', 'demo.git')
}

// GitHub とほかの環境での操作。手元の clone は変更しない
function runInOther(world: World, ...arguments_: readonly string[]): string {
  const sandbox = cloneFor(world)
  const directory = path.join(sandbox.root, 'other')
  if (!existsSync(directory)) git(sandbox.root, ['clone', '-q', bareOf(world), directory], baseEnvironment(sandbox))
  return git(directory, arguments_, baseEnvironment(sandbox)).trim()
}

function setPullRequestHead(world: World, number: number, sha: string): void {
  git(bareOf(world), ['update-ref', `refs/pull/${String(number)}/head`, sha], baseEnvironment(cloneFor(world)))
}

function commitHere(world: World, file: string, message: string): void {
  writeTree(cleanupOf(world).worktree ?? cloneFor(world).repositoryDirectory, { [file]: `${message}\n` })
  runHere(world, 'add', '-f', file)
  runHere(world, 'commit', '-q', '-m', message)
}

// PR のブランチを作成して push する。チェックアウトしているブランチは変更しない
function pushHead(world: World, branch = BRANCH, from = 'origin/main'): void {
  const current = run(world, 'rev-parse', '--abbrev-ref', 'HEAD')
  const original = current === 'HEAD' ? run(world, 'rev-parse', 'HEAD') : current
  if (!hasBranch(world, branch)) run(world, 'branch', '--no-track', branch, from)
  run(world, 'checkout', '-q', branch)
  const file = `${branch.replaceAll('/', '-')}.txt`
  writeTree(cloneFor(world).repositoryDirectory, { [file]: `${branch}\n` })
  run(world, 'add', file)
  run(world, 'commit', '-q', '-m', `add ${file}`)
  run(world, 'push', '-q', 'origin', branch)
  run(world, 'checkout', '-q', original)
}

function isPushed(world: World, branch: string): boolean {
  return run(world, 'ls-remote', 'origin', `refs/heads/${branch}`) !== ''
}

// PR を GitHub でマージする。手元の clone は、マージの結果を取得しない
function mergePullRequest(world: World, method: 'merge' | 'squash' = 'squash'): void {
  const cleanup = cleanupOf(world)
  if (cleanup.state === 'merged') return
  if (!isPushed(world, cleanup.branch)) pushHead(world, cleanup.branch)
  const { branch, base } = cleanup
  runInOther(world, 'fetch', '-q', 'origin')
  cleanup.headSha = runInOther(world, 'rev-parse', `origin/${branch}`)
  setPullRequestHead(world, NUMBER, cleanup.headSha)
  runInOther(world, 'checkout', '-q', '-B', 'merging', `origin/${base}`)
  if (method === 'merge') runInOther(world, 'merge', '-q', '--no-ff', '-m', 'merge', `origin/${branch}`)
  else {
    runInOther(world, 'merge', '-q', '--squash', `origin/${branch}`)
    runInOther(world, 'commit', '-q', '-m', 'squash')
  }
  runInOther(world, 'push', '-q', 'origin', `HEAD:refs/heads/${base}`)
  cleanup.state = 'merged'
}

// GitHub のマージ先のブランチに、ほかの PR の変更を追加する
function addToRemote(world: World, file: string, content: string): void {
  const { base } = cleanupOf(world)
  runInOther(world, 'fetch', '-q', 'origin')
  runInOther(world, 'checkout', '-q', '-B', 'adding', `origin/${base}`)
  writeTree(path.join(cloneFor(world).root, 'other'), { [file]: content })
  runInOther(world, 'add', '-f', file)
  runInOther(world, 'commit', '-q', '-m', `add ${file}`)
  runInOther(world, 'push', '-q', 'origin', `HEAD:refs/heads/${base}`)
}

// git のテストダブル

function respondHere(world: World, responses: Parameters<ReturnType<typeof doublesOf>['git']['respond']>[1]): void {
  const directory = cleanupOf(world).worktree ?? cloneFor(world).repositoryDirectory
  doublesOf(world).git.respond(directory, Object.fromEntries(Object.entries(responses).map(([line, response]) => [line, { isOptional: true, ...response }])))
}

// マージ済みの PR のブランチがある clone で、片付けが読み取る状態
function respondToCleanup(world: World): void {
  const cleanup = cleanupOf(world)
  cleanup.state = 'merged'
  cleanup.headSha = RECORDED_SHA
  respondHere(world, {
    ...commitAt(RECORDED_SHA, RECORDED_SHA),
    ...commitAt(`refs/heads/${BRANCH}`, RECORDED_SHA),
    ...commitAt('FETCH_HEAD', MAIN_SHA),
    'fetch origin refs/heads/main': {},
    'status --porcelain -z --untracked-files=no --no-renames': {},
    [`rev-list refs/heads/${BRANCH} ^${RECORDED_SHA} ^${MAIN_SHA} --`]: {},
    [`rev-list refs/heads/${BRANCH} ^${RECORDED_SHA} --`]: {},
    'checkout --no-overwrite-ignore main': { stderr: 'Switched to branch \'main\'\n' },
    [`merge-base --is-ancestor ${MAIN_SHA} HEAD`]: { status: 1 },
    [`merge-base --is-ancestor HEAD ${MAIN_SHA}`]: {},
    [`merge --ff-only --no-overwrite-ignore ${MAIN_SHA}`]: { stdout: 'Fast-forward\n' },
    [DELETE_BRANCH]: { stdout: `Deleted branch ${BRANCH} (was 1111111).\n` },
  })
}

// worktree

function addWorktree(world: World, folder: string, branch: string): void {
  const sandbox = cloneFor(world)
  const directory = path.join(sandbox.repositoryDirectory, '.claude', 'worktrees', folder)
  if (hasDoubles(world)) {
    mkdirSync(directory, { recursive: true })
    const commonDirectory = path.join(sandbox.repositoryDirectory, '.git')
    doublesOf(world).git.respond(directory, {
      ...repositoryReads(directory, { branch, remotes: { origin: 'git@ghes.example.com:acme/demo.git' }, gitDirectory: path.join(commonDirectory, 'worktrees', folder), commonDirectory }),
      [`show-ref --verify --quiet refs/heads/worktree-${folder}`]: { isOptional: true },
    })
  }
  else {
    run(world, 'worktree', 'add', '-q', '-b', branch, directory, 'main')
  }
  useWorktree(world, directory)
}

function useWorktree(world: World, directory: string): void {
  cleanupOf(world).worktree = directory
  const state = stateOf(world)
  state.callDirectory = directory
  if (state.server !== undefined) state.server = { ...state.server, cwd: directory }
}

function checkOutElsewhere(world: World, branch: string): void {
  const directory = path.join(cloneFor(world).root, 'elsewhere')
  cleanupOf(world).elsewhere = directory
  if (hasDoubles(world)) return
  if (run(world, 'rev-parse', '--abbrev-ref', 'HEAD') === branch) run(world, 'checkout', '-q', '--detach')
  run(world, 'worktree', 'add', '-q', directory, branch)
}

Given(/^`\.claude\/worktrees\/([\w+-]+)` の worktree (?:が、ブランチ `([\w/-]+)` で作成|で、`([\w/-]+)` がチェックアウト)されている$/u, function (this: World, folder: string, created: string | null, checkedOut: string | null) {
  addWorktree(this, folder, created ?? checkedOut ?? '')
})

Given('開発ブランチの `main` が、別の worktree でチェックアウトされている', function (this: World) {
  checkOutElsewhere(this, 'main')
})

Given('マージ済みの PR のブランチ `feat\\/demo\\/12` が、別の worktree でチェックアウトされている', function (this: World) {
  if (!hasDoubles(this)) mergePullRequest(this)
  checkOutElsewhere(this, BRANCH)
  if (!hasDoubles(this)) return
  respondToCleanup(this)
  respondHere(this, { [DELETE_BRANCH]: { stderr: `error: cannot delete branch '${BRANCH}' used by worktree at '${String(cleanupOf(this).elsewhere)}'\n`, status: 1 } })
})

Given('`.claude\\/worktrees` の外の worktree で、マージ済みの PR のブランチ `feat\\/demo\\/12` がチェックアウトされている', function (this: World) {
  mergePullRequest(this)
  const directory = path.join(cloneFor(this).root, 'outside', 'demo')
  run(this, 'worktree', 'add', '-q', directory, BRANCH)
  useWorktree(this, directory)
})

Given('別の worktree が、`main` の使用を終了している', function (this: World) {
  run(this, 'worktree', 'remove', String(cleanupOf(this).elsewhere))
})

// 設定

Given('プロジェクトの設定の開発ブランチが、`main` になっている', function (this: World) {
  cloneFor(this)
})

Given('`acme\\/demo` が、開発ブランチが `main` の設定と、開発ブランチが `develop` の設定に登録されている', function (this: World) {
  const developConfig = configJson({ repositories: [{ owner: 'acme', name: 'demo', develop_branch: 'develop' }] })
  cloneFor(this, { ...configFiles(), [`${PROJECTS}/${DEVELOP_CONFIG}.json`]: developConfig })
  run(this, 'push', '-q', 'origin', 'main:refs/heads/develop')
})

Given('開発ブランチが `develop`、リリースブランチが `main` に設定されている', function (this: World) {
  cloneFor(this, configFiles(configJson({ repositories: [{ owner: 'acme', name: 'demo', develop_branch: 'develop', release_branch: 'main' }] })))
  run(this, 'branch', '--no-track', 'develop', 'main')
  run(this, 'push', '-q', 'origin', 'develop')
})

// PR

Given(/^`(main|develop)` から `(main|develop)` への PR がマージされている$/u, function (this: World, head: string, base: string) {
  Object.assign(cleanupOf(this), { branch: head, base })
  pushHead(this, head)
  mergePullRequest(this, 'merge')
})

Given(/^(?:ブランチ )?`feat\/demo\/12` の PR が(?:、squash で `main` に)?マージされている$/u, function (this: World) {
  mergePullRequest(this)
})

Given('`feat\\/demo\\/12` の PR がマージされ、remote の `feat\\/demo\\/12` が残っている', function (this: World) {
  mergePullRequest(this)
  assert.equal(isPushed(this, BRANCH), true)
})

Given('`feat\\/demo\\/12` の PR が squash でマージされ、remote の `feat\\/demo\\/12` が削除されている', function (this: World) {
  mergePullRequest(this)
  git(bareOf(this), ['update-ref', '-d', `refs/heads/${BRANCH}`], baseEnvironment(cloneFor(this)))
})

Given('`acme\\/other` の、同じ番号の Issue 12 の PR がマージされている', function (this: World) {
  Object.assign(cleanupOf(this), { repository: 'acme/other', state: 'merged', headSha: RECORDED_SHA })
})

Given(/^(メインの|その) ?worktree で、(マージ済みの|レビュー中の|マージせずに閉じた) ?PR のブランチ `feat\/demo\/12` がチェックアウトされている$/u, function (this: World, _place: string, kind: string) {
  const cleanup = cleanupOf(this)
  if (hasDoubles(this)) {
    cloneFor(this)
    respondToCleanup(this)
    respondHere(this, { 'rev-parse --abbrev-ref HEAD': { stdout: `${BRANCH}\n` } })
    const { elsewhere } = cleanup
    if (elsewhere !== undefined) respondHere(this, { 'checkout --no-overwrite-ignore main': { stderr: `fatal: 'main' is already used by worktree at '${elsewhere}'\n`, status: 128 } })
    return
  }
  if (kind === 'マージ済みの') mergePullRequest(this)
  else {
    pushHead(this)
    cleanup.headSha = run(this, 'rev-parse', BRANCH)
    cleanup.state = kind === 'レビュー中の' ? 'open' : 'closed'
  }
  runHere(this, 'checkout', '-q', BRANCH)
})

Given(/^メインの worktree で、(?:開発ブランチの )?`([\w/-]+)` がチェックアウトされている$/u, function (this: World, branch: string) {
  cloneFor(this)
  run(this, 'checkout', '-q', branch)
})

Given('手元の `main` に、PR の変更が含まれていない', function (this: World) {
  mergePullRequest(this)
  assert.notEqual(run(this, 'rev-parse', 'main'), runInOther(this, 'ls-remote', 'origin', 'refs/heads/main').split('\t', 1)[0])
})

Given('手元の `feat\\/demo\\/12` が、マージされた PR と同じ commit になっている', function (this: World) {
  assert.equal(run(this, 'rev-parse', BRANCH), cleanupOf(this).headSha)
})

Given('マージ済みの PR のブランチ `feat\\/demo\\/12` が、手元から削除されている', function (this: World) {
  mergePullRequest(this)
  run(this, 'branch', '-q', '-D', BRANCH)
})

Given('利用者が `main` をチェックアウトし、手元の `feat\\/demo\\/12` を削除した', function (this: World) {
  run(this, 'checkout', '-q', 'main')
  run(this, 'branch', '-q', '-D', BRANCH)
})

// ほかの環境

Given('手元の `feat\\/demo\\/12` を push した後に、別の環境から `feat\\/demo\\/12` に commit が追加されている', function (this: World) {
  pushHead(this)
  runInOther(this, 'fetch', '-q', 'origin')
  runInOther(this, 'checkout', '-q', '-B', BRANCH, `origin/${BRANCH}`)
  runInOther(this, 'commit', '-q', '--allow-empty', '-m', 'from another environment')
  runInOther(this, 'push', '-q', 'origin', BRANCH)
})

Given('追加された commit が、手元に取得されていない', function (this: World) {
  const sha = runInOther(this, 'rev-parse', BRANCH)
  assert.throws(() => run(this, 'cat-file', '-e', sha))
})

Given('remote に接続できない', function (this: World) {
  if (hasDoubles(this)) {
    respondHere(this, { 'fetch origin refs/heads/main': { stderr: 'fatal: \'acme/demo.git\' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.\n', status: 128 } })
    return
  }
  const bare = bareOf(this)
  renameSync(bare, `${bare}.moved`)
})

// 手元の変更

Given('マージの後に、手元の `feat\\/demo\\/12` に「誤字を修正する」が commit されている', function (this: World) {
  run(this, 'checkout', '-q', BRANCH)
  commitHere(this, 'typo.txt', '誤字を修正する')
})

Given('「誤字を修正する」が、remote に push されていない', function (this: World) {
  assert.notEqual(run(this, 'ls-remote', 'origin', `refs/heads/${BRANCH}`).split('\t', 1)[0], run(this, 'rev-parse', BRANCH))
})

Given(/^`README\.md` に、(?:Issue 30 の )?commit していない変更がある$/u, function (this: World) {
  writeTree(cloneFor(this).repositoryDirectory, { 'README.md': 'uncommitted\n' })
})

const LOCAL_ENV = 'SECRET=local\n'

Given('手元に、git が無視する `.env` がある', function (this: World) {
  writeTree(cloneFor(this).repositoryDirectory, { '.git/info/exclude': '.env\n', '.env': LOCAL_ENV })
  assert.equal(run(this, 'check-ignore', '.env'), '.env')
})

Given('手元の `main` に、`.env` が含まれていない', function (this: World) {
  assert.equal(run(this, 'ls-tree', '--name-only', 'main', '.env'), '')
})

Given('remote の `main` に、内容の異なる `.env` が追加されている', function (this: World) {
  addToRemote(this, '.env', 'SECRET=remote\n')
})

Given('手元の開発ブランチの `main` に、remote に無い commit がある', function (this: World) {
  cloneFor(this)
  commitHere(this, 'local.txt', 'local only')
})

// ほかの作業

function startIssue(world: World, branch: string): void {
  if (!hasBranch(world, branch)) run(world, 'branch', '--no-track', branch, 'origin/main')
  run(world, 'checkout', '-q', branch)
  recordStart(world, { base: 'main', branch }, run(world, 'rev-parse', 'origin/main'))
}

Given(/^(?:メインの|同じ) ?worktree で、Issue \d+ の作業が `([\w/-]+)` で開始されている$/u, function (this: World, branch: string) {
  cloneFor(this)
  startIssue(this, branch)
})

Given('`bold-oak` の worktree に、Issue 12 の作業の記録がある', function (this: World) {
  recordStart(this, { base: 'main' }, run(this, 'rev-parse', 'origin/main'))
})

Given('`acme\\/demo` の Issue 12 の作業が、`feat\\/demo\\/12` で開始されている', function (this: World) {
  const state = stateOf(this)
  writeTree(state.project, configFiles())
  recordStart(this, { base: 'main' }, RECORDED_SHA)
  // 同じプロセスのサーバは、cwd の git を読む
  state.fakeGits.at(-1)?.respond(process.cwd(), {
    'rev-parse --abbrev-ref HEAD': { stdout: `${BRANCH}\n`, isOptional: true },
    'ls-remote --exit-code origin refs/heads/main': { stdout: `${RECORDED_SHA}\trefs/heads/main\n`, isOptional: true },
    'rev-parse --verify origin/main': { stdout: `${RECORDED_SHA}\n`, isOptional: true },
    ...commitAt('origin/main', RECORDED_SHA),
  })
})

Given('メインの worktree で、どのブランチもチェックアウトせずに「試作を追加する」が commit されている', function (this: World) {
  run(this, 'checkout', '-q', '--detach', 'main')
  commitHere(this, 'prototype.txt', '試作を追加する')
})

Given('別の worktree が `main` を使用していたため、`feat\\/demo\\/12` の片付けが完了していない', async function (this: World) {
  cloneFor(this)
  checkOutElsewhere(this, 'main')
  startIssue(this, BRANCH)
  mergePullRequest(this)
  await cleanUp(this)
  assert.equal(hasBranch(this, BRANCH), true)
})

// レビュー中の PR

// inOther なら、ほかの環境でブランチを作成する
function openPullRequest(world: World, branch: string, from: string, base: string, isInOther = false): void {
  const number = Number(path.basename(branch)) + 10
  if (isInOther) {
    runInOther(world, 'fetch', '-q', 'origin')
    runInOther(world, 'checkout', '-q', '-b', branch, `origin/${from}`)
    writeTree(path.join(cloneFor(world).root, 'other'), { [`${path.basename(branch)}.txt`]: `${branch}\n` })
    runInOther(world, 'add', '-A')
    runInOther(world, 'commit', '-q', '-m', `add ${branch}`)
    runInOther(world, 'push', '-q', 'origin', branch)
  }
  else {
    pushHead(world, branch, `origin/${from}`)
  }
  const sha = isInOther ? runInOther(world, 'rev-parse', branch) : run(world, 'rev-parse', branch)
  setPullRequestHead(world, number, sha)
  cleanupOf(world).openPullRequests.push({ number, branch, sha, base })
}

Given('`feat\\/demo\\/12` の上にスタックした `feat\\/demo\\/13` の PR が、レビュー中になっている', function (this: World) {
  cloneFor(this)
  pushHead(this)
  openPullRequest(this, 'feat/demo/13', BRANCH, BRANCH, true)
})

Given('GitHub が、`feat\\/demo\\/13` の PR のマージ先を `main` に変更している', function (this: World) {
  for (const pullRequest of cleanupOf(this).openPullRequests) pullRequest.base = 'main'
})

Given('`feat\\/demo\\/12` をマージ先にした `feat\\/demo\\/14` の PR が、レビュー中になっている', function (this: World) {
  openPullRequest(this, 'feat/demo/14', BRANCH, BRANCH)
})

// session_finish は Issue の依存を読まないので、依存の読み取りの結果は渡さない
Given('Issue 13 が、Issue 12 の完了を待っている', function (this: World) {
  cloneFor(this)
})

Given('`main` から作成した `feat\\/demo\\/13` の PR が、レビュー中になっている', function (this: World) {
  openPullRequest(this, 'feat/demo/13', 'main', 'main')
})

Given('GitHub に、`feat\\/demo\\/13` から `main` へのレビュー中の PR がある', function (this: World) {
  openPullRequest(this, 'feat/demo/13', 'main', 'main', true)
})

Given('`feat\\/demo\\/13` の commit が、手元に取得されていない', function (this: World) {
  const sha = cleanupOf(this).openPullRequests.at(-1)?.sha ?? ''
  assert.throws(() => run(this, 'cat-file', '-e', sha))
})

// 呼び出し

// 公式の MCP の pull_request_read（get）と list_pull_requests の結果
function readsOf(world: World): Record<string, unknown> {
  const { repository, branch, base, state, headSha, openPullRequests } = cleanupOf(world)
  const end = (reference: string, sha?: string): Record<string, unknown> => ({ ref: reference, ...sha !== undefined && { sha }, repo: { full_name: repository } })
  const url = (number: number): string => `${HOST}/${repository}/pull/${String(number)}`
  const open = openPullRequests.map(pullRequest => ({
    number: pullRequest.number,
    state: 'open',
    draft: false,
    html_url: url(pullRequest.number),
    head: end(pullRequest.branch, pullRequest.sha),
    base: end(pullRequest.base),
  }))
  return {
    pull_request: { number: NUMBER, title: 'PR 21', body: branch === BRANCH ? 'Closes #12\n' : '', state: state === 'open' ? 'open' : 'closed', draft: false, merged: state === 'merged', html_url: url(NUMBER), head: end(branch, headSha), base: end(base) },
    open_pull_requests: [open],
  }
}

function snapshot(world: World): Cleanup['before'] {
  return cloneOf(world) === undefined || hasDoubles(world) ? undefined : { head: runHere(world, 'rev-parse', 'HEAD'), main: run(world, 'rev-parse', 'main') }
}

async function cleanUp(world: World, changes: Readonly<Record<string, unknown>> = {}): Promise<void> {
  const cleanup = cleanupOf(world)
  cleanup.before = snapshot(world)
  await callTools(world, [{ name: 'session_finish', arguments: { pr_ref: `${cleanup.repository}/${String(NUMBER)}`, reads: readsOf(world), ...changes } }])
  cleanup.result = stateOf(world).results.at(-1)
}

When(/^エージェントが、(?:`feat\/demo\/12` の PR の|`acme\/other` の PR の|`bold-oak` の worktree で、)?マージの後の片付けを実行する$/u, { timeout: 30_000 }, async function (this: World) {
  await cleanUp(this)
})

When('エージェントが、開発ブランチが `develop` の設定を指定して、マージの後の片付けを実行する', { timeout: 30_000 }, async function (this: World) {
  await cleanUp(this, { project: DEVELOP_CONFIG })
})

// 確認

const BRANCHES = z.array(z.looseObject({ branch: z.string() }))
const FINISHED = z.looseObject({
  currentBranch: z.string().optional(),
  deletedBranches: BRANCHES,
  restack: BRANCHES,
  warnings: z.array(z.string()).default([]),
})

function resultOf(world: World): Result {
  const { result } = cleanupOf(world)
  if (result === undefined) throw new Error('ツールの結果がありません')
  return result
}

function finishedOf(world: World): z.infer<typeof FINISHED> {
  const result = resultOf(world)
  assert.notEqual(result.isError, true, JSON.stringify(result))
  return FINISHED.parse(result.structuredContent)
}

function checkedOut(world: World): string {
  return runHere(world, 'rev-parse', '--abbrev-ref', 'HEAD')
}

function remoteMain(world: World): string | undefined {
  return run(world, 'ls-remote', 'origin', 'refs/heads/main').split('\t', 1)[0]
}

Then(/^`([\w/-]+)` がチェックアウトされる$/u, function (this: World, branch: string) {
  assert.deepEqual([finishedOf(this).currentBranch, hasDoubles(this) ? branch : checkedOut(this)], [branch, branch], JSON.stringify(resultOf(this)))
})

Then(/^チェックアウトしているブランチが、`([\w/-]+)` から変化しない$/u, function (this: World, branch: string) {
  assert.equal(checkedOut(this), branch)
})

Then('チェックアウトしている commit が、「試作を追加する」から変化しない', function (this: World) {
  assert.deepEqual([checkedOut(this), runHere(this, 'log', '-1', '--format=%s')], ['HEAD', '試作を追加する'])
})

Then(/^(?:手元の )?`([\w/-]+)` が、remote の `main` と同じ commit になる$/u, function (this: World, branch: string) {
  finishedOf(this)
  assert.equal(run(this, 'rev-parse', branch), remoteMain(this))
})

Then('手元の `main` の commit が変化しない', function (this: World) {
  assert.equal(run(this, 'rev-parse', 'main'), cleanupOf(this).before?.main)
})

// git のテストダブルでは、終了コード 0 で応答する branch -D の記録を、削除とみなす
function isDeleted(world: World, branch: string): boolean {
  return hasDoubles(world)
    ? doublesOf(world).git.calls().some(call => call.arguments.join(' ') === `branch -D ${branch}`) && finishedOf(world).deletedBranches.length > 0
    : !hasBranch(world, branch)
}

Then(/^手元のブランチ `([\w/-]+)` が削除される$/u, function (this: World, branch: string) {
  finishedOf(this)
  assert.equal(isDeleted(this, branch), true, JSON.stringify(resultOf(this)))
})

Then(/^手元のブランチ `([\w/-]+)` が削除されない$/u, function (this: World, branch: string) {
  assert.equal(isDeleted(this, branch), false)
})

Then(/^削除したブランチとして、`([\w/-]+)` が表示される$/u, function (this: World, branch: string) {
  assert.deepEqual(finishedOf(this).deletedBranches.map(deleted => deleted.branch), [branch])
})

Then('片付けが成功する', function (this: World) {
  finishedOf(this)
})

Then('PR がマージされていないことを理由に、失敗する', function (this: World) {
  const { isError, structuredContent } = resultOf(this)
  assert.deepEqual([isError, structuredContent['kind']], [true, 'pr-state'])
  assert.match(String(structuredContent['detail']), /^PR #21 is not merged/u)
})

Then('`acme\\/other` の clone を指定するように案内される', function (this: World) {
  const { isError, structuredContent } = resultOf(this)
  assert.equal(isError, true, JSON.stringify(structuredContent))
  assert.match(String(structuredContent['detail']), /call session_finish with directory: <path of a clone of acme\/other>$/u)
})

function readLocal(world: World, file: string): string {
  return readFileSync(path.join(cloneFor(world).repositoryDirectory, file), 'utf8')
}

Then('手元の `.env` の内容が変化しない', function (this: World) {
  assert.equal(readLocal(this, '.env'), LOCAL_ENV)
})

Then('`README.md` の変更が維持される', function (this: World) {
  assert.equal(readLocal(this, 'README.md'), 'uncommitted\n')
})

// 警告

Then('開発ブランチの最新の変更を取り込めなかったことが、警告として表示される', function (this: World) {
  assertWarning(this, 'main does not have the latest changes of origin/main: fetching main from origin failed: ')
})

Then('git が出力したエラーの「Could not read from remote repository」が、警告に表示される', function (this: World) {
  assertWarning(this, 'Could not read from remote repository')
})

Then('「誤字を修正する」が PR に含まれていないことが、警告として表示される', function (this: World) {
  assertWarning(this, `${BRANCH} is not deleted: it has commits that are not in PR #21`, '誤字を修正する')
})

Then('commit していない `README.md` の変更が、警告として表示される', function (this: World) {
  assertWarning(this, 'these files have uncommitted changes', '- README.md')
})

Then('`.env` が上書きされるため、`main` の最新の変更を取り込めないことが、警告として表示される', function (this: World) {
  assertWarning(this, 'main does not have the latest changes of origin/main: ', 'would be overwritten by merge', '.env')
})

Then(/^`([\w/-]+)` を使用している worktree の場所が、警告に表示される$/u, function (this: World, branch: string) {
  assertWarning(this, branch, String(cleanupOf(this).elsewhere))
})

Then('手元の `main` と remote の `main` が分岐していることが、警告に表示される', function (this: World) {
  assertWarning(this, 'main and origin/main have diverged')
})

Then('次の作業を開始するブランチを判定できないことが、警告として表示される', function (this: World) {
  assertWarning(this, 'cannot determine the branch to return to in this worktree')
})

Then('PR に含まれない変更の有無を確認できないことが、警告として表示される', function (this: World) {
  // main の最新の変更を取り込めないことも、同時に警告される
  const unconfirmed = finishedOf(this).warnings.filter(warning => warning.startsWith(`${BRANCH} is not deleted: cannot confirm whether it has commits that are not in PR #21`))
  assert.equal(unconfirmed.length, 1)
})

Then('`feat\\/demo\\/13` のスタックし直しが必要かを判定できないことが、警告として表示される', function (this: World) {
  const undecided = finishedOf(this).warnings.filter(warning => warning.startsWith('cannot judge whether to restack feat/demo/13: '))
  assert.equal(undecided.length, 1)
})

// 作業の状態

async function showStatus(world: World): Promise<void> {
  await callTools(world, [{ name: 'session_show', arguments: {} }])
}

Then(/^作業の状態に、作業中の Issue として、(?:`acme\/demo` の )?Issue (\d+) が表示される$/u, { timeout: 30_000 }, async function (this: World, number: string) {
  await showStatus(this)
  assert.equal(statusOf(this).activeIssue?.reference, `acme/demo/${number}`)
  // 作業の記録が残っていなければ、作業を開始したブランチを確認できないという警告になる
  assert.deepEqual(statusOf(this).warnings, [])
})

Then('作業の状態に、作業中の Issue は表示されない', { timeout: 30_000 }, async function (this: World) {
  await showStatus(this)
  assert.equal(statusOf(this).activeIssue, undefined)
})

// スタック

Then(/^`([\w/-]+)` をスタックし直すように案内される$/u, function (this: World, branch: string) {
  const { restack, warnings } = finishedOf(this)
  assert.deepEqual(restack.map(target => target.branch), [branch], JSON.stringify(finishedOf(this)))
  assert.deepEqual(warnings, [`${branch} is stacked on ${BRANCH}; call pr_restack in the working directory of ${branch}`])
})

Then('スタックし直しは案内されない', function (this: World) {
  assert.deepEqual([finishedOf(this).restack, finishedOf(this).warnings], [[], []])
})
