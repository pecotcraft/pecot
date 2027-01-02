// 作業のブランチと、親の PR の前提と、PR を作成する前の確認の呼び出し。ブランチは、origin につないだ一時の git リポに作成する
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時のリポだけ */
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When, type World } from '@cucumber/cucumber'

import { repositoryReads } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import type { GitResponse } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import { baseEnvironment } from '../../../cli/tests/parity/setup.js'
import type { Sandbox } from '../../../cli/tests/parity/setup.js'

import { assertProblems, problemsOf } from './check-problems.js'
import { callTools, configFiles, configJson, git, projectDirectory, sandboxOf, stateOf, useFakeGit, writeTree } from './common-tools-world.js'
import { doublesOf, hasDoubles, isComponentIntegration } from './doubles.js'

const RECORD = '.pecot/state/.pecot-base'
const SESSION_TITLE = '.pecot/state/.pecot-session-title'
const UPPER = 'feat/demo/12'
const SANDBOXES = new WeakMap<World, Sandbox>()

/**
Given が作成した `acme/demo` の clone
*/
export function cloneOf(world: World): Sandbox | undefined {
  return SANDBOXES.get(world)
}

/**
親の PR
*/
interface Parent {
  readonly number: number
  readonly branch: string
}

const PARENTS = new WeakMap<World, Parent>()

interface ListedPullRequest {
  readonly [key: string]: unknown
  readonly head: { readonly ref: string }
}

// list_pull_requests の結果。読み取っていなければ無い
const LISTED = new WeakMap<World, readonly ListedPullRequest[]>()

/**
作業の Issue `#12`。type が無ければ、Issue の無い作業
*/
interface WorkIssue {
  readonly type: string | undefined
  isRead: boolean
}

const WORK_ISSUES = new WeakMap<World, WorkIssue>()

// 開いている PR の、pull_request_read の結果
const PULL_REQUESTS = new WeakMap<World, Readonly<Record<string, unknown>>>()

export function setParent(world: World, number: number, branch: string): void {
  PARENTS.set(world, { number, branch })
  LISTED.delete(world)
}

/**
list_pull_requests の結果。読み取っていなければ undefined
*/
export function listedPullRequests(world: World): readonly ListedPullRequest[] | undefined {
  return LISTED.get(world)
}

/**
branch の PR を読み取っていないときの、list_pull_requests の結果
*/
export function listedWithout(world: World, branch: string): readonly ListedPullRequest[] | undefined {
  const others = LISTED.get(world)?.filter(pullRequest => pullRequest.head.ref !== branch) ?? []
  return others.length === 0 ? undefined : others
}

function closedAt(time: string, status: 'closed' | 'merged'): Record<string, unknown> {
  return { state: 'closed', closed_at: time, ...status === 'merged' && { merged_at: time } }
}

/**
親の PR の状態を、list_pull_requests の結果にする
*/
export function setParentPullRequest(world: World, status: 'closed' | 'merged' | 'open', base = 'main', headSha?: string): void {
  const parent = PARENTS.get(world)
  if (parent === undefined) throw new Error('親のブランチがありません')
  const state = status === 'open' ? { state: 'open' } : closedAt('2026-11-01T00:00:00Z', status)
  LISTED.set(world, [{ number: parent.number, ...state, html_url: `https://ghes.example.com/acme/demo/pull/${String(parent.number)}`, head: branchEnd(parent.branch, headSha), base: branchEnd(base) }])
}

// ブランチの最新の PR の番号
const PULL_REQUEST_NUMBERS: ReadonlyMap<string, number> = new Map([['feat/demo/9', 8], ['feat/demo/10', 11], ['feat/demo/11', 21], ['integration/demo', 11]])

const LATEST = '2026-11-02T00:00:00Z'
const PAST = { number: 5, time: '2026-10-01T00:00:00Z' }

export interface PullRequestDetails {
  readonly number?: number
  /**
  閉じた日時。省略すると、最新の PR の日時にする
  */
  readonly time?: string
  readonly headSha?: string | undefined
}

/**
base のブランチの PR を、list_pull_requests の結果に追加する。同じ番号の PR があれば置き換える
*/
export function addPullRequest(world: World, branch: string, status: 'closed' | 'merged', base = 'main', details: PullRequestDetails = {}): void {
  const { number = PULL_REQUEST_NUMBERS.get(branch) ?? 0, time = LATEST, headSha } = details
  const others = LISTED.get(world)?.filter(pullRequest => pullRequest['number'] !== number) ?? []
  LISTED.set(world, [...others, { number, ...closedAt(time, status), html_url: `https://ghes.example.com/acme/demo/pull/${String(number)}`, head: branchEnd(branch, headSha), base: branchEnd(base) }])
}

