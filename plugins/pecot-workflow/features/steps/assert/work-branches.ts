// 作業のブランチと、その Issue・PR の読み取りの結果の前提。ブランチは、origin につないだ一時の git リポに作成する
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時のリポだけ */
import { writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, type World } from '@cucumber/cucumber'

import { repositoryReads } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import type { GitResponse } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import { baseEnvironment } from '../../../cli/tests/parity/setup.js'
import type { Sandbox } from '../../../cli/tests/parity/setup.js'

import { doublesOf, hasDoubles } from './doubles.js'
import { configFiles, git, sandboxOf, stateOf, writeTree } from './common-tools-world.js'

const RECORD = '.pecot/state/.pecot-base'
const SANDBOXES = new WeakMap<World, Sandbox>()

function run(world: World, ...arguments_: readonly string[]): string {
  const sandbox = SANDBOXES.get(world)
  if (sandbox === undefined) throw new Error('作業リポジトリがありません')
  return git(sandbox.repositoryDirectory, arguments_, baseEnvironment(sandbox)).trim()
}

// システム統合テストは 4 本まで同時に実行し、その worker は process.chdir() を使えないので、build したサーバを子プロセスで起動する
function useBuiltServer(world: World): void {
  const sandbox = SANDBOXES.get(world)
  if (sandbox !== undefined) stateOf(world).server = { cwd: sandbox.repositoryDirectory, environment: baseEnvironment(sandbox) }
}

function write(world: World, file: string, content: string): void {
  writeTree(stateOf(world).project, { [file]: content })
}

function commitFile(world: World, file: string): void {
  write(world, file, `${file}\n`)
  run(world, 'add', file)
  run(world, 'commit', '-q', '-m', `change ${file}`)
}

const ORIGIN = 'git@ghes.example.com:acme/demo.git'
const HEAD_SHA = '3'.repeat(40)
const PUSHED_SHA = '2'.repeat(40)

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

function pushNewBranch(world: World, branch: string): void {
  run(world, 'checkout', '-q', '-b', branch)
  commitFile(world, 'feature.txt')
  run(world, 'push', '-q', '-u', 'origin', branch)
}

// list_pull_requests の結果の head と base
function branchEnd(reference: string): Record<string, unknown> {
  return { ref: reference, repo: { full_name: 'acme/demo' } }
}

Given('プロジェクトの設定に `acme\\/demo` があり、開発ブランチが `main` になっている', function (this: World) {
  const sandbox = sandboxOf(this, 'ghes.example.com')
  SANDBOXES.set(this, sandbox)
  const state = stateOf(this)
  // 既定では、同じプロセスのサーバにつなぐ
  state.server = undefined
  state.project = sandbox.repositoryDirectory
  state.callDirectory = sandbox.repositoryDirectory
  writeTree(state.project, configFiles())
})

Given(/^`acme\/demo` の `#(\d+)` が Task で、ブランチ `([\w/-]+)` を push してある$/u, function (this: World, number: string, branch: string) {
  pushNewBranch(this, branch)
  const issue = { number: Number(number), html_url: `https://ghes.example.com/acme/demo/issues/${number}`, issue_type: 'Task' }
  stateOf(this).names.set(`<#${number} の読み取りの結果>`, { issue })
})

Given(/^ブランチ `([\w/-]+)` に、push していない commit が 1 件ある$/u, function (this: World, branch: string) {
  if (hasDoubles(this)) {
    respondToCheck(this, branch, { origin: ORIGIN }, 'origin', 1)
    return
  }
  pushNewBranch(this, branch)
  commitFile(this, 'unpushed.txt')
  useBuiltServer(this)
})

Given('作業ツリーに、commit していないファイルがある', function (this: World) {
  const status = `${statusHead('feat/demo/12', 'origin', 1)}Untracked files:\n  (use "git add <file>..." to include in what will be committed)\n\tuncommitted.txt\n\nnothing added to commit but untracked files present (use "git add" to track)\n`
  doublesOf(this).git.respond(stateOf(this).project, { status: { stdout: status } })
})

const REMOTES = new WeakMap<World, Readonly<Record<string, string>>>()

