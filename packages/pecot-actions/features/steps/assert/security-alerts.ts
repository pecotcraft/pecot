/* eslint-disable security/detect-object-injection -- キーは AlertKind だけ */
// リポジトリに残っているセキュリティの alert を用意する step と、alert を確認した結果のログを確認する step
import { Given, Then, type World } from '@cucumber/cucumber'

import { alertNumbersIn, blocksAbout } from '../../support/alert-log.js'
import { ALERT_KINDS, alertKindOf, alertsOf, alertsUrlOf, LEAKED_ACCESS_KEY } from '../../support/security-alerts.js'
import type { AlertKind } from '../../support/security-alerts.js'
import { stepLogOf } from '../../support/step-log.js'

const FIRST_ALERT = 1
const FALSE_POSITIVE_ALERT = 2

function requireAvailable(world: World, kind: AlertKind): void {
  const { availability } = alertsOf(world)[kind]
  if (availability !== 'available') throw new Error(`${kind} の alert が有効になっていません: ${availability}`)
}

Given('リポジトリに、重大度が note の code scanning の open の alert が 1 件ある', function (this: World) {
  alertsOf(this)['code scanning'].alerts.push({ number: FIRST_ALERT, state: 'open', details: { rule: { severity: 'note' } } })
})

Given('リポジトリに、AWS のアクセスキーを検出した secret scanning の open の alert が 1 件ある', function (this: World) {
  alertsOf(this)['secret scanning'].alerts.push({ number: FIRST_ALERT, state: 'open', details: { secret_type: 'aws_access_key_id' } })
})

Given('リポジトリの code scanning の alert が、誤検知として閉じた 1 件だけになっている', function (this: World) {
  alertsOf(this)['code scanning'].alerts.push({ number: FALSE_POSITIVE_ALERT, state: 'dismissed', details: { dismissed_reason: 'false positive', rule: { severity: 'error' } } })
})

Given(/^リポジトリに、番号が (\d+) の (code scanning|secret scanning) の open の alert がある$/u, function (this: World, number: string, kind: string) {
  alertsOf(this)[alertKindOf(kind)].alerts.push({ number: Number(number), state: 'open', details: {} })
})

Given(/^リポジトリに、([\w-]+) の重大度が (critical|high|medium|low) の Dependabot の open の alert がある$/u, function (this: World, name: string, severity: string) {
  const { alerts } = alertsOf(this).Dependabot
  alerts.push({ number: alerts.length + 1, state: 'open', details: { dependency: { package: { name } }, security_vulnerability: { severity } } })
})

Given(/^リポジトリに、open の alert が(?: 1 件も)?無い$/u, function (this: World) {
  const remaining = Object.values(alertsOf(this)).flatMap(list => list.alerts.filter(alert => alert.state === 'open'))
  if (remaining.length > 0) throw new Error(`open の alert があります: ${JSON.stringify(remaining)}`)
})

Given(/^リポジトリで、(code scanning|secret scanning|Dependabot)(?: の alert)? が有効になっている$/u, function (this: World, kind: string) {
  requireAvailable(this, alertKindOf(kind))
})

Given(/^リポジトリで、(secret scanning|Dependabot)(?: の alert)? が無効になっている$/u, function (this: World, kind: string) {
  alertsOf(this)[alertKindOf(kind)].availability = 'disabled'
})

Given('private のリポジトリで、GitHub Code Security が無効になっている', function (this: World) {
  alertsOf(this)['code scanning'].availability = 'disabled'
})

Given('リポジトリで、コードの解析が 1 度も実行されていない', function (this: World) {
  alertsOf(this)['code scanning'].availability = 'never-analyzed'
})

Given(/^ワークフローのトークンが、(code scanning|Dependabot) の alert の読み取りを許可されていない$/u, function (this: World, kind: string) {
  alertsOf(this)[alertKindOf(kind)].availability = 'denied'
})

Given('GitHub が、障害のため secret scanning の alert を返さない', function (this: World) {
  alertsOf(this)['secret scanning'].availability = 'unavailable'
})

Then(/^(code scanning|secret scanning) の alert を確認できない理由が、ログに出力される$/u, function (this: World, name: string) {
  const reasons = new Map<string, string>([['code scanning', 'access denied'], ['secret scanning', '503']])
  requireBlock(this, alertKindOf(name), 'error', reasons.get(name) ?? '')
})

Then(/^無効のため (code scanning|secret scanning|Dependabot)(?: の alert)? を確認していないことが、ログに出力される$/u, function (this: World, name: string) {
  requireBlock(this, alertKindOf(name), 'skipped', 'feature disabled')
})

Then('解析の結果が無いため code scanning を確認していないことが、ログに出力される', function (this: World) {
  requireBlock(this, 'code scanning', 'skipped', 'no analysis found')
})

Then('code scanning の alert の件数が、ログに出力されない', function (this: World) {
  const log = stepLogOf(this)
  if (/code scanning (?:alerts: \d|has \d)/u.test(log)) throw new Error(`ログに、code scanning の alert の件数があります: ${log}`)
})

Then(/^ログに、(code scanning|secret scanning) の alert の番号 (\d+) が出力される$/u, function (this: World, kind: string, number: string) {
  const log = stepLogOf(this)
  if (!alertNumbersIn(log, alertKindOf(kind)).includes(Number(number))) throw new Error(`ログに、${kind} の alert の番号 ${number} がありません: ${log}`)
})

Then('ログに、code scanning の alert の一覧の URL が出力される', function (this: World) {
  requireBlock(this, 'code scanning', 'error', alertsUrlOf('code scanning'))
})

Then('ログに、alert を修正するか理由を選択して閉じてから再実行する案内が出力される', function (this: World) {
  requireBlock(this, 'code scanning', 'error', 'close them (fixed, or dismissed with a reason) and run the check again')
})

Then('ログに、Dependabot・code scanning・secret scanning の alert が、それぞれ 0 件と出力される', function (this: World) {
  for (const kind of ALERT_KINDS) requireBlock(this, kind, 'count', 'alerts: 0')
})

Then('警告に、2 件の alert の番号・パッケージの名前・重大度が表示される', function (this: World) {
  for (const alert of ['#1 (glob, critical)', '#2 (minimatch, medium)']) requireBlock(this, 'Dependabot', 'warning', alert)
})

Then('警告に、最も高い重大度として critical が表示される', function (this: World) {
  requireBlock(this, 'Dependabot', 'warning', 'highest severity: critical')
})

Then('警告に、Dependabot の alert の一覧の URL が表示される', function (this: World) {
  requireBlock(this, 'Dependabot', 'warning', alertsUrlOf('Dependabot'))
})

Then('GitHub がアクセスを拒否したことが、警告に表示される', function (this: World) {
  requireBlock(this, 'Dependabot', 'warning', 'access denied')
})

Then('secret scanning が検出したアクセスキーの値が、ログに出力されない', function (this: World) {
  const log = stepLogOf(this)
  if (alertNumbersIn(log, 'secret scanning').length === 0) throw new Error(`secret scanning の alert を確認していません: ${log}`)
  if (log.includes(LEAKED_ACCESS_KEY)) throw new Error('ログに、アクセスキーの値があります')
})

function requireBlock(world: World, kind: AlertKind, prefix: 'count' | 'error' | 'skipped' | 'warning', text: string): void {
  const log = stepLogOf(world)
  if (blocksAbout(log, kind, prefix).every(block => !block.includes(text))) throw new Error(`${prefix} の行に「${text}」がありません（${kind}）: ${log}`)
}
