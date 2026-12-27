/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World とボードの状態を書き換える */
/* eslint-disable security/detect-unsafe-regex -- step の文だけと比べる */
// Scenario のボードのカードと Issue を用意し、board-sync の action が変更した結果を確認する step
import { Given, Then, type World } from '@cucumber/cucumber'
import { parse } from 'yaml'
import { z } from 'zod'

import { addCard, boardOf, boardRunOf, boardScenarioOf, cardOf, factsOf } from '../../support/board.js'
import type { Board, BoardChange, BoardScenario, Card } from '../../support/board.js'

const ARCHIVED_KEPT = 20
const WITH = z.record(z.string(), z.coerce.string())

type Apply = (scenario: BoardScenario, groups: readonly string[]) => void

function expectEqual(what: string, actual: unknown, expected: unknown): void {
  const [actualText, expectedText] = [JSON.stringify(actual), JSON.stringify(expected)]
  if (actualText !== expectedText) throw new Error(`${what}が期待結果と違います。期待結果: ${expectedText}、実際: ${actualText}`)
}

function numberAt(groups: readonly string[], index: number): number {
  return Number(groups.at(index))
}

// 文に当たる最初の形を適用する。どの形にも当たらない文は、用意の仕方が決まっていない
function applyFirst(forms: readonly (readonly [RegExp, Apply])[], scenario: BoardScenario, text: string): void {
  for (const [pattern, apply] of forms) {
    const matched = pattern.exec(text)
    if (matched === null) continue
    apply(scenario, matched.slice(1))
    return
  }
  throw new Error(`用意の仕方が決まっていない前提です: ${text}`)
}

// Given

// 「#N は…」の「は…」
const ISSUE_STATES: readonly (readonly [RegExp, (scenario: BoardScenario, number: number) => void])[] = [
  [/^は、マージされた PR で閉じられている$/u, (scenario, number) => {
    Object.assign(factsOf(scenario, number), { state: 'CLOSED', pullRequests: [{ number: number * 10, state: 'MERGED' }] })
  }],
  [/^は、マージされた PR が無いまま閉じられている$/u, (scenario, number) => {
    Object.assign(factsOf(scenario, number), { state: 'CLOSED', pullRequests: [] })
  }],
  [/^は開いていて、開発ブランチへの開いた PR が 1 つある$/u, (scenario, number) => {
    const branch = `feat/${String(number)}`
    Object.assign(factsOf(scenario, number), { state: 'OPEN', branch, pullRequests: [{ number: number * 10, state: 'OPEN', head: branch, base: 'main' }] })
  }],
  [/^は(?:開いている|開いていて、ブランチと PR は無い|開き直されていて、ブランチと PR は無い)$/u, (scenario, number) => {
    Object.assign(factsOf(scenario, number), { state: 'OPEN', branch: undefined, pullRequests: [] })
  }],
]

function setIssueState(scenario: BoardScenario, number: number, text: string): void {
  applyFirst(ISSUE_STATES.map(([pattern, apply]) => [pattern, (target) => {
    apply(target, number)
  }]), scenario, text)
}

function requireUntouched(scenario: BoardScenario, number: number, hasNoPrerequisites: boolean): void {
  const { branch, pullRequests } = factsOf(scenario, number)
  const prerequisites = hasNoPrerequisites ? cardOf(scenario, number).blockedBy : []
  if (branch !== undefined || pullRequests.length > 0 || prerequisites.length > 0) throw new Error(`#${String(number)} に、前提・ブランチ・PR のどれかがあります`)
}

