/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World とボードの状態を書き換える */
/* eslint-disable security/detect-unsafe-regex -- step の文だけと比べる */
// Scenario のボードのカードと Issue を用意し、board-sync の action が変更した結果を確認する step
import { Before, Given, Then, When, type World } from '@cucumber/cucumber'

import { requireArchivedIssue } from '../../../../../tools/scenario-runs/src/cucumber-github/workflows.js'
import { addCard, boardOf, boardRunOf, boardScenarioOf, cardOf, factsOf, onlyCard } from '../../support/board.js'
import type { Board, BoardChange, BoardScenario, Card } from '../../support/board.js'
import { createErrorReply, errorReplyOf, failureOf } from '../../support/github-errors.js'
import type { Failure } from '../../support/github-errors.js'
import { issueNumbersIn } from '../../support/issue-numbers.js'
import { stepLogOf } from '../../support/step-log.js'
import { sandboxWorldOf } from '../../support/test-methods.js'
import { stateOf } from './workflow-runs.js'

const ARCHIVED_KEPT = 20
const SECOND = 1000
const HOUR_SECONDS = 3600
// 要求への応答から action の受信までの時間と、秒未満の切り上げの差
const TIME_TOLERANCE_MILLISECONDS = 5 * SECOND

function expectEqual(what: string, actual: unknown, expected: unknown): void {
  const [actualText, expectedText] = [JSON.stringify(actual), JSON.stringify(expected)]
  if (actualText !== expectedText) throw new Error(`${what}が期待結果と違います。期待結果: ${expectedText}、実際: ${actualText}`)
}

// 番号を書かない Issue の番号。列ごとに変えて、記録で列を区別できるようにする
const ONLY_ISSUE = new Map([['Ready', 1], ['Active', 2], ['In Review', 3], ['Blocked', 4], ['Backlog', 7], ['Pending', 8]])
const [PULL_REQUEST_CARD, TRACKER_CARD, EPIC_CARD] = [10, 11, 12]
const UNSTARTED_PREREQUISITE = 9

function onlyNumberOf(column: string): number {
  const number = ONLY_ISSUE.get(column)
  if (number === undefined) throw new Error(`Issue の番号が決まっていない列です: ${column}`)
  return number
}

// Given

Given(/^ボードの (\w+) の列に、Issue (#\d+(?:(?: と |・)#\d+)*) がある$/u, function (this: World, column: string, issues: string) {
  const scenario = boardScenarioOf(this)
  for (const number of issueNumbersIn(issues)) addCard(scenario, boardOf(scenario), column, number)
})

Given(/^ボードの (\w+) の列に、`acme\/(\w+)` の Issue #(\d+) がある$/u, function (this: World, column: string, repository: string, number: number) {
  const scenario = boardScenarioOf(this)
  addCard(scenario, boardOf(scenario), column, number, { repository })
})

Given(/^(?:`(\w+)` の)?ボードの (\w+(?: \w+)?) の列に、(?:前提・ブランチ・PR の無い |前提の無い )?Issue がある$/u, function (this: World, name: string | null, column: string) {
  const scenario = boardScenarioOf(this)
  addCard(scenario, boardOf(scenario, name ?? undefined), column, onlyNumberOf(column))
})

Given('ボードの {word} の列に、PR・Tracker・Epic のカードがある', function (this: World, column: string) {
  const scenario = boardScenarioOf(this)
  const board = boardOf(scenario)
  addCard(scenario, board, column, PULL_REQUEST_CARD, { kind: 'pull-request' })
  addCard(scenario, board, column, TRACKER_CARD, { title: '[Tracker] 追跡' })
  addCard(scenario, board, column, EPIC_CARD, { issueType: 'Epic', subIssues: 2 })
})

Given('ボードの {word} の列に、カードが {int} 件ある', function (this: World, column: string, count: number) {
  const scenario = boardScenarioOf(this)
  const board = boardOf(scenario)
  for (let index = 0; index < count; index += 1) {
    const number = 100 + index
    addCard(scenario, board, column, number, { updatedAt: `2026-02-${String(index + 1).padStart(2, '0')}T00:00:00Z` })
    factsOf(scenario, number).state = 'CLOSED'
  }
})

