/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- alert の状態を書き換える */
/* eslint-disable security/detect-object-injection -- キーは AlertKind だけ */
// Scenario のリポジトリに残っているセキュリティの alert と、その一覧の要求に対する GitHub の応答。
// エラーの本文は、GitHub の REST API が返す文と同じにする。
import type { World } from '@cucumber/cucumber'

import type { RecordedRequest, ResponseRule, ResponseSpec } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'

export const ALERT_REPOSITORY = 'acme/demo'
export const LEAKED_ACCESS_KEY = 'AKIAIOSFODNN7EXAMPLE'

export type AlertKind = 'Dependabot' | 'code scanning' | 'secret scanning'
export const ALERT_KINDS: readonly AlertKind[] = ['Dependabot', 'code scanning', 'secret scanning']

/**
一覧の要求に対する応答の種類。never-analyzed は、コードの解析が 1 度も実行されていない
*/
export type Availability = 'available' | 'denied' | 'disabled' | 'never-analyzed' | 'unavailable'

interface Alert {
  readonly number: number
  readonly state: 'dismissed' | 'open'
  readonly details: Readonly<Record<string, unknown>>
}

export interface AlertList {
  availability: Availability
  readonly alerts: Alert[]
}

export type RepositoryAlerts = Readonly<Record<AlertKind, AlertList>>

const PATHS: Readonly<Record<AlertKind, string>> = { 'Dependabot': 'dependabot', 'code scanning': 'code-scanning', 'secret scanning': 'secret-scanning' }

const DISABLED: Readonly<Record<AlertKind, ResponseSpec>> = {
  'Dependabot': { status: 403, body: { message: 'Dependabot alerts are disabled for this repository.' } },
  'code scanning': { status: 403, body: { message: 'Code Security must be enabled for this repository to use code scanning.' } },
  'secret scanning': { status: 404, body: { message: 'Secret scanning is disabled on this repository.' } },
}
const DENIED: ResponseSpec = { status: 403, body: { message: 'Resource not accessible by integration' } }
const NEVER_ANALYZED: ResponseSpec = { status: 404, body: { message: 'no analysis found' } }
const UNAVAILABLE: ResponseSpec = { status: 503, body: { message: 'Service Unavailable' } }

const STATES = new WeakMap<World, RepositoryAlerts>()

export function alertsOf(world: World): RepositoryAlerts {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: RepositoryAlerts = {
    'Dependabot': { availability: 'available', alerts: [] },
    'code scanning': { availability: 'available', alerts: [] },
    'secret scanning': { availability: 'available', alerts: [] },
  }
  STATES.set(world, created)
  return created
}

export function alertKindOf(name: string): AlertKind {
  const found = ALERT_KINDS.find(kind => kind === name)
  if (found === undefined) throw new Error(`alert の種類ではありません: ${name}`)
  return found
}

/**
一覧の Web の URL
*/
export function alertsUrlOf(kind: AlertKind): string {
  return `https://github.com/${ALERT_REPOSITORY}/security/${PATHS[kind]}`
}

function queryOf(requests: readonly RecordedRequest[]): Readonly<Record<string, string>> {
  const last = requests.at(-1)
  return last?.type === 'rest' ? last.query : {}
}

// GitHub と同じく、state の指定が無ければ閉じた alert も、hide_secret の指定が無ければシークレットの値も返す
function listed(kind: AlertKind, alerts: readonly Alert[], requests: readonly RecordedRequest[]): ResponseSpec {
  const query = queryOf(requests)
  const matching = query['state'] === undefined ? alerts : alerts.filter(alert => alert.state === query['state'])
  const isSecretShown = kind === 'secret scanning' && query['hide_secret'] !== 'true'
  return { status: 200, body: matching.map(({ number, state, details }) => ({ number, state, ...details, ...isSecretShown && { secret: LEAKED_ACCESS_KEY } })) }
}

function respond(kind: AlertKind, list: AlertList, requests: readonly RecordedRequest[]): ResponseSpec {
  switch (list.availability) {
    case 'available': { return listed(kind, list.alerts, requests) }
    case 'denied': { return DENIED }
    case 'disabled': { return DISABLED[kind] }
    case 'never-analyzed': { return NEVER_ANALYZED }
    case 'unavailable': { return UNAVAILABLE }
  }
}

function always(path: string, response: ResponseRule['respond']): ResponseRule {
  return { match: { method: 'GET', path: `/repos/${ALERT_REPOSITORY}${path}` }, respond: response, times: Infinity }
}

/**
alert を読み取る権限だけを持つトークンの要求に対する応答。リポジトリの設定を読み取る権限は無い
*/
export function alertResponses(alerts: RepositoryAlerts): readonly ResponseRule[] {
  return [
    ...ALERT_KINDS.map(kind => always(`/${PATHS[kind]}/alerts`, requests => respond(kind, alerts[kind], requests))),
    always('/vulnerability-alerts', DENIED),
    always('', { status: 200, body: { full_name: ALERT_REPOSITORY, default_branch: 'main' } }),
  ]
}
