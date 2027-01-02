// レート制限で停止したことの後の step への通知と、gh が受信したレート制限のエラーの判定。
import { exportVariable } from '@actions/core'

import { parseJsonText } from '@pecot/workflow-core/domain/json.js'
import { RateLimitStop } from '@pecot/workflow-core/infra/github/errors.js'
import { rateLimitResetOf } from '@pecot/workflow-core/infra/github/rate-limit.js'

const SECOND_MILLISECONDS = 1000
// gh は、レート制限が解除される時刻を出力しないことがある。GitHub の 1 次のレート制限は 1 時間ごとに解除される
const DEFAULT_WAIT_MILLISECONDS = 60 * 60 * SECOND_MILLISECONDS

/**
レート制限で停止したことを、job の後の step に伝える。ワークフローは、この変数が true なら、残りの要求とトークンの失効を省く
*/
export function exportRateLimited(): void {
  // GITHUB_ENV が無いと、@actions/core は廃止された set-env コマンドを標準出力に書く
  if (process.env['GITHUB_ENV'] !== undefined) exportVariable('PECOT_RATE_LIMITED', 'true')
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