// 「#N …」の文
const ISSUE_FACTS: readonly (readonly [RegExp, Apply])[] = [
  [/^#(\d+)(?: と #(\d+))? に、?(前提・)?ブランチ(?:と|・) ?PR は無い$/u, (scenario, groups) => {
    const numbers = [groups.at(0), groups.at(1)].filter(group => group !== undefined).map(Number)
    for (const number of numbers) requireUntouched(scenario, number, groups.at(2) !== undefined)
  }],
  [/^#(\d+) に前提は無い$/u, (scenario, groups) => {
    expectEqual('前提', cardOf(scenario, numberAt(groups, 0)).blockedBy, [])
  }],
  [/^#(\d+) にブランチ `(.+)` がある$/u, (scenario, groups) => {
    factsOf(scenario, numberAt(groups, 0)).branch = groups.at(1)
  }],
  [/^#(\d+) の Status は (.+) になっている$/u, (scenario, groups) => {
    cardOf(scenario, numberAt(groups, 0)).status = groups.at(1)
  }],
  [/^#(\d+) の前提に Issue #(\d+) が追加されている$/u, (scenario, groups) => {
    cardOf(scenario, numberAt(groups, 0)).blockedBy.push(numberAt(groups, 1))
  }],
  [/^#(\d+) の前提の Issue #(\d+) (は.+)$/u, (scenario, groups) => {
    const prerequisite = numberAt(groups, 1)
    const card = cardOf(scenario, numberAt(groups, 0))
    if (!card.blockedBy.includes(prerequisite)) card.blockedBy.push(prerequisite)
    setIssueState(scenario, prerequisite, groups.at(2) ?? '')
  }],
  [/^#(\d+) (は.+)$/u, (scenario, groups) => {
    setIssueState(scenario, numberAt(groups, 0), groups.at(1) ?? '')
  }],
]

function archivedCards(scenario: BoardScenario, board: Board, count: number): void {
  for (let index = 0; index < count; index += 1) {
    const number = 100 + index
    addCard(scenario, board, 'Archived', number, { updatedAt: `2026-02-${String(index + 1).padStart(2, '0')}T00:00:00Z` })
    factsOf(scenario, number).state = 'CLOSED'
  }
}

type Place = (scenario: BoardScenario, board: Board, column: string, groups: readonly string[]) => void

// 「ボードの <列> の列に…」の「…」
const PLACEMENTS: readonly (readonly [RegExp, Place])[] = [
  [/^カードが (\d+) 件ある$/u, (scenario, board, _column, groups) => {
    archivedCards(scenario, board, numberAt(groups, 0))
  }],
  [/^PR #(\d+) のカード、題が `\[Tracker\]` から始まる Issue #(\d+)、sub-issue がある Epic の Issue #(\d+) がある$/u, (scenario, board, column, groups) => {
    addCard(scenario, board, column, numberAt(groups, 0), { kind: 'pull-request' })
    addCard(scenario, board, column, numberAt(groups, 1), { title: '[Tracker] 追跡' })
    addCard(scenario, board, column, numberAt(groups, 2), { issueType: 'Epic', subIssues: 2 })
  }],
  [/^Issue #(\d+) だけを前提とする Issue #(\d+) がある$/u, (scenario, board, column, groups) => {
    addCard(scenario, board, column, numberAt(groups, 1)).blockedBy.push(numberAt(groups, 0))
  }],
  [/^開いた前提を待つ Issue #(\d+) がある$/u, (scenario, board, column, groups) => {
    addCard(scenario, board, column, numberAt(groups, 0)).blockedBy.push(9)
  }],
  [/^前提の無い Issue #(\d+) がある$/u, (scenario, board, column, groups) => {
    addCard(scenario, board, column, numberAt(groups, 0))
  }],
  [/^Issue #(\d+) と #(\d+) があり、#\1 は #\2 を前提とし、#\2 は #\1 を前提としている$/u, (scenario, board, column, groups) => {
    const [first, second] = [numberAt(groups, 0), numberAt(groups, 1)]
    addCard(scenario, board, column, first).blockedBy.push(second)
    addCard(scenario, board, column, second).blockedBy.push(first)
  }],
  [/^(?:`acme\/(\w+)` の )?Issue #(\d+) があり、(#.+)$/u, (scenario, board, column, groups) => {
    const repository = groups.at(0)
    addCard(scenario, board, column, numberAt(groups, 1), repository === undefined ? {} : { repository })
    applyFirst(ISSUE_FACTS, scenario, groups.at(2) ?? '')
  }],
]

Given(/^(?:`(\w+)` の|その設定の)?ボードの (\w+) の列に[、 ](.+)$/u, function (this: World, name: string | null, column: string, text: string) {
  const scenario = boardScenarioOf(this)
  const board = boardOf(scenario, name ?? undefined)
  applyFirst(PLACEMENTS.map(([pattern, place]) => [pattern, (target, groups) => {
    place(target, board, column, groups)
  }]), scenario, text)
})

