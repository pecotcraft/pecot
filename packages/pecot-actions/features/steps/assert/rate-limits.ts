// tracker-sync と github-ops が、GitHub のレート制限で停止し、再実行される Scenario の step
import { Given, Then, When, type World } from '@cucumber/cucumber'

import { attachmentRejectedAt, displayedTimes, pullRequestBody } from '../../support/attachments.js'
import { requireFailed } from '../../support/action-results.js'
import { createErrorReply, failureOf } from '../../support/github-errors.js'
import { dispatchEvent } from '../../support/events.js'
import { failureFor, rejectionOf } from '../../support/rejections.js'
import { receivedRequests } from '../../support/received-requests.js'
import { ATTACH_BRANCH, PULL_REQUEST, REPOSITORY, withoutImageBranch } from '../../support/repository-responses.js'
import { stepLogOf } from '../../support/step-log.js'
import { testMethodOf } from '../../support/test-methods.js'
import { TRACKER_STEP } from '../../support/tracker.js'
import { finishRun, prepareImageBranch, requireStepFailure, requireStepSuccess, runOnEvent, stateOf } from './workflow-runs.js'

const OPERATION_STEP = 'Run the operation'
const IMAGES = ['before.png', 'after.png']
const UNREFERENCED_IMAGE = 'screen.png'
const ATTACH_BRANCH_PATH = `/repos/${REPOSITORY}/git/refs/heads/${ATTACH_BRANCH}`

// Given

Given(/^GitHub が、(Dependabot alert の一覧の取得|secret scanning の alert の一覧の取得|Tracker の本文の更新|画像の取得|secret の名前の取得|ブランチの作成|ボードの欄の取得|カードの一覧の取得)を「(.+)」のエラーで拒否する$/u, function (this: World, target: string, message: string) {
  const failure = failureFor(target, message)
  stateOf(this).rejections.push(rejectionOf(target, createErrorReply(this, failure)))
})

// review-finish は、Claude Code が実行されずに失敗したときだけ、レビューを依頼した人の権限を読む
Given('GitHub が、レビューを依頼した人の権限の取得を「{}」のエラーで拒否する', function (this: World, message: string) {
  const state = stateOf(this)
  state.claudeCode = { ...state.claudeCode, isReady: false }
  const failure = failureFor('権限の取得', message)
  state.rejections.push(rejectionOf('権限の取得', createErrorReply(this, failure)))
})

Given('GitHub が、code scanning の alert の一覧の 1 回目の要求にだけ、502 のエラーを返す', function (this: World) {
  stateOf(this).rejections.push({ ...rejectionOf('code scanning の alert の一覧の取得', createErrorReply(this, 'bad-gateway')), times: 1 })
})

function rejectAttachment(world: World, name: string, message: string): void {
  stateOf(world).attachments.rejected = { name, reply: createErrorReply(world, failureOf(message)) }
}

Given(/^GitHub が、PR への画像の添付を(?:「(.+)」|レート制限)のエラーで拒否する$/u, function (this: World, message: string | null) {
  rejectAttachment(this, 'shot.png', message ?? 'API rate limit exceeded')
})

Given('GitHub の REST API のレート制限の残りが {int} になっている', function (this: World, remaining: number) {
  stateOf(this).remaining.core = remaining
})

Given('画像の添付用の PAT のレート制限の残りが {int} になっている', function (this: World, remaining: number) {
  stateOf(this).attachments.remaining = remaining
})

Given('PR の本文に、before.png と after.png の参照がある', function (this: World) {
  stateOf(this).attachments.body = IMAGES.map(name => `![${name}](./${name})`).join('\n\n')
})

Given('そのリポに、before.png と after.png を含む一時ブランチがある', function (this: World) {
  prepareImageBranch(this, IMAGES)
})

Given('そのリポに、screen.png を含む一時ブランチがある', function (this: World) {
  prepareImageBranch(this, [UNREFERENCED_IMAGE])
})

Given('PR の本文に、screen.png の参照が無い', function (this: World) {
  stateOf(this).attachments.body = '変更の説明です。'
})

