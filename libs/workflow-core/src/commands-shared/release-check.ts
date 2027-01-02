// リリース前の確認の判定。pecot-actions の release-check が使う
import { z } from 'zod'

import { DependabotAlertError, fetchDependabotAlertStatus } from '../domain/dependabot.js'
import type { DependabotAlertStatus } from '../domain/dependabot.js'
import { PecotError } from '../domain/errors.js'
import { fetchCodeScanningStatus, fetchSecretScanningStatus, SecurityAlertError } from '../domain/security-alerts.js'
import type { ScanAlertStatus, ScanAvailability } from '../domain/security-alerts.js'
import { TransportFailure } from '../infra/github/client.js'
import { createDependabotSource } from '../infra/github/dependabot-source.js'
import { GitHubAPIError, RateLimitStop } from '../infra/github/errors.js'
import type { GitHubClient } from '../infra/github/index.js'
import { createScanAlertSource } from '../infra/github/security-alerts-source.js'
import { CommandExit } from './command-definition.js'
import type { CommandIo } from './command-definition.js'
import { hinted } from './command-hint.js'
import { createAuthenticatedGitHubClient, requireRemainingRequests } from './github-client.js'
import { createOutput } from './output.js'
import type { Output } from './output.js'

/**
確認の対象のリポジトリ。token は alert を読み取るトークン。無ければ、クライアントが環境変数か gh から読む
*/
export interface ReleaseCheckTarget {
  readonly host: string
  readonly owner: string
  readonly repository: string
  readonly token: string | undefined
}

async function clientFor(out: Readonly<Output>, target: ReleaseCheckTarget): Promise<GitHubClient> {
  const client = await createAuthenticatedGitHubClient(out, target.host, { token: target.token })
  await requireRemainingRequests(client)
  return client
}

function alertLabel(number: number, packageName: string | undefined, severity: string | undefined): string {
  const detail = [packageName, severity].filter(value => value !== undefined && value !== '').join(', ')
  return detail === '' ? `#${String(number)}` : `#${String(number)} (${detail})`
}

// 理由は 1 行目だけを使い、末尾の句点を落とす
function warnAlertsUnavailable(out: Readonly<Output>, reason: string): void {
  const [first = ''] = reason.trim().split(/\r\n|[\n\r]/u, 1)
  out.warning(`could not check Dependabot alerts. The release is not blocked.\nreason: ${first.trim().replace(/\.+$/u, '').trimEnd()}`)
}

// open の Dependabot alert は警告だけで、リリースを止めない。読めた状態を返し、読めなければ undefined
async function checkDependabotAlerts(out: Readonly<Output>, target: ReleaseCheckTarget, client: () => Promise<GitHubClient>, skip: (check: string) => void): Promise<DependabotAlertStatus | undefined> {
  let status
  try {
    status = await fetchDependabotAlertStatus(createDependabotSource(await client()), target.host, target.owner, target.repository)
  }
  catch (error: unknown) {
    if (error instanceof DependabotAlertError) {
      warnAlertsUnavailable(out, error.message)
      return undefined
    }
    if (error instanceof GitHubAPIError) {
      warnAlertsUnavailable(out, error.message)
      return undefined
    }
    throw error
  }

  if (!status.enabled) {
    skip('Dependabot alerts (feature disabled)')
    return status
  }
  if (status.openCount === 0) {
    out.count('open Dependabot alerts', 0)
    return status
  }
  const severity = status.maxSeverity === undefined ? '' : ` (highest severity: ${status.maxSeverity})`
  const listing = status.openAlerts.map(alert => `\n${alertLabel(alert.number, alert.package, alert.severity)}`).join('')
  const noun = status.openCount === 1 ? 'alert' : 'alerts'
  out.warning(`${String(status.openCount)} open Dependabot ${noun}${severity}. The release is not blocked.${listing}\n→ ${status.alertsUrl}`)
  return status
}

const SKIP_REASONS: Readonly<Record<Exclude<ScanAvailability, 'available'>, string>> = {
  'disabled': 'feature disabled',
  'no-analysis': 'no analysis found',
}