/**
Given が作成した clone で git を実行し、標準出力を返す
*/
export function run(world: World, ...arguments_: readonly string[]): string {
  const sandbox = SANDBOXES.get(world)
  if (sandbox === undefined) throw new Error('作業リポジトリがありません')
  return git(sandbox.repositoryDirectory, arguments_, baseEnvironment(sandbox)).trim()
}

// システム統合テストは 4 本まで同時に実行し、その worker は process.chdir() を使えないので、build したサーバを子プロセスで起動する
export function useBuiltServer(world: World): void {
  const sandbox = SANDBOXES.get(world)
  if (sandbox !== undefined && !isComponentIntegration(world)) stateOf(world).server = { cwd: sandbox.repositoryDirectory, environment: baseEnvironment(sandbox) }
}

function write(world: World, file: string, content: string): void {
  writeTree(stateOf(world).project, { [file]: content })
}

export function commitFile(world: World, file: string): void {
  write(world, file, `${file}\n`)
  run(world, 'add', file)
  run(world, 'commit', '-q', '-m', `change ${file}`)
}

const ORIGIN = 'git@ghes.example.com:acme/demo.git'
const HEAD_SHA = '3'.repeat(40)
const PUSHED_SHA = '2'.repeat(40)

/**
git のテストダブルで、base の記録に書く commit
*/
export const RECORDED_SHA = '1'.repeat(40)

const PEEL_TO_COMMIT = '^{commit}'

export function commitAt(reference: string, sha: string): Record<string, GitResponse> {
  return { [`rev-parse --verify --quiet ${reference}${PEEL_TO_COMMIT}`]: { stdout: `${sha}\n`, isOptional: true } }
}

// git status の先頭。upstream があるのは、origin に push 済みのブランチだけにする
function statusHead(branch: string, pushed: string, unpushedCount: number): string {
  const ahead = pushed === 'origin' ? `Your branch is ahead of 'origin/${branch}' by ${String(unpushedCount)} commit.\n  (use "git push" to publish your local commits)\n\n` : ''
  return `On branch ${branch}\n${ahead}`
}

// pr_check が読む、ブランチの先頭と、remote のブランチとの差と、作業ツリーの状態。pushed は、push 済みの remote の名前
function pushedResponses(repository: string, branch: string, remotes: Readonly<Record<string, string>>, pushed: string, unpushedCount: number): Record<string, GitResponse> {
  const isOptional = true
  const missing = Object.keys(remotes).map((name): [string, GitResponse] => [`rev-parse --verify ${name}/${branch}`, { stderr: 'fatal: Needed a single revision\n', status: 128, isOptional }])
  return {
    ...repositoryReads(repository, { branch, remotes }),
    ...Object.fromEntries(missing),
    [`rev-parse --verify ${pushed}/${branch}`]: { stdout: `${PUSHED_SHA}\n`, isOptional },
    [`rev-parse --verify --quiet refs/heads/${branch}`]: { stdout: `${HEAD_SHA}\n`, isOptional },
    [`rev-list --count ${pushed}/${branch}..${branch}`]: { stdout: `${String(unpushedCount)}\n` },
    [`rev-list --count ${branch}..${pushed}/${branch}`]: { stdout: '0\n' },
    status: { stdout: `${statusHead(branch, pushed, unpushedCount)}nothing to commit, working tree clean\n` },
  }
}

function respondToCheck(world: World, branch: string, remotes: Readonly<Record<string, string>>, pushed: string, unpushedCount: number): void {
  const repository = stateOf(world).project
  doublesOf(world).git.respond(repository, pushedResponses(repository, branch, remotes, pushed, unpushedCount))
  useBuiltServer(world)
}

/**
remote のブランチの先頭を問い合わせたときの、git のテストダブルの応答。sha が無ければ、ブランチは remote に無い
*/
export function remoteHeadResponse(branch: string, sha?: string): Record<string, GitResponse> {
  return { [`ls-remote --exit-code origin refs/heads/${branch}`]: { ...sha === undefined ? { status: 2 } : { stdout: `${sha}\trefs/heads/${branch}\n` }, isOptional: true } }
}

