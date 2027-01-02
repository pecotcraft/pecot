// ボードのカードと、着手の判定の Scenario の前提と確認
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は mutable */
import assert from 'node:assert/strict'

import { Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { callTools, configFiles, projectDirectory, stateOf } from './common-tools-world.js'
import { issueReadsOf, PREREQUISITE, WORK } from './issue-reads.js'
import { mergePrerequisite, requireUnmerged } from './workflow-core/readiness.steps.js'
import { coreStateOf } from './workflow-core/state.js'

interface Card {
  readonly number: number
  readonly column?: string
  /**
  省くと acme/demo
  */
  readonly repository?: string
  readonly title?: string
  readonly prerequisites?: readonly number[]
  readonly page?: number
}

interface ClosingPullRequest {
  readonly number: number
  readonly state: 'OPEN' | 'MERGED'
  readonly branch: string
  /**
  省くと開発ブランチの main
  */
  readonly base?: string
}

interface Prerequisite {
  readonly state: 'open' | 'closed'
  readonly pullRequest?: ClosingPullRequest
}

const MERGED: Prerequisite = { state: 'closed', pullRequest: { number: 105, state: 'MERGED', branch: 'feat/merged' } }

interface Board {
  readonly cards: Card[]
  readonly prerequisites: Map<number, Prerequisite>
  // PR が無いことを確認したブランチ
  readonly unmergedBranches: string[]
  hasStatusField: boolean
  pages: number
}

const COLUMNS = ['Backlog', 'Pending', 'Ready', 'Active', 'In Review', 'Archived', 'Blocked']
const REPOSITORY = 'acme/demo'
const HOST = 'https://ghes.example.com'
const SITE = `${HOST}/${REPOSITORY}`

type Fields = Readonly<Record<string, unknown>>

const BOARDS = new WeakMap<World, Board>()

function boardOf(world: World): Board {
  const found = BOARDS.get(world)
  if (found !== undefined) return found
  const created: Board = { cards: [], prerequisites: new Map(), unmergedBranches: [], hasStatusField: true, pages: 1 }
  BOARDS.set(world, created)
  return created
}

// 公式の GitHub MCP の読み取りの結果の形

function selectField(id: number, name: string, options: readonly string[]): Record<string, unknown> {
  return {
    id,
    node_id: `PVTSSF_${String(id)}`,
    name,
    data_type: 'single_select',
    options: options.map((option, index) => ({ id: `${name}-${String(index + 1)}`, name: { raw: option, html: option } })),
  }
}

function titleOf(card: Card): string {
  return card.title ?? `Item ${String(card.number)}`
}

function itemOf(card: Card): unknown {
  const { repository = REPOSITORY } = card
  const values = { 'pecot-status': card.column }
  return {
    id: 1000 + card.number,
    content_type: 'Issue',
    content: { number: card.number, title: titleOf(card), state: 'open', html_url: `${HOST}/${repository}/issues/${String(card.number)}`, repository, labels: [] },
    fields: Object.entries(values)
      .map(([name, value], index) => ({ id: 101 + index, name, value: { name: value } }))
      .filter(field => field.value.name !== undefined),
    updated_at: '2026-11-01T00:00:00Z',
  }
}

function issueRead(number: number, title: string, state: string, { pullRequest, repository = REPOSITORY }: { readonly pullRequest?: ClosingPullRequest | undefined, readonly repository?: string | undefined } = {}): unknown {
  const references = pullRequest === undefined ? [] : [{ number: pullRequest.number, state: pullRequest.state, url: `${SITE}/pull/${String(pullRequest.number)}`, repository: REPOSITORY }]
  return { issue: { number, title, state, body: '## Goal\n\n状態を確認できる。\n', html_url: `${HOST}/${repository}/issues/${String(number)}`, closed_by_pull_requests: { total_count: references.length, references } } }
}

function pullRequestRead({ number, state, branch, base = 'main' }: ClosingPullRequest): unknown {
  return { number, state: state === 'OPEN' ? 'open' : 'closed', draft: false, merged: state === 'MERGED', ...state === 'MERGED' && { merged_at: '2026-01-02T00:00:00Z' }, html_url: `${SITE}/pull/${String(number)}`, head: { ref: branch }, base: { ref: base } }
}

function cardsPage(board: Board, page: number): Fields {
  const cards = board.cards.filter(card => (card.page ?? 1) === page)
  return { items: { items: cards.map(card => itemOf(card)), pageInfo: { hasNextPage: page < board.pages } } }
}

/**
ボードのカードの 1 ページ目の読み取り。カードが無ければ、空のボードの結果になる
*/
export function boardCards(world: World): Fields {
  return cardsPage(boardOf(world), 1)
}

/**
ボードの欄の読み取り
*/
export function boardFields(world: World): unknown {
  const { hasStatusField } = boardOf(world)
  const fields = hasStatusField ? [selectField(101, 'pecot-status', COLUMNS)] : []
  return { fields: { fields, pageInfo: { hasNextPage: false } } }
}

function put(world: World, ...cards: readonly Card[]): void {
  boardOf(world).cards.push(...cards)
}

/**
Issue のカードを、指定した列に 1 件だけ配置する。既にあるカードは、列を変更する
*/
export function placeCard(world: World, number: number, column: string): void {
  removeCard(world, number)
  put(world, { number, column })
}

/**
Issue のカードを、読み取りの結果から除く
*/
export function removeCard(world: World, number: number): void {
  const { cards } = boardOf(world)
  const index = cards.findIndex(card => card.number === number)
  if (index !== -1) cards.splice(index, 1)
}

/**
ボードのカードの読み取りの結果があるか
*/
export function hasCards(world: World): boolean {
  return boardOf(world).cards.length > 0
}

function setPrerequisite(world: World, number: number, prerequisite: Prerequisite): void {
  boardOf(world).prerequisites.set(number, prerequisite)
}

function numbersIn(text: string): number[] {
  return Array.from(text.matchAll(/#(\d+)/gu), match => Number(match[1]))
}

// ボードの前提

Given('`acme\\/demo` の Issue が、ボードで管理されている', function (this: World) {
  projectDirectory(this, configFiles())
})

Given(/^ボードの (\w+) の列に、前提が `#(\d+)` の Issue `#(\d+)` がある$/u, function (this: World, column: string, prerequisite: string, number: string) {
  put(this, { number: Number(number), column, prerequisites: [Number(prerequisite)] })
})

Given(/^ボードの (\w+) の列に、前提が `#(\d+)` と `#(\d+)` の Issue がある$/u, function (this: World, column: string, first: string, second: string) {
  put(this, { number: WORK, column, prerequisites: [Number(first), Number(second)] })
})

Given(/^ボードの (\w+) の列に、(?:前提の無い )?Issue `#(\d+)` がある$/u, function (this: World, column: string, number: string) {
  put(this, { number: Number(number), column })
})

Given(/^(?:ボード|1 ページ目)の (\w+) の列に、(?:前提の無い )?Issue がある$/u, function (this: World, column: string) {
  put(this, { number: WORK, column })
})

Given(/^(?:ボード|1 ページ目)の (\w+) の列に、前提の Issue が設定された Issue がある$/u, function (this: World, column: string) {
  put(this, { number: WORK, column, prerequisites: [PREREQUISITE] })
})

Given(/^ボード `#1` の (\w+) の列に、(前提の Issue が設定された |前提の無い )?`(acme\/\w+)` の Issue がある$/u, function (this: World, column: string, condition: string | null, repository: string) {
  put(this, { number: WORK, column, repository, ...condition === '前提の Issue が設定された ' && { prerequisites: [PREREQUISITE] } })
})

Given(/^2 ページ目の (\w+) の列に、前提の Issue がある$/u, function (this: World, column: string) {
  put(this, { number: PREREQUISITE, column, page: 2 })
})

Given(/^ボードの (\w+) の列に、Epic `#(\d+)` がある$/u, function (this: World, column: string, number: string) {
  put(this, { number: Number(number), column, title: '[Epic] 一覧' })
})

Given(/^`#(\d+)` が開いていて、PR が無い$/u, function (this: World, number: string) {
  setPrerequisite(this, Number(number), { state: 'open' })
})

Given(/^`#(\d+)` が、PR のマージで閉じている$/u, function (this: World, number: string) {
  setPrerequisite(this, Number(number), MERGED)
})

Given(/^前提の Issue が閉じていて、その PR が `([^`]+)` へマージされている$/u, async function (this: World, base: string) {
  const core = coreStateOf(this)
  if (core !== undefined) {
    await mergePrerequisite(core, base)
    return
  }
  setPrerequisite(this, PREREQUISITE, { state: 'closed', pullRequest: { number: 105, state: 'MERGED', branch: 'feat/merged', base } })
})

Given(/^`([^`]+)` が、開発ブランチへマージされていない$/u, function (this: World, branch: string) {
  const core = coreStateOf(this)
  if (core === undefined) boardOf(this).unmergedBranches.push(branch)
  else requireUnmerged(core, branch)
})

Given(/^前提の Issue に、ブランチ `([^`]+)` から(?:開発ブランチ| `main` )への開いた PR がある$/u, function (this: World, branch: string) {
  setPrerequisite(this, PREREQUISITE, { state: 'open', pullRequest: { number: 112, state: 'OPEN', branch } })
})

Given('前提の Issue に、開発ブランチへの開いた PR がある', function (this: World) {
  setPrerequisite(this, PREREQUISITE, { state: 'open', pullRequest: { number: 112, state: 'OPEN', branch: 'feat/review' } })
})

Given('ボードのカードが、2 ページに分かれている', function (this: World) {
  boardOf(this).pages = 2
})

Given('ボードに、`pecot-status` の欄が無い', function (this: World) {
  boardOf(this).hasStatusField = false
  put(this, { number: WORK })
})

// 呼び出し

interface Omitted {
  readonly pages?: number
  readonly blockedBy?: boolean
  readonly prerequisites?: boolean
  readonly pullRequests?: boolean
}

// カードの Issue の前提の一覧の読み取り
function blockedByRead(board: Board, { number, repository = REPOSITORY, prerequisites = [] }: Card): Fields {
  const issues = prerequisites.map(prerequisite => ({ number: prerequisite, state: board.prerequisites.get(prerequisite)?.state ?? 'open', html_url: `${SITE}/issues/${String(prerequisite)}` }))
  return { issue: `${repository}/${String(number)}`, result: { issues } }
}

// Given が用意した Issue と PR のうち、omitted 以外をすべて読み取って判定する。numbers は、前提の一覧を読み取る Issue
async function judge(world: World, omitted: Omitted = {}, numbers?: readonly number[]): Promise<void> {
  if (stateOf(world).project === '') projectDirectory(world, configFiles())
  const board = boardOf(world)
  // 「前提の Issue が開いていて、PR が無い」と「前提の Issue が、PR のマージで閉じている」の step は、issue-reads.ts に定義がある
  const { issues, branchPullRequests } = issueReadsOf(world)
  const read = issues.get(PREREQUISITE)
  if (read !== undefined) setPrerequisite(world, PREREQUISITE, read['state'] === 'closed' ? MERGED : { state: 'open' })
  const pages = Array.from({ length: board.pages - (omitted.pages ?? 0) }, (_value, index) => cardsPage(board, index + 1))
  const targets = board.cards.filter(card => numbers?.includes(card.number) ?? !board.prerequisites.has(card.number))
  const prerequisites = omitted.prerequisites === true ? [] : [...board.prerequisites]
  const pullRequests = omitted.pullRequests === true ? [] : prerequisites.flatMap(([, { pullRequest }]) => pullRequest === undefined ? [] : [pullRequestRead(pullRequest)])
  await callTools(world, [{ name: 'issue_judge', arguments: { reads: {
    items: pages,
    fields: boardFields(world),
    issues: [
      ...targets.map(card => issueRead(card.number, titleOf(card), 'open', { repository: card.repository })),
      ...prerequisites.map(([number, { state, pullRequest }]) => issueRead(number, `Item ${String(number)}`, state, { pullRequest })),
    ],
    blocked_by: omitted.blockedBy === true ? [] : targets.map(card => blockedByRead(board, card)),
    pull_requests: pullRequests,
    branch_pull_requests: [
      ...board.unmergedBranches.map(branch => ({ repository: REPOSITORY, branch, result: [] })),
      ...Array.from(branchPullRequests, ([branch, result]) => ({ repository: REPOSITORY, branch, result })),
    ],
  } } }])
}

When(/^エージェントが、ボード(?: `#1` )?の Issue に着手できるかを確認する$/u, async function (this: World) {
  await judge(this)
})