/**
code scanning・secret scanning の open の alert があれば、false を返す。機能が無効か、解析の結果がまだ無いリポジトリは通る
*/
async function isScanningPassed(out: Readonly<Output>, name: string, fetchStatus: () => Promise<ScanAlertStatus>, skip: (check: string) => void): Promise<boolean> {
  let status: ScanAlertStatus
  try {
    status = await fetchStatus()
  }
  catch (error: unknown) {
    if (!(error instanceof SecurityAlertError)) throw error
    out.error(`could not check ${name}: ${error.message}`)
    return false
  }
  if (status.availability !== 'available') {
    skip(`${name} (${SKIP_REASONS[status.availability]})`)
    return true
  }
  if (status.openCount === 0) {
    out.count(`open ${name} alerts`, 0)
    return true
  }
  const listing = status.openNumbers.map(number => `\n#${String(number)}`).join('')
  out.error(hinted`${name} has ${String(status.openCount)} open ${status.openCount === 1 ? 'alert' : 'alerts'}${listing}\n→ ${status.alertsUrl}\nclose them (fixed, or dismissed with a reason) and run the check again`)
  return false
}

interface AlertChecks {
  readonly isPassed: boolean
  /**
  skipped: の行に出した確認
  */
  readonly skipped: readonly string[]
  /**
  Dependabot alert の状態。読めなければ undefined
  */
  readonly dependabot: DependabotAlertStatus | undefined
}

/**
3 種を確かめる。レート制限以外で 1 つが失敗しても残りを続け、最後に成否を返す
*/
async function checkAlerts(out: Readonly<Output>, target: ReleaseCheckTarget): Promise<AlertChecks> {
  let created: Promise<GitHubClient> | undefined
  const client = async (): Promise<GitHubClient> => await (created ??= clientFor(out, target))
  const skipped: string[] = []
  const skip = (check: string): void => {
    out.done({ verb: 'skip', target: check, aside: true })
    skipped.push(check)
  }
  let dependabot: DependabotAlertStatus | undefined
  const checks: readonly (() => Promise<boolean>)[] = [
    async () => {
      dependabot = await checkDependabotAlerts(out, target, client, skip)
      return true
    },
    async () => await isScanningPassed(out, 'code scanning', async () => await fetchCodeScanningStatus(createScanAlertSource(await client()), target.host, target.owner, target.repository), skip),
    async () => await isScanningPassed(out, 'secret scanning', async () => await fetchSecretScanningStatus(createScanAlertSource(await client()), target.host, target.owner, target.repository), skip),
  ]
  let isPassed = true
  for (const check of checks) {
    try {
      if (!await check()) isPassed = false
    }
    catch (error: unknown) {
      if (error instanceof RateLimitStop || (!(error instanceof PecotError) && !(error instanceof TransportFailure))) throw error
      out.error(`could not check alerts: ${error.message}`)
      isPassed = false
    }
  }
  return { isPassed, skipped, dependabot }
}

export const RELEASE_CHECK_OUTPUT = z.strictObject({
  skipped: z.array(z.string()).describe('Checks skipped because the feature is disabled or has no analysis yet, as in the skipped lines (e.g. "Dependabot alerts (feature disabled)")'),
  dependabotAlerts: z.strictObject({
    enabled: z.boolean().describe('Whether Dependabot alerts are enabled'),
    openCount: z.int().describe('Number of open alerts (0 when disabled)'),
    maxSeverity: z.string().optional().describe('Highest severity of the open alerts (omitted when there is none)'),
    alertsUrl: z.string().describe('URL of the alert list'),
  }).optional().describe('Dependabot alert status (omitted when it could not be read; the release is not blocked)'),
})

/**
リリース前の確認。Dependabot・code scanning・secret scanning の alert を確かめる。
通れば 0。止まるときは error の行を出して CommandExit を投げる
*/
export async function runReleaseCheck(target: ReleaseCheckTarget, io: CommandIo): Promise<0> {
  const out = createOutput<z.input<typeof RELEASE_CHECK_OUTPUT>>(false, io)
  const alerts = await checkAlerts(out, target)
  const { dependabot } = alerts
  out.result({
    skipped: [...alerts.skipped],
    ...dependabot !== undefined && { dependabotAlerts: { enabled: dependabot.enabled, openCount: dependabot.openCount, ...dependabot.maxSeverity !== undefined && { maxSeverity: dependabot.maxSeverity }, alertsUrl: dependabot.alertsUrl } },
  })
  if (!alerts.isPassed) throw new CommandExit(1, 'preflight-failed')
  return 0
}
