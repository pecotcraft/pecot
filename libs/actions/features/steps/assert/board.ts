/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World とボードの状態を書き換える */
/* eslint-disable security/detect-unsafe-regex -- step の文だけと比べる */
// Scenario のボードのカードと Issue を用意し、board-sync の action が変更した結果を確認する step
import { Before, Given, Then, When, type World } from '@cucumber/cucumber'
import { parse } from 'yaml'
import { z } from 'zod'

import { addCard, boardOf, boardRunOf, boardScenarioOf, cardOf, factsOf } from '../../support/board.js'
import type { Board, BoardChange, BoardScenario, Card } from '../../support/board.js'
import { createErrorReply, errorReplyOf, failureOf } from '../../support/github-errors.js'
import type { Failure } from '../../support/github-errors.js'
import { issueNumbersIn } from '../../support/issue-numbers.js'
import { stepLogOf } from '../../support/step-log.js'

const ARCHIVED_KEPT = 20
const SECOND = 1000
// 要求への応答から action の受信までの時間と、秒未満の切り上げの差
const TIME_TOLERANCE_MILLISECONDS = 5 * SECOND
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
  [/^(#\d+(?:(?: と |・)#\d+)*) に、?(前提・)?ブランチ(?:と|・) ?PR は無い$/u, (scenario, groups) => {
    const numbers = issueNumbersIn(groups.at(0))
    for (const number of numbers) requireUntouched(scenario, number, groups.at(1) !== undefined)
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
  [/^Issue #(\d+) だけを前提とする Issue (#\d+(?:・#\d+)*) がある$/u, (scenario, board, column, groups) => {
    const numbers = issueNumbersIn(groups.at(1))
    for (const number of numbers) addCard(scenario, board, column, number).blockedBy.push(numberAt(groups, 0))
  }],
  [/^開いた前提を待つ Issue (#\d+(?:・#\d+)*) がある$/u, (scenario, board, column, groups) => {
    const numbers = issueNumbersIn(groups.at(0))
    for (const number of numbers) addCard(scenario, board, column, number).blockedBy.push(9)
  }],
  [/^Issue #(\d+) と #(\d+) がある$/u, (scenario, board, column, groups) => {
    for (const index of [0, 1]) addCard(scenario, board, column, numberAt(groups, index))
  }],
  [/^(?:前提の無い |前提・ブランチ・PR の無い )?Issue #(\d+) がある$/u, (scenario, board, column, groups) => {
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

Given(/^(#\d+(?:(?: と |・)#\d+)* (?:に.+|の前提.+|の Status は .+|は(?! \w+ の列に|開いたまま残る$).+))$/u, function (this: World, text: string) {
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

function rejectCard(world: World, operation: string, number: number, failure: Failure, times?: number): void {
  const scenario = boardScenarioOf(world)
  scenario.rejected.push({ operation, itemId: cardOf(scenario, number).id, reply: createErrorReply(world, failure), ...(times !== undefined && { times }) })
}

Given(/^GitHub が、#(\d+) のカードの変更の(?:すべての)?要求に、?「(.+)」のエラーを返す$/u, function (this: World, number: string, message: string) {
  rejectCard(this, 'UpdateProjectItemField', Number(number), failureOf(message))
})

Given('GitHub が、#{int} のカードの変更の 1 回目の要求にだけ、「{}」のエラーを返す', function (this: World, number: number, message: string) {
  rejectCard(this, 'UpdateProjectItemField', number, failureOf(message), 1)
})

Given('GitHub が、#{int} のカードの変更の 1 回目の要求にだけ応答せず、接続を切断する', function (this: World, number: number) {
  rejectCard(this, 'UpdateProjectItemField', number, 'disconnect', 1)
})

Given(/^GitHub が、(?:`acme\/\w+` の )?#(\d+) のカードの削除の要求を「(.+)」のエラーで拒否する$/u, function (this: World, number: string, message: string) {
  rejectCard(this, 'DeleteProjectItem', Number(number), failureOf(message))
})

Given('GitHub が、#{int} の前提の読み取りの要求に、「{}」のエラーを返す', function (this: World, number: number, message: string) {
  boardScenarioOf(this).rejected.push({ operation: 'GetIssuePrerequisites', number, reply: createErrorReply(this, failureOf(message)) })
})

Given('GitHub が、カードの削除の要求に、状態コード {int} と「{}」のエラーを返す', function (this: World, status: number, message: string) {
  const failure = failureOf(`${String(status)} ${message}`)
  boardScenarioOf(this).rejected.push({ operation: 'DeleteProjectItem', reply: createErrorReply(this, failure) })
})

Given('GitHub の GraphQL API のレート制限の残りが {int} になっている', function (this: World, remaining: number) {
  boardScenarioOf(this).rateLimit.remaining = remaining
})

Given(/^GraphQL API のレート制限の解除の時刻が (\S+Z) になっている$/u, function (this: World, time: string) {
  boardScenarioOf(this).rateLimit.reset = Date.parse(time) / SECOND
})

function archivedOldestFirst(board: Board): Card[] {
  return board.cards.filter(card => card.column === 'Archived').toSorted((first, second) => first.updatedAt.localeCompare(second.updatedAt))
}

// 削除の対象のカード。更新日時の古い順
function pruneTargets(scenario: BoardScenario): Card[] {
  return archivedOldestFirst(boardOf(scenario)).slice(0, -ARCHIVED_KEPT)
}

Given('GitHub が、削除の対象の {int} 件のうち 1 件の削除の要求に「{}」のエラーを返す', function (this: World, count: number, message: string) {
  const targets = pruneTargets(boardScenarioOf(this))
  expectEqual('削除の対象の件数', targets.length, count)
  rejectCard(this, 'DeleteProjectItem', targets.at(0)?.number ?? 0, failureOf(message))
})

Given(/^\d+ 件のうち、(?:`acme\/(\w+)` の )?#(\d+) と (?:`acme\/(\w+)` の )?#(\d+) のカードの更新日時が最も古い$/u, function (this: World, firstRepository: string | null, first: string, secondRepository: string | null, second: string) {
  const scenario = boardScenarioOf(this)
  const oldest = pruneTargets(scenario).map(card => card.number)
  expectEqual('更新日時の最も古いカード', oldest, [Number(first), Number(second)])
  cardOf(scenario, Number(first)).repository = firstRepository ?? 'demo'
  cardOf(scenario, Number(second)).repository = secondRepository ?? 'demo'
})

