// 作業中のブランチの前提と、session_show が返した作業の状態の確認
import assert from 'node:assert/strict'

import { Given, Then, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { configJson, PROJECTS, readIfExists, stateOf, writeTree } from './common-tools-world.js'
import { doublesOf, hasDoubles } from './doubles.js'
import { cloneOf, commitFile, createClone, deleteRemoteBranch, recordStart, run, startWork, useBuiltServer } from './work-branches.js'

const RECORD = '.pecot/state/.pecot-base'
const STATUS = z.looseObject({
  activeIssue: z.looseObject({ reference: z.string() }).optional(),
  stack: z.looseObject({ stackedOn: z.string() }).optional(),
  baseBranch: z.string().optional(),
  warnings: z.array(z.string()).default([]),
})

export function statusOf(world: World): z.infer<typeof STATUS> {
  const result = stateOf(world).results.at(-1)
  if (result === undefined || result.isError === true) throw new Error(`作業の状態が返されていない: ${JSON.stringify(result)}`)
  return STATUS.parse(result.structuredContent)
}

// 警告は 1 件だけで、expected の語句をすべて含む
export function assertWarning(world: World, ...expected: readonly string[]): void {
  const { warnings } = statusOf(world)
  assert.deepEqual({ count: warnings.length, missing: expected.filter(text => warnings[0]?.includes(text) !== true) }, { count: 1, missing: [] }, JSON.stringify(warnings))
}

// 作業のブランチ

Given(/^`acme\/demo` の clone で、ブランチ `([\w/-]+)` がチェックアウトされている$/u, function (this: World, branch: string) {
  createClone(this)
  run(this, 'checkout', '-q', '-b', branch)
})

Given(/^`acme\/demo` の clone で、ブランチ `([\w/-]+)` の rebase がコンフリクトで停止している$/u, function (this: World, branch: string) {
  createClone(this)
  run(this, 'checkout', '-q', '-b', branch)
  commitFile(this, 'upper.txt')
  run(this, 'checkout', '-q', 'main')
  writeTree(stateOf(this).project, { 'upper.txt': 'main\n' })
  run(this, 'add', 'upper.txt')
  run(this, 'commit', '-q', '-m', 'conflict')
  run(this, 'checkout', '-q', branch)
  assert.throws(() => run(this, 'rebase', 'main'), /could not apply/u)
  useBuiltServer(this)
})

// システムテストとシステム統合テストは clone の Given の無い形で始まるので、build したサーバを使う
Given(/^ブランチ `([\w/-]+)` の作業が、前提の Issue[ \d]*のブランチ(?:ではない)? `([\w/-]+)` から開始されている$/u, function (this: World, branch: string, base: string) {
  const isBuilt = cloneOf(this) === undefined
  const stackedOn = /\/(\d+)$/u.exec(base)?.[1]
  startWork(this, { base, branch, ...stackedOn !== undefined && { stackedOn: Number(stackedOn) } })
  if (isBuilt) useBuiltServer(this)
})

Given(/^`acme\/demo` の clone で、ブランチ `[\w/-]+` の作業が、([^`]*)`([\w/-]+)` から開始されている$/u, function (this: World, prerequisite: string, base: string) {
  startWork(this, { base, ...prerequisite !== '' && { stackedOn: Number(/\d+/u.exec(prerequisite)?.[0]) } })
})

Given(/^前提の Issue のブランチ `([\w/-]+)` から開始した `[\w/-]+` が、`main` へスタックし直されている$/u, function (this: World, base: string) {
  startWork(this, { base, stackedOn: 11 })
  run(this, 'reset', '-q', '--hard', 'origin/main')
  recordStart(this, { base: 'main' }, run(this, 'rev-parse', 'origin/main'))
})

Given(/^同じ worktree で、`([\w/-]+)` がチェックアウトされている$/u, function (this: World, branch: string) {
  const isCreated = run(this, 'branch', '--list', branch) !== ''
  run(this, 'checkout', '-q', ...isCreated ? [branch] : ['-b', branch, 'main'])
})

// 作業の記録

Given(/^ブランチ `([\w/-]+)` の作業を開始したブランチの記録が無い$/u, function (this: World, branch: string) {
  run(this, 'checkout', '-q', '-b', branch)
})

Given(/^ブランチ `[\w/-]+` の作業を開始したブランチの記録が、読み取れない内容になっている$/u, function (this: World) {
  startWork(this, { base: 'main' })
  writeTree(stateOf(this).project, { [RECORD]: 'broken\n' })
})

// remote のブランチ

Given(/^`[\w/-]+` の PR がマージされ、remote の `([\w/-]+)` が削除されている$/u, function (this: World, branch: string) {
  deleteRemoteBranch(this, branch)
})

Given(/^remote の `([\w/-]+)` が削除されている$/u, function (this: World, branch: string) {
  deleteRemoteBranch(this, branch)
})

Given(/^remote の `([\w/-]+)` が、手元に取得されていない$/u, function (this: World, branch: string) {
  if (hasDoubles(this)) {
    doublesOf(this).git.respond(stateOf(this).project, { [`rev-parse --verify origin/${branch}`]: { stderr: 'fatal: Needed a single revision\n', status: 128 } })
    return
  }
  run(this, 'update-ref', '-d', `refs/remotes/origin/${branch}`)
})

Given(/^remote の `([\w/-]+)` が、手元に取得されている$/u, function (this: World, branch: string) {
  assert.notEqual(run(this, 'rev-parse', '--verify', `origin/${branch}`), '')
})

// プロジェクトの設定

Given('`acme\\/demo` が、どのプロジェクトの設定にも登録されていない', function (this: World) {
  createClone(this, {})
})

Given(/^`acme\/demo` が、プロジェクトの設定 `([\w.]+)` と `([\w.]+)` に登録されている$/u, function (this: World, first: string, second: string) {
  createClone(this, Object.fromEntries([first, second].map(name => [`${PROJECTS}/${name}.json`, configJson({}, 'github.com')])))
})

Given('どちらの設定も、アクティブになっていない', function (this: World) {
  assert.equal(readIfExists(`${stateOf(this).project}/${PROJECTS}/.active`), undefined)
})

// 確認

Then(/^作業中の Issue として、`acme\/demo` の Issue (\d+) が表示される$/u, function (this: World, number: string) {
  assert.equal(statusOf(this).activeIssue?.reference, `acme/demo/${number}`)
})

Then('作業中の Issue は表示されない', function (this: World) {
  assert.equal(statusOf(this).activeIssue, undefined)
})

Then(/^前提の Issue として、`acme\/demo` の Issue (\d+) が表示される$/u, function (this: World, number: string) {
  assert.equal(statusOf(this).stack?.stackedOn, `acme/demo/${number}`)
})

Then('前提の Issue は表示されない', function (this: World) {
  assert.equal(statusOf(this).stack, undefined)
})

Then('比較するブランチは表示されない', function (this: World) {
  assert.equal(statusOf(this).baseBranch, undefined)
})

Then('警告は表示されない', function (this: World) {
  assert.deepEqual(statusOf(this).warnings, [])
})

Then('作業を開始したブランチを確認できないことが、警告として表示される', function (this: World) {
  assertWarning(this, 'cannot confirm the branch that the work on ')
})

Then(/^remote に `([\w/-]+)` が無いため、スタックし直すように案内される$/u, function (this: World, branch: string) {
  assertWarning(this, `baseBranch is not decided: ${branch}, the branch the work started from, does not exist on origin`, 'call pr_restack')
})

Then(/^remote の `([\w/-]+)` を取得するように案内される$/u, function (this: World, branch: string) {
  assertWarning(this, 'baseBranch is not decided: ', `git fetch origin +refs/heads/${branch}:refs/remotes/origin/${branch}`)
})

Then(/^`([\w/-]+)` が削除されていないかを確認できないことが、警告として表示される$/u, function (this: World, branch: string) {
  assertWarning(this, `cannot confirm that ${branch} still exists on origin: `)
})

Then('`acme\\/demo` が、どのプロジェクトの設定にも登録されていないことが表示される', function (this: World) {
  assertWarning(this, 'baseBranch is not decided: acme/demo is not in any project config')
})

Then(/^設定を 1 つ選ぶように、`([\w.]+)` と `([\w.]+)` が案内される$/u, function (this: World, first: string, second: string) {
  assertWarning(this, 'choose one with project: <NAME>', `available: ${first}, ${second}`)
})
