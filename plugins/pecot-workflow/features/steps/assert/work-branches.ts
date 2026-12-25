// 作業のブランチと、その Issue・PR の読み取りの結果の前提。ブランチは、origin につないだ一時の git リポに作成する
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時のリポだけ */
import { writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, type World } from '@cucumber/cucumber'

import { baseEnvironment } from '../../../cli/tests/parity/setup.js'
import type { Sandbox } from '../../../cli/tests/parity/setup.js'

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
  pushNewBranch(this, branch)
  commitFile(this, 'unpushed.txt')
  useBuiltServer(this)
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

Given(/^`([\w/-]+)` の PR `#(\d+)` が(開いている|マージ済みになっている)$/u, function (this: World, branch: string, number: string, status: string) {
  const state = status === '開いている' ? { state: 'open' } : { state: 'closed', merged_at: '2026-11-01T00:00:00Z' }
  const pullRequest = { number: Number(number), ...state, html_url: `https://ghes.example.com/acme/demo/pull/${number}`, head: branchEnd(branch), base: branchEnd('main') }
  stateOf(this).names.set(`<#${number} の読み取りの結果>`, [pullRequest])
})

Given(/^Issue の作業を `session_start` で記録してあり、ブランチ `([\w/-]+)` を push してある$/u, function (this: World, branch: string) {
  write(this, RECORD, `main ${run(this, 'rev-parse', 'origin/main')}\n`)
  pushNewBranch(this, branch)
})
