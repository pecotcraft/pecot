// ボードの欄と選択肢の前提と、欄の確認・変更の判定の確認
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World とボードの欄は mutable */
import assert from 'node:assert/strict'

import { Given, Then, When, type World } from '@cucumber/cucumber'

import { assertProblems, problemsOf } from './check-problems.js'
import { callTools, stateOf } from './common-tools-world.js'

type Values = Readonly<Record<string, unknown>>

// 選択肢の無い欄は、テキストの欄
type Fields = Map<string, readonly string[] | undefined>

interface BoardFields {
  readonly fields: Fields
  hasNextPage: boolean
  isUnread: boolean
}

const COLUMNS = ['Pending', 'Backlog', 'Blocked', 'Ready', 'Active', 'In Review', 'Archived']
const WITHOUT_BLOCKED = COLUMNS.filter(name => name !== 'Blocked')
const STATUS = ['Todo', 'In Progress', 'Done', 'Needs Attention']
const APPROVAL = /after the user approves/u

const BOARDS = new WeakMap<World, BoardFields>()

// Scenario が触れない欄で不足が出ないように、pecot が使用する欄がそろったボードから始める
function boardOf(world: World): BoardFields {
  const found = BOARDS.get(world)
  if (found !== undefined) return found
  const created: BoardFields = { fields: new Map([['Title', undefined], ['pecot-status', COLUMNS], ['Status', STATUS]]), hasNextPage: false, isUnread: false }
  BOARDS.set(world, created)
  return created
}

function namesIn(text: string): string[] {
  return text.split(/[・と、]/u).map(name => name.trim().replaceAll('`', '')).filter(name => name !== '')
}

// 公式の MCP の projects_list（list_project_fields）の結果の形
function readOf({ fields, hasNextPage }: BoardFields): Values {
  const read = Array.from(fields, ([name, options], index) => ({
    id: index + 1,
    node_id: `PVTF_${String(index + 1)}`,
    name,
    data_type: options === undefined ? 'text' : 'single_select',
    ...options !== undefined && { options: options.map((option, position) => ({ id: `o${String(index)}_${String(position)}`, name: { raw: option, html: option } })) },
  }))
  return { fields: { fields: read, pageInfo: { hasNextPage } } }
}

async function check(world: World, input: Values = {}): Promise<void> {
  const board = boardOf(world)
  await callTools(world, [{ name: 'project_check', arguments: { owner: 'acme', project: 1, ...!board.isUnread && { reads: { fields: readOf(board) } }, ...input } }])
}

const optionsOf = (names: readonly string[]): Values[] => names.map(name => ({ name }))

function deletableOf(world: World): unknown {
  return stateOf(world).results[0]?.structuredContent['deletable']
}

function assertMessage(world: World, pattern: RegExp): void {
  assert.match(problemsOf(world)[0]?.message ?? '', pattern)
}

// 前提

Given(/^ボードに、欄 `([\w-]+)` が無い$/u, function (this: World, name: string) {
  boardOf(this).fields.delete(name)
})

Given(/^ボードに、欄 `([\w-]+)` がある$/u, function (this: World, name: string) {
  assert.ok(boardOf(this).fields.has(name))
})

Given('ボードの `pecot-status` に、pecot が使用する 7 つの列がある', function (this: World) {
  boardOf(this).fields.set('pecot-status', COLUMNS)
})

Given('ボードの `pecot-status` に、Blocked 以外の 6 つの列がある', function (this: World) {
  boardOf(this).fields.set('pecot-status', WITHOUT_BLOCKED)
})

Given('ボードの `pecot-status` が、テキストの欄になっている', function (this: World) {
  boardOf(this).fields.set('pecot-status', undefined)
})

Given(/^ボードの `(Status|pecot-lane)` に、(.+) の選択肢(?:だけ)?がある$/u, function (this: World, name: string, options: string) {
  boardOf(this).fields.set(name, namesIn(options))
})

Given(/^ボードに、(?:旧い版の pecot が|利用者の)作成した欄 `([\w-]+)` がある$/u, function (this: World, name: string) {
  boardOf(this).fields.set(name, name.startsWith('pecot-workflow-') ? COLUMNS : ['1', '2'])
})

Given('ボードに、Blocked 以外の 6 つの列がある旧い版の欄 `pecot-workflow-acme` がある', function (this: World) {
  const { fields } = boardOf(this)
  fields.delete('pecot-status')
  fields.set('pecot-workflow-acme', WITHOUT_BLOCKED)
})

Given('ボードの欄の一覧が、2 ページある', function (this: World) {
  const board = boardOf(this)
  board.hasNextPage = true
  board.fields.set('pecot-size', ['S', 'M'])
})

Given('欄 `pecot-status` が、2 ページ目にある', function (this: World) {
  boardOf(this).fields.delete('pecot-status')
})

Given('エージェントが、ボードの欄の一覧を読み取っていない', function (this: World) {
  boardOf(this).isUnread = true
})

// 操作