// 同じプロセスのサーバには GIT_SSH が無いので、remote の代わりの ssh を clone の設定に登録する
export function connectRemote(world: World, sandbox: Readonly<Sandbox>): void {
  run(world, 'config', 'core.sshCommand', path.join(sandbox.stubDir, 'fake-ssh'))
  run(world, 'config', 'ssh.variant', 'simple')
}

// remote のブランチだけを削除する。手元の追跡参照は残る
export function deleteRemoteBranch(world: World, branch: string): void {
  const sandbox = SANDBOXES.get(world)
  if (sandbox === undefined) throw new Error('作業リポジトリがありません')
  if (hasDoubles(world)) {
    doublesOf(world).git.respond(sandbox.repositoryDirectory, remoteHeadResponse(branch))
    return
  }
  connectRemote(world, sandbox)
  git(path.join(sandbox.root, 'remotes', 'acme', 'demo.git'), ['update-ref', '-d', `refs/heads/${branch}`], baseEnvironment(sandbox))
}

function pushNewBranch(world: World, branch: string): void {
  // 作業の開始の Given が、同じ名前のブランチを作成していることがある
  run(world, 'checkout', '-q', '-B', branch)
  commitFile(world, 'feature.txt')
  run(world, 'push', '-q', '-u', 'origin', branch)
}

// list_pull_requests の結果の head と base
function branchEnd(reference: string, sha?: string): { readonly ref: string, readonly sha?: string, readonly repo: Record<string, unknown> } {
  return { ref: reference, ...sha !== undefined && { sha }, repo: { full_name: 'acme/demo' } }
}

export function hasBranch(world: World, branch: string): boolean {
  return run(world, 'branch', '--list', branch) !== ''
}

// from から branch を作成し、commit を 1 件追加して push する。from が無ければ、main から作成する
export function createPushedBranch(world: World, branch: string, from: string): void {
  if (!hasBranch(world, from)) createPushedBranch(world, from, 'main')
  run(world, 'checkout', '-q', '-b', branch, from)
  commitFile(world, `${path.basename(branch)}.txt`)
  run(world, 'push', '-q', '-u', 'origin', branch)
}

/**
`acme/demo` の clone を作成し、プロジェクトの設定のファイルを書き込む
*/
export function createClone(world: World, files: Readonly<Record<string, string>> = configFiles()): Sandbox {
  const sandbox = sandboxOf(world, 'ghes.example.com')
  SANDBOXES.set(world, sandbox)
  const state = stateOf(world)
  // 既定では、同じプロセスのサーバにつなぐ
  state.server = undefined
  state.project = sandbox.repositoryDirectory
  state.callDirectory = sandbox.repositoryDirectory
  writeTree(state.project, files)
  return sandbox
}

Given('`acme\\/demo` の clone で、開発ブランチが `main` に設定されている', function (this: World) {
  createClone(this)
})

Given('`acme\\/demo` の clone で、開発ブランチが `develop` に、リリースのブランチが `main` に設定されている', function (this: World) {
  createClone(this, configFiles(configJson({ repositories: [{ owner: 'acme', name: 'demo', develop_branch: 'develop', release_branch: 'main' }] })))
})

Given(/^(Task|Epic) の Issue `#12` のブランチ `([\w/-]+)` が、remote に push されている$/u, function (this: World, type: string, branch: string) {
  WORK_ISSUES.set(this, { type, isRead: true })
  pushNewBranch(this, branch)
})

Given(/^Issue の無い作業のブランチ `([\w/-]+)` が、remote に push されている$/u, function (this: World, branch: string) {
  WORK_ISSUES.set(this, { type: undefined, isRead: false })
  pushNewBranch(this, branch)
})

Given('エージェントが、`#12` を読み取っていない', function (this: World) {
  const issue = WORK_ISSUES.get(this)
  if (issue === undefined) throw new Error('作業の Issue がありません')
  issue.isRead = false
})

Given('エージェントが、親の PR を読み取っていない', function (this: World) {
  assert.equal(listedPullRequests(this), undefined)
})

Given('ブランチ `feat\\/demo\\/12` の PR が開いている', function (this: World) {
  pushNewBranch(this, UPPER)
  PULL_REQUESTS.set(this, { number: 21, state: 'open', draft: false, merged: false, html_url: 'https://ghes.example.com/acme/demo/pull/21', head: branchEnd(UPPER), base: branchEnd('main') })
})

