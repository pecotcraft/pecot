/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- Scenario の PR のコメントを書き換える */
// 自動レビューの Scenario の PR のコメント。Claude Code と review-finish の action の投稿を保存し、GitHub サーバのテストダブルと gh のテストダブルの応答にする。
import type { World } from '@cucumber/cucumber'
import { z } from 'zod'

import type { ResponseRule } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { PULL_REQUEST, REPOSITORY } from './repository-responses.js'

// 応答の回数を決めない。review-finish の action が読むものは、レビューの結果で決まる
const ANY_TIMES = Number.MAX_SAFE_INTEGER
const BEFORE_RUN = '2026-01-01T00:00:00Z'
const SENT_COMMENT = z.object({ body: z.string() })

interface Comment {
  readonly body: string
  readonly author: 'Bot' | 'User'
  readonly at: string
}

/**
自動レビューの終わり方。interrupted は、minutes の経過で GitHub が job を取り消す
*/
export type ReviewEnding = { readonly kind: 'finished', readonly turns: number } | { readonly kind: 'interrupted', readonly minutes: number }

export interface ReviewScenario {
  readonly comments: Comment[]
  readonly inlineComments: Comment[]
  /**
  review-finish の action が投稿したコメントの本文。投稿した順
  */
  readonly notices: string[]
  /**
  自動レビューが、指摘の一覧を投稿してから終了するか
  */
  isListPosted: boolean
  /**
  自動レビューが、PR の行にコメントする指摘の件数
  */
  inlineFindings: number
  /**
  GitHub が、コメントの投稿の完了の後に 502 のエラーを返すか
  */
  failsAfterPosting: boolean
  ending: ReviewEnding
}

const SCENARIOS = new WeakMap<World, ReviewScenario>()

export function findReviewScenario(world: World): ReviewScenario | undefined {
  return SCENARIOS.get(world)
}

export function reviewScenarioOf(world: World): ReviewScenario {
  const found = SCENARIOS.get(world)
  if (found !== undefined) return found
  const created: ReviewScenario = { comments: [], inlineComments: [], notices: [], isListPosted: true, inlineFindings: 0, failsAfterPosting: false, ending: { kind: 'finished', turns: 1 } }
  SCENARIOS.set(world, created)
  return created
}

/**
今回の実行より前に投稿された、`## Findings` で始まるコメントを追加する
*/
export function addEarlierFindings(review: ReviewScenario, author: Comment['author']): void {
  review.comments.push({ body: '## Findings\n\n指摘 0 件\n', author, at: BEFORE_RUN })
}

// GitHub の時刻は秒までで、ワークフローが保存するレビューの開始の時刻も秒まで
function now(): string {
  return `${new Date().toISOString().slice(0, 'yyyy-mm-ddThh:mm:ss'.length)}Z`
}

/**
自動レビューの投稿を PR に追加する
*/
export function postReview(review: ReviewScenario): void {
  for (let number = 1; number <= review.inlineFindings; number += 1) {
    review.inlineComments.push({ body: `**F-0${String(number)}** 合計を 0 で割る`, author: 'Bot', at: now() })
  }
  if (review.isListPosted) review.comments.push({ body: `## Findings\n\n指摘 ${String(review.inlineFindings)} 件\n`, author: 'Bot', at: now() })
}

function responseOf(comments: readonly Comment[]): unknown[] {
  return comments.map(({ body, author, at }, index) => ({ id: 600 + index, body, user: { type: author, login: author === 'Bot' ? 'github-actions[bot]' : 'maintainer' }, created_at: at, updated_at: at }))
}

/**
PR とコメントを読み、コメントを投稿する、review-finish の action への応答
*/
export function reviewRules(review: ReviewScenario): readonly ResponseRule[] {
  const repository = `/repos/${REPOSITORY}`
  const comments = `${repository}/issues/${String(PULL_REQUEST)}/comments`
  return [
    { match: { method: 'GET', path: `${repository}/pulls/${String(PULL_REQUEST)}` }, respond: { status: 200, body: { number: PULL_REQUEST, state: 'open' } }, times: ANY_TIMES },
    { match: { method: 'GET', path: comments }, respond: () => ({ status: 200, body: responseOf(review.comments) }), times: ANY_TIMES },
    { match: { method: 'GET', path: `${repository}/pulls/${String(PULL_REQUEST)}/comments` }, respond: () => ({ status: 200, body: responseOf(review.inlineComments) }), times: ANY_TIMES },
    {
      match: { method: 'POST', path: comments },
      respond: (requests) => {
        const sent = requests.at(-1)
        const { body } = SENT_COMMENT.parse(sent?.type === 'rest' ? sent.body : undefined)
        review.comments.push({ body, author: 'Bot', at: now() })
        review.notices.push(body)
        return review.failsAfterPosting ? { status: 502, body: { message: 'Bad Gateway' } } : { status: 201, body: { id: 701 } }
      },
      times: ANY_TIMES,
    },
  ]
}

/**
`pecot-review.yml` が gh に渡す、レビュー済みかを判定する jq のフィルタ。変更したら、isEarlierReview も同じ条件に変更する
*/
export const EARLIER_REVIEW_FILTER = String.raw`.[] | select(.user.type == "Bot" and ((.body | test("\\A\\s*## Findings")) or (.body | contains("<!-- pecot-review-stopped ")))) | .id`

function isEarlierReview({ author, body }: Comment): boolean {
  return author === 'Bot' && (/^\s*## Findings/u.test(body) || body.includes('<!-- pecot-review-stopped '))
}

/**
EARLIER_REVIEW_FILTER で選んだコメントの ID の行
*/
export function earlierReviews(review: ReviewScenario | undefined): string {
  return (review?.comments ?? []).flatMap((comment, index) => isEarlierReview(comment) ? String(600 + index) : []).join('\n')
}
