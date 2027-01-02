// tracker-sync の security のテストが共有する準備。alert の応答・Tracker の Issue・ボードの応答を組み立てる。
import type { JsonObject } from '@pecot/workflow-core/domain/json.js'
import { renderTrackerBody } from '@pecot/workflow-core/domain/security-tracker.js'
import type { TrackerEntry } from '@pecot/workflow-core/domain/security-tracker.js'
import type { RecordedRequest, ResponseRule, ResponseSpec } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { alertLists } from './security-alert-rules.js'
import type { AlertResponses } from './security-alert-rules.js'

import { issueListRule } from './tracker-sync-case.js'

export { ALERT_PATHS, alertLists, codeScanningAlert, dependabotAlert, secretScanningAlert } from './security-alert-rules.js'
export type { AlertResponses } from './security-alert-rules.js'

export const TODAY_TITLE = '[Tracker] security alert — 2026-11-09'
const REPOSITORY = '/repos/acme/demo'

// --- alert の応答 ---

/**
失敗の応答。本文は message だけ
*/
export function failure(status: number, message: string): ResponseSpec {
  return { status, body: { message } }
}

/**
リポジトリの secret scanning の状態。404 の後に無効かどうかを確かめる要求への応答
*/
export function secretScanningStatus(status: string): ResponseRule {
  return { match: { method: 'GET', path: REPOSITORY }, respond: { status: 200, body: { security_and_analysis: { secret_scanning: { status } } } }, times: 1 }
}

export function vulnerabilityAlertsEnabled(): ResponseRule {
  return { match: { method: 'GET', path: `${REPOSITORY}/vulnerability-alerts` }, respond: { status: 204 }, times: 1 }
}

// --- Tracker の Issue ---

export function trackerEntry(kind: TrackerEntry['kind'], number: number, extra: Partial<TrackerEntry> = {}): TrackerEntry {
  // secret scanning は GitHub が重大度を持たない
  return { kind, number, severity: kind === 'secret-scanning' ? undefined : 'medium', package: undefined, ghsa: undefined, summary: undefined, ...extra }
}

/**
dependabot の alert #number に対応する行（dependabotAlert の既定と同じ内容）
*/
export function dependabotEntry(number: number): TrackerEntry {
  return trackerEntry('dependabot', number, { package: 'pkg', ghsa: 'GHSA-aaaa-bbbb-cccc' })
}

export function trackerBody(...entries: readonly TrackerEntry[]): string {
  return renderTrackerBody(entries, 'ghes.example.com', 'acme', 'demo')
}

export function trackerIssue(number: number, body: string, state = 'open'): JsonObject {
  return { number, state, body, labels: [{ name: 'security-alert' }] }
}

export function issueList(issues: readonly JsonObject[], status = 200): ResponseRule {
  return issueListRule('security-alert', issues, status)
}

/**
alert の 3 種の一覧と Issue の一覧（この順で要求される）
*/
export function listings(responses: Readonly<AlertResponses>, issues: readonly JsonObject[]): ResponseRule[] {
  return [...alertLists(responses), issueList(issues)]
}

// --- 書き込みの応答 ---

export function patchedTracker(number: number, status = 200): ResponseRule {
  const body = status === 200 ? { number } : { message: 'too long' }
  return { match: { method: 'PATCH', path: `${REPOSITORY}/issues/${String(number)}` }, respond: { status, body }, times: 1 }
}

// --- 受けた要求の読み取り ---

export function restWrites(requests: readonly RecordedRequest[]): RecordedRequest[] {
  return requests.filter(request => request.type === 'rest' && request.method !== 'GET')
}

export function graphqlOperations(requests: readonly RecordedRequest[]): string[] {
  return requests.filter(request => request.type === 'graphql').map(request => request.operation)
}

/**
指定の REST の書き込みの本文（JSON のオブジェクト）
*/
export function writtenBody(requests: readonly RecordedRequest[], method: string, path: string): Record<string, unknown> | undefined {
  for (const request of requests) {
    if (request.type === 'rest' && request.method === method && request.path === path && typeof request.body === 'object' && request.body !== null) {
      return Object.fromEntries(Object.entries(request.body))
    }
  }
  return undefined
}

export function bodyText(requests: readonly RecordedRequest[], method: string, path: string): string {
  const body = writtenBody(requests, method, path)?.['body']
  return typeof body === 'string' ? body : ''
}

export function createdBody(requests: readonly RecordedRequest[]): Record<string, unknown> | undefined {
  return writtenBody(requests, 'POST', `${REPOSITORY}/issues`)
}

export function updatedBody(requests: readonly RecordedRequest[], number: number): string {
  return bodyText(requests, 'PATCH', `${REPOSITORY}/issues/${String(number)}`)
}
