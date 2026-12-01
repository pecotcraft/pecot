// リリース前の確認の判定。actions/ の release-check が使う
import { z } from 'zod'

import type { ProjectConfig } from '../domain/config.js'
import { DependabotAlertError, fetchDependabotAlertStatus } from '../domain/dependabot.js'
import type { DependabotAlertStatus } from '../domain/dependabot.js'
import { PecotError } from '../domain/errors.js'
import { fetchCodeScanningStatus, fetchSecretScanningStatus, SecurityAlertError } from '../domain/security-alerts.js'
import type { ScanAlertStatus } from '../domain/security-alerts.js'
import { TransportFailure } from '../infra/github/client.js'
import { createDependabotSource } from '../infra/github/dependabot-source.js'
import { GitHubAPIError } from '../infra/github/errors.js'
import { createScanAlertSource } from '../infra/github/security-alerts-source.js'
import { CommandExit } from './command-definition.js'
import type { CommandIo } from './command-definition.js'
import { hinted } from './command-hint.js'
import { PROJECT_INPUT, requireConfigFor } from './command-stop.js'
import { createAuthenticatedGitHubClient } from './github-client.js'
import { createOutput } from './output.js'
import type { Output } from './output.js'
import { requireRepositoryMatch } from './repository-match.js'
import { CHECK_PATH, requireReleaseTargetRepository } from './release-target.js'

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
async function checkDependabotAlerts(out: Readonly<Output>, config: ProjectConfig, owner: string, repository: string, skip: (target: string) => void): Promise<DependabotAlertStatus | undefined> {
  let status
  try {
    const client = await createAuthenticatedGitHubClient(out, config.host)
    status = await fetchDependabotAlertStatus(createDependabotSource(client), config.host, owner, repository)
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

/**
code scanning・secret scanning の open の alert があれば、false を返す。機能が無効のリポジトリは通る
*/
async function isScanningPassed(out: Readonly<Output>, name: string, fetchStatus: () => Promise<ScanAlertStatus>, skip: (target: string) => void): Promise<boolean> {
  let status: ScanAlertStatus
  try {
    status = await fetchStatus()
  }
  catch (error: unknown) {
    if (!(error instanceof SecurityAlertError)) throw error
    out.error(`could not check ${name}: ${error.message}`)
    return false
  }
  if (!status.enabled) {
    skip(`${name} (feature disabled)`)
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
3 種を確かめる。1 つが失敗しても残りを続け、最後に成否を返す
*/
async function checkAlerts(out: Readonly<Output>, config: ProjectConfig, owner: string, repository: string): Promise<AlertChecks> {
  const skipped: string[] = []
  const skip = (target: string): void => {
    out.done({ verb: 'skip', target, aside: true })
    skipped.push(target)
  }
  let dependabot: DependabotAlertStatus | undefined
  const checks: readonly (() => Promise<boolean>)[] = [
    async () => {
      dependabot = await checkDependabotAlerts(out, config, owner, repository, skip)
      return true
    },
    async () => await isScanningPassed(out, 'code scanning', async () => await fetchCodeScanningStatus(createScanAlertSource(await createAuthenticatedGitHubClient(out, config.host)), config.host, owner, repository), skip),
    async () => await isScanningPassed(out, 'secret scanning', async () => await fetchSecretScanningStatus(createScanAlertSource(await createAuthenticatedGitHubClient(out, config.host)), config.host, owner, repository), skip),
  ]
  let isPassed = true
  for (const check of checks) {
    try {
      if (!await check()) isPassed = false
    }
    catch (error: unknown) {
      if (!(error instanceof PecotError) && !(error instanceof TransportFailure)) throw error
      out.error(`could not check alerts: ${error.message}`)
      isPassed = false
    }
  }
  return { isPassed, skipped, dependabot }
}

export const RELEASE_CHECK_OUTPUT = z.strictObject({
  skipped: z.array(z.string()).describe('Checks skipped because the feature is disabled, as in the skipped lines (e.g. "Dependabot alerts (feature disabled)")'),
  dependabotAlerts: z.strictObject({
    enabled: z.boolean().describe('Whether Dependabot alerts are enabled'),
    openCount: z.int().describe('Number of open alerts (0 when disabled)'),
    maxSeverity: z.string().optional().describe('Highest severity of the open alerts (omitted when there is none)'),
    alertsUrl: z.string().describe('URL of the alert list'),
  }).optional().describe('Dependabot alert status (omitted when it could not be read; the release is not blocked)'),
})

export const RELEASE_CHECK_INPUT = z.object({
  project: PROJECT_INPUT,
})

/**
runReleaseCheck の入力。repo は全ツール共通の引数（owner/repo）
*/
export type ReleaseCheckInput = z.output<typeof RELEASE_CHECK_INPUT> & { readonly repo?: string | undefined }

/**
リリース前の確認。Dependabot・code scanning・secret scanning の alert を確かめる。
通れば 0。止まるときは error の行を出して CommandExit を投げる
*/
export async function runReleaseCheck(input: Readonly<ReleaseCheckInput>, io: CommandIo): Promise<0> {
  const adopted = requireRepositoryMatch(input.repo, io, process.cwd())
  const out = createOutput<z.input<typeof RELEASE_CHECK_OUTPUT>>(false, io)
  const target = requireReleaseTargetRepository(adopted, input.repo, out)
  const { config } = requireConfigFor(out, target, input.project, CHECK_PATH)

  const alerts = await checkAlerts(out, config, target.owner, target.repository)
  const { dependabot } = alerts
  out.result({
    skipped: [...alerts.skipped],
    ...dependabot !== undefined && { dependabotAlerts: { enabled: dependabot.enabled, openCount: dependabot.openCount, ...dependabot.maxSeverity !== undefined && { maxSeverity: dependabot.maxSeverity }, alertsUrl: dependabot.alertsUrl } },
  })
  if (!alerts.isPassed) throw new CommandExit(1, 'preflight-failed')
  return 0
}
