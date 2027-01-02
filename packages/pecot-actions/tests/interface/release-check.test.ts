/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
// release-check の action を、inputs を置いてプロセス内で呼んで確かめる。GitHub はサーバのテストダブルにする。
// 利用者に約束する動作は、features/pa-action-release-check.feature のシナリオで確認する。
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { main } from '../../src/release-check.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../libs/workflow-core/tests/_helpers/environment.js'
import type { ResponseRule } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { notStopped, runLimitedAtEach } from '../_helpers/rate-limit-case.js'
import { givenStep, givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { runActionCase, setUpProject, startGithub } from '../_helpers/action-case.js'
import { restRule } from '../_helpers/github-rules.js'

testFeature('PA-ACTION-RELEASE_CHECK')

useIsolatedEnvironment()

const TOKEN = 'ghs_secret-token-value'

function emptyList(kind: string): ResponseRule {
  return { match: { method: 'GET', path: `/repos/acme/demo/${kind}/alerts` }, respond: { status: 200, body: [] }, times: 1 }
}

const NO_ALERTS: readonly ResponseRule[] = ['dependabot', 'code-scanning', 'secret-scanning'].map(kind => emptyList(kind))

// Dependabot と secret scanning は、一覧の後に、機能が有効かどうかも読み取る
const DISABLED: readonly ResponseRule[] = [
  restRule('GET', '/repos/acme/demo/dependabot/alerts', 403, { message: 'Resource not accessible by integration' }),
  restRule('GET', '/repos/acme/demo/vulnerability-alerts', 404, { message: 'Vulnerability alerts are disabled.' }),
  emptyList('code-scanning'),
  restRule('GET', '/repos/acme/demo/secret-scanning/alerts', 404, { message: 'Not Found' }),
  restRule('GET', '/repos/acme/demo', 200, { security_and_analysis: { secret_scanning: { status: 'disabled' } } }),
]

describe('release check', () => {
  it('log-file のディレクトリが無ければ作り、出力の行を同じ順でそのファイルにも書く', async () => {
    await explains('`release-check` の action のテストです。`log-file` に、まだ無いディレクトリの下のファイルを渡したとき、ディレクトリを作り、実行のログと同じ行を同じ順で書くことを確認します。')
    const { root } = givenStepSync('作業ディレクトリを作成する', () => setUpProject({ files: {} }))
    await givenStep('alert が 0 件の GitHub のテストダブルを起動する', async () => await startGithub(NO_ALERTS))
    const result = await whenStep('log-file を指定して release-check の action を呼び出す', async () => await runActionCase(main, { 'token': TOKEN, 'log-file': '.pecot/tmp/release/preflight.log' }))
    await thenStep('終了コード 0 で、ログのファイルの中身が標準エラーと同じになる', () => {
      expect(result.code).toBe(0)
      expect(readFileSync(path.join(root, '.pecot/tmp/release/preflight.log'), 'utf8')).toBe(result.stderr)
    })
  })

  it('ほかのリポジトリを checkout していても、GITHUB_REPOSITORY のリポジトリの alert を確認する', async () => {
    await explains('`release-check` の action のテストです。git の remote の `origin` が、`GITHUB_REPOSITORY` と異なるリポジトリになっています。`GITHUB_REPOSITORY` のリポジトリの alert の番号と、一覧の URL を出力することを確認します。')
    givenStepSync('acme/other を checkout し、GITHUB_REPOSITORY が acme/demo になっている', () => {
      const { root } = setUpProject()
      execFileSync('git', ['-C', root, 'remote', 'add', 'origin', 'https://github.com/acme/other.git'])
    })
    await givenStep('acme/demo に、番号が 10 の code scanning の alert がある GitHub のテストダブルを起動する', async () => await startGithub([
      emptyList('dependabot'),
      { match: { method: 'GET', path: '/repos/acme/demo/code-scanning/alerts' }, respond: { status: 200, body: [{ number: 10 }] }, times: 1 },
      emptyList('secret-scanning'),
    ]))
    const result = await whenStep('release-check の action を呼び出す', async () => await runActionCase(main, { token: TOKEN }))
    await thenStep('終了コード 1 で、acme/demo の alert の番号と一覧の URL が標準エラーに出る', () => {
      expect(result.code).toBe(1)
      expect(result.stderr).toContain('#10')
      expect(result.stderr).toContain('https://github.com/acme/demo/security/code-scanning')
    })
  })

  it('GITHUB_REPOSITORY が owner/repo の形でなければ、error の行を出して失敗にする', async () => {
    await explains('`release-check` の action のテストです。環境変数 `GITHUB_REPOSITORY` が `owner/repo` の形でないとき、GitHub に要求を送らずに、`error` の行を出して終了コード 1 で止めることを確認します。')
    const github = await givenStep('GitHub のテストダブルを起動する', async () => await startGithub([]))
    givenStepSync('GITHUB_REPOSITORY が demo になっている', () => {
      setEnvironment({ GITHUB_REPOSITORY: 'demo' })
    })
    const result = await whenStep('release-check の action を呼び出す', async () => await runActionCase(main, { token: TOKEN }))
    await thenStep('終了コード 1 で、形の誤りを示す error の行が標準エラーに出る', () => {
      expect(result.code).toBe(1)
      expect(result.stderr).toBe('error: GITHUB_REPOSITORY is not owner/repo: \'demo\'\n')
      expect(github.requests()).toEqual([])
    })
  })

  it('どの要求にレート制限のエラーが返っても、次の要求を送信せずに失敗する', async () => {
    await explains('`release-check` のレート制限のテストです。3 種類の alert の一覧と、機能が有効かどうかの読み取りの 1 件ずつにレート制限のエラーを返します。どの場合も、後の要求を送信せずに終了コード 1 と再実行の案内を返すことを確認します。')
    givenStepSync('作業ディレクトリを作成する', () => setUpProject({ files: {} }))
    const runs = await whenStep('エラーを返す要求を 1 件ずつ変えて、action を呼び出す', async () => await runLimitedAtEach(() => DISABLED, async (each) => {
      const github = await startGithub(each)
      return { ...await runActionCase(main, { token: TOKEN }), github }
    }))
    await thenStep('どの実行も、エラーの後に要求を送信せず、終了コード 1 と再実行の案内を返す', () => {
      expect(notStopped(runs)).toEqual([])
      expect(runs.length).toBeGreaterThanOrEqual(DISABLED.length)
    })
  })
})