When(/^エージェントが、(`#[^、]+`) の前提だけを読み取って、ボードの Issue に着手できるかを確認する$/u, async function (this: World, issues: string) {
  await judge(this, {}, numbersIn(issues))
})

When('エージェントが、前提の一覧を読み取らずに、ボードの Issue に着手できるかを確認する', async function (this: World) {
  await judge(this, { blockedBy: true })
})

When('エージェントが、前提の Issue を読み取らずに、ボードの Issue に着手できるかを確認する', async function (this: World) {
  await judge(this, { prerequisites: true })
})

When('エージェントが、PR を読み取らずに、ボードの Issue に着手できるかを確認する', async function (this: World) {
  await judge(this, { pullRequests: true })
})

When('エージェントが、1 ページ目だけを読み取って、ボードの Issue に着手できるかを確認する', async function (this: World) {
  await judge(this, { pages: 1 })
})

// 確認

const READINESS = z.looseObject({ kind: z.string(), reason: z.string().nullable(), text: z.string(), stackOn: z.looseObject({ number: z.number(), branch: z.string() }).nullable() })
const ISSUE = z.strictObject({ number: z.number(), repository: z.string(), title: z.string(), url: z.string(), readiness: READINESS })
const JUDGED = z.strictObject({ issues: z.array(ISSUE), warnings: z.array(z.string()).optional() })