function requireUntouched(scenario: BoardScenario, number: number, hasNoPrerequisites: boolean): void {
  const { branch, pullRequests } = factsOf(scenario, number)
  const prerequisites = hasNoPrerequisites ? cardOf(scenario, number).blockedBy : []
  if (branch !== undefined || pullRequests.length > 0 || prerequisites.length > 0) throw new Error(`#${String(number)} に、前提・ブランチ・PR のどれかがあります`)
}

Given(/^(#\d+(?:(?: と |・)#\d+)*) に、(前提・)?ブランチ(?:と |・)PR は無い$/u, function (this: World, issues: string, prerequisites: string | null) {
  for (const number of issueNumbersIn(issues)) requireUntouched(boardScenarioOf(this), number, prerequisites !== null)
})

Given('Tracker と Epic に、前提・ブランチ・PR は無い', function (this: World) {
  for (const number of [TRACKER_CARD, EPIC_CARD]) requireUntouched(boardScenarioOf(this), number, true)
})

Given(/^ボードの (\w+) の列に、前提の Issue が設定された `(\w+)\/(\w+)` の Issue がある$/u, function (this: World, column: string, owner: string, repository: string) {
  const scenario = boardScenarioOf(this)
  addCard(scenario, boardOf(scenario), column, onlyNumberOf(column), { owner, repository }).blockedBy.push(UNSTARTED_PREREQUISITE)
})

Given('前提の Issue が開いていて、PR が無い', function (this: World) {
  Object.assign(factsOf(boardScenarioOf(this), UNSTARTED_PREREQUISITE), { state: 'OPEN', branch: undefined, pullRequests: [] })
})

function addPrerequisite(scenario: BoardScenario, issues: string, prerequisite: number): void {
  for (const number of issueNumbersIn(issues)) cardOf(scenario, number).blockedBy.push(prerequisite)
}

Given(/^(#\d+(?:・#\d+)*) は、#(\d+) を前提としている$/u, function (this: World, issues: string, prerequisite: number) {
  addPrerequisite(boardScenarioOf(this), issues, prerequisite)
})

Given(/^(#\d+(?:・#\d+)*) は、着手されていない Issue を前提としている$/u, function (this: World, issues: string) {
  addPrerequisite(boardScenarioOf(this), issues, UNSTARTED_PREREQUISITE)
})

Given('#{int} の前提に、#{int} が追加された', function (this: World, number: number, prerequisite: number) {
  addPrerequisite(boardScenarioOf(this), `#${String(number)}`, prerequisite)
})

Given('#{int} と #{int} は、互いを前提としている', function (this: World, first: number, second: number) {
  const scenario = boardScenarioOf(this)
  addPrerequisite(scenario, `#${String(first)}`, second)
  addPrerequisite(scenario, `#${String(second)}`, first)
})

Given('#{int} は、マージされた PR で閉じられている', function (this: World, number: number) {
  Object.assign(factsOf(boardScenarioOf(this), number), { state: 'CLOSED', pullRequests: [{ number: number * 10, state: 'MERGED' }] })
})

Given(/^#(\d+) は閉じられていて、その PR が `([\w/-]+)` へマージされている$/u, function (this: World, number: number, base: string) {
  Object.assign(factsOf(boardScenarioOf(this), number), { state: 'CLOSED', pullRequests: [{ number: number * 10, state: 'MERGED', base }] })
})

Given(/^`([\w/-]+)` は、開発ブランチの `main` へマージされていない$/u, function (this: World, branch: string) {
  boardScenarioOf(this).branchPullRequests.set(branch, [])
})

Given('#{int} は、マージされた PR の無いまま閉じられている', function (this: World, number: number) {
  Object.assign(factsOf(boardScenarioOf(this), number), { state: 'CLOSED', pullRequests: [] })
})

Given('その Issue は、PR のマージで閉じられている', function (this: World) {
  const scenario = boardScenarioOf(this)
  const { number } = onlyCard(scenario)
  Object.assign(factsOf(scenario, number), { state: 'CLOSED', pullRequests: [{ number: number * 10, state: 'MERGED' }] })
})

Given('#{int} の PR が、レビュー中になっている', function (this: World, number: number) {
  const branch = `feat/${String(number)}`
  Object.assign(factsOf(boardScenarioOf(this), number), { state: 'OPEN', branch, pullRequests: [{ number: number * 10, state: 'OPEN', head: branch, base: 'main' }] })
})