When(/^エージェントが、(?:1 ページ目だけを読み取って、|作業の領域を指定せずに、)?ボードに不足する欄と選択肢を確認する$/u, async function (this: World) {
  await check(this)
})

When(/^エージェントが、作業の領域の (.+) がボードにあるかを確認する$/u, async function (this: World, lanes: string) {
  await check(this, { lanes: namesIn(lanes) })
})

When(/^エージェントが、`Status` の選択肢を (.+) にする変更を確認する$/u, async function (this: World, options: string) {
  await check(this, { changes: [{ action: 'set-options', name: 'Status', options: optionsOf(namesIn(options)) }] })
})

When('エージェントが、`pecot-status` を削除し、同じ 7 つの列で作成し直す変更を確認する', async function (this: World) {
  await check(this, { changes: [{ action: 'delete', name: 'pecot-status' }, { action: 'create', name: 'pecot-status', options: optionsOf(COLUMNS) }] })
})

When('エージェントが、欄 `Status` を作成する変更を確認する', async function (this: World) {
  await check(this, { changes: [{ action: 'create', name: 'Status', options: optionsOf(STATUS) }] })
})

When(/^エージェントが、(?:欄 )?`([\w-]+)` の名前を `([\w-]+)` に(?:する|し、(Blocked) の列を追加する)変更を確認する$/u, async function (this: World, name: string, to: string, added: string | null) {
  const addition = added === null ? [] : [{ action: 'set-options', name: to, options: optionsOf(COLUMNS) }]
  await check(this, { changes: [{ action: 'rename', name, to }, ...addition] })
})

// 結果

Then('不足が無いと判定される', function (this: World) {
  assertProblems(this, [])
})

Then(/^欄 `([\w-]+)` が不足していると判定される$/u, function (this: World, field: string) {
  assertProblems(this, [{ field, code: 'missing-field' }])
})

Then(/^作成する(?:列が|選択肢として)、(.+?)(?: の順に返される| が返される)$/u, function (this: World, options: string) {
  assertProblems(this, [{ candidates: namesIn(options) }])
})

Then(/^`(pecot-status|Status|pecot-lane)` に、(.+) が不足していると判定される$/u, function (this: World, field: string, options: string) {
  assertProblems(this, [{ field, code: 'missing-option', candidates: namesIn(options) }])
})

Then('Blocked の列を Backlog の次に追加するように案内される', function (this: World) {
  assertProblems(this, [{ field: 'pecot-status', code: 'missing-option', candidates: ['Blocked'] }])
  assertMessage(this, /Blocked \([^)]+\) after Backlog/u)
})

Then('`pecot-status` を、単一選択の欄として作成し直すように案内される', function (this: World) {
  assertProblems(this, [{ field: 'pecot-status', code: 'field-type' }])
  assertMessage(this, /create it again as a single select field/u)
})

Then(/^(?:今の `pecot-status` を削除する|変更の)前に、利用者の承認を得るように案内される$/u, function (this: World) {
  assertMessage(this, APPROVAL)
})

Then('カードの In Progress の値が失われると判定される', function (this: World) {
  const [removed] = problemsOf(this)
  assert.deepEqual([removed?.field, removed?.code], ['changes[0]', 'option-removed'])
  assertMessage(this, /\bIn Progress\b[^;]* on every card/u)
})

Then('カードの `pecot-status` の値がすべて失われると判定される', function (this: World) {
  assertProblems(this, [{ field: 'changes[0]', code: 'field-removed' }])
  assertMessage(this, /pecot-status[^;]* on every card/u)
})

Then('欄 `pecot-workflow-acme` の名前を、`pecot-status` に変更するように案内される', function (this: World) {
  assertProblems(this, [{ field: 'pecot-status', code: 'missing-field' }])
  assertMessage(this, /add a rename change from pecot-workflow-acme to pecot-status/u)
})

Then(/^利用者の承認の後に削除できる欄として、`([\w-]+)` (?:だけ)?が返される$/u, function (this: World, name: string) {
  assert.deepEqual(deletableOf(this), [name])
  assert.match(stateOf(this).results[0]?.content[0]?.text ?? '', APPROVAL)
})

Then('`Status` が既にあるため、作成できないと判定される', function (this: World) {
  assertProblems(this, [{ field: 'changes[0]', code: 'already-exists' }])
})

Then('`Priority` がボードに無いため、名前を変更できないと判定される', function (this: World) {
  assertProblems(this, [{ field: 'changes[0]', code: 'not-found' }])
})

Then(/^(続きのページ|欄の一覧)を読み取るように案内される$/u, function (this: World, target: string) {
  assertProblems(this, [{ field: 'reads.fields', code: 'read-required' }])
  assertMessage(this, target === '続きのページ' ? /has a next page/u : /list_project_fields/u)
})

Then('`pecot-status` の作成は案内されない', function (this: World) {
  assert.ok(problemsOf(this).every(problem => problem.field !== 'pecot-status'))
})

Then('削除できる欄は返されない', function (this: World) {
  assert.equal(deletableOf(this), undefined)
})
