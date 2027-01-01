import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'
import { z } from 'zod'

import { judgeBoard, SYNCED_COLUMNS } from '../../src/commands-shared/board-judgment.js'
import { parseProjectConfig } from '../../src/domain/config.js'
import type { BoardItem } from '../../src/domain/format.js'
import { issueReferenceKey } from '../../src/domain/reference-parser.js'
import type { IssueSpec } from '../../tests/_helpers/prerequisites.js'
import { clientOf, startGithub } from './github.js'
import { resultOf, runTool } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

const TARGET = 10
const OTHER_TARGET = 11
const DEMO = { owner: 'acme', repository: 'demo' }

const CONFIG = parseProjectConfig({
  host: 'github.com',
  owner: 'acme',
  project: { number: 1, id: 'PVT_1', fields: { workflow: { id: 'PVTSSF_workflow', options: { ready: 'o3', blocked: 'ob' } } } },
  repositories: [{ owner: 'acme', name: 'demo', develop_branch: 'main' }],
})

// ボードの Ready の列のカード。board-sync の action が判定する Issue と同じ形にする
function boardItems(world: CoreWorld, issues: readonly number[]): readonly BoardItem[] {
  return issues.map(number => ({
    workflow: 'Ready',
    title: world.github.issue(number).title ?? `課題${String(number)}`,
    content: { number, repository: 'acme/demo', url: `https://github.com/acme/demo/issues/${String(number)}` },
  }))
}

async function judge(world: CoreWorld, issues: readonly number[]): Promise<void> {
  const items = boardItems(world, issues)
  // 前提の読み取りを省略せず、すべての Issue を判定する
  const options = { columns: SYNCED_COLUMNS, withoutRead: (): undefined => undefined }
  await runTool(world, async () => await judgeBoard(clientOf(world), CONFIG, items, new Map(), options))
}

function openPullRequest(number: number, head: string, base: string): IssueSpec {
  return { number, branch: head, pullRequests: [{ number: 100 + number, head, base }] }
}

// 前提の Issue #1 と Issue #2 の PR のブランチ
const HEADS = new Map([[1, 'feat/a/1'], [2, 'feat/b/2']])

function headOf(number: number): string {
  const head = HEADS.get(number)
  assert.ok(head, `PR のブランチが一覧に無い: #${String(number)}`)
  return head
}

// Scenario Outline の「前提の Issue の状態」の列の値ごとの、前提の Issue
const PREREQUISITE_STATES = new Map<string, IssueSpec>(Object.entries({
  'マージされた PR が無く、閉じている': { number: 1, state: 'CLOSED' },
  '別のリポジトリにあり、開いている': { number: 1, repo: 'other' },
  '開いていて、ブランチと PR のどちらも無い': { number: 1 },
  '開いていて、ブランチがあり、PR が無い': { number: 1, branch: 'feat/a/1' },
  '開いていて、開いた PR が 2 件ある': { number: 1, branch: 'feat/a/1', pullRequests: [{ number: 101, head: 'feat/a/1' }, { number: 102, head: 'feat/a/1' }] },
  '開いていて、fork のブランチからの開いた PR が 1 件ある': { number: 1, pullRequests: [{ number: 101, head: 'feat/a/1', isFork: true }] },
  '開いていて、PR がマージされている': { number: 1, pullRequests: [{ number: 101, head: 'feat/a/1', state: 'MERGED' }] },
  'レビュー中で、ボードの列が Pending になっている': { ...openPullRequest(1, 'feat/a/1', 'main'), column: 'Pending' },
}))

const JUDGMENTS = new Map(Object.entries({
  着手できる: 'startable',
  スタックして着手できる: 'stackable',
  着手できない: 'blocked',
}))

