// 自動レビューの後に、review-finish の action が PR に投稿するコメントを確認する step
import { Given, Then, When, type World } from '@cucumber/cucumber'

import { commentEvent, MAINTAINER, pullRequestEvent, pullRequestFactsOf } from '../../support/events.js'
import type { EventFactory } from '../../support/events.js'
import { addEarlierFindings, reviewScenarioOf } from '../../support/review.js'
import { finishRun, placeWorkflow, requireReviewed, runOnEvent } from './workflow-runs.js'

const TRIGGER_PHRASE = '@pecotbot review'
const LIST_MISSING = '自動レビューが指摘の一覧を投稿せずに終了した'

async function useReviewWorkflow(world: World): Promise<void> {
  await placeWorkflow(world, 'pecot-review.yml')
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

Given('レビューの結果の無い PR がある', async function (this: World) {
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

Given('PR に、「自動レビューが指摘の一覧を投稿せずに終了した」という bot のコメントだけがある', async function (this: World) {
  await useReviewWorkflow(this)
  await reviewWithoutList(this, pullRequestEvent('opened', MAINTAINER, pullRequestFactsOf(this)))
  await finishRun(this)
  requireText(this, LIST_MISSING)
  reviewScenarioOf(this).isListPosted = true
})

// When

When('自動レビューが、指摘を投稿せずに「どちらで進めますか」と質問して終了する', async function (this: World) {
  await reviewWithoutList(this, pullRequestEvent('opened', MAINTAINER, pullRequestFactsOf(this)))
})

When('自動レビューが、指摘の一覧を投稿せずに終了する', async function (this: World) {
  await reviewWithoutList(this, pullRequestEvent('opened', MAINTAINER, pullRequestFactsOf(this)))
})

When('2 回目の自動レビューが、指摘の一覧を投稿せずに終了する', async function (this: World) {
  await reviewWithoutList(this, commentEvent(MAINTAINER, 'MEMBER', TRIGGER_PHRASE))
})

When('開発者が、PR のブランチに commit を push する', async function (this: World) {
  await runOnEvent(this, pullRequestEvent('synchronize', MAINTAINER, pullRequestFactsOf(this)))
})

// Then

Then('「自動レビューが指摘の一覧を投稿せずに終了した」というコメントが、PR に投稿される', function (this: World) {
  requireText(this, LIST_MISSING)
})

Then('PR に、レビューの停止を知らせるコメントが投稿される', function (this: World) {
  requireText(this, '<!-- pecot-review-stopped ')
})

Then('そのコメントに、`@pecotbot review` とコメントする方法が表示される', function (this: World) {
  requireText(this, `PR に \`${TRIGGER_PHRASE}\` とコメントして起動し直す`)
})

Then('そのコメントに、Claude の GitHub App をインストールする案内は表示されない', function (this: World) {
  const notice = noticeOf(this)
  if (notice.includes('GitHub App')) throw new Error(`コメントに、GitHub App の案内があります: ${notice}`)
})

Then('コメントに、commit の push か `@pecotbot review` のコメントで、もう一度レビューできることが表示される', function (this: World) {
  requireText(this, `PR のブランチに commit を push するか、PR に \`${TRIGGER_PHRASE}\` とコメントして、もう一度レビューする`)
})

Then('コメントに、指摘が行へのコメントだけに投稿されていることが表示される', function (this: World) {
  requireText(this, '行へのコメントだけに投稿されている')
})

Then('コメントに、`@pecotbot review` のコメントで、もう一度レビューできることが表示される', function (this: World) {
  requireText(this, `PR に \`${TRIGGER_PHRASE}\` とコメントして、もう一度レビューする`)
})

Then('コメントに、commit の push でレビューできるという案内は表示されない', function (this: World) {
  const notice = noticeOf(this)
  if (notice.includes('push')) throw new Error(`コメントに、commit の push の案内があります: ${notice}`)
})

Then('PR のレビューが、もう一度実行される', function (this: World) {
  requireReviewed(this, true)
})