function judgedOf(world: World): z.infer<typeof JUDGED> {
  const result = stateOf(world).results.at(-1)
  assert.notEqual(result, undefined)
  assert.notEqual(result?.isError, true, JSON.stringify(result?.structuredContent))
  return JUDGED.parse(result?.structuredContent)
}

function readinessOf(world: World, number = WORK): z.infer<typeof READINESS> {
  const found = judgedOf(world).issues.find(issue => issue.number === number)
  assert.ok(found !== undefined, `#${String(number)} の判定が無い`)
  return found.readiness
}

Then(/^(?:`#(\d+)`|\w+ の列の Issue|1 ページ目の Issue) に着手できると判定される$/u, function (this: World, number: string | undefined) {
  assert.equal(readinessOf(this, Number(number ?? WORK)).kind, 'startable')
})

Then(/^(?:`#(\d+)`|\w+ の列の Issue) に着手できないと判定される$/u, function (this: World, number: string | undefined) {
  assert.equal(readinessOf(this, Number(number ?? WORK)).kind, 'blocked')
})

Then(/^`#(\d+)` の判定だけが返される$/u, function (this: World, number: string) {
  assert.deepEqual(judgedOf(this).issues.map(issue => issue.number), [Number(number)])
})

Then(/^\w+ の列の Issue に、`([^`]+)` にスタックして着手できると判定される$/u, function (this: World, branch: string) {
  const { kind, stackOn } = readinessOf(this)
  assert.deepEqual({ kind, number: stackOn?.number, branch: stackOn?.branch }, { kind: 'stackable', number: PREREQUISITE, branch })
})

Then(/^原因の前提として、`#(\d+)` だけが返される$/u, function (this: World, number: string) {
  const { text } = readinessOf(this)
  assert.deepEqual([...new Set(numbersIn(text))], [Number(number)])
})