Given(/^作業ディレクトリで、`([\w/-]+)` がチェックアウトされている$/u, function (this: World, branch: string) {
  run(this, 'checkout', '-q', branch)
})

Given(/^ブランチ `([\w/-]+)` が、`([\w/-]+)` から作成され、remote に push されている$/u, function (this: World, branch: string, from: string) {
  createPushedBranch(this, branch, from)
})

Given(/^作業ディレクトリが、(?:fork の )?`([\w/-]+)` の clone になっている$/u, function (this: World, slug: string) {
  if (stateOf(this).project === '') projectDirectory(this)
  useFakeGit(this, slug)
})

Given(/^ブランチ `([\w/-]+)` が、`([\w/-]+)` の remote に push されている$/u, function (this: World, branch: string, slug: string) {
  const state = stateOf(this)
  const double = state.fakeGits.at(-1)
  if (double === undefined) throw new Error('git のテストダブルがありません')
  // 同じプロセスのサーバは、cwd の git を読む
  const directory = process.cwd()
  const responses = pushedResponses(directory, branch, { origin: `git@ghes.example.com:${slug}.git` }, 'origin', 0)
  for (const [line, response] of Object.entries(responses)) double.respond(directory, { [line]: { ...response, isOptional: true } })
})

Given(/^ブランチ `([\w/-]+)` に、push していない commit がある$/u, function (this: World, branch: string) {
  if (hasDoubles(this)) {
    respondToCheck(this, branch, { origin: ORIGIN }, 'origin', 1)
    return
  }
  pushNewBranch(this, branch)
  commitFile(this, 'unpushed.txt')
  useBuiltServer(this)
})

Given('作業ツリーに、commit していないファイルがある', function (this: World) {
  if (!hasDoubles(this)) {
    write(this, 'uncommitted.txt', 'x\n')
    useBuiltServer(this)
    return
  }
  const status = `${statusHead(UPPER, 'origin', 1)}Untracked files:\n  (use "git add <file>..." to include in what will be committed)\n\tuncommitted.txt\n\nnothing added to commit but untracked files present (use "git add" to track)\n`
  doublesOf(this).git.respond(stateOf(this).project, { status: { stdout: status } })
})

const REMOTES = new WeakMap<World, Readonly<Record<string, string>>>()

Given('clone に、`octocat\\/demo` を指す remote `fork` がある', function (this: World) {
  REMOTES.set(this, { fork: 'git@ghes.example.com:octocat/demo.git', origin: ORIGIN })
})

Given(/^ブランチ `([\w/-]+)` が、`(\w+)` だけに push されている$/u, function (this: World, branch: string, pushed: string) {
  respondToCheck(this, branch, REMOTES.get(this) ?? {}, pushed, 0)
})

Given('作業の開始の前の変更が、stash に残っている', function (this: World) {
  writeFileSync(path.join(stateOf(this).project, 'README.md'), 'before\n')
  run(this, 'stash', 'push', '-q')
  useBuiltServer(this)
})

Given(/^ブランチ `([\w/-]+)` が、remote に push されている$/u, function (this: World, branch: string) {
  if (!hasDoubles(this)) {
    pushNewBranch(this, branch)
    return
  }
  doublesOf(this).git.respond(stateOf(this).project, {
    'rev-parse --abbrev-ref HEAD': { stdout: `${branch}\n`, isOptional: true },
    ...commitAt('HEAD', HEAD_SHA),
    ...commitAt(`origin/${branch}`, HEAD_SHA),
  })
})

Given(/^ブランチ `[\w/-]+` の作業が、`([\w/-]+)` の上にスタックして開始されている$/u, function (this: World, lower: string) {
  run(this, 'checkout', '-q', '-b', lower)
  commitFile(this, 'lower.txt')
  run(this, 'push', '-q', '-u', 'origin', lower)
  write(this, RECORD, `${lower} ${run(this, 'rev-parse', `origin/${lower}`)} acme/demo#10\n`)
  setParent(this, PULL_REQUEST_NUMBERS.get(lower) ?? 0, lower)
})

Given('親の PR が開いている', function (this: World) {
  setParentPullRequest(this, 'open')
})

Given(/^親の PR が、`([\w/-]+)` にマージされている$/u, function (this: World, base: string) {
  setParentPullRequest(this, 'merged', base)
})

