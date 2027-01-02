// alert の一覧の応答。tracker-sync の security のテストと Scenario が共有する。
import type { JsonObject } from '@pecot/workflow-core/domain/json.js'
import { timesOf } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { ResponseRule, ResponseSpec } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'

const REPOSITORY = '/repos/acme/demo'

export function dependabotAlert(number: number, severity = 'medium', summary?: string): JsonObject {
  const advisory = { ghsa_id: 'GHSA-aaaa-bbbb-cccc', ...(summary !== undefined && { summary }) }
  return {
    number,
    html_url: `https://ghes.example.com/acme/demo/security/dependabot/${String(number)}`,
    security_vulnerability: { severity },
    security_advisory: advisory,
    dependency: { package: { name: 'pkg' } },
  }
}

export function codeScanningAlert(number: number, rule?: Readonly<JsonObject>): JsonObject {
  return { number, rule: { id: 'js/xss', ...rule ?? { severity: 'error' } } }
}

export function secretScanningAlert(number: number): JsonObject {
  return { number, secret_type: 'example_token' }
}

export const ALERT_PATHS: Readonly<Record<'dependabot' | 'codeScanning' | 'secretScanning', string>> = {
  dependabot: `${REPOSITORY}/dependabot/alerts`,
  codeScanning: `${REPOSITORY}/code-scanning/alerts`,
  secretScanning: `${REPOSITORY}/secret-scanning/alerts`,
}

export interface AlertResponses {
  readonly dependabot?: readonly JsonObject[]
  readonly codeScanning?: readonly JsonObject[]
  readonly secretScanning?: readonly JsonObject[]
  /**
  取得が失敗する種類の応答。alert の配列より優先する
  */
  readonly dependabotFailure?: ResponseSpec
  readonly codeScanningFailure?: ResponseSpec
  readonly secretScanningFailure?: ResponseSpec
}

function alertRule(path: string, query: Readonly<Record<string, string>>, alerts: readonly JsonObject[] | undefined, failed: ResponseSpec | undefined): ResponseRule {
  const respond = failed ?? { status: 200, body: alerts ?? [] }
  return { match: { method: 'GET', path, query }, respond, times: timesOf(respond) }
}

/**
3 種類の一覧の応答（この順で要求される）。省いた種類は 0 件
*/
export function alertLists(responses: Readonly<AlertResponses>): ResponseRule[] {
  return [
    alertRule(ALERT_PATHS.dependabot, { state: 'open', per_page: '100' }, responses.dependabot, responses.dependabotFailure),
    alertRule(ALERT_PATHS.codeScanning, { state: 'open', per_page: '100' }, responses.codeScanning, responses.codeScanningFailure),
    alertRule(ALERT_PATHS.secretScanning, { state: 'open', hide_secret: 'true', per_page: '100' }, responses.secretScanning, responses.secretScanningFailure),
  ]
}
