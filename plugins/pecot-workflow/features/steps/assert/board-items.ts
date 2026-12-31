// ボードのカードと、着手の判定の Scenario の前提と確認
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World と DataTable は mutable */
/* eslint-disable unicorn/no-null -- 結果の JSON の null と比べる */
import assert from 'node:assert/strict'

import { type DataTable, Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { callTools, configFiles, projectDirectory, stateOf } from './common-tools-world.js'

interface Card {
  readonly number: number
  readonly column: string
  readonly title?: string
  readonly state?: 'open' | 'closed'
  readonly isPullRequest?: boolean
  readonly lane?: string
  readonly status?: string
  readonly prerequisite?: number
}

interface ClosingPullRequest {
  readonly number: number
  readonly state: 'OPEN' | 'MERGED'
}

interface Prerequisite {
  readonly state: 'open' | 'closed'
  readonly pullRequest?: ClosingPullRequest
}

interface Board {
  readonly cards: Card[]
  readonly prerequisites: Map<number, Prerequisite>
  statusOptions: readonly string[]
  laneOptions: readonly string[]
  hasNextPage: boolean
}

const COLUMNS = ['Backlog', 'Pending', 'Ready', 'Active', 'In Review', 'Archived', 'Blocked']
const REPOSITORY = 'acme/demo'
const SITE = `https://ghes.example.com/${REPOSITORY}`

type Fields = Readonly<Record<string, unknown>>

const BOARDS = new WeakMap<World, Board>()

function boardOf(world: World): Board {
  const found = BOARDS.get(world)
  if (found !== undefined) return found
  const created: Board = { cards: [], prerequisites: new Map(), statusOptions: [], laneOptions: [], hasNextPage: false }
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

function fieldsRead(board: Board): unknown {
  const fields = [selectField(101, 'pecot-status', COLUMNS)]
  if (board.statusOptions.length > 0) fields.push(selectField(102, 'Status', board.statusOptions))
  if (board.laneOptions.length > 0) fields.push(selectField(103, 'pecot-lane', board.laneOptions))
  return { fields: { fields, pageInfo: { hasNextPage: false } } }
}

function titleOf(card: Card): string {
  return card.title ?? `Item ${String(card.number)}`
}

function itemOf(card: Card): unknown {
  const values = { 'pecot-status': card.column, 'Status': card.status, 'pecot-lane': card.lane }
  const isPullRequest = card.isPullRequest === true
  return {
    id: 1000 + card.number,
    content_type: isPullRequest ? 'PullRequest' : 'Issue',
    content: { number: card.number, title: titleOf(card), state: card.state ?? 'open', html_url: `${SITE}/${isPullRequest ? 'pull' : 'issues'}/${String(card.number)}`, repository: REPOSITORY, labels: [] },
    fields: Object.entries(values)
      .map(([name, value], index) => ({ id: 101 + index, name, value: { name: value } }))
      .filter(field => field.value.name !== undefined),
    updated_at: '2026-11-01T00:00:00Z',
  }
}

function issueRead(number: number, title: string, state: string, pullRequest?: ClosingPullRequest): unknown {
  const references = pullRequest === undefined ? [] : [{ number: pullRequest.number, state: pullRequest.state, url: `${SITE}/pull/${String(pullRequest.number)}`, repository: REPOSITORY }]
  return { issue: { number, title, state, body: '## Goal\n\n状態を確認できる。\n', html_url: `${SITE}/issues/${String(number)}`, closed_by_pull_requests: { total_count: references.length, references } } }
}

function branchOf(prerequisite: number): string {
  return `feat/item/${String(prerequisite)}`
}

function pullRequestRead(issue: number, { number, state }: ClosingPullRequest): unknown {
  return { number, state: state === 'OPEN' ? 'open' : 'closed', draft: false, merged: state === 'MERGED', html_url: `${SITE}/pull/${String(number)}`, head: { ref: branchOf(issue) }, base: { ref: 'main' } }
}

/**
ボードのカードの読み取り。カードが無ければ、空のボードの結果になる
*/
export function boardCards(world: World): Fields {
  const { cards, hasNextPage } = boardOf(world)
  return { items: { items: cards.map(card => itemOf(card)), pageInfo: { hasNextPage } } }
}

/**
ボードの欄の読み取り
*/
export function boardFields(world: World): unknown {
  return fieldsRead(boardOf(world))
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

Given(/^ボードで、親 Epic の `pecot-lane` が `(\w+)` になっている$/u, function (this: World, lane: string) {
  boardOf(this).laneOptions = [lane]
  put(this, { number: 3, column: 'Backlog', title: '[Epic] 一覧', lane })
})

Given(/^ボードの (\S+) の列に、開いた Issue (\S+) が 1 件ずつある$/u, function (this: World, columns: string, issues: string) {
  const numbers = numbersIn(issues)
  const names = columns.split('・')
  assert.equal(numbers.length, names.length)
  put(this, ...names.map((column, index) => ({ number: numbers.at(index) ?? 0, column })))
})

Given(/^ボードの In Review の列に、開いた PR `#(\d+)` がある$/u, function (this: World, number: string) {
  put(this, { number: Number(number), column: 'In Review', isPullRequest: true })
})

Given(/^ボードの (\w+) の列に、(開いた|閉じた) Issue `#(\d+)` がある$/u, function (this: World, column: string, state: string, number: string) {
  put(this, { number: Number(number), column, ...state === '閉じた' && { state: 'closed' } })
})

Given(/^ボードの (\w+) の列に、前提が `#(\d+)` の Issue `#(\d+)` がある$/u, function (this: World, column: string, prerequisite: string, number: string) {
  put(this, { number: Number(number), column, prerequisite: Number(prerequisite) })
})

Given(/^ボードの (\w+) の列に、(?:前提の無い )?Issue `#(\d+)` がある$/u, function (this: World, column: string, number: string) {
  put(this, { number: Number(number), column })
})

Given(/^ボードの (\w+) の列に、Epic `#(\d+)` がある$/u, function (this: World, column: string, number: string) {
  put(this, { number: Number(number), column, title: '[Epic] 一覧' })
})

Given(/^`#(\d+)` に、開発ブランチへの開いた PR がある$/u, function (this: World, number: string) {
  setPrerequisite(this, Number(number), { state: 'open', pullRequest: { number: 112, state: 'OPEN' } })
})

Given(/^`#(\d+)` が開いていて、PR が無い$/u, function (this: World, number: string) {
  setPrerequisite(this, Number(number), { state: 'open' })
})

Given(/^`#(\d+)` が、PR のマージで閉じている$/u, function (this: World, number: string) {
  setPrerequisite(this, Number(number), { state: 'closed', pullRequest: { number: 105, state: 'MERGED' } })
})

Given('ボードの Status の選択肢に、Todo と Needs Attention がある', function (this: World) {
  boardOf(this).statusOptions = ['Todo', 'Needs Attention']
})

Given(/^ボードの Ready の列に、Status が Needs Attention で、前提が `#(\d+)` の Issue `#(\d+)` がある$/u, function (this: World, prerequisite: string, number: string) {
  put(this, { number: Number(number), column: 'Ready', status: 'Needs Attention', prerequisite: Number(prerequisite) })
})

Given(/^ボードの `pecot-lane` の選択肢が、(\S+) の順に並んでいる$/u, function (this: World, options: string) {
  boardOf(this).laneOptions = options.replaceAll('`', '').split('・')
})

Given('ボードに、`pecot-lane` の欄が無い', function (this: World) {
  boardOf(this).laneOptions = []
})

Given(/^ボードの (Ready|Active|In Review) の列に、`pecot-lane` が `(\w+)` の (Issue|PR) `#(\d+)` がある$/u, function (this: World, column: string, lane: string, kind: string, number: string) {
  put(this, { number: Number(number), column, lane, isPullRequest: kind === 'PR' })
})

Given(/^ボードの Ready の列に、`pecot-lane` の値の無い Issue `#(\d+)` がある$/u, function (this: World, number: string) {
  put(this, { number: Number(number), column: 'Ready' })
})

Given(/^ボードの 1 ページ目に、Ready の列の Issue `#(\d+)` と `#(\d+)` がある$/u, function (this: World, first: string, second: string) {
  put(this, { number: Number(first), column: 'Ready' }, { number: Number(second), column: 'Ready' })
})

Given('ボードに、2 ページ目がある', function (this: World) {
  boardOf(this).hasNextPage = true
})

// 呼び出し

async function judge(world: World, reads: Fields = {}, inputs: Fields = {}): Promise<void> {
  const board = boardOf(world)
  const fields = board.cards.length === 0 ? { fields: { fields: [] } } : fieldsRead(board)
  await callTools(world, [{ name: 'issue_judge', arguments: { ...inputs, reads: { items: [boardCards(world)], fields, ...reads } } }])
}

// カードの Issue の前提の一覧の読み取り
function blockedByRead(board: Board, { number, prerequisite }: Card): Fields {
  const issues = prerequisite === undefined ? [] : [{ number: prerequisite, state: board.prerequisites.get(prerequisite)?.state ?? 'open', html_url: `${SITE}/issues/${String(prerequisite)}` }]
  return { issue: `${REPOSITORY}/${String(number)}`, result: { issues } }
}

// numbers の Issue と、前提の一覧と、Given が用意した前提の Issue・PR をすべて読み取って判定する
async function judgeWithPrerequisites(world: World, numbers?: readonly number[]): Promise<void> {
  const board = boardOf(world)
  const cards = numbers?.flatMap(number => board.cards.filter(card => card.number === number)) ?? board.cards
  const prerequisites = [...board.prerequisites]
  const pullRequests = prerequisites.flatMap(([number, { pullRequest }]) => pullRequest?.state === 'OPEN' ? [pullRequestRead(number, pullRequest)] : [])
  await judge(world, {
    issues: [
      ...cards.map(card => issueRead(card.number, titleOf(card), card.state ?? 'open')),
      ...prerequisites.map(([number, { state, pullRequest }]) => issueRead(number, `Item ${String(number)}`, state, pullRequest)),
    ],
    blocked_by: cards.map(card => blockedByRead(board, card)),
    ...pullRequests.length > 0 && { pull_requests: pullRequests },
  })
}

When(/^エージェントが、(?:1 ページ目だけを読み取って、)?ボードの Issue の一覧を取得する$/u, async function (this: World) {
  await judge(this)
})

When('エージェントが、ボードの Issue に着手できるかを確認する', async function (this: World) {
  await judgeWithPrerequisites(this)
})

When(/^エージェントが、(`#[^、]+`) の前提だけを読み取って、ボードの Issue に着手できるかを確認する$/u, async function (this: World, issues: string) {
  await judgeWithPrerequisites(this, numbersIn(issues))
})

When(/^エージェントが、`#(\d+)` を読み取らずに、ボードの Issue に着手できるかを確認する$/u, async function (this: World, number: string) {
  boardOf(this).prerequisites.delete(Number(number))
  await judgeWithPrerequisites(this)
})

const UNKNOWN_INPUTS: Readonly<Record<string, unknown>> = { json: true, repo: 'acme/demo' }

When(/^エージェントが、入力 `(\w+)` を指定して、ボードの Issue の一覧を取得する$/u, async function (this: World, input: string) {
  await judge(this, {}, Object.fromEntries(Object.entries(UNKNOWN_INPUTS).filter(([name]) => name === input)))
})

// 確認

const READINESS = z.looseObject({ kind: z.string(), text: z.string(), stackOn: z.looseObject({ number: z.number(), branch: z.string() }).nullable() })
const ITEM = z.looseObject({ workflow: z.string(), lane: z.string().nullable(), content: z.looseObject({ number: z.number() }), readiness: READINESS.nullable() })
const JUDGED = z.looseObject({ board: z.looseObject({ items: z.array(ITEM) }), lanes: z.array(z.unknown()), mismatches: z.number(), warnings: z.array(z.string()).optional() })

function judgedOf(world: World): z.infer<typeof JUDGED> {
  const result = stateOf(world).results.at(-1)
  assert.notEqual(result, undefined)
  assert.notEqual(result?.isError, true, JSON.stringify(result?.structuredContent))
  return JUDGED.parse(result?.structuredContent)
}

function shownItem(world: World, number: number): z.infer<typeof ITEM> {
  const found = judgedOf(world).board.items.find(item => item.content.number === number)
  assert.ok(found !== undefined, `#${String(number)} が一覧に無い`)
  return found
}

Then(/^一覧に、(\S*`#\d+`) だけが表示される$/u, function (this: World, issues: string) {
  assert.deepEqual(judgedOf(this).board.items.map(item => item.content.number), numbersIn(issues))
})

Then(/^`#(\d+)` に着手できると判定される$/u, function (this: World, number: string) {
  assert.equal(shownItem(this, Number(number)).readiness?.kind, 'startable')
})

Then(/^`#(\d+)` は、`#(\d+)` の PR のブランチにスタックして着手できると判定される$/u, function (this: World, number: string, prerequisite: string) {
  const readiness = shownItem(this, Number(number)).readiness
  const actual = { kind: readiness?.kind, number: readiness?.stackOn?.number, branch: readiness?.stackOn?.branch }
  assert.deepEqual(actual, { kind: 'stackable', number: Number(prerequisite), branch: branchOf(Number(prerequisite)) })
})

Then(/^`#(\d+)` は、`#(\d+)` の作業が開始されていないため、着手できないと判定される$/u, function (this: World, number: string, prerequisite: string) {
  const readiness = shownItem(this, Number(number)).readiness
  assert.deepEqual({ kind: readiness?.kind, text: readiness?.text }, { kind: 'blocked', text: `blocked by #${prerequisite} (not in review: #${prerequisite} (not started))` })
})

Then(/^`#(\d+)` の判定が `unknown` になる$/u, function (this: World, number: string) {
  assert.equal(shownItem(this, Number(number)).readiness?.kind, 'unknown')
})

Then(/^`#(\d+)` を、公式の MCP のツール `issue_read` で読み取るように案内される$/u, function (this: World, number: string) {
  const texts = judgedOf(this).board.items.map(item => item.readiness?.text ?? '')
  const prefix = `unknown (read ${REPOSITORY}/${number} with issue_read (method get)`
  assert.deepEqual(texts.map(text => text.slice(0, prefix.length)), [prefix])
})

Then(/^(\S+) に着手できるかの判定が返されない$/u, function (this: World, issues: string) {
  const numbers = numbersIn(issues)
  assert.deepEqual(numbers.map(number => shownItem(this, number).readiness), numbers.map(() => null))
})

Then(/^列か Status が判定と食い違う Issue が、(\d+) 件と表示される$/u, function (this: World, count: string) {
  assert.equal(judgedOf(this).mismatches, Number(count))
})

Then('警告が表示されない', function (this: World) {
  assert.equal(judgedOf(this).warnings, undefined)
})

Then('`pecot-board-sync` のワークフローを起動するように案内される', function (this: World) {
  const { mismatches, warnings } = judgedOf(this)
  const expected = `${String(mismatches)} Ready or Blocked Issues may be in a column or Status that does not match its judgment; start the pecot-board-sync workflow with actions_run_trigger (method run_workflow, workflow_id pecot-board-sync.yml) to fix`
  assert.deepEqual(warnings, [expected])
})

Then('ボードに読み取っていないページがあると警告される', function (this: World) {
  assert.deepEqual(judgedOf(this).warnings, ['the last page in reads.items has more pages: the board shows only the items read so far'])
})

Then(/^`#(\d+)` の列が、(\w+) から変化しない$/u, function (this: World, number: string, column: string) {
  assert.equal(shownItem(this, Number(number)).workflow, column)
})

const NO_LANE = '値なし'

function laneOf(text: string | undefined): string | null | undefined {
  return text === NO_LANE ? null : text
}

Then('`pecot-lane` の値ごとの件数が、次の順に表示される', function (this: World, table: DataTable) {
  const expected = table.rows().map(([lane, count, startable]) => ({ name: laneOf(lane), count: Number(count), startable: Number(startable) }))
  assert.deepEqual(judgedOf(this).lanes, expected)
})

Then('一覧の Issue と PR の `pecot-lane` が、次のとおりに表示される', function (this: World, table: DataTable) {
  const expected = table.rows().map(([number = '', lane]) => ({ number: numbersIn(number)[0], lane: laneOf(lane) }))
  assert.deepEqual(judgedOf(this).board.items.map(item => ({ number: item.content.number, lane: item.lane })), expected)
})

Then('`pecot-lane` の値ごとの件数が表示されない', function (this: World) {
  assert.deepEqual(judgedOf(this).lanes, [])
})

Then(/^`#(\d+)` の `pecot-lane` が、値なしと表示される$/u, function (this: World, number: string) {
  assert.equal(shownItem(this, Number(number)).lane, null)
})