Given(/^(#\d+(?: と #\d+)? (?:に.+|の前提.+|の Status は .+|は(?! \w+ の列に).+))$/u, function (this: World, text: string) {
  applyFirst(ISSUE_FACTS, boardScenarioOf(this), text)
})

Given('ボードに、#{int} と前提の関係の無い Issue #{int} がある', function (this: World, _other: number, number: number) {
  const scenario = boardScenarioOf(this)
  addCard(scenario, boardOf(scenario), 'Active', number)
  factsOf(scenario, number).branch = `feat/${String(number)}`
})

Given(/^利用者が `pecot-board-sync\.yml` を手動で起動し、#\d+ が \w+ の列に移動している$/u, function (this: World) {
  boardScenarioOf(this).earlierRuns = 1
})

Given('プロジェクトの設定の `repositories` が、`acme\\/demo`、`acme\\/other` の順に並んでいる', function (this: World) {
  boardScenarioOf(this).repositories.push({ name: 'other', developBranch: 'main' })
})

Given('プロジェクトの設定に、`acme\\/{word}` の `develop_branch` が設定されていない', function (this: World, name: string) {
  for (const repository of boardScenarioOf(this).repositories) {
    if (repository.name === name) repository.developBranch = undefined
  }
})

Given('GitHub が、#{int} のカードの変更の要求にエラーを返す', function (this: World, number: number) {
  const scenario = boardScenarioOf(this)
  scenario.rejected.push({ operation: 'UpdateProjectItemField', itemId: cardOf(scenario, number).id })
})

function archivedOldestFirst(board: Board): Card[] {
  return board.cards.filter(card => card.column === 'Archived').toSorted((first, second) => first.updatedAt.localeCompare(second.updatedAt))
}

Given('GitHub が、削除の対象の {int} 件のうち 1 件の削除の要求にエラーを返す', function (this: World, count: number) {
  const scenario = boardScenarioOf(this)
  const archived = archivedOldestFirst(boardOf(scenario))
  expectEqual('削除の対象の件数', archived.length - ARCHIVED_KEPT, count)
  scenario.rejected.push({ operation: 'DeleteProjectItem', itemId: archived.at(0)?.id ?? '' })
})

Given('GitHub が、ボードのカードの一覧の要求にエラーを返す', function (this: World) {
  boardScenarioOf(this).rejected.push({ operation: 'ListProjectItems' })
})

Given('利用者のリポジトリに、プロジェクトの設定 `{word}` と `{word}` があり、アクティブな設定は `{word}` になっている', function (this: World, first: string, second: string, active: string) {
  const scenario = boardScenarioOf(this)
  scenario.boards = [first, second].map((name, index) => ({ name, projectId: `PVT_${name}`, number: index + 1, cards: [] }))
  scenario.active = active
})

Given('`{word}` と `{word}` のボードの Blocked の列に、前提・ブランチ・PR の無い Issue が 1 件ずつある', function (this: World, first: string, second: string) {
  const scenario = boardScenarioOf(this)
  for (const [index, name] of [first, second].entries()) addCard(scenario, boardOf(scenario, name), 'Blocked', 4 + index)
})

Given('利用者のリポジトリに、プロジェクトの設定が 1 つだけあり、アクティブな設定は無い', function (this: World) {
  const scenario = boardScenarioOf(this)
  expectEqual('プロジェクトの設定とアクティブな設定', [scenario.boards.length, scenario.active], [1, undefined])
})

Given(/^利用者が作成したワークフローは、board-sync の action に `(.+)` を指定している$/u, function (this: World, line: string) {
  boardScenarioOf(this).with = WITH.parse(parse(line))
})

// Then

function changesOf(world: World, kind: BoardChange['kind'], card?: Card): BoardChange[] {
  return boardRunOf(world).changes.filter(change => change.kind === kind && (card === undefined || change.itemId === card.id))
}

function requireMoved(world: World, card: Card, column: string): void {
  const moves = changesOf(world, 'column', card).map(({ value, isRejected }) => [value, isRejected])
  expectEqual(`#${String(card.number)} の列の変更の要求`, moves, [[column, false]])
  expectEqual(`#${String(card.number)} の列`, card.column, column)
}

function requireStaying(world: World, card: Card, column: string): void {
  expectEqual(`#${String(card.number)} の列の変更の要求`, changesOf(world, 'column', card), [])
  expectEqual(`#${String(card.number)} の列`, card.column, column)
}

