import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'
import { z } from 'zod'

import { issueReferenceKey } from '../../src/domain/reference-parser.js'
import type { IssueSpec } from '../../tests/_helpers/prerequisites.js'
import { startGithub } from './github.js'
import { resultOf } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

const TARGET = 10
const DEMO = { owner: 'acme', repository: 'demo' }

function openPullRequest(number: number, head: string, base: string): IssueSpec {
  return { number, branch: head, pullRequests: [{ number: 100 + number, head, base }] }
}

// Scenario Outline の「Issue #1 の状態」の列の値ごとの、前提の Issue
const PREREQUISITE_STATES = new Map<string, IssueSpec>(Object.entries({
  'マージされた PR が無く、閉じている': { number: 1, state: 'CLOSED' },
  '別のリポジトリ acme/other にあり、開いている': { number: 1, repo: 'other' },
  '開いていて、ブランチと PR のどちらも無い': { number: 1 },
  '開いていて、ブランチがあり、PR が無い': { number: 1, branch: 'feat/a/1' },
  '開いていて、開いた PR が 2 件ある': { number: 1, branch: 'feat/a/1', pullRequests: [{ number: 101, head: 'feat/a/1' }, { number: 102, head: 'feat/a/1' }] },
  '開いていて、fork のブランチからの開いた PR が 1 件ある': { number: 1, pullRequests: [{ number: 101, head: 'feat/a/1', isFork: true }] },
  '開いていて、PR がマージされている': { number: 1, pullRequests: [{ number: 101, head: 'feat/a/1', state: 'MERGED' }] },
  'レビュー中で、ボードの列が Pending になっている': { ...openPullRequest(1, 'feat/a/1', 'main'), column: 'Pending' },
}))

async function blockedBy(world: CoreWorld, number: number, prerequisites: readonly number[]): Promise<void> {
  world.github.blockedBy.set(number, prerequisites)
  await startGithub(world)
}

// judgeBoard の結果のうち、Then が確認する項目
const text = z.string()
const repository = z.object({ owner: text, repository: text })
const reference = z.object({ repository, number: z.number() })
const blockerWithState = z.object({ issue: reference, state: text.optional(), reason: text.optional() })
const blocker = z.union([blockerWithState, reference.transform(issue => ({ issue }))])
const stackOn = z.object({ branch: text, issue: reference })
const blockers = z.array(blocker)
const cycleKeys = z.array(text)
const reason = z.object({ code: text, issues: blockers.optional(), cycle: cycleKeys.optional() })
const readiness = z.object({ kind: text, stackOn: stackOn.optional(), reason: reason.optional() })
const judgedResult = z.object({ kind: z.literal('judged'), readiness: readiness.optional() })
const unreadableResult = z.object({ kind: z.literal('unreadable'), reason: text })
const target = z.object({ ref: reference })
const judgedTarget = z.object({ target, result: z.union([judgedResult, unreadableResult]) })
const judgedTargets = z.array(judgedTarget)
type Readiness = z.output<typeof readiness>

function judged(world: CoreWorld): z.output<typeof judgedTargets> {
  return judgedTargets.parse(resultOf(world))
}

function readinessOf(world: CoreWorld): Readiness {
  const found = judged(world).find(entry => entry.target.ref.number === TARGET)
  assert.ok(found, 'Issue #10 の結果が無い')
  assert.ok(found.result.kind === 'judged', JSON.stringify(found.result))
  assert.ok(found.result.readiness, 'Issue に判定が無い')
  return found.result.readiness
}

function blockersOf(judgedReadiness: Readiness): readonly z.output<typeof blocker>[] {
  const issues = judgedReadiness.reason?.issues
  assert.ok(issues, '原因の Issue が無い')
  return issues
}

Given(literal('リポジトリ `acme/demo` に、開いたタスクの Issue #10 がある'), async function (this: CoreWorld) {
  this.github.update(TARGET, { state: 'OPEN', issueType: 'Task' })
  await startGithub(this)
})

Given(literal('Issue #10 に前提の Issue が無い'), async function (this: CoreWorld) {
  await blockedBy(this, TARGET, [])
})

Given(literal('リポジトリ `acme/demo` の開発ブランチが `main` になっている'), async function (this: CoreWorld) {
  // 開発ブランチは、tool.ts のプロジェクトの設定が main にしている
  await startGithub(this)
})

Given(/^Issue #10 の前提が Issue #(\d+) になっている$/, async function (this: CoreWorld, prerequisite: string) {
  await blockedBy(this, TARGET, [Number(prerequisite)])
})

Given(literal('Issue #10 の前提が Issue #1 と Issue #2 になっている'), async function (this: CoreWorld) {
  await blockedBy(this, TARGET, [1, 2])
})

Given(literal('Issue #1 が閉じていて、Issue #1 の PR がマージされている'), function (this: CoreWorld) {
  this.github.update(1, { state: 'CLOSED', pullRequests: [{ number: 101, state: 'MERGED' }] })
})

Given(literal('Issue Type が Epic の Issue #20 と、題が `[Tracker]` で始まる Issue #21 がある'), async function (this: CoreWorld) {
  this.github.update(20, { issueType: 'Epic' })
  this.github.update(21, { title: '[Tracker] セキュリティのアラート' })
  await startGithub(this)
})