Given(/^#(\d+) は、(?:着手されていない|開き直された)$/u, function (this: World, number: number) {
  Object.assign(factsOf(boardScenarioOf(this), number), { state: 'OPEN', branch: undefined, pullRequests: [] })
})

Given('#{int} に、ブランチがある', function (this: World, number: number) {
  factsOf(boardScenarioOf(this), number).branch = `feat/${String(number)}`
})

Given('その Issue に、ブランチがある', function (this: World) {
  const scenario = boardScenarioOf(this)
  const { number } = onlyCard(scenario)
  factsOf(scenario, number).branch = `feat/${String(number)}`
})

Given(/^#(\d+) の Status は、(.+) になっている$/u, function (this: World, number: number, status: string) {
  cardOf(boardScenarioOf(this), number).status = status
})

Given('ボードの同期で、その Issue が Ready の列に移動した', function (this: World) {
  boardScenarioOf(this).earlierRuns = 1
})

Given('プロジェクトの設定に、`acme\\/demo` と `acme\\/other` のリポが、この順に登録されている', function (this: World) {
  boardScenarioOf(this).repositories.push({ name: 'other', developBranch: 'main' })
})

Given('設定ファイルに、開発ブランチが `main` の `acme\\/demo` が登録されている', function (this: World) {
  expectEqual('登録されたリポジトリ', boardScenarioOf(this).repositories, [{ name: 'demo', developBranch: 'main' }])
})

Given('プロジェクトの設定に、`acme\\/{word}` の開発ブランチが無い', function (this: World, name: string) {
  for (const repository of boardScenarioOf(this).repositories) {
    if (repository.name === name) repository.developBranch = undefined
  }
})

function rejectCard(world: World, operation: string, card: Card, failure: Failure, times?: number): void {
  boardScenarioOf(world).rejected.push({ operation, itemId: card.id, reply: createErrorReply(world, failure), ...(times !== undefined && { times }) })
}

const CHANGE = 'UpdateProjectItemField'
const GITHUB_OPS_WORKFLOW = 'pecot-github-ops.yml'
const DELETION = 'DeleteProjectItem'

Given('GitHub が、カードの変更を「{}」のエラーで拒否する', function (this: World, message: string) {
  rejectCard(this, CHANGE, onlyCard(boardScenarioOf(this)), failureOf(message))
})

Given(/^GitHub が、(?:`acme\/\w+` の )?#(\d+) のカードの(変更|削除)を「(.+)」のエラーで拒否する$/u, function (this: World, number: number, change: string, message: string) {
  rejectCard(this, change === '変更' ? CHANGE : DELETION, cardOf(boardScenarioOf(this), number), failureOf(message))
})

Given('GitHub が、カードの変更の 1 回目の要求にだけ、「{}」のエラーを返す', function (this: World, message: string) {
  rejectCard(this, CHANGE, onlyCard(boardScenarioOf(this)), failureOf(message), 1)
})

Given('GitHub が、カードの変更の 1 回目の要求にだけ応答せず、接続を切断する', function (this: World) {
  rejectCard(this, CHANGE, onlyCard(boardScenarioOf(this)), 'disconnect', 1)
})

Given('GitHub が、#{int} の前提の読み取りを「{}」のエラーで拒否する', function (this: World, number: number, message: string) {
  boardScenarioOf(this).rejected.push({ operation: 'GetIssuePrerequisites', number, reply: createErrorReply(this, failureOf(message)) })
})

// 状態コードが 200 でないエラーでも、残りの要求を送信しないことを確認する
Given('GitHub が、カードの削除を「{}」のエラーで拒否する', function (this: World, message: string) {
  boardScenarioOf(this).rejected.push({ operation: DELETION, reply: createErrorReply(this, failureOf(`403 ${message}`)) })
})

Given('GitHub が、ボードの読み取りを「{}」のエラーで拒否する', function (this: World, message: string) {
  boardScenarioOf(this).rejected.push({ operation: 'ListProjectItems', reply: createErrorReply(this, failureOf(message)) })
})

Given('GitHub が、カードの一覧の 1 回目の要求にだけ、502 のエラーを返す', function (this: World) {
  boardScenarioOf(this).rejected.push({ operation: 'ListProjectItems', reply: createErrorReply(this, 'bad-gateway'), times: 1 })
})