Given('GitHub が、after.png の添付の後に、before.png の添付を「{}」のエラーで拒否した', function (this: World, message: string) {
  rejectAttachment(this, 'before.png', message)
})

Given('GitHub が、screen.png の添付を「{}」のエラーで拒否した', function (this: World, message: string) {
  rejectAttachment(this, UNREFERENCED_IMAGE, message)
})

// When

function isBranchDeleted(world: World): boolean {
  return receivedRequests(world).some(({ request }) => request.type === 'rest' && request.method === 'DELETE' && request.path === ATTACH_BRANCH_PATH)
}

When('利用者が、停止した job を再実行する', async function (this: World) {
  const event = dispatchEvent({ operation: 'pr-attach', params: JSON.stringify({ pr: PULL_REQUEST, branch: ATTACH_BRANCH }) })
  const state = stateOf(this)
  await runOnEvent(this, event)
  requireStepFailure(this, OPERATION_STEP)
  if (attachmentRejectedAt(state.root) === undefined) throw new Error('最初の実行が、画像の添付のエラーで停止していません')
  await finishRun(this)
  if (isBranchDeleted(this)) state.responses.splice(0, state.responses.length, ...withoutImageBranch())
  state.attempt = 2
  await runOnEvent(this, event)
})

// Then

Then('tracker-sync の step は失敗する', function (this: World) {
  if (testMethodOf(this) === 'action') requireFailed(this, 'tracker-sync')
  else requireStepFailure(this, TRACKER_STEP)
})

Then('github-ops の step は成功する', function (this: World) {
  requireStepSuccess(this, OPERATION_STEP)
})

Then(/^`review-finish` の step は(成功|失敗)する$/u, function (this: World, result: string) {
  if (result === '成功') requireStepSuccess(this, 'Finish')
  else requireStepFailure(this, 'Finish')
})

Then('github-ops の step は失敗する', function (this: World) {
  if (testMethodOf(this) === 'action') requireFailed(this, 'github-ops')
  else requireStepFailure(this, OPERATION_STEP)
})

Then('一時ブランチは、リポに残る', function (this: World) {
  if (isBranchDeleted(this)) throw new Error('GitHub が、一時ブランチの削除の要求を受信しました')
})

Then('一時ブランチは、リポから削除される', function (this: World) {
  if (!isBranchDeleted(this)) throw new Error('GitHub が、一時ブランチの削除の要求を受信していません')
})

Then('Issue のブランチは作成されない', function (this: World) {
  const isCreated = receivedRequests(this).some(({ request }) => request.type === 'graphql' && request.operation === 'CreateLinkedBranch')
  if (isCreated) throw new Error('GitHub が、Issue のブランチの作成の要求を受信しました')
})

Then('before.png と after.png が、PR の本文に 1 回ずつ表示される', function (this: World) {
  const { root } = stateOf(this)
  const times = IMAGES.map(name => displayedTimes(root, name))
  if (times.some(count => count !== 1)) throw new Error(`画像が 1 回ずつ表示されていません（${times.join('・')} 回）: ${pullRequestBody(root)}`)
})

Then('画像は、PR の本文に表示されない', function (this: World) {
  const { root } = stateOf(this)
  if (displayedTimes(root, 'shot.png') > 0) throw new Error(`画像が表示されています: ${pullRequestBody(root)}`)
})

function requireWarning(world: World, text: string): void {
  const warnings = stepLogOf(world).split('\n').filter(line => line.startsWith('warning:'))
  if (warnings.every(line => !line.includes(text))) throw new Error(`warning: の行に、「${text}」がありません: ${warnings.join(' / ')}`)
}

Then('ログに、一時ブランチの名前を含む `warning:` の行が出力される', function (this: World) {
  requireWarning(this, ATTACH_BRANCH)
})

Then('ログに、トークンを失効させていないという `warning:` の行が出力される', function (this: World) {
  requireWarning(this, 'was not revoked')
})

Then('ログに、`screen.png` を含む `warning:` の行が出力される', function (this: World) {
  requireWarning(this, UNREFERENCED_IMAGE)
})