Given(/^Git リポジトリに、`acme\/demo` を指す remote `origin` と、`octocat\/demo` を指す remote `fork` がある$/u, function (this: World) {
  REMOTES.set(this, { fork: 'git@ghes.example.com:octocat/demo.git', origin: ORIGIN })
})

Given(/^ブランチ `([\w/-]+)` が、`(\w+)` だけに push されている$/u, function (this: World, branch: string, pushed: string) {
  respondToCheck(this, branch, REMOTES.get(this) ?? {}, pushed, 0)
})

Given(/^ブランチ `([\w/-]+)` を push してあり、作業ツリーに commit していないファイルがある$/u, function (this: World, branch: string) {
  pushNewBranch(this, branch)
  write(this, 'uncommitted.txt', 'x\n')
  useBuiltServer(this)
})

Given(/^ブランチ `([\w/-]+)` を push してあり、着手の前の変更が stash に 1 件ある$/u, function (this: World, branch: string) {
  writeFileSync(path.join(stateOf(this).project, 'README.md'), 'before\n')
  run(this, 'stash', 'push', '-q')
  pushNewBranch(this, branch)
  useBuiltServer(this)
})

Given(/^`#\d+` の作業を、`([\w/-]+)` の上にスタックして `session_start` で記録してある$/u, function (this: World, lower: string) {
  run(this, 'checkout', '-q', '-b', lower)
  commitFile(this, 'lower.txt')
  run(this, 'push', '-q', '-u', 'origin', lower)
  write(this, RECORD, `${lower} ${run(this, 'rev-parse', `origin/${lower}`)} acme/demo#10\n`)
})

Given(/^ブランチ `([\w/-]+)` をチェックアウトして push してある$/u, function (this: World, branch: string) {
  pushNewBranch(this, branch)
})

// list_pull_requests の結果の 1 件を、読み取りの結果の名前で保存する
function listPullRequest(world: World, number: string, head: string, base: string, state: Readonly<Record<string, unknown>>): void {
  const pullRequest = { number: Number(number), ...state, html_url: `https://ghes.example.com/acme/demo/pull/${number}`, head: branchEnd(head), base: branchEnd(base) }
  stateOf(world).names.set(`<#${number} の読み取りの結果>`, [pullRequest])
}

const MERGED = { state: 'closed', merged_at: '2026-11-01T00:00:00Z' }

Given(/^`([\w/-]+)` の PR `#(\d+)` が(開いている|マージ済みになっている)$/u, function (this: World, branch: string, number: string, status: string) {
  listPullRequest(this, number, branch, 'main', status === '開いている' ? { state: 'open' } : MERGED)
})

Given(/^`([\w/-]+)` の PR `#(\d+)` が `([\w/-]+)` へマージ済みになっている$/u, function (this: World, branch: string, number: string, base: string) {
  listPullRequest(this, number, branch, base, MERGED)
})

// スタック先の Issue の無い記録。開発ブランチ以外からの着手と、番号の無いブランチへのスタックし直しが、同じ形で保存する
function recordWithoutIssue(world: World, base: string): void {
  run(world, 'checkout', '-q', '-b', base)
  commitFile(world, 'base.txt')
  run(world, 'push', '-q', '-u', 'origin', base)
  write(world, RECORD, `${base} ${run(world, 'rev-parse', `origin/${base}`)}\n`)
}

Given(/^`#\d+` の作業を、`([\w/-]+)` から着手して `session_start` で記録してある$/u, function (this: World, base: string) {
  recordWithoutIssue(this, base)
})

Given(/^エージェントが、`([\w/-]+)` を `pr_restack` で `([\w/-]+)` へスタックし直して push してある$/u, function (this: World, branch: string, base: string) {
  recordWithoutIssue(this, base)
  pushNewBranch(this, branch)
})

Given(/^Issue の作業を `session_start` で記録してあり、ブランチ `([\w/-]+)` を push してある$/u, function (this: World, branch: string) {
  write(this, RECORD, `main ${run(this, 'rev-parse', 'origin/main')}\n`)
  pushNewBranch(this, branch)
})
