/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
// release-check の action を、inputs を置いてプロセス内で呼んで確かめる。GitHub はサーバのテストダブル、作業場所は一時リポにする。
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { main } from '../../src/release-check.js'
import { useIsolatedEnvironment } from '../../../libs/workflow-core/tests/_helpers/environment.js'
import type { ResponseRule } from '../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { gitForTest } from '../../../libs/workflow-core/tests/_helpers/git-repository.js'
import { explains } from '../_helpers/explains.js'
import { givenStep, givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'
import { runActionCase, setUpProject, startGithub } from '../_helpers/action-case.js'
import type { ActionResult } from '../_helpers/action-case.js'

useIsolatedEnvironment()

const TOKEN = 'ghs_secret-token-value'
const REPOSITORY = '/repos/acme/demo'

const OPEN = { state: 'open', per_page: '100' }
const SECRET = { state: 'open', hide_secret: 'true', per_page: '100' }

interface Alerts {
  readonly dependabot?: ResponseRule
  readonly codeScanning?: ResponseRule
  readonly secretScanning?: ResponseRule
}

function listRule(kind: string, query: Readonly<Record<string, string>>, body: unknown): ResponseRule {
  return { match: { method: 'GET', path: `${REPOSITORY}/${kind}/alerts`, query }, respond: { status: 200, body }, times: 1 }
}

function failedList(kind: string, status: number, message: string): ResponseRule {
  return { match: { method: 'GET', path: `${REPOSITORY}/${kind}/alerts`, query: OPEN }, respond: { status, body: { message } }, times: 1 }
}

// 3 種の一覧の応答（この順で要求される）。省いた種類は 0 件
function alertRules(alerts: Readonly<Alerts> = {}): ResponseRule[] {
  return [
    alerts.dependabot ?? listRule('dependabot', OPEN, []),
    alerts.codeScanning ?? listRule('code-scanning', OPEN, []),
    alerts.secretScanning ?? listRule('secret-scanning', OPEN, []),
  ]
}

const COUNTS = 'count: open Dependabot alerts: 0\ncount: open code scanning alerts: 0\ncount: open secret scanning alerts: 0\n'

// プロジェクトの設定と origin を持つ一時リポを作る
function prepare(): string {
  const config = { host: 'github.com', owner: 'acme', project: { number: 1, id: 'PVT_1', board_url: 'https://github.com/users/acme/projects/1', fields: { workflow: { id: 'PVTSSF_workflow', options: { backlog: 'o1', pending: 'o2', ready: 'o3', active: 'o4', in_review: 'o5', archived: 'o6' } } } }, repositories: [{ owner: 'acme', name: 'demo', develop_branch: 'develop', release_branch: 'main' }] }
  const { root } = setUpProject({ files: { '.pecot/config/projects/github.com_acme_board_acme.json': `${JSON.stringify(config)}\n` } })
  gitForTest(root, ['remote', 'add', 'origin', 'git@github.com:acme/demo.git'])
  return root
}

// プロジェクトの設定と origin を持つ一時のリポを作り、alert の一覧に応答する GitHub のテストダブルを起動する
async function givenRepositoryAndAlerts(rules: readonly ResponseRule[]): Promise<string> {
  const root = givenStepSync('プロジェクトの設定と origin を持つ一時のリポを作成する', () => prepare())
  await givenStep('alert の一覧に応答する GitHub のテストダブルを起動する', async () => await startGithub(rules))
  return root
}

async function whenChecked(inputs: Readonly<Record<string, string | undefined>> = {}): Promise<ActionResult> {
  return await whenStep('release-check の action を呼び出す', async () => await runActionCase(main, { token: TOKEN, ...inputs }))
}

describe('release check', () => {
  it('alert が 0 件なら、3 種の件数を count の行で出して通る', async (context) => {
    await verifies(context, 'PA-RELEASE-CHECK-01')
    await explains('`release-check` の action のテストです。3 種類の alert がどれも 0 件のときを確かめます。3 つの `count` の行だけを出し、終了コード 0 で終わることを確認します。')
    await givenRepositoryAndAlerts(alertRules())
    const result = await whenChecked()
    await thenStep('終了コード 0 で、3 つの count の行だけが標準エラーに出る', () => {
      expect(result.code).toBe(0)
      expect(result.stderr).toBe(COUNTS)
      expect(result.stdout).toBe('')
    })
  })

  it('Dependabot の open の alert は warning の行で知らせ、通る', async (context) => {
    await verifies(context, 'PA-RELEASE-CHECK-03')
    await explains('`release-check` の action のテストです。open の Dependabot alert が 2 件あるとき、件数・最も高い重大度・一覧を `warning` の行に出し、終了コード 0 で通ることを確認します。')
    const alerts = [
      { number: 1, dependency: { package: { name: 'minimatch' } }, security_vulnerability: { severity: 'medium' } },
      { number: 3, dependency: { package: { name: 'glob' } }, security_vulnerability: { severity: 'critical' } },
    ]
    await givenRepositoryAndAlerts(alertRules({ dependabot: listRule('dependabot', OPEN, alerts) }))
    const result = await whenChecked()
    await thenStep('終了コード 0 で、Dependabot の warning の行と残りの件数が標準エラーに出る', () => {
      expect(result.code).toBe(0)
      expect(result.stderr).toBe('warning: 2 open Dependabot alerts (highest severity: critical). The release is not blocked.\n  #1 (minimatch, medium)\n  #3 (glob, critical)\n  → https://github.com/acme/demo/security/dependabot\ncount: open code scanning alerts: 0\ncount: open secret scanning alerts: 0\n')
    })
  })

  it('Dependabot alert を読めなくても、理由を warning の行に出して通る', async (context) => {
    await verifies(context, 'PA-RELEASE-CHECK-04')
    await explains('`release-check` の action のテストです。Dependabot alert の取得が 502 で失敗しても、理由を `warning` の行に出し、残りの確認を続けて終了コード 0 で通ることを確認します。')
    await givenRepositoryAndAlerts(alertRules({ dependabot: failedList('dependabot', 502, 'Bad Gateway') }))
    const result = await whenChecked()
    await thenStep('終了コード 0 で、取得に失敗した理由の warning の行が標準エラーに出る', () => {
      expect(result.code).toBe(0)
      expect(result.stderr).toMatch(/^warning: could not check Dependabot alerts\. The release is not blocked\.\n {2}reason: acme\/demo: GitHub API error: 502 Bad Gateway\ncount: open code scanning alerts: 0\ncount: open secret scanning alerts: 0\n$/u)
    })
  })

  it('code scanning に open の alert があると、error の行を出して失敗にするが、残りの確認は続ける', async (context) => {
    await verifies(context, 'PA-RELEASE-CHECK-02')
    await explains('`release-check` の action のテストです。code scanning に open の alert が 1 件あるときを確かめます。番号と一覧の URL を `error` の行に出して終了コード 1 で止め、secret scanning の確認は続けることを確認します。')
    await givenRepositoryAndAlerts(alertRules({ codeScanning: listRule('code-scanning', OPEN, [{ number: 10, rule: { severity: 'error' } }]) }))
    const result = await whenChecked()
    await thenStep('終了コード 1 で、code scanning の error の行が標準エラーに出る', () => {
      expect(result.code).toBe(1)
      expect(result.stderr).toBe('count: open Dependabot alerts: 0\nerror: code scanning has 1 open alert\n  #10\n  → https://github.com/acme/demo/security/code-scanning\n  close them (fixed, or dismissed with a reason) and run the check again\ncount: open secret scanning alerts: 0\n')
    })
  })

  it('secret scanning に open の alert があると、error の行を出して失敗にする', async (context) => {
    await verifies(context, 'PA-RELEASE-CHECK-02')
    await explains('`release-check` の action のテストです。secret scanning に open の alert が 2 件あるとき、番号と一覧の URL を `error` の行に出して終了コード 1 で止めることを確認します。')
    await givenRepositoryAndAlerts(alertRules({ secretScanning: listRule('secret-scanning', SECRET, [{ number: 4, secret_type: 'token' }, { number: 5, secret_type: 'token' }]) }))
    const result = await whenChecked()
    await thenStep('終了コード 1 で、secret scanning の error の行が標準エラーに出る', () => {
      expect(result.code).toBe(1)
      expect(result.stderr).toBe('count: open Dependabot alerts: 0\ncount: open code scanning alerts: 0\nerror: secret scanning has 2 open alerts\n  #4\n  #5\n  → https://github.com/acme/demo/security/secret-scanning\n  close them (fixed, or dismissed with a reason) and run the check again\n')
    })
  })

  it('code scanning の alert を読めないと、理由を error の行に出して失敗にし、残りの確認は続ける', async (context) => {
    await verifies(context, 'PA-RELEASE-CHECK-05')
    await explains('`release-check` の action のテストです。code scanning の取得が権限不足の 403 で失敗するとき、理由を `error` の行に出して終了コード 1 で止め、secret scanning の確認は続けることを確認します。')
    await givenRepositoryAndAlerts(alertRules({ codeScanning: failedList('code-scanning', 403, 'Resource not accessible by integration') }))
    const result = await whenChecked()
    await thenStep('終了コード 1 で、取得に失敗した理由の error の行が標準エラーに出る', () => {
      expect(result.code).toBe(1)
      expect(result.stderr).toBe('count: open Dependabot alerts: 0\nerror: could not check code scanning: acme/demo: code scanning: access denied Resource not accessible by integration\ncount: open secret scanning alerts: 0\n')
    })
  })

  it('log-file を渡すと、出力の行を同じ順でそのファイルにも書く', async (context) => {
    await verifies(context, 'PA-RELEASE-CHECK-11')
    await explains('`release-check` の action のテストです。`log-file` に、まだ無いディレクトリの下のファイルを渡したとき、ディレクトリを作り、実行のログと同じ行を同じ順で書くことを確認します。失敗した確認の行も書きます。')
    const root = await givenRepositoryAndAlerts(alertRules({ codeScanning: listRule('code-scanning', OPEN, [{ number: 10, rule: { severity: 'error' } }]) }))
    const result = await whenChecked({ 'log-file': '.pecot/tmp/release/preflight.log' })
    await thenStep('終了コード 1 で、ログのファイルの中身が標準エラーと同じになる', () => {
      expect(result.code).toBe(1)
      expect(readFileSync(path.join(root, '.pecot/tmp/release/preflight.log'), 'utf8')).toBe(result.stderr)
    })
  })
})