Given(/^GitHub の(?: GraphQL API の)?レート制限の残りが (\d+) になっている$/u, function (this: World, remaining: number) {
  if (stateOf(this).workflow?.name === GITHUB_OPS_WORKFLOW) stateOf(this).remaining.graphql = remaining
  else boardScenarioOf(this).rateLimit.remaining = remaining
})

Given(/^そのレート制限の解除の時刻が (\S+Z) になっている$/u, function (this: World, time: string) {
  boardScenarioOf(this).rateLimit.reset = Date.parse(time) / SECOND
})

function archivedOldestFirst(board: Board): Card[] {
  return board.cards.filter(card => card.column === 'Archived').toSorted((first, second) => first.updatedAt.localeCompare(second.updatedAt))
}

// 削除の対象のカード。更新日時の古い順
function pruneTargets(scenario: BoardScenario): Card[] {
  return archivedOldestFirst(boardOf(scenario)).slice(0, -ARCHIVED_KEPT)
}

Given('GitHub が、削除の対象の {int} 件のうち 1 件の削除を「{}」のエラーで拒否する', function (this: World, count: number, message: string) {
  const targets = pruneTargets(boardScenarioOf(this))
  expectEqual('削除の対象の件数', targets.length, count)
  const [target] = targets
  if (target !== undefined) rejectCard(this, DELETION, target, failureOf(message))
})

Given(/^\d+ 件のうち、(?:`acme\/(\w+)` の )?#(\d+) と (?:`acme\/(\w+)` の )?#(\d+) のカードの更新日時が最も古い$/u, function (this: World, firstRepository: string | null, first: number, secondRepository: string | null, second: number) {
  const scenario = boardScenarioOf(this)
  const oldest = pruneTargets(scenario).map(card => card.number)
  expectEqual('更新日時の最も古いカード', oldest, [first, second])
  cardOf(scenario, first).repository = firstRepository ?? 'demo'
  cardOf(scenario, second).repository = secondRepository ?? 'demo'
})

Given('利用者のリポに、プロジェクトの設定 `{word}` と `{word}` がある', function (this: World, first: string, second: string) {
  boardScenarioOf(this).boards = [first, second].map((name, index) => ({ name, projectId: `PVT_${name}`, number: index + 1, cards: [] }))
})

Given('アクティブな設定は、`{word}` になっている', function (this: World, active: string) {
  boardScenarioOf(this).active = active
})

Given('`{word}` と `{word}` のボードの {word} の列に、前提・ブランチ・PR の無い Issue が 1 件ずつある', function (this: World, first: string, second: string, column: string) {
  const scenario = boardScenarioOf(this)
  for (const [index, name] of [first, second].entries()) addCard(scenario, boardOf(scenario, name), column, onlyNumberOf(column) + index)
})

Given('利用者のリポに、プロジェクトの設定が 1 つだけある', function (this: World) {
  expectEqual('プロジェクトの設定の件数', boardScenarioOf(this).boards.length, 1)
})

Given('アクティブな設定は無い', function (this: World) {
  expectEqual('アクティブな設定', boardScenarioOf(this).active, undefined)
})

Given('利用者のワークフローは、`project` に `{word}` を指定している', function (this: World, project: string) {
  boardScenarioOf(this).with = { project }
})

Given('利用者のワークフローは、ボードを変更しない実行を指定している', function (this: World) {
  boardScenarioOf(this).with = { 'dry-run': 'true' }
})

// When

const OTHER_SYNC = /^実行中に、別の同期が、削除の対象の \d+ 件のうち 1 件をボードから削除する$/u
// 更新日時の最も古いカード
const DELETED_BY_OTHER = 'PVTI_100'

// 別の同期は action の実行の途中に起きるので、action を起動する step より前に、サーバのテストダブルに渡す
Before({ name: '別の同期が削除するカードを決める' }, function (this: World, { pickle }) {
  if (pickle.steps.some(step => OTHER_SYNC.test(step.text))) boardScenarioOf(this).deletedByOther = DELETED_BY_OTHER
})

When('実行中に、別の同期が、削除の対象の {int} 件のうち 1 件をボードから削除する', function (this: World, count: number) {
  const deletions = changesOf(this, 'deletion')
  expectEqual('削除の対象の件数', new Set(deletions.map(change => change.itemId)).size, count)
  expectEqual('別の同期が削除したカードの削除の結果', deletions.filter(change => change.itemId === DELETED_BY_OTHER).map(change => change.isRejected), [true])
})

