// 自動レビューの後に、review-finish の action が PR に投稿するコメントを確認する step
import { Given, Then, When, type World } from '@cucumber/cucumber'

import { commentEvent, MAINTAINER, pullRequestEvent, pullRequestFactsOf } from '../../support/events.js'
import type { EventFactory } from '../../support/events.js'
import { addEarlierFindings, reviewScenarioOf } from '../../support/review.js'
import { finishRun, placeWorkflow, requireReviewed, runOnEvent, stateOf } from './workflow-runs.js'
import type { GhFailure } from './workflow-runs.js'

const TRIGGER_PHRASE = '@pecotbot review'
const LIST_MISSING = '自動レビューが指摘の一覧を投稿せずに終了しました'

async function useReviewWorkflow(world: World): Promise<void> {
  await placeWorkflow(world, 'pecot-review.yml')
}

// 上限で止まる自動レビューは、一覧の Given がある Scenario だけで一覧を投稿する
async function limitReview(world: World, variable: string, limit: number): Promise<void> {
  await useReviewWorkflow(world)
  reviewScenarioOf(world).isListPosted = false
  const state = stateOf(world)
  state.variables = { ...state.variables, [variable]: String(limit) }
}

async function reviewWithoutList(world: World, event: EventFactory): Promise<void> {
  reviewScenarioOf(world).isListPosted = false
  await runOnEvent(world, event)
}

function noticeOf(world: World): string {
  const { notices } = reviewScenarioOf(world)
  const [notice] = notices
  if (notice === undefined || notices.length > 1) throw new Error(`review-finish の action が投稿したコメントは 1 件ではなく ${String(notices.length)} 件です`)
  return notice
}

function requireText(world: World, text: string): void {
  const notice = noticeOf(world)
  if (!notice.includes(text)) throw new Error(`コメントに「${text}」がありません: ${notice}`)
}

// Given

Given(/^(?:レビューの結果の無い|指摘の一覧が投稿されていない) PR がある$/u, async function (this: World) {
  await useReviewWorkflow(this)
})

Given('自動レビューが、PR の行に {int} 件の指摘をコメントした', async function (this: World, findings: number) {
  await useReviewWorkflow(this)
  reviewScenarioOf(this).inlineFindings = findings
})

Given('PR に、1 回目のレビューの指摘の一覧がある', async function (this: World) {
  await useReviewWorkflow(this)
  addEarlierFindings(reviewScenarioOf(this), 'Bot')
})

Given('PR に、「自動レビューが指摘の一覧を投稿せずに終了しました」という bot のコメントだけがある', async function (this: World) {
  await useReviewWorkflow(this)
  await reviewWithoutList(this, pullRequestEvent('opened', MAINTAINER, pullRequestFactsOf(this)))
  await finishRun(this)
  requireText(this, LIST_MISSING)
  reviewScenarioOf(this).isListPosted = true
})

Given('自動レビューのターンの上限が、{int} に設定されている', async function (this: World, turns: number) {
  await limitReview(this, 'PECOT_REVIEW_MAX_TURNS', turns)
})

Given('自動レビューの時間の上限が、{int} 分に設定されている', async function (this: World, minutes: number) {
  await limitReview(this, 'PECOT_REVIEW_TIMEOUT_MINUTES', minutes)
})

// 一覧は、When で実行する自動レビューが、終了か停止の前に投稿する
Given('自動レビューが、PR に指摘の一覧を投稿した', function (this: World) {
  Object.assign(reviewScenarioOf(this), { isListPosted: true, inlineFindings: 1 })
})

Given('PR の自動レビューが実行されている', async function (this: World) {
  await useReviewWorkflow(this)
})

function rejectPullRead(world: World, call: GhFailure['call'], message: string, isOnce: boolean): void {
  stateOf(world).ghFailures.push({ call, message, isOnce })
}

Given(/^GitHub が、PR の(差分の)?取得を「(.+)」のエラーで拒否する$/u, function (this: World, difference: string | null, message: string) {
  rejectPullRead(this, difference === null ? 'read' : 'diff', `gh: ${message} (HTTP 403)`, false)
})

Given('GitHub が、PR の 1 回目の取得にだけ、502 のエラーを返す', function (this: World) {
  rejectPullRead(this, 'read', 'gh: HTTP 502', true)
})

// When

When('GitHub が、自動レビューのワークフローを開始する', async function (this: World) {
  await useReviewWorkflow(this)
  await runOnEvent(this, commentEvent(MAINTAINER, 'MEMBER', TRIGGER_PHRASE))
})

