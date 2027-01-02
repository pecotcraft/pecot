// GitHub が受信した要求の間隔と順番を確認する step
import { Then, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { GRAPHQL_SCHEMA_URL, restDescriptionUrl } from '../../../src/infra/issue-surface.js'
import { DEFAULT_API_VERSION } from '@pecot/workflow-core/infra/github/client.js'
import { readFakeCalls } from '../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { requireInterval } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/request-interval.js'
import { overlappedPositions } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/request-order.js'
import { ATTACH_BRANCH, FIELDS, PULL_REQUEST, REPOSITORY, TOKEN_ISSUE_PATH, TOKEN_REVOKE_PATH } from '../../support/repository-responses.js'
import { boardScenarioOf, onlyCard } from '../../support/board.js'
import { closingKeywordsOf, pullRequestOf } from '../../support/pull-request.js'
import { receivedRequests } from '../../support/received-requests.js'
import type { ReceivedRequest } from '../../support/received-requests.js'
import { TRACKER } from '../../support/tracker.js'
import { attachmentRejectedAt } from '../../support/attachments.js'
import { rejectedLabelOf } from '../../support/rejections.js'
import { attachedAt, stateOf } from './workflow-runs.js'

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

Then('GitHub が、#{int} の列と Status を変更する 2 件の要求を受信する', function (this: World, number: number) {
  const { workflow, status } = FIELDS
  const options = [workflow.options.blocked, status.options.needs_attention]
  requireReceived(this, label => label.startsWith('UpdateProjectItemField '), options.map(option => `UpdateProjectItemField PVTI_${String(number)} ${option}`))
})

Then('GitHub が、カードの変更の要求と、再送の要求を受信する', function (this: World) {
  const change = `UpdateProjectItemField PVTI_${String(onlyCard(boardScenarioOf(this)).number)} ${FIELDS.workflow.options.ready}`
  requireOnly(this, [change, change])
})

Then(/^GitHub が、カードの削除の要求を (\d+) 件(?:だけ)?受信する$/u, function (this: World, count: number) {
  requireReceived(this, label => label === 'DeleteProjectItem', Array.from({ length: count }, () => 'DeleteProjectItem'))
})

Then('GitHub が、#{int} と #{int} を閉じる要求を受信する', function (this: World, first: number, second: number) {
  requireReceived(this, label => label.startsWith('PATCH '), [first, second].map(number => `PATCH /repos/${REPOSITORY}/issues/${String(number)}`))
})

// 対象の要求だけを、件数も含めて確認する
function requireOnly(world: World, labels: readonly string[]): void {
  requireReceived(world, label => labels.includes(label), labels)
}

Then('GitHub が、Tracker の作成・ボードへの追加・ボードの列の変更の要求を受信する', function (this: World) {
  requireOnly(this, [`POST /repos/${REPOSITORY}/issues`, 'AddToProject', `UpdateProjectItemField PVTI_${String(TRACKER)} ${FIELDS.workflow.options.backlog}`])
})

Then('GitHub が、欄の作成の要求を 2 件受信する', function (this: World) {
  requireOnly(this, ['CreateProjectField', 'CreateProjectField'])
})

Then('GitHub が、トークンの発行と失効の要求を受信する', function (this: World) {
  requireOnly(this, [`POST ${TOKEN_ISSUE_PATH}`, `DELETE ${TOKEN_REVOKE_PATH}`])
})

Then('GitHub が、描画の要求を 2 件受信する', function (this: World) {
  requireOnly(this, ['POST /markdown', 'POST /markdown'])
})

Then('GitHub が、画像の添付の完了の後に、一時ブランチの削除の要求を受信する', function (this: World) {
  requireOnly(this, [`DELETE /repos/${REPOSITORY}/git/refs/heads/${ATTACH_BRANCH}`])
  const [deletion] = FOUND.get(this) ?? []
  if (deletion === undefined || deletion.timing.receivedAt < attachedAt(this)) throw new Error('一時ブランチの削除の要求を、画像の添付の完了より前に受信しました')
})

Then('GitHub が、リポと Organization の、secret と変数の名前の読み取りの要求を受信する', function (this: World) {
  requireOnly(this, ['secrets', 'organization-secrets', 'variables', 'organization-variables'].map(kind => `GET /repos/${REPOSITORY}/actions/${kind}`))
})

Then('GitHub が、GraphQL API のスキーマと REST API の定義の取得の要求を受信する', function (this: World) {
  requireOnly(this, [GRAPHQL_SCHEMA_URL, restDescriptionUrl(DEFAULT_API_VERSION)].map(url => `GET ${url}`))
})

Then(/^(\d+) 件の要求の間隔が、(?:どれも )?1 秒以上になる$/u, function (this: World, count: number) {
  const found = FOUND.get(this) ?? []
  if (found.length !== count) throw new Error(`時刻を比べる要求が ${String(count)} 件ではありません: ${String(found.length)} 件`)
  requireInterval(`${String(count)} 件の要求を受信した時刻の差`, found.map(({ timing }) => timing.receivedAt))
})

Then('添付の完了から削除の要求までの間隔が、1 秒以上になる', function (this: World) {
  const [deletion] = FOUND.get(this) ?? []
  if (deletion === undefined) throw new Error('時刻を比べる要求がありません')
  requireInterval('添付の完了から削除の要求の受信までの時間', [attachedAt(this), deletion.timing.receivedAt])
})

Then(/^GitHub が、(#[\d・#]+) の前提の読み取りの要求を受信する$/u, function (this: World, issues: string) {
  requireReceived(this, label => label.startsWith('GetIssuePrerequisites '), issues.split('・').map(issue => `GetIssuePrerequisites ${issue}`))
})

Then('GitHub が、{int} 件の Issue の読み取りとクローズの要求を受信する', function (this: World, count: number) {
  const numbers = closingKeywordsOf(pullRequestOf(this))
  if (numbers.length !== count) throw new Error(`PR の本文のキーワードの Issue が ${String(count)} 件ではありません: ${String(numbers.length)} 件`)
  const close = `PATCH /repos/${REPOSITORY}/issues/`
  requireReceived(this, label => label.startsWith('GetIssueKind ') || label.startsWith(close), numbers.flatMap(number => [`GetIssueKind #${String(number)}`, `${close}${String(number)}`]))
})

Then('GitHub が、各要求を、前の要求への応答の後に受信する', function (this: World) {
  const received = receivedRequests(this)
  const overlapped = overlappedPositions(received.map(({ timing }) => timing)).map(position => received.at(position)).filter(each => each !== undefined)
  if (overlapped.length > 0) throw new Error(`前の要求への応答より前に受信した要求が ${String(overlapped.length)} 件あります: ${overlapped.map(each => labelOf(each)).join(' / ')}`)
})

Then('ボードは読み取られない', function (this: World) {
  requireReceived(this, label => label === 'ListProjectItems', [])
})

// 「<対象> の要求の後に」の対象に当たる、要求の名前の先頭
const TARGETS: readonly (readonly [RegExp, (number: string) => string])[] = [
  [/^#(\d+) のカードの変更の$/u, number => `UpdateProjectItemField PVTI_${number} `],
  [/^#(\d+) の前提の読み取りの$/u, number => `GetIssuePrerequisites #${number}`],
  [/^カードの削除の$/u, () => 'DeleteProjectItem'],
  [/^欄の取得の$/u, () => 'GetProjectFieldsUser'],
  [/^レート制限の残りの取得の$/u, () => 'GET /rate_limit'],
  [/^#(\d+) を閉じる$/u, number => `PATCH /repos/${REPOSITORY}/issues/${number}`],
]

function labelStartOf(target: string): string {
  for (const [pattern, labelStart] of TARGETS) {
    const matched = pattern.exec(target)
    if (matched !== null) return labelStart(matched.at(1) ?? '')
  }
  return rejectedLabelOf(target.replace(/の$/u, ''))
}

// 画像の添付の要求は gh が送信し、GitHub サーバのテストダブルは受信しない。gh がエラーを受信した時刻と、gh の最後の呼び出しで確認する
function requireNothingAfterRejection(world: World, received: readonly ReceivedRequest[]): void {
  const { root, bin } = stateOf(world)
  const rejectedAt = attachmentRejectedAt(root)
  if (rejectedAt === undefined) throw new Error('gh が、画像の添付のエラーを受信していません')
  const later = received.filter(({ timing }) => timing.receivedAt + performance.timeOrigin > rejectedAt).map(each => labelOf(each))
  const last = readFakeCalls(bin, 'gh').at(-1)?.slice(0, 2).join(' ')
  if (last !== 'pr edit' || later.length > 0) throw new Error(`画像の添付の要求の後に、ほかの要求を送信しました: ${[...later, `gh ${last ?? ''}`].join(' / ')}`)
}

// PR の取得の要求は gh が送信する。gh の最後の呼び出しと、GitHub サーバのテストダブルが受信した要求で確認する
function requireNothingAfterPullRead(world: World, received: readonly ReceivedRequest[]): void {
  const last = readFakeCalls(stateOf(world).bin, 'gh').at(-1)?.join(' ')
  if (last !== `api repos/${REPOSITORY}/pulls/${String(PULL_REQUEST)}` || received.length > 0) throw new Error(`PR の取得の要求の後に、ほかの要求を送信しました: ${[`gh ${last ?? ''}`, ...received.map(each => labelOf(each))].join(' / ')}`)
}

// ワークフローのほかの job の要求は、トークンで区別する
Then(/^GitHub が、(.+)要求の後に、ほかの要求を受信しない$/u, function (this: World, target: string) {
  const received = receivedRequests(this)
  if (target === '画像の添付の') {
    requireNothingAfterRejection(this, received)
    return
  }
  if (target === 'PR の取得の') {
    requireNothingAfterPullRead(this, received)
    return
  }
  const start = labelStartOf(target)
  const index = received.findIndex(each => labelOf(each).startsWith(start))
  const found = received.at(index)
  if (index === -1 || found === undefined) throw new Error(`GitHub が、${target}要求を受信していません: ${received.map(each => labelOf(each)).join(' / ')}`)
  const later = received.slice(index + 1).filter(each => each.token === found.token)
  if (later.length > 0) throw new Error(`${target}要求の後に受信した要求が ${String(later.length)} 件あります: ${later.map(each => labelOf(each)).join(' / ')}`)
})
