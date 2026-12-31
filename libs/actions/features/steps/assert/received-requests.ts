// GitHub が受信した要求の間隔と順番を確認する step
import { Then, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { FIELDS, REPOSITORY } from '../../support/repository-responses.js'
import { receivedRequests } from '../../support/received-requests.js'
import type { ReceivedRequest } from '../../support/received-requests.js'

const INTERVAL_MILLISECONDS = 1000
const FIELD_WRITE = z.object({ itemId: z.string(), optionId: z.string() })
const ISSUE_READ = z.object({ number: z.number() })

// 直前の Then で見つけた、間隔を確認する要求
const FOUND = new WeakMap<World, readonly ReceivedRequest[]>()

function labelOf({ request }: ReceivedRequest): string {
  if (request.type === 'rest') return `${request.method} ${request.path}`
  if (request.operation === 'UpdateProjectItemField') {
    const { itemId, optionId } = FIELD_WRITE.parse(request.variables)
    return `${request.operation} ${itemId} ${optionId}`
  }
  const issue = ISSUE_READ.safeParse(request.variables).data
  return issue === undefined ? request.operation : `${request.operation} #${String(issue.number)}`
}

// labels の要求を、受信した順に返す。要求の件数が labels と違えば失敗する
function requireReceived(world: World, isTarget: (label: string) => boolean, labels: readonly string[]): void {
  const found = receivedRequests(world).filter(received => isTarget(labelOf(received)))
  const [actual, expected] = [found.map(received => labelOf(received)).toSorted((a, b) => a.localeCompare(b)), labels.toSorted((a, b) => a.localeCompare(b))]
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`GitHub が受信した要求が期待結果と違います。期待結果: ${expected.join(' / ')}、実際: ${actual.join(' / ')}`)
  FOUND.set(world, found)
}

Then('GitHub が、#{int} の列を Blocked に変更する要求と、Status を Needs Attention に変更する要求を受信する', function (this: World, number: number) {
  const { workflow, status } = FIELDS
  const options = [workflow.options.blocked, status.options.needs_attention]
  requireReceived(this, label => label.startsWith('UpdateProjectItemField '), options.map(option => `UpdateProjectItemField PVTI_${String(number)} ${option}`))
})

Then(/^GitHub が、カードの削除の要求を (\d+) 件(?:だけ)?受信する$/u, function (this: World, count: number) {
  requireReceived(this, label => label === 'DeleteProjectItem', Array.from({ length: count }, () => 'DeleteProjectItem'))
})

Then('GitHub が、#{int} と #{int} を閉じる要求を受信する', function (this: World, first: number, second: number) {
  requireReceived(this, label => label.startsWith('PATCH '), [first, second].map(number => `PATCH /repos/${REPOSITORY}/issues/${String(number)}`))
})

Then(/^2 件の要求を受信した時刻の差が、1 秒以上になる$/u, function (this: World) {
  const [first, second] = FOUND.get(this) ?? []
  if (first === undefined || second === undefined) throw new Error('時刻を比べる要求が 2 件ありません')
  const interval = second.timing.receivedAt - first.timing.receivedAt
  if (interval < INTERVAL_MILLISECONDS) throw new Error(`2 件の要求を受信した時刻の差が 1 秒未満です: ${interval.toFixed(1)} ミリ秒`)
})

const READS = new Map([['前提', ['GetIssuePrerequisites']], ['カードと前提', ['GetIssueBoardItem', 'GetIssuePrerequisites']]])

Then(/^GitHub が、(#[\d・#]+) の(前提|カードと前提)の読み取りの要求を受信する$/u, function (this: World, issues: string, target: string) {
  const operations = READS.get(target) ?? []
  requireReceived(this, label => operations.some(operation => label.startsWith(`${operation} `)), operations.flatMap(operation => issues.split('・').map(issue => `${operation} ${issue}`)))
})

Then(/^GitHub が、(?:board-sync|session-finish) の各要求を、前の要求への応答の後に受信する$/u, function (this: World) {
  const received = receivedRequests(this)
  const overlapped = received.filter((each, index) => {
    const previous = received.at(index - 1)
    return index > 0 && (previous?.timing.respondedAt === undefined || each.timing.receivedAt < previous.timing.respondedAt)
  })
  if (overlapped.length > 0) throw new Error(`前の要求への応答より前に受信した要求が ${String(overlapped.length)} 件あります: ${overlapped.map(each => labelOf(each)).join(' / ')}`)
})

Then('GitHub が、ボードのカードの一覧の要求を受信しない', function (this: World) {
  requireReceived(this, label => label === 'ListProjectItems', [])
})

// 「<対象> の要求の後に」の対象に当たる、要求の名前の先頭
const TARGETS: readonly (readonly [RegExp, (number: string) => string])[] = [
  [/^#(\d+) のカードの変更の$/u, number => `UpdateProjectItemField PVTI_${number} `],
  [/^#(\d+) の前提の読み取りの$/u, number => `GetIssuePrerequisites #${number}`],
  [/^カードの削除の$/u, () => 'DeleteProjectItem'],
  [/^#(\d+) を閉じる$/u, number => `PATCH /repos/${REPOSITORY}/issues/${number}`],
]

function labelStartOf(target: string): string {
  for (const [pattern, labelStart] of TARGETS) {
    const matched = pattern.exec(target)
    if (matched !== null) return labelStart(matched.at(1) ?? '')
  }
  throw new Error(`要求の名前が決まっていない対象です: ${target}要求`)
}

// ワークフローのほかの job の要求は、トークンで区別する
Then(/^GitHub が、(.+)要求の後に、(?:board-sync|session-finish) の要求を受信しない$/u, function (this: World, target: string) {
  const start = labelStartOf(target)
  const received = receivedRequests(this)
  const index = received.findIndex(each => labelOf(each).startsWith(start))
  const found = received.at(index)
  if (index === -1 || found === undefined) throw new Error(`GitHub が、${target}要求を受信していません: ${received.map(each => labelOf(each)).join(' / ')}`)
  const later = received.slice(index + 1).filter(each => each.token === found.token)
  if (later.length > 0) throw new Error(`${target}要求の後に受信した要求が ${String(later.length)} 件あります: ${later.map(each => labelOf(each)).join(' / ')}`)
})