Given(/^Issue #(\d+) が開いていて、ブランチ `(.+)` から `(.+)` への開いた PR が 1 件ある$/, function (this: CoreWorld, number: string, head: string, base: string) {
  this.github.update(Number(number), openPullRequest(Number(number), head, base))
})

Given(/^Issue #(\d+) に、`(.+)` から `(.+)` への開いた PR がある$/, function (this: CoreWorld, number: string, head: string, base: string) {
  this.github.update(Number(number), openPullRequest(Number(number), head, base))
})

Given(/^Issue #10 の前提の Issue #1 が、「(.+)」の状態になっている$/, async function (this: CoreWorld, state: string) {
  const spec = PREREQUISITE_STATES.get(state)
  assert.ok(spec, `前提の Issue の状態が一覧に無い: ${state}`)
  this.github.update(1, spec)
  await blockedBy(this, TARGET, [1])
})

Given(literal('Issue #10 の前提が、レビュー中の Issue #1 になっている'), async function (this: CoreWorld) {
  this.github.update(1, openPullRequest(1, 'feat/a/1', 'main'))
  await blockedBy(this, TARGET, [1])
})

Given(literal('Issue #10 の本文に、次の節がある'), function (this: CoreWorld, section: string) {
  this.github.bodies.set(TARGET, `${section}\n`)
})

Given(literal('Issue #10 の本文の `## Waits for merge` の節に、`- #1` の行だけがある'), function (this: CoreWorld) {
  this.github.bodies.set(TARGET, '## Waits for merge\n\n- #1\n')
})

Given(literal('Issue #10 の前提が Issue #11 で、Issue #11 の前提が Issue #10 になっている'), async function (this: CoreWorld) {
  await blockedBy(this, TARGET, [11])
  await blockedBy(this, 11, [TARGET])
})

Given(literal('Issue #10 の前提が 3 件あり、GitHub の応答に前提が 2 件だけ含まれている'), async function (this: CoreWorld) {
  this.github.blockedByTotal = 3
  await blockedBy(this, TARGET, [1, 2])
})

Then(/^判定が `(startable)` になる$/, function (this: CoreWorld, kind: string) {
  assert.equal(readinessOf(this).kind, kind)
})

Then(/^判定が `stackable` になり、スタックする先が `(.+)` と Issue #(\d+) になる$/, function (this: CoreWorld, branch: string, number: string) {
  const judgedReadiness = readinessOf(this)
  assert.equal(judgedReadiness.kind, 'stackable')
  assert.deepEqual(judgedReadiness.stackOn, { branch, issue: { repository: DEMO, number: Number(number) } })
})

Then(/^判定が `blocked` になり、理由が `(.+)` になる$/, function (this: CoreWorld, code: string) {
  const judgedReadiness = readinessOf(this)
  assert.deepEqual([judgedReadiness.kind, judgedReadiness.reason?.code], ['blocked', code])
})

Then(/^原因の Issue が `acme\/(.+)` の Issue #1 になり、前提の状態が「(.+)」になる$/, function (this: CoreWorld, repository: string, state: string) {
  assert.deepEqual(blockersOf(readinessOf(this)), [{ issue: { repository: { owner: 'acme', repository }, number: 1 }, ...(state !== 'なし' && { state }) }])
})

Then(literal('原因の Issue #1 に、節に記載した理由の文が付く'), function (this: CoreWorld) {
  assert.deepEqual(blockersOf(readinessOf(this)), [{ issue: { repository: DEMO, number: 1 }, reason: 'スキーマの変更を main で確認してから着手する' }])
})

Then(literal('循環する Issue の並びに、Issue #10 と Issue #11 が含まれる'), function (this: CoreWorld) {
  const { reason: blockedReason } = readinessOf(this)
  assert.equal(blockedReason?.code, 'cycle')
  const cycle = blockedReason.cycle ?? []
  const expected = [TARGET, 11].map(number => issueReferenceKey({ repository: DEMO, number }))
  assert.deepEqual(expected.filter(key => cycle.includes(key)), expected)
})

Then(literal('どちらの Issue にも、判定を返さない'), function (this: CoreWorld) {
  // Epic の Issue #20 は判定の無い結果になり、Tracker の Issue #21 は結果に含まれない
  const judgments = judged(this).map(entry => [entry.target.ref.number, entry.result.kind === 'judged' ? entry.result.readiness : entry.result])
  assert.deepEqual(judgments, [[20, undefined]])
})

Then(/^判定を返さずに、読み取れない理由 `(.+)` を返す$/, function (this: CoreWorld, reason: string) {
  assert.deepEqual(judged(this).map(({ result }) => result), [{ kind: 'unreadable', reason }])
})

Then(literal('判定が `stackable` にならず、`blocked` と理由 `waits-merge` になる'), function (this: CoreWorld) {
  const judgedReadiness = readinessOf(this)
  assert.deepEqual([judgedReadiness.kind, judgedReadiness.reason?.code], ['blocked', 'waits-merge'])
})
