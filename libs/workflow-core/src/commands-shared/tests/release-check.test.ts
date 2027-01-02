/**
@module-tag component-integration
*/
// リリース前の確認 runReleaseCheck。GitHub はサーバのテストダブルにする。
// 利用者に約束する動作は、packages/pecot-actions/features/pa-action-release-check.feature のシナリオで確認する。
import { describe, expect, it, vi } from 'vitest'

import { givenStepSync, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import { capture } from '../../../tests/_helpers/captured-io.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { useFakeDelay } from '../../../tests/_helpers/fake-delay.js'
import { timesOf } from '../../../tests/_helpers/fake-github/server.js'
import type { ResponseRule } from '../../../tests/_helpers/fake-github/server.js'
import { remainingRequests, startServer, useFakeGithub } from '../../infra/github/tests/fake-client.js'
import { CommandExit } from '../command-definition.js'
import { runReleaseCheck } from '../release-check.js'
// 案内のコマンドの形を登録する
import '../../../tests/_helpers/hint-commands.js'

testFeature('PA-ACTION-RELEASE_CHECK')

vi.mock('node:timers/promises', async () => await import('../../../tests/_helpers/fake-delay.js'))

useFakeGithub()
useFakeDelay()

const REPOSITORY = '/repos/acme/demo'
const OPEN = { state: 'open', per_page: '100' }
const SECRET = { state: 'open', hide_secret: 'true', per_page: '100' }

function listRule(kind: string, query: Readonly<Record<string, string>>, body: unknown, status = 200): ResponseRule {
  return { match: { method: 'GET', path: `${REPOSITORY}/${kind}/alerts`, query }, respond: { status, body }, times: timesOf({ status }) }
}

interface Alerts {
  readonly dependabot?: ResponseRule
  readonly codeScanning?: ResponseRule
  readonly secretScanning?: ResponseRule
}

function alertRules(alerts: Readonly<Alerts> = {}): ResponseRule[] {
  return [
    remainingRequests(),
    alerts.dependabot ?? listRule('dependabot', OPEN, []),
    alerts.codeScanning ?? listRule('code-scanning', OPEN, []),
    alerts.secretScanning ?? listRule('secret-scanning', OPEN, []),
  ]
}

interface Outcome {
  readonly code: number
  readonly kind: string | undefined
  readonly stdout: string
  readonly stderr: string
}

async function check(rules: readonly ResponseRule[]): Promise<Outcome> {
  await startServer(rules)
  const io = capture()
  try {
    const code = await runReleaseCheck({ host: 'github.com', owner: 'acme', repository: 'demo', token: 'ghs_secret-token-value' }, io)
    return { code, kind: undefined, stdout: io.out.join(''), stderr: io.err.join('') }
  }
  catch (error: unknown) {
    if (!(error instanceof CommandExit)) throw error
    return { code: error.exitCode, kind: error.kind, stdout: io.out.join(''), stderr: io.err.join('') }
  }
}

const stderrOf = (outcome: Readonly<Outcome>): string => outcome.stderr

describe('runReleaseCheck', () => {
  it('Dependabot の alert が 1 件で重大度が無ければ、単数形で重大度を省いた warning を出す', async () => {
    await explains('リリース前の確認 `runReleaseCheck` のテストです。重大度の無い open の Dependabot alert が 1 件ある場合に、単数形で重大度の無い `warning` の行を出すことを確認します。')
    const rules = givenStepSync('重大度の無い open の Dependabot alert が 1 件ある', () => alertRules({ dependabot: listRule('dependabot', OPEN, [{ number: 8 }]) }))
    const outcome = await whenStep('リリース前の点検をする', async () => await check(rules))
    thenStepSync('単数形で重大度の無い warning の行を出す', () => {
      expect(outcome.code).toBe(0)
      expect(stderrOf(outcome)).toContain('warning: 1 open Dependabot alert. The release is not blocked.\n  #8\n')
    })
  })

  it('Dependabot alert を読めなくても、理由を warning に出して通る', async () => {
    await explains('リリース前の確認 `runReleaseCheck` のテストです。Dependabot alert の取得が 502 で失敗した場合に、理由を `warning` の行に出し、残りの確認を続けて 0 を返すことを確認します。')
    const rules = givenStepSync('Dependabot alert の取得が 502 になる GitHub のテストダブルのサーバの応答がある', () => alertRules({ dependabot: listRule('dependabot', OPEN, { message: 'Bad Gateway' }, 502) }))
    const outcome = await whenStep('リリース前の点検をする', async () => await check(rules))
    thenStepSync('理由を warning の行に出し、残りの確認を続けて 0 を返す', () => {
      expect(outcome.code).toBe(0)
      expect(stderrOf(outcome)).toMatch(/^warning: could not check Dependabot alerts\. The release is not blocked\.\n {2}reason: .*502/u)
    })
  })

  it('secret scanning に open の alert が複数あると、複数形の error を出して失敗にする', async () => {
    await explains('リリース前の確認 `runReleaseCheck` のテストです。secret scanning に open の alert が 2 件ある場合に、複数形の `error` の行を出して終了コード 1 で止めることを確認します。')
    const rules = givenStepSync('open の secret scanning alert が 2 件ある GitHub のテストダブルのサーバの応答がある', () => alertRules({ secretScanning: listRule('secret-scanning', SECRET, [{ number: 4 }, { number: 5 }]) }))
    const outcome = await whenStep('リリース前の点検をする', async () => await check(rules))
    thenStepSync('複数形の error の行を出して終了コード 1 で止める', () => {
      expect(outcome.code).toBe(1)
      expect(stderrOf(outcome)).toContain('error: secret scanning has 2 open alerts\n  #4\n  #5\n')
    })
  })
})
