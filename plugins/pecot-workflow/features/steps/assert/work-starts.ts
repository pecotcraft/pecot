// 作業の開始の記録。前提の clone と、session_start の呼び出しと、記録された作業の開始の確認
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時のリポだけ */
import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When, type World } from '@cucumber/cucumber'

import { callTools, CONFIG_FILE, configJson, readIfExists, stateOf, writeTree } from './common-tools-world.js'
import { doublesOf, hasDoubles } from './doubles.js'
import { cloneOf, commitAt, commitFile, connectRemote, createClone, createPushedBranch, RECORDED_SHA, recordStart, run, useBuiltServer } from './work-branches.js'
import { assertWarning, statusOf } from './work-status.js'

const STATE = '.pecot/state'
const RECORD = `${STATE}/.pecot-base`
const ISSUE_RECORD = `${STATE}/.pecot-session-title`
const WORK = '.pecot/work'
const RESULT_FILE = 'result.txt'
const RESULT_TEXT = 'passed\n'

// 進行中の作業の記録の、呼び出しの前の内容
const RECORDS = new WeakMap<World, readonly (string | undefined)[]>()

function projectFile(world: World, file: string): string {
  return path.join(stateOf(world).project, file)
}

function recordsOf(world: World): readonly (string | undefined)[] {
  return [RECORD, ISSUE_RECORD].map(file => readIfExists(projectFile(world, file)))
}

function checkOutFrom(world: World, branch: string, base: string): void {
  const sandbox = cloneOf(world)
  if (sandbox === undefined) throw new Error('作業リポジトリがありません')
  connectRemote(world, sandbox)
  if (base !== 'main') createPushedBranch(world, base, 'main')
  run(world, 'checkout', '-q', '-b', branch, base)
  useBuiltServer(world)
}

// 取得していないブランチでも、link-branch の結果と同じ、remote の先頭の commit を返す
function startCommit(world: World, base: string): string {
  if (hasDoubles(world) || cloneOf(world) === undefined) return RECORDED_SHA
  const [sha = ''] = run(world, 'ls-remote', 'origin', `refs/heads/${base.replace(/^origin\//u, '')}`).split('\t', 1)
  return sha === '' ? RECORDED_SHA : sha
}

async function showStatus(world: World): Promise<void> {
  await callTools(world, [{ name: 'session_show', arguments: {} }])
}

function failureOf(world: World): string {
  const result = stateOf(world).results.at(-1)
  assert.equal(result?.isError, true, JSON.stringify(result?.structuredContent))
  return String(result.structuredContent['detail'])
}

// 前提

Given(/^前提の Issue \d+ のブランチ `([\w/-]+)` から作成した `([\w/-]+)` が、チェックアウトされている$/u, function (this: World, base: string, branch: string) {
  checkOutFrom(this, branch, base)
})

Given(/^`main` から作成した `([\w/-]+)` が、チェックアウトされている$/u, function (this: World, branch: string) {
  checkOutFrom(this, branch, 'main')
})

Given(/^同じ worktree で、`main` から作成した `([\w/-]+)` がチェックアウトされている$/u, function (this: World, branch: string) {
  checkOutFrom(this, branch, 'main')
})

Given(/^前提の Issue \d+ のブランチ `([\w/-]+)` から作成した `([\w/-]+)` の作業が、`main` から開始したと記録されている$/u, function (this: World, base: string, branch: string) {
  checkOutFrom(this, branch, base)
  recordStart(this, { base: 'main', branch }, run(this, 'rev-parse', 'origin/main'))
})

Given(/^`acme\/demo` の clone に、Issue (\d+) の確認の結果が保存されている$/u, function (this: World, number: string) {
  createClone(this)
  writeTree(stateOf(this).project, { [`${WORK}/${number}/${RESULT_FILE}`]: RESULT_TEXT })
})

Given('`acme\\/demo` の clone で、作業の記録を保存できない', function (this: World) {
  createClone(this)
  writeTree(stateOf(this).project, { [STATE]: '' })
})

Given('新しい作業の記録を保存できない', function (this: World) {
  const file = projectFile(this, ISSUE_RECORD)
  rmSync(file)
  mkdirSync(file)
})

Given('`acme\\/demo` の clone で、確認の結果を保存するディレクトリを作成できない', function (this: World) {
  createClone(this)
  writeTree(stateOf(this).project, { [WORK]: '' })
})

Given(/^`acme\/other` の clone に、進行中の作業の記録がある$/u, function (this: World) {
  writeTree(stateOf(this).project, { [RECORD]: `main ${RECORDED_SHA}\n`, [ISSUE_RECORD]: '#30' })
  RECORDS.set(this, recordsOf(this))
})