// 着手できない理由の説明ごとの、理由の値と前提の状態
const REASONS = new Map<string, { readonly code: string, readonly state?: string }>(Object.entries({
  'PR がマージされずに閉じている': { code: 'closed-unmerged' },
  '別のリポジトリの Issue が開いている': { code: 'other-repository' },
  '作業が開始されていない': { code: 'not-in-review', state: 'not-started' },
  '作業は開始されているが、PR が無い': { code: 'not-in-review', state: 'started-without-pr' },
  'PR が 2 件以上ある': { code: 'not-in-review', state: 'multiple-prs' },
  'PR のブランチが fork にある': { code: 'not-in-review', state: 'fork-pr' },
  'PR のマージの後も、Issue が開いている': { code: 'not-in-review', state: 'merged-open' },
  '作業が保留されている': { code: 'not-in-review', state: 'pending' },
  '前提の PR が 1 本のスタックにつながっていない': { code: 'diverged' },
  '前提のマージを待っている': { code: 'waits-merge' },
  '前提が循環している': { code: 'cycle' },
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

Given(literal('開いたタスクの Issue がある'), async function (this: CoreWorld) {
  this.github.update(TARGET, { state: 'OPEN', issueType: 'Task' })
  await startGithub(this)
})

Given(literal('その Issue に、前提の Issue が無い'), async function (this: CoreWorld) {
  await blockedBy(this, TARGET, [])
})

Given(literal('前提の Issue が、マージされた PR で閉じている'), async function (this: CoreWorld) {
  this.github.update(1, { state: 'CLOSED', pullRequests: [{ number: 101, state: 'MERGED' }] })
  await blockedBy(this, TARGET, [1])
})

Given(literal('前提の Issue が閉じていて、その PR が `feat/4` へマージされている'), async function (this: CoreWorld) {
  this.github.update(1, { state: 'CLOSED', pullRequests: [{ number: 101, state: 'MERGED', base: 'feat/4' }] })
  await blockedBy(this, TARGET, [1])
})

Given(literal('`feat/4` が、開発ブランチへマージされていない'), function (this: CoreWorld) {
  assert.deepEqual(this.github.pullRequests.filter(pullRequest => pullRequest.head === 'feat/4'), [])
})

Given(literal('`feat/4` が、開発ブランチへマージされた'), function (this: CoreWorld) {
  this.github.pullRequests.push({ number: 104, state: 'MERGED', head: 'feat/4', base: 'main', mergedAt: '2026-01-01T00:00:00Z' })
})

Given(literal('その後に、前提の Issue の PR が `feat/4` へマージされた'), async function (this: CoreWorld) {
  this.github.update(1, { pullRequests: [{ number: 101, state: 'MERGED', base: 'feat/4', mergedAt: '2026-01-02T00:00:00Z' }] })
  await blockedBy(this, TARGET, [1])
})

Given(literal('前提の Issue が閉じている'), function (this: CoreWorld) {
  this.github.update(1, { state: 'CLOSED' })
})

Given(literal('Epic の Issue と、Tracker の Issue がある'), async function (this: CoreWorld) {
  this.github.update(20, { issueType: 'Epic' })
  this.github.update(21, { title: '[Tracker] セキュリティのアラート' })
  await startGithub(this)
})

Given(/^前提の Issue (?:に、開発ブランチへのレビュー中の PR がある|が、レビュー中になっている)$/, async function (this: CoreWorld) {
  this.github.update(1, openPullRequest(1, headOf(1), 'main'))
  await blockedBy(this, TARGET, [1])
})

Given(literal('前提の Issue が、Issue #1 と Issue #2 の 2 件ある'), async function (this: CoreWorld) {
  await blockedBy(this, TARGET, [1, 2])
})

Given(/^Issue #(\d+) に、開発ブランチへのレビュー中の PR がある$/, function (this: CoreWorld, text: string) {
  const number = Number(text)
  this.github.update(number, openPullRequest(number, headOf(number), 'main'))
})

Given(literal('Issue #2 に、Issue #1 の PR のブランチへのレビュー中の PR がある'), function (this: CoreWorld) {
  this.github.update(2, openPullRequest(2, headOf(2), headOf(1)))
})

Given(/^前提の Issue が、「(.+)」の状態になっている$/, async function (this: CoreWorld, state: string) {
  const spec = PREREQUISITE_STATES.get(state)
  assert.ok(spec, `前提の Issue の状態が一覧に無い: ${state}`)
  this.github.update(1, spec)
  await blockedBy(this, TARGET, [1])
})

Given(/^Issue の本文に、「(.+)」という理由で、前提のマージを待つことが記載されている$/, function (this: CoreWorld, description: string) {
  this.github.bodies.set(TARGET, `## Waits for merge\n\n- #1: ${description}\n`)
})

Given(literal('Issue の本文の、マージを待つ前提の記載に、理由が無い'), function (this: CoreWorld) {
  this.github.bodies.set(TARGET, '## Waits for merge\n\n- #1\n')
})

Given(literal('2 件の Issue が、互いを前提にしている'), async function (this: CoreWorld) {
  await blockedBy(this, TARGET, [OTHER_TARGET])
  await blockedBy(this, OTHER_TARGET, [TARGET])
})

Given(literal('Issue に、前提の Issue が 3 件ある'), async function (this: CoreWorld) {
  await blockedBy(this, TARGET, [1, 2, 3])
})

Given(literal('GitHub が、3 件の前提のうち 2 件だけを返す'), async function (this: CoreWorld) {
  this.github.blockedByTotal = 3
  await blockedBy(this, TARGET, [1, 2])
})

When(literal('action が、Issue に着手できるかを判定する'), async function (this: CoreWorld) {
  await judge(this, [TARGET])
})

When(literal('action が、2 件の Issue に着手できるかを判定する'), async function (this: CoreWorld) {
  await judge(this, [TARGET, OTHER_TARGET])
})

When(literal('action が、Epic と Tracker に着手できるかを判定する'), async function (this: CoreWorld) {
  await judge(this, [20, 21])
})

Then(/^判定が「(.+)」になる$/, function (this: CoreWorld, name: string) {
  const kind = JUDGMENTS.get(name)
  assert.ok(kind, `判定が一覧に無い: ${name}`)
  assert.equal(readinessOf(this).kind, kind)
})

Then(/^スタックする先が、(?:前提の Issue|Issue #(\d+)) の PR のブランチになる$/, function (this: CoreWorld, text: string | null) {
  const number = Number(text ?? 1)
  assert.deepEqual(readinessOf(this).stackOn, { branch: headOf(number), issue: { repository: DEMO, number } })
})

Then(/^理由が「(.+)」になる$/, function (this: CoreWorld, name: string) {
  const expected = REASONS.get(name)
  assert.ok(expected, `理由が一覧に無い: ${name}`)
  const { reason: actual } = readinessOf(this)
  assert.equal(actual?.code, expected.code)
  const states = (actual.issues ?? []).map(issue => 'state' in issue ? issue.state : undefined).filter(state => state !== undefined)
  assert.deepEqual(states, expected.state === undefined ? [] : [expected.state])
})

Then(literal('原因として、前提の Issue が返る'), function (this: CoreWorld) {
  const repository = this.github.issue(1).repo ?? DEMO.repository
  assert.deepEqual(blockersOf(readinessOf(this)).map(({ issue }) => issue), [{ repository: { owner: 'acme', repository }, number: 1 }])
})

Then(/^原因の前提の Issue に、「(.+)」という説明が付く$/, function (this: CoreWorld, description: string) {
  assert.deepEqual(blockersOf(readinessOf(this)), [{ issue: { repository: DEMO, number: 1 }, reason: description }])
})

Then(literal('循環している Issue として、2 件の Issue が返る'), function (this: CoreWorld) {
  const cycle = readinessOf(this).reason?.cycle ?? []
  const expected = [TARGET, OTHER_TARGET].map(number => issueReferenceKey({ repository: DEMO, number }))
  assert.deepEqual(expected.filter(key => cycle.includes(key)), expected)
})

Then(literal('どちらの Issue の判定も返らない'), function (this: CoreWorld) {
  // Epic の Issue #20 は判定の無い結果になり、Tracker の Issue #21 は結果に含まれない
  const judgments = judged(this).map(entry => [entry.target.ref.number, entry.result.kind === 'judged' ? entry.result.readiness : entry.result])
  assert.deepEqual(judgments, [[20, undefined]])
})

Then(literal('着手できるかの判定が返らない'), function (this: CoreWorld) {
  assert.deepEqual(judged(this).map(({ result }) => result.kind), ['unreadable'])
})

Then(literal('前提を 3 件のうち 2 件だけ読み取れたことが、理由として返る'), function (this: CoreWorld) {
  assert.deepEqual(judged(this).map(({ result }) => result), [{ kind: 'unreadable', reason: 'blockedBy returned 2 of 3 issues' }])
})
