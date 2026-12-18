// リリース前の確認 runReleaseCheck。GitHub はサーバのテストダブル、作業場所は一時リポにする。
import { afterEach, describe, expect, it } from 'vitest'

import { givenStepSync, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import { capture } from '../../../tests/_helpers/captured-io.js'
import { setEnvironment } from '../../../tests/_helpers/environment.js'
import { explains } from '../../../tests/_helpers/explains.js'
import type { ResponseRule } from '../../../tests/_helpers/fake-github/server.js'
import { gitForTest, createGitRepository } from '../../../tests/_helpers/git-repository.js'
import { startServer, useFakeGithub } from '../../infra/github/tests/fake-client.js'
import { CommandExit } from '../command-definition.js'
import { runReleaseCheck } from '../release-check.js'
import type { ReleaseCheckInput } from '../release-check.js'
// 案内のコマンドの形を登録する
import '../../../tests/_helpers/hint-commands.js'

useFakeGithub()

const startingDirectory = process.cwd()
const REPOSITORY = '/repos/acme/demo'
const OPEN = { state: 'open', per_page: '100' }
const SECRET = { state: 'open', hide_secret: 'true', per_page: '100' }
const COUNTS = 'count: open Dependabot alerts: 0\ncount: open code scanning alerts: 0\ncount: open secret scanning alerts: 0\n'

afterEach(() => {
  process.chdir(startingDirectory)
})

function listRule(kind: string, query: Readonly<Record<string, string>>, body: unknown, status = 200): ResponseRule {
  return { match: { method: 'GET', path: `${REPOSITORY}/${kind}/alerts`, query }, respond: { status, body }, times: 1 }
}

interface Alerts {
  readonly dependabot?: ResponseRule
  readonly codeScanning?: ResponseRule
  readonly secretScanning?: ResponseRule
}

function alertRules(alerts: Readonly<Alerts> = {}): ResponseRule[] {
  return [
    alerts.dependabot ?? listRule('dependabot', OPEN, []),
    alerts.codeScanning ?? listRule('code-scanning', OPEN, []),
    alerts.secretScanning ?? listRule('secret-scanning', OPEN, []),
  ]
}

// プロジェクトの設定と origin を持つ一時リポを作り、そこへ移る
function prepare(options: Readonly<{ origin?: boolean }> = {}): void {
  const config = { host: 'github.com', owner: 'acme', project: { number: 1, id: 'PVT_1', board_url: 'https://github.com/users/acme/projects/1', fields: { workflow: { id: 'PVTSSF_workflow', options: { backlog: 'o1', pending: 'o2', ready: 'o3', active: 'o4', in_review: 'o5', archived: 'o6' } } } }, repositories: [{ owner: 'acme', name: 'demo', develop_branch: 'develop', release_branch: 'main' }] }
  const root = createGitRepository({ '.pecot/config/projects/github.com_acme_board_acme.json': `${JSON.stringify(config)}\n` })
  if (options.origin !== false) gitForTest(root, ['remote', 'add', 'origin', 'git@github.com:acme/demo.git'])
  process.chdir(root)
  setEnvironment({ PECOT_GITHUB_COM_TOKEN: 'ghs_secret-token-value', GITHUB_REPOSITORY: 'acme/demo' })
}

interface Outcome {
  readonly code: number
  readonly kind: string | undefined
  readonly stdout: string
  readonly stderr: string
}

async function check(rules: readonly ResponseRule[], input: Readonly<ReleaseCheckInput> = {}): Promise<Outcome> {
  await startServer(rules)
  const io = capture()
  try {
    const code = await runReleaseCheck(input, io)
    return { code, kind: undefined, stdout: io.out.join(''), stderr: io.err.join('') }
  }
  catch (error: unknown) {
    if (!(error instanceof CommandExit)) throw error
    return { code: error.exitCode, kind: error.kind, stdout: io.out.join(''), stderr: io.err.join('') }
  }
}

const stderrOf = (outcome: Readonly<Outcome>): string => outcome.stderr

describe('runReleaseCheck', () => {
  it('alert が 0 件なら、3 種の件数を出して通る', async () => {
    await explains('リリース前の確認 `runReleaseCheck` のテストです。alert が 0 件の場合に、3 つの `count` の行を出し、標準出力に何も出さずに 0 を返すことを確認します。')
    givenStepSync('open の alert が無い、origin を持つ一時のリポジトリがある', () => {
      prepare()
    })
    const outcome = await whenStep('リリース前の点検をする', async () => await check(alertRules()))
    thenStepSync('3 つの count の行を出し、標準出力には何も出さずに 0 を返す', () => {
      expect(outcome.code).toBe(0)
      expect(stderrOf(outcome)).toBe(COUNTS)
      expect(outcome.stdout).toBe('')
    })
  })

  it('Dependabot の open の alert は、件数と重大度を warning に出して通る', async () => {
    await explains('リリース前の確認 `runReleaseCheck` のテストです。open の Dependabot alert が 2 件ある場合に、重大度と一覧を `warning` の行に出し、止めずに 0 を返すことを確認します。')
    givenStepSync('origin を持つ一時のリポジトリがある', () => {
      prepare()
    })
    const alerts = givenStepSync('open の Dependabot alert が 2 件（重大度 critical の 3 番と、重大度の無い 4 番）ある', () => [{ number: 3, dependency: { package: { name: 'glob' } }, security_vulnerability: { severity: 'critical' } }, { number: 4 }])
    const outcome = await whenStep('リリース前の点検をする', async () => await check(alertRules({ dependabot: listRule('dependabot', OPEN, alerts) })))
    thenStepSync('重大度と一覧を warning の行に出し、止めずに 0 を返す', () => {
      expect(outcome.code).toBe(0)
      expect(stderrOf(outcome)).toContain('warning: 2 open Dependabot alerts (highest severity: critical). The release is not blocked.\n  #3 (glob, critical)\n  #4\n')
    })
  })

  it('Dependabot の alert が 1 件で重大度が無ければ、単数形で重大度を省いた warning を出す', async () => {
    await explains('リリース前の確認 `runReleaseCheck` のテストです。重大度の無い open の Dependabot alert が 1 件ある場合に、単数形で重大度の無い `warning` の行を出すことを確認します。')
    givenStepSync('origin を持つ一時のリポジトリがある', () => {
      prepare()
    })
    const rules = givenStepSync('重大度の無い open の Dependabot alert が 1 件ある', () => alertRules({ dependabot: listRule('dependabot', OPEN, [{ number: 8 }]) }))
    const outcome = await whenStep('リリース前の点検をする', async () => await check(rules))
    thenStepSync('単数形で重大度の無い warning の行を出す', () => {
      expect(outcome.code).toBe(0)
      expect(stderrOf(outcome)).toContain('warning: 1 open Dependabot alert. The release is not blocked.\n  #8\n')
    })
  })

  it('Dependabot の alert が無効のリポジトリでは、skip の行を出して通る', async () => {
    await explains('リリース前の確認 `runReleaseCheck` のテストです。Dependabot alert の機能が無効のリポジトリで、`skipped` の行を出して 0 を返すことを確認します。')
    givenStepSync('origin を持つ一時のリポジトリがある', () => {
      prepare()
    })
    const rules = givenStepSync('Dependabot alert の機能が無効のリポジトリを返す GitHub のテストダブルのサーバの応答がある', () => [...alertRules({ dependabot: listRule('dependabot', OPEN, { message: 'disabled' }, 403) }), { match: { method: 'GET', path: `${REPOSITORY}/vulnerability-alerts` }, respond: { status: 404, body: { message: 'Not Found' } }, times: 1 }])
    const outcome = await whenStep('リリース前の点検をする', async () => await check(rules))
    thenStepSync('skipped の行を出して 0 を返す', () => {
      expect(outcome.code).toBe(0)
      expect(stderrOf(outcome)).toContain('skipped: Dependabot alerts (feature disabled)')
    })
  })

  it('Dependabot alert を読めなくても、理由を warning に出して通る', async () => {
    await explains('リリース前の確認 `runReleaseCheck` のテストです。Dependabot alert の取得が 502 で失敗した場合に、理由を `warning` の行に出し、残りの確認を続けて 0 を返すことを確認します。')
    givenStepSync('origin を持つ一時のリポジトリがある', () => {
      prepare()
    })
    const rules = givenStepSync('Dependabot alert の取得が 502 になる GitHub のテストダブルのサーバの応答がある', () => alertRules({ dependabot: listRule('dependabot', OPEN, { message: 'Bad Gateway' }, 502) }))
    const outcome = await whenStep('リリース前の点検をする', async () => await check(rules))
    thenStepSync('理由を warning の行に出し、残りの確認を続けて 0 を返す', () => {
      expect(outcome.code).toBe(0)
      expect(stderrOf(outcome)).toMatch(/^warning: could not check Dependabot alerts\. The release is not blocked\.\n {2}reason: .*502/u)
    })
  })

  it('code scanning に open の alert があると、error を出して失敗にするが、残りの確認は続ける', async () => {
    await explains('リリース前の確認 `runReleaseCheck` のテストです。code scanning に open の alert が 1 件ある場合に、`error` の行を出して終了コード 1 で止め、secret scanning の確認は続けることを確認します。')
    givenStepSync('origin を持つ一時のリポジトリがある', () => {
      prepare()
    })
    const rules = givenStepSync('open の code scanning alert が 1 件ある GitHub のテストダブルのサーバの応答がある', () => alertRules({ codeScanning: listRule('code-scanning', OPEN, [{ number: 10, rule: { severity: 'error' } }]) }))
    const outcome = await whenStep('リリース前の点検をする', async () => await check(rules))
    thenStepSync('error の行を出して終了コード 1 で止め、secret scanning の確認は続ける', () => {
      expect(outcome.code).toBe(1)
      expect(outcome.kind).toBe('preflight-failed')
      expect(stderrOf(outcome)).toContain('error: code scanning has 1 open alert\n  #10\n')
      expect(stderrOf(outcome)).toContain('count: open secret scanning alerts: 0\n')
    })
  })

  it('secret scanning に open の alert が複数あると、複数形の error を出して失敗にする', async () => {
    await explains('リリース前の確認 `runReleaseCheck` のテストです。secret scanning に open の alert が 2 件ある場合に、複数形の `error` の行を出して終了コード 1 で止めることを確認します。')
    givenStepSync('origin を持つ一時のリポジトリがある', () => {
      prepare()
    })
    const rules = givenStepSync('open の secret scanning alert が 2 件ある GitHub のテストダブルのサーバの応答がある', () => alertRules({ secretScanning: listRule('secret-scanning', SECRET, [{ number: 4 }, { number: 5 }]) }))
    const outcome = await whenStep('リリース前の点検をする', async () => await check(rules))
    thenStepSync('複数形の error の行を出して終了コード 1 で止める', () => {
      expect(outcome.code).toBe(1)
      expect(stderrOf(outcome)).toContain('error: secret scanning has 2 open alerts\n  #4\n  #5\n')
    })
  })

  it('code scanning の alert を読めないと、理由を error に出して失敗にする', async () => {
    await explains('リリース前の確認 `runReleaseCheck` のテストです。code scanning の取得が権限不足の 403 で失敗した場合に、理由を `error` の行に出して終了コード 1 で止めることを確認します。')
    givenStepSync('origin を持つ一時のリポジトリがある', () => {
      prepare()
    })
    const rules = givenStepSync('code scanning の取得が権限不足の 403 になる GitHub のテストダブルのサーバの応答がある', () => alertRules({ codeScanning: listRule('code-scanning', OPEN, { message: 'Resource not accessible by integration' }, 403) }))
    const outcome = await whenStep('リリース前の点検をする', async () => await check(rules))
    thenStepSync('理由を error の行に出して終了コード 1 で止める', () => {
      expect(outcome.code).toBe(1)
      expect(stderrOf(outcome)).toContain('error: could not check code scanning:')
    })
  })

  it('repo の形が誤っていると、error を出して失敗にする', async () => {
    await explains('リリース前の確認 `runReleaseCheck` のテストです。`repo` が `owner/repo` の形でない場合に、形式を案内する `error` の行を出して終了コード 1 で止めることを確認します。')
    givenStepSync('origin を持つ一時のリポジトリがある', () => {
      prepare()
    })
    const outcome = await whenStep('owner/repo の形でない repo を指定してリリース前の点検をする', async () => await check([], { repo: 'not-a-repo' }))
    thenStepSync('形式を案内する error の行を出して終了コード 1 で止める', () => {
      expect(outcome.code).toBe(1)
      expect(outcome.kind).toBe('invalid-input')
      expect(stderrOf(outcome)).toContain('repo has an invalid form')
    })
  })

  it('対象のリポジトリを決められないと、error を出して失敗にする', async () => {
    await explains('リリース前の確認 `runReleaseCheck` のテストです。`repo` を渡さず、git の remote も無い場合に、リポジトリを読めない旨の `error` の行を出して終了コード 1 で止めることを確認します。')
    givenStepSync('git の remote を持たない一時のリポジトリがある', () => {
      prepare({ origin: false })
    })
    const outcome = await whenStep('repo を指定せずにリリース前の点検をする', async () => await check([]))
    thenStepSync('リポジトリを読めない旨の error の行を出して終了コード 1 で止める', () => {
      expect(outcome.code).toBe(1)
      expect(outcome.kind).toBe('git-unresolved')
      expect(stderrOf(outcome)).toContain('the repository is ambiguous')
    })
  })
})