Given('`acme\\/demo` の clone で、remote の `main` が取得されている', function (this: World) {
  const { repositoryDirectory } = createClone(this, { [CONFIG_FILE]: configJson() })
  doublesOf(this).git.respond(repositoryDirectory, {
    ...commitAt('refs/remotes/origin/main', RECORDED_SHA),
    'rev-parse --verify --quiet refs/remotes/origin/origin/main^{commit}': { status: 1, isOptional: true },
  })
  useBuiltServer(this)
})

Given(/^`acme\/demo` の clone で、remote の `([\w/-]+)` が手元に取得されていない$/u, function (this: World, branch: string) {
  createClone(this)
  createPushedBranch(this, branch, 'main')
  run(this, 'checkout', '-q', 'main')
  run(this, 'branch', '-q', '-D', branch)
  run(this, 'update-ref', '-d', `refs/remotes/origin/${branch}`)
  useBuiltServer(this)
})

// 呼び出し

When(/^エージェントが、(?:`acme\/demo` の )?Issue (\d+) の作業を `([\w/-]+)` から開始(?:する|したと記録し直す)$/u, async function (this: World, number: string, base: string) {
  const stackedOn = /\/(\d+)$/u.exec(base)?.[1]
  await callTools(this, [{
    name: 'session_start',
    arguments: { issue_ref: `acme/demo/${number}`, base, sha: startCommit(this, base), ...stackedOn !== undefined && { stacked_on: `acme/demo/${stackedOn}` } },
  }])
})

When(/^エージェントが、`main` から作成された `([\w/-]+)` をチェックアウトする$/u, function (this: World, branch: string) {
  checkOutFrom(this, branch, 'main')
})

When(/^エージェントが、`([\w/-]+)` に commit を 1 件追加する$/u, function (this: World, branch: string) {
  assert.equal(run(this, 'branch', '--show-current'), branch)
  commitFile(this, 'upper.txt')
})

// 確認

Then(/^作業の状態に、比較するブランチとして、remote の `([\w/-]+)` が表示される$/u, async function (this: World, branch: string) {
  await showStatus(this)
  assert.equal(statusOf(this).baseBranch, `origin/${branch}`)
})

Then(/^作業の状態に、前提の Issue として、`acme\/demo` の Issue (\d+) が表示される$/u, async function (this: World, number: string) {
  await showStatus(this)
  assert.equal(statusOf(this).stack?.stackedOn, `acme/demo/${number}`)
})

Then('作業の状態に、前提の Issue は表示されない', async function (this: World) {
  await showStatus(this)
  assert.equal(statusOf(this).stack, undefined)
})

Then('作業の状態に、警告は表示されない', async function (this: World) {
  await showStatus(this)
  assert.deepEqual(statusOf(this).warnings, [])
})

Then(/^作業の状態に、Issue (\d+) の作業の記録であることが、警告として表示される$/u, async function (this: World, number: string) {
  await showStatus(this)
  assertWarning(this, `.pecot-base records the work on #${number}`)
})

Then('作業の状態に、作業を開始したブランチを確認できないことが、警告として表示される', async function (this: World) {
  await showStatus(this)
  assertWarning(this, 'cannot confirm the branch that the work on ')
})

Then(/^Issue (\d+) の確認の結果を保存する、空のディレクトリが作成される$/u, function (this: World, number: string) {
  assert.deepEqual(readdirSync(projectFile(this, `${WORK}/${number}`)), [])
})

Then('作成されたディレクトリの場所が表示される', function (this: World) {
  assert.equal(stateOf(this).results.at(-1)?.structuredContent['workDirectory'], projectFile(this, `${WORK}/12`))
})

Then(/^保存されている Issue (\d+) の確認の結果が変化しない$/u, function (this: World, number: string) {
  const directory = `${WORK}/${number}`
  assert.notEqual(stateOf(this).results.at(-1)?.isError, true)
  assert.deepEqual([readdirSync(projectFile(this, directory)), readIfExists(projectFile(this, `${directory}/${RESULT_FILE}`))], [[RESULT_FILE], RESULT_TEXT])
})

Then('作業の開始が失敗する', function (this: World) {
  failureOf(this)
})

Then('失敗の理由に、保存できない場所が表示される', function (this: World) {
  const detail = failureOf(this)
  assert.ok(detail.includes(projectFile(this, STATE)), detail)
})

Then('失敗の理由に、作成できないディレクトリの場所が表示される', function (this: World) {
  const detail = failureOf(this)
  assert.ok(detail.includes(projectFile(this, `${WORK}/12`)), detail)
})

Then('`acme\\/other` の進行中の作業の記録が変化しない', function (this: World) {
  assert.deepEqual(recordsOf(this), RECORDS.get(this))
})

Then(/^作成元のブランチに `([\w/-]+)` を指定するように案内される$/u, function (this: World, branch: string) {
  const detail = failureOf(this)
  assert.ok(detail.includes(`call session_start with base: "${branch}"`), detail)
})

Then('作業の記録は作成されない', function (this: World) {
  assert.deepEqual(recordsOf(this), [undefined, undefined])
})
