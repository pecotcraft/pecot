// GitHub のレート制限の残りの確認と、gh が受信したレート制限のエラーの判定。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- GitHubClient は内部の状態を持つ */
import { InvalidValueError } from '@pecot/workflow-core/domain/errors.js'
import { parseJsonText } from '@pecot/workflow-core/domain/json.js'
import { TransportFailure } from '@pecot/workflow-core/infra/github/client.js'
import { RateLimitStop } from '@pecot/workflow-core/infra/github/errors.js'
import type { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { rateLimitResetOf } from '@pecot/workflow-core/infra/github/rate-limit.js'

const SECOND_MILLISECONDS = 1000
// gh は、レート制限が解除される時刻を出力しないことがある。GitHub の 1 次のレート制限は 1 時間ごとに解除される
const DEFAULT_WAIT_MILLISECONDS = 60 * 60 * SECOND_MILLISECONDS

// 通信の失敗と、JSON でない応答は、残りを読めなかった場合として undefined にする。job の取り消しは、そのまま投げる
async function readRateLimitReset(client: GitHubClient): Promise<number | undefined> {
  try {
    return await client.getRateLimitReset()
  }
  catch (error: unknown) {
    if (error instanceof TransportFailure || error instanceof InvalidValueError) return undefined
    throw error
  }
}

/**
REST API か GraphQL API の残りが 0 なら、ほかの要求を送信せずに終了する。残りを読めなければ続ける
*/
export async function requireRemainingRequests(client: GitHubClient): Promise<void> {
  const reset = await readRateLimitReset(client)
  if (reset !== undefined) throw new RateLimitStop(reset, true)
}

/**
gh api rate_limit の出力から、レート制限が解除される時刻（UNIX ミリ秒）を読む。残りがあるか、読めなければ undefined
*/
export function rateLimitResetOfText(text: string): number | undefined {
  try {
    return rateLimitResetOf(parseJsonText(text))
  }
  catch {
    return undefined
  }
}

// 待機の指示が無ければ undefined
function retryAtOf(stderr: string, receivedAt: number): number | undefined {
  const seconds = /retry after (\d+) second/iu.exec(stderr)?.[1]
  if (seconds !== undefined) return receivedAt + Number(seconds) * SECOND_MILLISECONDS
  const date = Date.parse(/retry after ([A-Z][^()\n]* GMT)/iu.exec(stderr)?.[1] ?? '')
  return Number.isNaN(date) ? undefined : date
}

/**
gh の標準エラーがレート制限のエラーなら RateLimitStop を返す。
レート制限が無効の GHES の 404（Rate limiting is not enabled.）は対象にしない
*/
export function rateLimitStopOf(stderr: string, receivedAt: number): RateLimitStop | undefined {
  const isRateLimited = /rate limit|HTTP 429/iu.test(stderr) && !stderr.includes('HTTP 404')
  if (!isRateLimited) return undefined
  const retryAt = retryAtOf(stderr, receivedAt)
  return new RateLimitStop(retryAt ?? receivedAt + DEFAULT_WAIT_MILLISECONDS, retryAt !== undefined)
}