// Then

function changesOf(world: World, kind: BoardChange['kind'], card?: Card): BoardChange[] {
  return boardRunOf(world).changes.filter(change => change.kind === kind && (card === undefined || change.itemId === card.id))
}

// GitHub がエラーを返した要求を除く、変更の要求
function acceptedOf(world: World, kind: BoardChange['kind'], card?: Card): BoardChange[] {
  return changesOf(world, kind, card).filter(change => !change.isRejected)
}

function requireMoved(world: World, card: Card, column: string): void {
  expectEqual(`#${String(card.number)} の列の変更の要求`, acceptedOf(world, 'column', card).map(change => change.value), [column])
  expectEqual(`#${String(card.number)} の列`, card.column, column)
}

function requireStaying(world: World, card: Card, column: string): void {
  expectEqual(`#${String(card.number)} の列の変更の要求`, acceptedOf(world, 'column', card), [])
  expectEqual(`#${String(card.number)} の列`, card.column, column)
}

Then(/^(#\d+(?: と #\d+)?) が (\w+) の列に移動する$/u, function (this: World, issues: string, column: string) {
  for (const number of issueNumbersIn(issues)) requireMoved(this, cardOf(boardScenarioOf(this), number), column)
})

Then(/^`(\w+)\/(\w+)` の Issue が、(\w+) の列に移動する$/u, function (this: World, owner: string, repository: string, column: string) {
  const card = onlyCard(boardScenarioOf(this))
  expectEqual('カードのリポジトリ', [card.owner, card.repository], [owner, repository])
  requireMoved(this, card, column)
})

Then('その Issue が、{word} の列に移動する', function (this: World, column: string) {
  requireMoved(this, onlyCard(boardScenarioOf(this)), column)
})

Then('`{word}` のボードの Issue が、{word} の列に移動する', function (this: World, name: string, column: string) {
  const { cards } = boardOf(boardScenarioOf(this), name)
  if (cards.length === 0) throw new Error(`${name} のボードにカードがありません`)
  for (const card of cards) requireMoved(this, card, column)
})

Then(/^(#\d+(?: と #\d+)?) は、(\w+) の列に残る$/u, function (this: World, issues: string, column: string) {
  for (const number of issueNumbersIn(issues)) requireStaying(this, cardOf(boardScenarioOf(this), number), column)
})

Then(/^その Issue は、(\w+(?: \w+)?) の列に残る$/u, function (this: World, column: string) {
  requireStaying(this, onlyCard(boardScenarioOf(this)), column)
})

Then('{int} つのカードは、{word} の列に残る', function (this: World, count: number, column: string) {
  const { cards } = boardOf(boardScenarioOf(this))
  expectEqual('カードの件数', cards.length, count)
  for (const card of cards) requireStaying(this, card, column)
})

Then('#{int} の Status は変更されない', function (this: World, number: number) {
  const card = cardOf(boardScenarioOf(this), number)
  expectEqual(`#${String(number)} の Status の変更の要求`, changesOf(this, 'status', card), [])
})

Then(/^#(\d+) の Status が (.+) になる$/u, function (this: World, number: number, status: string) {
  const card = cardOf(boardScenarioOf(this), number)
  expectEqual(`#${String(number)} の Status の変更の要求`, changesOf(this, 'status', card).map(({ value, isRejected }) => [value, isRejected]), [[status, false]])
})

Then('GitHub が、カードの変更の要求を {int} 回受信する', function (this: World, count: number) {
  const { number } = onlyCard(boardScenarioOf(this))
  expectEqual(`#${String(number)} の変更の要求の回数`, changesOf(this, 'column').length, count)
})

Then('ボードのカードは変更されない', function (this: World) {
  expectEqual('ボードの変更の要求', boardRunOf(this).changes, [])
})

Then('`{word}` のボードは変更されない', function (this: World, name: string) {
  const { projectId } = boardOf(boardScenarioOf(this), name)
  expectEqual(`${name} のボードの変更の要求`, boardRunOf(this).changes.filter(change => change.projectId === projectId), [])
})

function logLines(world: World): string[] {
  return stepLogOf(world).split('\n')
}