Given('GitHub が、ボードのカードの一覧の要求に「{}」のエラーを返す', function (this: World, message: string) {
  boardScenarioOf(this).rejected.push({ operation: 'ListProjectItems', reply: createErrorReply(this, failureOf(message)) })
})

Given('GitHub が、ボードのカードの一覧の 1 回目の要求にだけ、502 を返す', function (this: World) {
  boardScenarioOf(this).rejected.push({ operation: 'ListProjectItems', reply: createErrorReply(this, 'bad-gateway'), times: 1 })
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

// When

const OTHER_SYNC = /^board-sync がカードの一覧を取得した後に、別の同期が、削除の対象の \d+ 件のうち 1 件をボードから削除する$/u
const OTHER_DELETION = z.object({ operation: z.literal('DeleteProjectItem'), itemId: z.string() })

function otherDeletion(input: string): string {
  return OTHER_DELETION.parse(JSON.parse(input)).itemId
}

// 別の同期は action の実行の途中に起きるので、action を起動する step より前に、サーバのテストダブルに渡す
Before({ name: '別の同期が削除するカードを決める' }, function (this: World, { pickle }) {
  const text = pickle.steps.find(step => OTHER_SYNC.test(step.text))?.argument?.docString?.content
  if (text !== undefined) boardScenarioOf(this).deletedByOther = otherDeletion(text)
})

When('board-sync がカードの一覧を取得した後に、別の同期が、削除の対象の {int} 件のうち 1 件をボードから削除する', function (this: World, count: number, input: string) {
  const itemId = otherDeletion(input)
  const deletions = changesOf(this, 'deletion')
  expectEqual('削除の対象の件数', new Set(deletions.map(change => change.itemId)).size, count)
  expectEqual('別の同期が削除したカードの削除の結果', deletions.filter(change => change.itemId === itemId).map(change => change.isRejected), [true])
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

Then(/^(#\d+(?: と #\d+)?) は (\w+) の列に残(る|り、Status も変更されない)$/u, function (this: World, issues: string, column: string, rest: string) {
  for (const number of issueNumbersIn(issues)) {
    const card = cardOf(boardScenarioOf(this), number)
    requireStaying(this, card, column)
    if (rest !== 'る') expectEqual(`#${String(number)} の Status の変更の要求`, changesOf(this, 'status', card), [])
  }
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

Then('GitHub が、#{int} のカードの変更の要求を {int} 回受信する', function (this: World, number: number, count: number) {
  const card = cardOf(boardScenarioOf(this), number)
  expectEqual(`#${String(number)} の変更の要求の回数`, changesOf(this, 'column', card).length, count)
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
  if (!lines.includes(line)) throw new Error(`board-sync の action のログに、${line} の行がありません: ${lines.join(' / ')}`)
})

// 直前の「から始まる行が出力される」の step で見つけた行
const FOUND_LINES = new WeakMap<World, string>()

Then(/^ログに、`(.+)` から始まる行が出力される$/u, function (this: World, start: string) {
  const lines = logLines(this)
  const found = lines.find(line => line.startsWith(start))
  if (found === undefined) throw new Error(`board-sync の action のログに、${start} から始まる行がありません: ${lines.join(' / ')}`)
  FOUND_LINES.set(this, found)
})

Then(/^その行に、(?:「(.+)」|`(.+)` )が含まれる$/u, function (this: World, quoted: string | null, code: string | null) {
  const text = quoted ?? code ?? ''
  const line = FOUND_LINES.get(this)
  if (line?.includes(text) !== true) throw new Error(`board-sync の action のログの行に、「${text}」がありません: ${line ?? ''}`)
})

Then('その行の時刻が、エラーを受信した時刻の {int} 秒後になる', function (this: World, seconds: number) {
  const time = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/u.exec(FOUND_LINES.get(this) ?? '')?.[0]
  const { sentAt } = errorReplyOf(this)
  if (time === undefined || sentAt === undefined) throw new Error(`行に時刻が無いか、GitHub がエラーを返していません: ${FOUND_LINES.get(this) ?? ''}`)
  const difference = Date.parse(time) - sentAt - seconds * SECOND
  if (difference < 0 || difference > TIME_TOLERANCE_MILLISECONDS) throw new Error(`行の時刻が、エラーを受信した時刻の ${String(seconds)} 秒後と ${String(difference)} ミリ秒違います: ${time}`)
})

Then(/^ログに、`(.+)` から始まる行は出力されない$/u, function (this: World, start: string) {
  expectEqual(`${start} から始まる行`, logLines(this).filter(line => line.startsWith(start)), [])
})

Then(/^board-sync の step は(成功|失敗)する$/u, function (this: World, result: string) {
  expectEqual('board-sync の step の結果', boardRunOf(this).outcome, result === '成功' ? 'success' : 'failure')
})

function deletedIds(world: World): string[] {
  return acceptedOf(world, 'deletion').map(change => change.itemId).toSorted((first, second) => first.localeCompare(second))
}

Then('{int} 件のカードがボードから削除される', function (this: World, count: number) {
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

Then(/^\d+ 件の Issue は、リポジトリに残る$/u, function (this: World) {
  expectEqual('Issue を変更する要求', boardRunOf(this).others, [])
})

Then('Archived の列のカードは {int} 件のまま残る', function (this: World, count: number) {
  expectEqual('カードの削除の要求', changesOf(this, 'deletion'), [])
  const board = boardOf(boardScenarioOf(this))
  expectEqual('Archived の列のカードの件数', archivedOldestFirst(board).length, count)
})
