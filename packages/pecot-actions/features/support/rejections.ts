/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- エラーの応答は、応答した時刻を書き換える */
// board-sync と session-finish を除く action の Scenario で、GitHub がエラーを返す要求
import type { ResponseMatch, ResponseRule } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { ALERT_PATHS } from '../../tests/_helpers/security-alert-rules.js'
import { MAINTAINER } from './events.js'
import { failureOf, respondWithError } from './github-errors.js'
import type { ErrorReply, Failure } from './github-errors.js'
import { REPOSITORY } from './repository-responses.js'
import { TRACKER } from './tracker.js'

// Scenario の文の対象と、その要求。画像は 1 件目のファイル
const TARGETS = new Map<string, ResponseMatch>([
  ['Dependabot alert の一覧の取得', { method: 'GET', path: ALERT_PATHS.dependabot }],
  ['code scanning の alert の一覧の取得', { method: 'GET', path: ALERT_PATHS.codeScanning }],
  ['secret scanning の alert の一覧の取得', { method: 'GET', path: ALERT_PATHS.secretScanning }],
  ['権限の取得', { method: 'GET', path: `/repos/${REPOSITORY}/collaborators/${MAINTAINER}/permission` }],
  ['ボードの欄の取得', { operation: 'GetProjectFieldsUser' }],
  ['カードの一覧の取得', { operation: 'ListProjectItems' }],
  ['Tracker の本文の更新', { method: 'PATCH', path: `/repos/${REPOSITORY}/issues/${String(TRACKER)}` }],
  ['画像の取得', { method: 'GET', path: `/repos/${REPOSITORY}/git/blobs/b1` }],
  ['secret の名前の取得', { method: 'GET', path: `/repos/${REPOSITORY}/actions/secrets` }],
  ['ブランチの作成', { operation: 'CreateLinkedBranch' }],
])

function matchOf(target: string): ResponseMatch {
  const found = TARGETS.get(target)
  if (found === undefined) throw new Error(`要求が決まっていない対象です: ${target}`)
  return found
}

/**
target の要求に GitHub が返すエラー。REST API は、レート制限のエラーを状態コード 403 で返す
*/
export function failureFor(target: string, message: string): Failure {
  return failureOf(matchOf(target).operation === undefined ? `403 ${message}` : message)
}

/**
target の要求にエラーを返す応答。同じ要求が再送されても、エラーを返す
*/
export function rejectionOf(target: string, reply: ErrorReply): ResponseRule {
  return { match: matchOf(target), respond: respondWithError(reply), times: Number.MAX_SAFE_INTEGER, isOptional: true }
}

/**
target の要求の名前。GraphQL は operation 名、REST は `METHOD path`
*/
export function rejectedLabelOf(target: string): string {
  const { method = '', path = '', operation } = matchOf(target)
  return operation ?? `${method} ${path}`
}
