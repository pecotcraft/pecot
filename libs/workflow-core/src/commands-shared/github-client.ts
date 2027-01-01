/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- GitHubClient は内部の状態を持つ */
// 各コマンドが、診断の出力先 out を渡す形をそろえて GitHub クライアントを作る。
import type { ProjectConfig } from '../domain/config.js'
import { InvalidValueError } from '../domain/errors.js'
import { TransportFailure } from '../infra/github/client.js'
import type { GitHubClientOptions } from '../infra/github/client.js'
import { GitHubClient } from '../infra/github/index.js'
import { GitHubAPIError, RateLimitStop } from '../infra/github/errors.js'
import { stopWith } from './command-stop.js'
import { kindOfFailure } from './failure.js'
import type { Output } from './output.js'

type ClientBehavior = Pick<GitHubClientOptions, 'mutationInterval' | 'retriesTimeouts' | 'token' | 'usesConditionalRequests'>

/**
host 向けのクライアントを作る。host が undefined なら既定のホスト。環境にトークンが無いときは、最初の要求の前に gh auth token を読む
*/
export function createGitHubClient(out: Readonly<Output>, host: string | undefined, behavior: Readonly<ClientBehavior> = {}): GitHubClient {
  return new GitHubClient({ ...behavior, host, diagnostics: out, signal: out.signal })
}

/**
createGitHubClient で作り、トークンまで読み終えたクライアントを返す。認証の失敗（GitHubAuthError）を、最初の要求の失敗と分けて出すときに使う
*/
export async function createAuthenticatedGitHubClient(out: Readonly<Output>, host: string | undefined, behavior: Readonly<ClientBehavior> = {}): Promise<GitHubClient> {
  const client = createGitHubClient(out, host, behavior)
  await client.ensureToken()
  return client
}

// 通信の失敗と、JSON でない応答は、残りを読めなかった場合として undefined にする。取り消しは、そのまま投げる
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
GitHub の失敗（GitHubAPIError と、接続の失敗の TransportFailure）なら、その文を返す。それ以外は投げ直す
*/
export function apiFailureMessage(error: unknown): string {
  if (error instanceof GitHubAPIError || error instanceof TransportFailure) return error.message
  throw error
}

/**
apiFailureMessage の、ツールの結果に入れる版。レート制限による停止も、再開できる時刻を含む文にする
*/
export function toolFailureMessage(error: unknown): string {
  return error instanceof RateLimitStop ? error.toolMessage : apiFailureMessage(error)
}

/**
クライアントを作る。認証などの失敗は error の行にして終了コード 1 で止める
*/
export async function makeClient(out: Readonly<Output>, config: Readonly<ProjectConfig>, behavior: Readonly<ClientBehavior> = {}): Promise<GitHubClient> {
  try {
    return await createAuthenticatedGitHubClient(out, config.host, behavior)
  }
  catch (error: unknown) {
    if (!(error instanceof GitHubAPIError)) throw error
    return stopWith(out, error.message, kindOfFailure(error))
  }
}