When('自動レビューが、{int} ターンで終了する', async function (this: World, turns: number) {
  reviewScenarioOf(this).ending = { kind: 'finished', turns }
  await runOnEvent(this, pullRequestEvent('opened', MAINTAINER, pullRequestFactsOf(this)))
})

When('自動レビューが、開始から {int} 分で停止する', async function (this: World, minutes: number) {
  reviewScenarioOf(this).ending = { kind: 'interrupted', minutes }
  await runOnEvent(this, pullRequestEvent('opened', MAINTAINER, pullRequestFactsOf(this)))
})

When('自動レビューが、指摘を投稿せずに「どちらで進めますか」と質問して終了する', async function (this: World) {
  await reviewWithoutList(this, pullRequestEvent('opened', MAINTAINER, pullRequestFactsOf(this)))
})

When(/^自動レビューが(?:、指摘の一覧を投稿せずに)?終了する$/u, async function (this: World) {
  await reviewWithoutList(this, pullRequestEvent('opened', MAINTAINER, pullRequestFactsOf(this)))
})

When('2 回目の自動レビューが、指摘の一覧を投稿せずに終了する', async function (this: World) {
  await reviewWithoutList(this, commentEvent(MAINTAINER, 'MEMBER', TRIGGER_PHRASE))
})

When('開発者が、PR のブランチに commit を push する', async function (this: World) {
  await runOnEvent(this, pullRequestEvent('synchronize', MAINTAINER, pullRequestFactsOf(this)))
})

// Then

Then('「自動レビューが指摘の一覧を投稿せずに終了しました」というコメントが、PR に投稿される', function (this: World) {
  requireText(this, LIST_MISSING)
})

Then('「原因」に「ターン数または実行時間の上限に達しました」と記載したコメントが、PR に投稿される', function (this: World) {
  requireText(this, '- 原因: ターン数または実行時間の上限に達しました。')
})

Then('コメントに、変数 `PECOT_REVIEW_MAX_TURNS` でターンの上限を上げる方法が表示される', function (this: World) {
  requireText(this, '変数 `PECOT_REVIEW_MAX_TURNS`（ターン数）または `PECOT_REVIEW_TIMEOUT_MINUTES`（分）の値を大きくしてください。')
})

Then('「指摘の一覧」に「投稿済み」と記載したコメントが、PR に投稿される', function (this: World) {
  requireText(this, '- 指摘の一覧: 投稿済み\n')
})

Then('PR に、レビューの停止を知らせるコメントが投稿される', function (this: World) {
  requireText(this, '<!-- pecot-review-stopped ')
})

Then('そのコメントに、`@pecotbot review` とコメントする方法が表示される', function (this: World) {
  requireText(this, `PR に \`${TRIGGER_PHRASE}\` とコメントしてください。`)
})

Then('そのコメントに、Claude の GitHub App をインストールする案内は表示されない', function (this: World) {
  const notice = noticeOf(this)
  if (notice.includes('GitHub App')) throw new Error(`コメントに、GitHub App の案内があります: ${notice}`)
})

Then('コメントに、commit の push か `@pecotbot review` のコメントで、もう一度レビューできることが表示される', function (this: World) {
  requireText(this, `PR のブランチに commit を push するか、PR に \`${TRIGGER_PHRASE}\` とコメントしてください。`)
})

Then('コメントに、指摘が行へのコメントだけに投稿されていることが表示される', function (this: World) {
  requireText(this, '- 指摘の一覧: 未投稿（インラインコメントは投稿済み）')
})

Then('コメントに、`@pecotbot review` のコメントで、もう一度レビューできることが表示される', function (this: World) {
  requireText(this, `PR に \`${TRIGGER_PHRASE}\` とコメントしてください。`)
})

Then('コメントに、commit の push でレビューできるという案内は表示されない', function (this: World) {
  const notice = noticeOf(this)
  if (notice.includes('push')) throw new Error(`コメントに、commit の push の案内があります: ${notice}`)
})

Then('PR に、レビューの停止のコメントが表示されない', function (this: World) {
  const { notices } = reviewScenarioOf(this)
  if (notices.length > 0) throw new Error(`レビューの停止のコメントがあります: ${notices.join(' / ')}`)
})

Then(/^PR のレビューが(?:、もう一度実行|開始)される$/u, function (this: World) {
  requireReviewed(this, true)
})
