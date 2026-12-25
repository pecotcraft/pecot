// ボードのカードと、着手の判定の Scenario の前提と確認
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World と DataTable は mutable */
/* eslint-disable unicorn/no-null -- 結果の JSON の null と比べる */
import assert from 'node:assert/strict'

import { type DataTable, Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { callLines, configFiles, projectDirectory, stateOf } from './common-tools-world.js'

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

// ボードの状態から、doc string の `<名前>` に入る読み取りの結果を作り直す
function publish(world: World): void {
  const board = boardOf(world)
  const { names } = stateOf(world)
  names.set('<カード>', { items: { items: board.cards.map(card => itemOf(card)), pageInfo: { hasNextPage: board.hasNextPage } } })
  names.set('<欄>', fieldsRead(board))
  for (const card of board.cards) {
    names.set(`<#${String(card.number)} の Issue>`, issueRead(card.number, titleOf(card), card.state ?? 'open'))
    const state = card.prerequisite === undefined ? undefined : board.prerequisites.get(card.prerequisite)?.state ?? 'open'
    const issues = card.prerequisite === undefined ? [] : [{ number: card.prerequisite, state, html_url: `${SITE}/issues/${String(card.prerequisite)}` }]
    names.set(`<#${String(card.number)} の前提の一覧>`, { issues })
  }
  for (const [number, { state, pullRequest }] of board.prerequisites) {
    names.set(`<#${String(number)} の Issue>`, issueRead(number, `Item ${String(number)}`, state, pullRequest))
    if (pullRequest !== undefined) names.set(`<#${String(number)} の PR>`, pullRequestRead(number, pullRequest))
  }
}

function put(world: World, ...cards: readonly Card[]): void {
  boardOf(world).cards.push(...cards)
  publish(world)
}

function setPrerequisite(world: World, number: number, prerequisite: Prerequisite): void {
  boardOf(world).prerequisites.set(number, prerequisite)
  publish(world)
}

function numbersIn(text: string): number[] {
  return Array.from(text.matchAll(/#(\d+)/gu), match => Number(match[1]))
}

// ボードの前提

Given('プロジェクトの設定に `acme\\/demo` があり、ボードの `pecot-status` に `Backlog`・`Ready`・`Blocked` の選択肢がある', function (this: World) {
  projectDirectory(this, configFiles())
  publish(this)
})

Given('ボードには `pecot-lane` のフィールドもある', function (this: World) {
  boardOf(this).laneOptions = ['web']
  publish(this)
})

Given(/^親 Epic の `acme\/demo#(\d+)` のカードの `pecot-lane` が `(\w+)` になっている$/u, function (this: World, number: string, lane: string) {
  put(this, { number: Number(number), column: 'Backlog', title: '[Epic] 一覧', lane })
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

Given(/^ボードの Archived の列に開いた Issue `#(\d+)` が、Ready の列に閉じた Issue `#(\d+)` がある$/u, function (this: World, archived: string, closed: string) {
  put(this, { number: Number(archived), column: 'Archived' }, { number: Number(closed), column: 'Ready', state: 'closed' })
})

Given(/^ボードの Ready の列に、前提の無い Issue `#(\d+)` と、前提が `#(\d+)` の Issue `#(\d+)` がある$/u, function (this: World, free: string, prerequisite: string, waiting: string) {
  put(this, { number: Number(free), column: 'Ready' }, { number: Number(waiting), column: 'Ready', prerequisite: Number(prerequisite) })
})

Given(/^ボードの (Ready|Blocked) の列に、前提が `#(\d+)` の Issue `#(\d+)` がある$/u, function (this: World, column: string, prerequisite: string, number: string) {
  put(this, { number: Number(number), column, prerequisite: Number(prerequisite) })
})

Given(/^ボードの (Ready|Blocked) の列に、前提の無い Issue `#(\d+)` がある$/u, function (this: World, column: string, number: string) {
  put(this, { number: Number(number), column })
})

Given(/^ボードの Ready の列に、前提の `#(\d+)` が開いていて PR の無い Issue `#(\d+)` がある$/u, function (this: World, prerequisite: string, number: string) {
  put(this, { number: Number(number), column: 'Ready', prerequisite: Number(prerequisite) })
  setPrerequisite(this, Number(prerequisite), { state: 'open' })
})

Given(/^`#(\d+)` は開いていて、開発ブランチを base にした開いた PR が 1 件ある。`#(\d+)` は開いていて、PR が無い$/u, function (this: World, reviewed: string, plain: string) {
  setPrerequisite(this, Number(reviewed), { state: 'open', pullRequest: { number: 112, state: 'OPEN' } })
  setPrerequisite(this, Number(plain), { state: 'open' })
})

Given(/^ボードの Ready の列に、Issue `#(\d+)` と、題が `\[Epic\]` で始まる Issue `#(\d+)` がある$/u, function (this: World, task: string, epic: string) {
  put(this, { number: Number(task), column: 'Ready' }, { number: Number(epic), column: 'Ready', title: '[Epic] 一覧' })
})

Given(/^ボードの Active の列に Issue `#(\d+)` がある$/u, function (this: World, number: string) {
  put(this, { number: Number(number), column: 'Active' })
})

Given('ボードの Status の選択肢に、Todo と Needs Attention がある', function (this: World) {
  boardOf(this).statusOptions = ['Todo', 'Needs Attention']
  publish(this)
})

Given(/^ボードの Ready の列に、Status が Needs Attention で、前提が `#(\d+)` の Issue `#(\d+)` がある$/u, function (this: World, prerequisite: string, number: string) {
  put(this, { number: Number(number), column: 'Ready', status: 'Needs Attention', prerequisite: Number(prerequisite) })
})

Given(/^`#(\d+)` は、PR がマージされて閉じている$/u, function (this: World, number: string) {
  setPrerequisite(this, Number(number), { state: 'closed', pullRequest: { number: 105, state: 'MERGED' } })
})

Given(/^ボードの `pecot-lane` の選択肢が、(\S+) の順に並んでいる$/u, function (this: World, options: string) {
  boardOf(this).laneOptions = options.replaceAll('`', '').split('・')
  publish(this)
})

Given(/^ボードの Ready の列に、`(\w+)` の前提の無い Issue `#(\d+)` と、値の無い Issue `#(\d+)` がある$/u, function (this: World, lane: string, valued: string, plain: string) {
  put(this, { number: Number(valued), column: 'Ready', lane }, { number: Number(plain), column: 'Ready' })
})

Given(/^ボードの Active の列に `(\w+)` の Issue `#(\d+)` が、In Review の列に `(\w+)` の PR `#(\d+)` がある$/u, function (this: World, issueLane: string, issue: string, pullLane: string, pull: string) {
  put(this, { number: Number(issue), column: 'Active', lane: issueLane }, { number: Number(pull), column: 'In Review', lane: pullLane, isPullRequest: true })
})

Given(/^ボードに `pecot-lane` の欄が無く、Ready の列に Issue `#(\d+)` がある$/u, function (this: World, number: string) {
  put(this, { number: Number(number), column: 'Ready' })
})

Given(/^ボードのカードの 1 ページ目に Ready の列の Issue `#(\d+)` と `#(\d+)` があり、2 ページ目が続く$/u, function (this: World, first: string, second: string) {
  boardOf(this).hasNextPage = true
  put(this, { number: Number(first), column: 'Ready' }, { number: Number(second), column: 'Ready' })
})

// 呼び出し

When(/^MCP のクライアントが、.+を `reads` に指定して `issue_judge` を呼び出す$/u, async function (this: World, input: string) {
  await callLines(this, input)
})

When(/^MCP のクライアントが `issue_judge` を、`(?:json|repo)` に `.+` を指定して呼び出す$/u, async function (this: World, input: string) {
  await callLines(this, input)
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

Then(/^結果の一覧が (.+) の \d+ 件になる$/u, function (this: World, issues: string) {
  assert.deepEqual(judgedOf(this).board.items.map(item => item.content.number), numbersIn(issues))
})

Then(/^`#(\d+)` の判定が `([a-z]+)` になる$/u, function (this: World, number: string, kind: string) {
  assert.equal(shownItem(this, Number(number)).readiness?.kind, kind)
})

Then(/^`#(\d+)` の判定が `stackable` で、スタック先が `#(\d+)` の PR のブランチになる$/u, function (this: World, number: string, prerequisite: string) {
  const readiness = shownItem(this, Number(number)).readiness
  const actual = { kind: readiness?.kind, number: readiness?.stackOn?.number, branch: readiness?.stackOn?.branch }
  assert.deepEqual(actual, { kind: 'stackable', number: Number(prerequisite), branch: branchOf(Number(prerequisite)) })
})

Then(/^`#(\d+)` の判定が `blocked` で、文が `([^`]+)` になる$/u, function (this: World, number: string, text: string) {
  const readiness = shownItem(this, Number(number)).readiness
  assert.deepEqual({ kind: readiness?.kind, text: readiness?.text }, { kind: 'blocked', text })
})

Then(/^`#(\d+)` の判定の文が `([^`]+)` で始まる$/u, function (this: World, number: string, prefix: string) {
  const text = shownItem(this, Number(number)).readiness?.text ?? ''
  assert.equal(text.slice(0, prefix.length), prefix)
})

Then(/^(\S+) の `readiness` が、すべて null になる$/u, function (this: World, issues: string) {
  const numbers = numbersIn(issues)
  assert.deepEqual(numbers.map(number => shownItem(this, number).readiness), numbers.map(() => null))
})

Then(/^`mismatches` が (\d+) になる$/u, function (this: World, count: string) {
  assert.equal(judgedOf(this).mismatches, Number(count))
})

Then(/^`mismatches` が 0 で、`warnings` が無い$/u, function (this: World) {
  const { mismatches, warnings } = judgedOf(this)
  assert.deepEqual({ mismatches, warnings }, { mismatches: 0, warnings: undefined })
})

Then(/^`warnings` が、件数 (\d+) と、`pecot-board-sync\.yml` を `actions_run_trigger` で起動する案内の 1 件になる$/u, function (this: World, count: string) {
  const expected = `${count} Ready or Blocked Issues may be in a column or Status that does not match its judgment; start the pecot-board-sync workflow with actions_run_trigger (method run_workflow, workflow_id pecot-board-sync.yml) to fix`
  assert.deepEqual(judgedOf(this).warnings, [expected])
})

Then('`warnings` が次の文の 1 件になる', function (this: World, warning: string) {
  assert.deepEqual(judgedOf(this).warnings, [warning])
})

Then(/^結果の列は、`#(\d+)` が (\w+)、`#(\d+)` が (\w+) のままになる$/u, function (this: World, first: string, firstColumn: string, second: string, secondColumn: string) {
  assert.deepEqual([first, second].map(number => shownItem(this, Number(number)).workflow), [firstColumn, secondColumn])
})

Then('`lanes` が次の順と件数になる', function (this: World, table: DataTable) {
  const expected = table.hashes().map(({ name, count, startable }) => ({ name: name === 'null' ? null : name, count: Number(count), startable: Number(startable) }))
  assert.deepEqual(judgedOf(this).lanes, expected)
})

Then(/^一覧の `lane` が、(.+) になる$/u, function (this: World, lanes: string) {
  const expected = Array.from(lanes.matchAll(/`#(\d+)` は (?:`(\w+)`|null)/gu), match => ({ number: Number(match[1]), lane: match[2] ?? null }))
  assert.deepEqual(judgedOf(this).board.items.map(item => ({ number: item.content.number, lane: item.lane })), expected)
})

Then(/^`lanes` が空の配列で、`#(\d+)` の `lane` が null になる$/u, function (this: World, number: string) {
  assert.deepEqual({ lanes: judgedOf(this).lanes, lane: shownItem(this, Number(number)).lane }, { lanes: [], lane: null })
})