Then(/^(?:`(\w+)` のボードで、)?#(\d+)(?: と #(\d+))? が (\w+) の列に移動する$/u, function (this: World, name: string | null, first: string, second: string | null, column: string) {
  const scenario = boardScenarioOf(this)
  const board = boardOf(scenario, name ?? undefined)
  const numbers = [first, second].filter(each => each !== null).map(Number)
  for (const number of numbers) {
    const card = board.cards.find(each => each.number === number)
    if (card === undefined) throw new Error(`ボードにカードの無い Issue です: #${String(number)}`)
    requireMoved(this, card, column)
  }
})

Then('`{word}` のボードの Issue が {word} の列に移動する', function (this: World, name: string, column: string) {
  const scenario = boardScenarioOf(this)
  for (const card of boardOf(scenario, name).cards) requireMoved(this, card, column)
})

Then(/^#(\d+) は (\w+) の列に残(る|り、Status も変更されない)$/u, function (this: World, number: string, column: string, rest: string) {
  const card = cardOf(boardScenarioOf(this), Number(number))
  requireStaying(this, card, column)
  if (rest !== 'る') expectEqual(`#${number} の Status の変更の要求`, changesOf(this, 'status', card), [])
})

Then('{int} つのカードは {word} の列に残る', function (this: World, count: number, column: string) {
  const { cards } = boardOf(boardScenarioOf(this))
  expectEqual('カードの件数', cards.length, count)
  for (const card of cards) requireStaying(this, card, column)
})

Then(/^#(\d+) の Status が (.+) になる$/u, function (this: World, number: string, status: string) {
  const card = cardOf(boardScenarioOf(this), Number(number))
  expectEqual(`#${number} の Status の変更の要求`, changesOf(this, 'status', card).map(({ value, isRejected }) => [value, isRejected]), [[status, false]])
})

Then('ボードのカードは変更されない', function (this: World) {
  expectEqual('ボードの変更の要求', boardRunOf(this).changes, [])
})

Then('`{word}` のボードは変更されない', function (this: World, name: string) {
  const { projectId } = boardOf(boardScenarioOf(this), name)
  expectEqual(`${name} のボードの変更の要求`, boardRunOf(this).changes.filter(change => change.projectId === projectId), [])
})

function logLines(world: World): string[] {
  return boardRunOf(world).log.split('\n')
}

Then(/^ログに `(.+)` が出力される$/u, function (this: World, line: string) {
  const lines = logLines(this)
  if (!lines.includes(line)) throw new Error(`board-sync の action のログに、${line} の行がありません: ${lines.join(' / ')}`)
})

Then(/^ログに、`(.+)` から始まる行が出力される$/u, function (this: World, start: string) {
  const lines = logLines(this)
  if (lines.every(line => !line.startsWith(start))) throw new Error(`board-sync の action のログに、${start} から始まる行がありません: ${lines.join(' / ')}`)
})

Then(/^board-sync の step は(成功|失敗)する$/u, function (this: World, result: string) {
  expectEqual('board-sync の step の結果', boardRunOf(this).outcome, result === '成功' ? 'success' : 'failure')
})

function deletedIds(world: World): string[] {
  return changesOf(world, 'deletion').filter(change => !change.isRejected).map(change => change.itemId).toSorted((first, second) => first.localeCompare(second))
}

Then('{int} 件のカードがボードから削除される', function (this: World, count: number) {
  expectEqual('削除されたカードの件数', deletedIds(this).length, count)
})

// 更新日時の古い順に用意したカードの ID は、PVTI_100 から始まる
Then('カードの更新日時の古い {int} 件が、ボードから削除される', function (this: World, count: number) {
  const oldest = Array.from({ length: count }, (_unused, index) => `PVTI_${String(100 + index)}`)
  expectEqual('削除されたカード', deletedIds(this), oldest)
})

Then(/^\d+ 件の Issue は、リポジトリに残る$/u, function (this: World) {
  expectEqual('Issue を変更する要求', boardRunOf(this).others, [])
})

Then('Archived の列のカードは {int} 件のまま残る', function (this: World, count: number) {
  expectEqual('カードの削除の要求', changesOf(this, 'deletion'), [])
  const board = boardOf(boardScenarioOf(this))
  expectEqual('Archived の列のカードの件数', archivedOldestFirst(board).length, count)
})