Then(/^ログに `(.+)` が出力される$/u, function (this: World, line: string) {
  const lines = logLines(this)
  if (!lines.includes(line)) throw new Error(`ログに、${line} の行がありません: ${lines.join(' / ')}`)
})

Then('ログに、誤りのある項目の名前 `{word}` が出力される', function (this: World, name: string) {
  const log = stepLogOf(this)
  if (!log.includes(name)) throw new Error(`ログに、項目の名前 ${name} がありません: ${log}`)
})

// 直前の「から始まる行が出力される」の step で見つけた行
const FOUND_LINES = new WeakMap<World, string>()

Then(/^ログに、`(.+)` から始まる行が出力される$/u, function (this: World, start: string) {
  const lines = logLines(this)
  const found = lines.find(line => line.startsWith(start))
  if (found === undefined) throw new Error(`ログに、${start} から始まる行がありません: ${lines.join(' / ')}`)
  FOUND_LINES.set(this, found)
})

Then(/^その行に、(?:「(.+)」|`(.+)` )が含まれる$/u, function (this: World, quoted: string | null, code: string | null) {
  const text = quoted ?? code ?? ''
  const line = FOUND_LINES.get(this)
  if (line?.includes(text) !== true) throw new Error(`ログの行に、「${text}」がありません: ${line ?? ''}`)
})

// 直前の「から始まる行が出力される」の行の時刻を、エラーを受信した時刻と比べる
function requireTimeAfterError(world: World, seconds: number): void {
  const time = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/u.exec(FOUND_LINES.get(world) ?? '')?.[0]
  const { sentAt } = errorReplyOf(world)
  if (time === undefined || sentAt === undefined) throw new Error(`行に時刻が無いか、GitHub がエラーを返していません: ${FOUND_LINES.get(world) ?? ''}`)
  const difference = Date.parse(time) - sentAt - seconds * SECOND
  if (difference < 0 || difference > TIME_TOLERANCE_MILLISECONDS) throw new Error(`行の時刻が、エラーを受信した時刻の ${String(seconds)} 秒後と ${String(difference)} ミリ秒違います: ${time}`)
}

Then('その行の時刻が、エラーを受信した時刻の {int} 秒後になる', function (this: World, seconds: number) {
  requireTimeAfterError(this, seconds)
})

Then('その行の時刻が、エラーを受信した時刻の 1 時間後になる', function (this: World) {
  requireTimeAfterError(this, HOUR_SECONDS)
})

Then(/^ログに、`(.+)` から始まる行は出力されない$/u, function (this: World, start: string) {
  expectEqual(`${start} から始まる行`, logLines(this).filter(line => line.startsWith(start)), [])
})

Then('ログに、開発ブランチが未設定だという警告が出力されない', function (this: World) {
  expectEqual('開発ブランチの警告', logLines(this).filter(line => line.includes('develop_branch is not set')), [])
})

function deletedIds(world: World): string[] {
  return acceptedOf(world, 'deletion').map(change => change.itemId).toSorted((first, second) => first.localeCompare(second))
}

Then('{int} 件のカードが、ボードから削除される', function (this: World, count: number) {
  expectEqual('削除されたカードの件数', deletedIds(this).length, count)
})

Then('残りの 1 件のカードが、ボードから削除される', function (this: World) {
  expectEqual('board-sync の action が削除したカードの件数', deletedIds(this).length, 1)
  const board = boardOf(boardScenarioOf(this))
  expectEqual('Archived の列のカードの件数', archivedOldestFirst(board).length, ARCHIVED_KEPT)
})

// 更新日時の古い順に用意したカードの ID は、PVTI_100 から始まる
Then('カードの更新日時の古い {int} 件が、ボードから削除される', function (this: World, count: number) {
  const oldest = Array.from({ length: count }, (_unused, index) => `PVTI_${String(100 + index)}`)
  expectEqual('削除されたカード', deletedIds(this), oldest)
})

Then('削除されたカードの Issue は、リポに残る', function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    requireArchivedIssue(sandbox)
    return
  }
  expectEqual('Issue を変更する要求', boardRunOf(this).others, [])
})

Then('Archived の列のカードは、{int} 件のまま残る', function (this: World, count: number) {
  expectEqual('カードの削除の要求', changesOf(this, 'deletion'), [])
  const board = boardOf(boardScenarioOf(this))
  expectEqual('Archived の列のカードの件数', archivedOldestFirst(board).length, count)
})
