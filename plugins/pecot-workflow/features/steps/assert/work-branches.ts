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

import { assertProblems } from './check-problems.js'
import { callTools, configFiles, git, sandboxOf, stateOf, writeTree } from './common-tools-world.js'
import { doublesOf, hasDoubles } from './doubles.js'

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
親の PR。reads は、親のブランチの list_pull_requests の結果
*/
interface Parent {
  readonly number: number
  readonly branch: string
  reads: readonly unknown[] | undefined
}

const PARENTS = new WeakMap<World, Parent>()

export function setParent(world: World, number: number, branch: string): void {
  PARENTS.set(world, { number, branch, reads: undefined })
}

export function parentReads(world: World): readonly unknown[] | undefined {
  return PARENTS.get(world)?.reads
}

function setParentReads(world: World, reads: readonly unknown[]): void {
  const parent = PARENTS.get(world)
  if (parent === undefined) throw new Error('親のブランチがありません')
  parent.reads = reads
}

/**
親の PR の状態を、list_pull_requests の結果にする
*/
export function setParentPullRequest(world: World, status: 'closed' | 'merged' | 'open', base = 'main'): void {
  const parent = PARENTS.get(world)
  if (parent === undefined) throw new Error('親のブランチがありません')
  const state = status === 'open' ? { state: 'open' } : { state: 'closed', ...status === 'merged' && { merged_at: '2026-11-01T00:00:00Z' } }
  setParentReads(world, [{ number: parent.number, ...state, html_url: `https://ghes.example.com/acme/demo/pull/${String(parent.number)}`, head: branchEnd(parent.branch), base: branchEnd(base) }])
}

// `feat/demo/<番号>` の PR の番号
const PULL_REQUEST_NUMBERS: ReadonlyMap<string, number> = new Map([['feat/demo/9', 8], ['feat/demo/10', 11], ['feat/demo/11', 21]])