Given(/^`([\w/-]+)` の PR が、`([\w/-]+)` にマージされている$/u, function (this: World, branch: string, base: string) {
  addPullRequest(this, branch, 'merged', base)
})

Given(/^`([\w/-]+)` の(?:最新の)? PR が、マージされずに閉じている$/u, function (this: World, branch: string) {
  addPullRequest(this, branch, 'closed')
})

Given(/^`([\w/-]+)` の過去の PR が、`([\w/-]+)` にマージされている$/u, function (this: World, branch: string, base: string) {
  addPullRequest(this, branch, 'merged', base, PAST)
})

Given(/^`([\w/-]+)` の PR が、1 件も無い$/u, function (this: World, branch: string) {
  LISTED.set(this, listedWithout(this, branch) ?? [])
})

Given(/^ブランチ `([\w/-]+)` が、remote にある$/u, function (this: World, branch: string) {
  const sandbox = SANDBOXES.get(this)
  if (sandbox !== undefined) connectRemote(this, sandbox)
  run(this, 'push', '-q', 'origin', `main:refs/heads/${branch}`)
})

Given(/^ブランチ `([\w/-]+)` が、remote から削除されている$/u, function (this: World, branch: string) {
  deleteRemoteBranch(this, branch)
})

Given('親の PR が、マージされずに閉じている', function (this: World) {
  setParentPullRequest(this, 'closed')
})

Given('親のブランチの PR が、1 件も無い', function (this: World) {
  LISTED.set(this, [])
})

export interface WorkStart {
  /**
  作業を開始したブランチ
  */
  readonly base: string
  /**
  前提の Issue の番号。前提の Issue のブランチから開始していなければ省略する
  */
  readonly stackedOn?: number
  /**
  作業のブランチ。省略すると `feat/demo/12`
  */
  readonly branch?: string
}