Then(/^理由として、`#(\d+)` の作業が開始されていないことが返される$/u, function (this: World, number: string) {
  const { reason, text } = readinessOf(this)
  assert.deepEqual({ reason, text }, { reason: 'not-in-review', text: `blocked by #${number} (not in review: #${number} (not started))` })
})

Then(/^理由として、前提の Issue の変更が(?:開発ブランチ| `main` )に含まれていないことが返される$/u, function (this: World) {
  const { reason, text } = readinessOf(this)
  assert.deepEqual({ reason, text }, { reason: 'not-in-development', text: 'blocked by #5 (not in main: #5 (merged into feat/4))' })
})

Then(/^(?:Blocked の列の )?Issue に着手できるかを判定できないと表示される$/u, function (this: World) {
  assert.equal(readinessOf(this).kind, 'unknown')
})

Then('Issue の前提の一覧を読み取るように案内される', function (this: World) {
  assert.match(readinessOf(this).text, /read the blocked-by of acme\/demo\/7 with issue_dependency_read/u)
})

Then('前提の Issue を読み取るように案内される', function (this: World) {
  assert.match(readinessOf(this).text, /read acme\/demo\/5 with issue_read \(method get\)/u)
})

Then('PR を読み取るように案内される', function (this: World) {
  const number = boardOf(this).prerequisites.get(PREREQUISITE)?.pullRequest?.number
  assert.ok(readinessOf(this).text.includes(`pull_request_read (method get) for acme/demo#${String(number)}`), readinessOf(this).text)
})

Then('ボードの続きのページを読み取るように案内される', function (this: World) {
  const { warnings } = judgedOf(this)
  const { kind, text } = readinessOf(this)
  const guide = /read the remaining pages with projects_list \(method list_project_items\)/u
  assert.equal(warnings?.length, 1)
  assert.match(warnings[0] ?? '', guide)
  if (kind === 'unknown') assert.match(text, guide)
})

Then('どの Issue の判定も返されない', function (this: World) {
  const result = stateOf(this).results.at(-1)
  if (result?.isError === true) assert.equal(Object.hasOwn(result.structuredContent, 'issues'), false)
  else assert.deepEqual(judgedOf(this).issues, [])
})

Then('`pecot-status` の欄の不足が案内される', function (this: World) {
  const { warnings } = judgedOf(this)
  assert.equal(warnings?.length, 1)
  assert.match(warnings[0] ?? '', /the board has no pecot-status field/u)
})