/**
親のブランチより下のブランチの PR を、親の PR の list_pull_requests の結果に追加する
*/
export function addPullRequest(world: World, branch: string, status: 'closed' | 'merged', base = 'main'): void {
  const number = PULL_REQUEST_NUMBERS.get(branch) ?? 0
  setParentReads(world, [...parentReads(world) ?? [], { number, state: 'closed', ...status === 'merged' && { merged_at: '2026-11-02T00:00:00Z' }, html_url: `https://ghes.example.com/acme/demo/pull/${String(number)}`, head: branchEnd(branch), base: branchEnd(base) }])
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
  if (sandbox !== undefined) stateOf(world).server = { cwd: sandbox.repositoryDirectory, environment: baseEnvironment(sandbox) }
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
function respondToCheck(world: World, branch: string, remotes: Readonly<Record<string, string>>, pushed: string, unpushedCount: number): void {
  const { git: double } = doublesOf(world)
  const repository = stateOf(world).project
  const isOptional = true
  const missing = Object.keys(remotes).map((name): [string, GitResponse] => [`rev-parse --verify ${name}/${branch}`, { stderr: 'fatal: Needed a single revision\n', status: 128, isOptional }])
  double.respond(repository, {
    ...repositoryReads(repository, { branch, remotes }),
    ...Object.fromEntries(missing),
    [`rev-parse --verify ${pushed}/${branch}`]: { stdout: `${PUSHED_SHA}\n`, isOptional },
    [`rev-parse --verify --quiet refs/heads/${branch}`]: { stdout: `${HEAD_SHA}\n`, isOptional },
    [`rev-list --count ${pushed}/${branch}..${branch}`]: { stdout: `${String(unpushedCount)}\n` },
    [`rev-list --count ${branch}..${pushed}/${branch}`]: { stdout: '0\n' },
    status: { stdout: `${statusHead(branch, pushed, unpushedCount)}nothing to commit, working tree clean\n` },
  })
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
function branchEnd(reference: string): Record<string, unknown> {
  return { ref: reference, repo: { full_name: 'acme/demo' } }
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

Given(/^Task の Issue `#12` のブランチ `([\w/-]+)` が、remote に push されている$/u, function (this: World, branch: string) {
  pushNewBranch(this, branch)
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

Given(/^`([\w/-]+)` の PR が、マージされずに閉じている$/u, function (this: World, branch: string) {
  addPullRequest(this, branch, 'closed')
})

Given(/^`([\w/-]+)` の PR が、1 件も無い$/u, function (this: World, branch: string) {
  assert.equal(JSON.stringify(parentReads(this)).includes(`"head":{"ref":"${branch}"`), false)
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
  setParentReads(this, [])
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
}

/**
`feat/demo/12` の作業の記録を、session_start と同じ形で書き込む
*/
export function recordStart(world: World, { base, stackedOn }: WorkStart, sha: string): void {
  write(world, RECORD, `${base} ${sha}${stackedOn === undefined ? '' : ` acme/demo#${String(stackedOn)}`}\n`)
  write(world, SESSION_TITLE, '#12 見本の変更\n')
}

/**
base から `feat/demo/12` を作成してチェックアウトし、作業の開始を記録する
*/
export function startWork(world: World, start: WorkStart): void {
  const { base } = start
  const sandbox = SANDBOXES.get(world) ?? createClone(world)
  if (hasDoubles(world)) {
    doublesOf(world).git.respond(sandbox.repositoryDirectory, {
      'rev-parse --abbrev-ref HEAD': { stdout: `${UPPER}\n`, isOptional: true },
      ...remoteHeadResponse(base, RECORDED_SHA),
      ...commitAt(`origin/${base}`, RECORDED_SHA),
      [`rev-parse --verify origin/${base}`]: { stdout: `${RECORDED_SHA}\n`, isOptional: true },
    })
    recordStart(world, start, RECORDED_SHA)
    return
  }
  connectRemote(world, sandbox)
  if (base !== 'main') {
    run(world, 'checkout', '-q', '-b', base)
    commitFile(world, 'base.txt')
    run(world, 'push', '-q', '-u', 'origin', base)
  }
  recordStart(world, start, run(world, 'rev-parse', `origin/${base}`))
  run(world, 'checkout', '-q', '-b', UPPER)
}

// スタック先の Issue の無い記録。開発ブランチ以外からの着手と、番号の無いブランチへのスタックし直しが、同じ形で保存する
Given(/^ブランチ `[\w/-]+` (?:の作業が、`([\w/-]+)` から開始|が、親の PR のマージ先の `([\w/-]+)` へスタックし直)されている$/u, function (this: World, started: string | null, restacked: string | null) {
  startWork(this, { base: started ?? restacked ?? 'main' })
})

// 呼び出し

const BODY = '見本の変更です。\n'

async function checkPullRequest(world: World, changes: Readonly<Record<string, unknown>> = {}): Promise<void> {
  const pullRequests = parentReads(world)
  const pullRequest = { method: 'create', owner: 'acme', repo: 'demo', title: 'feat(demo): #12 見本の変更', head: UPPER, base: 'main', body: `${BODY}\nCloses #12\n` }
  await callTools(world, [{ name: 'pr_check', arguments: { ...pullRequest, ...pullRequests !== undefined && { reads: { pull_requests: pullRequests } }, ...changes } }])
}

When('エージェントが、PR を作成する前に、内容の誤りを確認する', async function (this: World) {
  await checkPullRequest(this)
})

When('エージェントが、本文に `Closes` の無い PR を作成する前に、内容の誤りを確認する', async function (this: World) {
  const issue = { number: 12, html_url: 'https://ghes.example.com/acme/demo/issues/12', issue_type: 'Task' }
  await checkPullRequest(this, { body: BODY, reads: { issue: { issue } } })
})

When('エージェントが、`octocat` の fork のブランチから PR を作成する前に、内容の誤りを確認する', async function (this: World) {
  await checkPullRequest(this, { head: `octocat:${UPPER}` })
})

When(/^エージェントが、base が `([\w/-]+)` の PR を作成する前に、内容の誤りを確認する$/u, async function (this: World, base: string) {
  await checkPullRequest(this, { base })
})

When(/^エージェントが、`[\w/-]+` の PR を読み取らずに、PR を作成する前に、内容の誤りを確認する$/u, async function (this: World) {
  await checkPullRequest(this)
})

When(/^エージェントが、`([\w/-]+)` から PR を作成する前に、内容の誤りを確認する$/u, async function (this: World, head: string) {
  await checkPullRequest(this, { head })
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

Then('Issue に紐づくブランチから PR を作成するように案内される', function (this: World) {
  assertProblems(this, [{ code: 'head-issue' }])
})

Then(/^比較するブランチとして、remote の `([\w/-]+)` が表示される$/u, function (this: World, branch: string) {
  const result = stateOf(this).results.at(-1)
  assert.equal(result?.structuredContent['baseBranch'], `origin/${branch}`)
})