/**
作業の記録を、session_start と同じ形で書き込む
*/
export function recordStart(world: World, { base, stackedOn, branch = UPPER }: WorkStart, sha: string): void {
  write(world, RECORD, `${base} ${sha}${stackedOn === undefined ? '' : ` acme/demo#${String(stackedOn)}`}\n`)
  write(world, SESSION_TITLE, `#${path.basename(branch)}`)
}

/**
base から作業のブランチを作成してチェックアウトし、作業の開始を記録する
*/
export function startWork(world: World, start: WorkStart): void {
  const { base, branch = UPPER } = start
  const sandbox = SANDBOXES.get(world) ?? createClone(world)
  if (hasDoubles(world)) {
    doublesOf(world).git.respond(sandbox.repositoryDirectory, {
      'rev-parse --abbrev-ref HEAD': { stdout: `${branch}\n`, isOptional: true },
      ...remoteHeadResponse(base, RECORDED_SHA),
      ...commitAt(`origin/${base}`, RECORDED_SHA),
      [`rev-parse --verify origin/${base}`]: { stdout: `${RECORDED_SHA}\n`, isOptional: true },
    })
    recordStart(world, start, RECORDED_SHA)
    return
  }
  connectRemote(world, sandbox)
  if (hasBranch(world, base)) run(world, 'checkout', '-q', base)
  else {
    run(world, 'checkout', '-q', '-b', base, 'main')
    commitFile(world, 'base.txt')
    run(world, 'push', '-q', '-u', 'origin', base)
  }
  recordStart(world, start, run(world, 'rev-parse', `origin/${base}`))
  run(world, 'checkout', '-q', '-b', branch)
}

// スタック先の Issue の無い記録。開発ブランチ以外からの着手と、番号の無いブランチへのスタックし直しが、同じ形で保存する
Given(/^ブランチ `[\w/-]+` (?:の作業が、`([\w/-]+)` から開始|が、親の PR のマージ先の `([\w/-]+)` へスタックし直)されている$/u, function (this: World, started: string | null, restacked: string | null) {
  startWork(this, { base: started ?? restacked ?? 'main' })
})

// 呼び出し

const BODY = '見本の変更です。\n'

// 作業の Issue と親の PR の、公式の MCP の読み取りの結果
function readsOf(world: World): Record<string, unknown> {
  const pullRequests = listedPullRequests(world)
  const issue = WORK_ISSUES.get(world)
  return {
    ...pullRequests !== undefined && { pull_requests: pullRequests },
    ...issue?.isRead === true && { issue: { issue: { number: 12, html_url: 'https://ghes.example.com/acme/demo/issues/12', issue_type: issue.type } } },
  }
}

async function checkPullRequest(world: World, changes: Readonly<Record<string, unknown>> = {}): Promise<void> {
  const pullRequest = { method: 'create', owner: 'acme', repo: 'demo', title: 'feat(demo): #12 見本の変更', head: UPPER, base: 'main', body: `${BODY}\nCloses #12\n`, reads: readsOf(world) }
  await callTools(world, [{ name: 'pr_check', arguments: { ...pullRequest, ...changes } }])
}

When(/^エージェントが、(?:`acme\/demo` の )?PR を作成する前に、内容の誤りを確認する$/u, async function (this: World) {
  await checkPullRequest(this)
})

When('エージェントが、本文に `Closes` の無い PR を作成する前に、内容の誤りを確認する', async function (this: World) {
  await checkPullRequest(this, { body: BODY })
})

When(/^エージェントが、本文に `(Closes:? #\d+(?:です)?)` だけを記載した PR を作成する前に、内容の誤りを確認する$/u, async function (this: World, line: string) {
  await checkPullRequest(this, { body: `${BODY}\n${line}\n` })
})

When('エージェントが、本文の無い PR を作成する前に、内容の誤りを確認する', async function (this: World) {
  await checkPullRequest(this, { body: undefined })
})

When(/^エージェントが、本文に `Closes` の無い、`([\w/-]+)` から `([\w/-]+)` への PR を作成する前に、内容の誤りを確認する$/u, async function (this: World, head: string, base: string) {
  await checkPullRequest(this, { head, base, body: BODY })
})

When(/^エージェントが、`([\w/-]+)` から base が `([\w/-]+)` の PR を作成する前に、内容の誤りを確認する$/u, async function (this: World, head: string, base: string) {
  await checkPullRequest(this, { head, base, body: `${BODY}\nCloses #${/\/(\d+)$/u.exec(head)?.[1] ?? '12'}\n` })
})

When(/^エージェントが、本文に `(Closes #\d+)` を記載して PR を更新する前に、内容の誤りを確認する$/u, async function (this: World, line: string) {
  const changes = { method: 'update', owner: 'acme', repo: 'demo', pullNumber: 21, body: `${BODY}\n${line}\n`, reads: { pull_request: PULL_REQUESTS.get(this) } }
  await callTools(this, [{ name: 'pr_check', arguments: changes }])
})

When(/^エージェントが、`octocat` の fork のブランチから (?:`acme\/demo` への )?PR を作成する前に、内容の誤りを確認する$/u, async function (this: World) {
  await checkPullRequest(this, { head: `octocat:${UPPER}` })
})

When(/^エージェントが、base が `([\w/-]+)` の PR を作成する前に、内容の誤りを確認する$/u, async function (this: World, base: string) {
  await checkPullRequest(this, { base })
})

When(/^エージェントが、`([\w/-]+)` の PR を読み取らずに、PR を作成する前に、内容の誤りを確認する$/u, async function (this: World, branch: string) {
  await checkPullRequest(this, { reads: { ...readsOf(this), pull_requests: listedWithout(this, branch) } })
})

When(/^エージェントが、`([\w/-]+)` から PR を作成する前に、内容の誤りを確認する$/u, async function (this: World, head: string) {
  const isIssueWork = WORK_ISSUES.get(this)?.type !== undefined || !WORK_ISSUES.has(this)
  await checkPullRequest(this, { head, ...!isIssueWork && { title: 'docs: 誤字を修正する', body: BODY } })
})

// 確認

Then(/^本文に `(Closes #\d+)` を追加するように案内される$/u, function (this: World, line: string) {
  assertProblems(this, [{ code: 'missing-closes', candidates: [line] }])
})

Then('commit を push するように案内される', function (this: World) {
  assertProblems(this, [{ code: 'unpushed-commits' }])
})

Then('変更を commit するように案内される', function (this: World) {
  assertProblems(this, [{ code: 'uncommitted-changes' }])
})

Then('push していない commit と、commit していない変更の 2 件が案内される', function (this: World) {
  assertProblems(this, [{ code: 'unpushed-commits' }, { code: 'uncommitted-changes' }])
})

Then(/^`git push (\w+) ([\w/-]+)` で push するように案内される$/u, function (this: World, remote: string, branch: string) {
  assertProblems(this, [{ field: 'head', code: 'unpushed-commits', message: `Push Status: ${remote}/${branch} does not exist (not pushed) (fix: git push ${remote} ${branch})` }])
})

Then(/^`(git remote add [^`]+)` で remote を追加するように案内される$/u, function (this: World, command: string) {
  assertProblems(this, [{ field: 'head', code: 'unpushed-commits', message: `Push Status: no git remote points to a repository of octocat on github.com (fix: ${command})` }])
})

Then(/^base を `([\w/-]+)` に変更するように案内される$/u, function (this: World, base: string) {
  assertProblems(this, [{ code: 'base-mismatch', candidates: [base] }])
})

// 作業を開始したブランチの記録の案内。pr_check は誤りの文、pr_restack は失敗の理由の文で返す
function startGuidance(world: World): string {
  const result = stateOf(world).results.at(-1)
  return result?.isError === true ? String(result.structuredContent['detail']) : problemsOf(world).map(problem => problem.message).join('\n')
}

function assertStartGuidance(world: World, branch: string, issue: string): void {
  const guidance = startGuidance(world)
  assert.ok(guidance.includes(`cannot confirm the branch that the work on ${branch} started from`), guidance)
  assert.ok(guidance.includes(`call session_start with issue_ref: ${issue}, base: <BRANCH>, sha: <COMMIT>`), guidance)
}

Then(/^`([\w/-]+)` の作業を開始したブランチを記録するように案内される$/u, function (this: World, branch: string) {
  assertStartGuidance(this, branch, `"acme/demo/${path.basename(branch)}"`)
})

Then('作業を開始したブランチを記録するように案内される', function (this: World) {
  assertStartGuidance(this, 'topic', '<ISSUE>')
})

Then('base の変更が案内されない', function (this: World) {
  assert.deepEqual(problemsOf(this).filter(problem => problem.code === 'base-mismatch'), [])
})

Then('Issue に紐づくブランチから PR を作成するように案内される', function (this: World) {
  assertProblems(this, [{ code: 'head-issue' }])
})

Then(/^`([\w/-]+)` の PR をもう一度開くか、新しく作成するように案内される$/u, function (this: World, branch: string) {
  assertProblems(this, [{ code: 'base-mismatch', message: `base branch ${branch} has no open PR\nreopen the PR of ${branch}, or create a new one, then call pr_check again` }])
})

Then('remote の commit を `git pull --rebase` で取り込むように案内される', function (this: World) {
  const messages = problemsOf(this).filter(problem => problem.code === 'unpushed-commits').map(problem => problem.message)
  assert.equal(messages.length, 1, JSON.stringify(messages))
  assert.match(messages[0] ?? '', /\(fix: git pull --rebase, or git push --force-with-lease if you rewrote pushed commits\)$/u)
})

Then('`acme\\/demo` の clone を指定するように案内される', function (this: World) {
  const result = stateOf(this).results.at(-1)
  const guidance = result?.isError === true ? String(result.structuredContent['detail']) : problemsOf(this).map(problem => problem.message).join('\n')
  if (result?.isError !== true) assertProblems(this, [{ field: 'repo', code: 'repository-mismatch' }])
  assert.match(guidance, /call (?:pr_check|session_start) with directory: <path of a clone of acme\/demo>$/u)
})

Then(/^`([\w/-]+)` の PR を読み取るように案内される$/u, function (this: World, branch: string) {
  assertProblems(this, [{ field: 'reads.pull_requests', code: 'read-required' }])
  const message = problemsOf(this)[0]?.message ?? ''
  assert.ok(message.includes('list_pull_requests') && message.includes(`head acme:${branch}, state all`), message)
})

Then('Issue `#12` を読み取るように案内される', function (this: World) {
  assertProblems(this, [{ field: 'reads.issue', code: 'read-required' }])
  assert.match(problemsOf(this)[0]?.message ?? '', /read acme\/demo#12 with issue_read \(method get\)/u)
})

Then(/^`([\w/-]+)` をチェックアウトした作業ディレクトリで確認するように案内される$/u, function (this: World, branch: string) {
  assertProblems(this, [{ field: 'head', code: 'head-not-checked-out' }])
  const message = problemsOf(this)[0]?.message ?? ''
  assert.ok(message.includes(branch) && message.includes('directory: '), message)
})

Then(/^比較するブランチとして、remote の `([\w/-]+)` が表示される$/u, function (this: World, branch: string) {
  const result = stateOf(this).results.at(-1)
  assert.equal(result?.structuredContent['baseBranch'], `origin/${branch}`)
})
