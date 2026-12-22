// pr_wait の振る舞い（PW-PR-WAIT-*）を、ツールをプロセス内で呼んで確かめる。GitHub はサーバのテストダブルで置き換える。
import { afterEach, describe, expect, it } from 'vitest'

import { getEnvironmentVariableName } from '@pecot/workflow-core/infra/github/auth.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { startFakeGithub } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, ResponseRule } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { TOOLS } from '../../src/commands/registry.js'
import { explains } from '../_helpers/explains.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import { givenStep, thenStepSync, whenStep } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'
import { HOST, openWorkspace } from '../_helpers/workspace.js'
import type { Workspace } from '../_helpers/workspace.js'

useIsolatedEnvironment()

const HEAD_SHA = '1111111111111111111111111111111111111111'
const PULL = '/repos/acme/demo/pulls/7'
const PASSED = [{ name: 'ci-result', status: 'completed', conclusion: 'success' }]
const RUNNING = [{ name: 'ci-result', status: 'in_progress' }]

function get(path_: string, status: number, body: unknown): ResponseRule {
  return { match: { method: 'GET', path: path_ }, respond: { status, body }, times: 100 }
}

function pullRequest(extra: Readonly<Record<string, unknown>>, checkRuns: readonly unknown[]): readonly ResponseRule[] {
  return [
    get('/repos/acme/demo/issues/7/timeline', 200, []),
    get(PULL, 200, { number: 7, state: 'open', merged: false, mergeable: true, head: { sha: HEAD_SHA }, ...extra }),
    get(`/repos/acme/demo/commits/${HEAD_SHA}/check-runs`, 200, { total_count: checkRuns.length, check_runs: checkRuns }),
    get(`/repos/acme/demo/commits/${HEAD_SHA}/status`, 200, { state: 'pending', statuses: [] }),
  ]
}

const opened: FakeGithub[] = []

afterEach(async () => {
  await Promise.all(opened.splice(0).map(async (github) => {
    await github.close()
  }))
})

async function setUp(rules: readonly ResponseRule[]): Promise<{ readonly workspace: Workspace, readonly github: FakeGithub }> {
  const github = await startFakeGithub(rules)
  opened.push(github)
  const workspace = openWorkspace()
  setEnvironment({ PECOT_GITHUB_API_URL: github.url, [getEnvironmentVariableName(HOST)]: 'ghs_faketoken' })
  return { workspace, github }
}

describe('pr_wait', () => {
  it.for([
    { name: 'チェックがすべて成功した PR を ci で待つ', id: 'PW-PR-WAIT-01', mode: 'ci', extra: {}, runs: PASSED, limit: 60, expected: 'CI_PASSED' },
    { name: 'マージされた PR を merge で待つ', id: 'PW-PR-WAIT-02', mode: 'merge', extra: { state: 'closed', merged: true }, runs: PASSED, limit: 60, expected: 'MERGED' },
    { name: 'チェックが実行中の PR を上限の 1 秒まで待つ', id: 'PW-PR-WAIT-03', mode: 'ci', extra: {}, runs: RUNNING, limit: 1, expected: 'TIMEOUT' },
  ])('$name と、outcome に $expected を返す', async ({ name, id, mode, extra, runs, limit, expected }, context) => {
    await verifies(context, id)
    await explains(`待ちを終える理由のテストです。条件が「${name}」の場合に、結果の \`outcome\` が \`${expected}\` になることを確認します。`)
    const { workspace } = await givenStep('GitHub に PR 7 がある', async () => await setUp(pullRequest(extra, runs)))
    const outcome = await whenStep('pr_wait を呼び出す', async () => await callToolOnce(TOOLS, 'pr_wait', { pr_ref: '7', mode, interval_seconds: 1, limit_seconds: limit, directory: workspace.directory }))
    thenStepSync('outcome と、読んだ PR を返す', () => {
      expect(outcome.isError).toBe(false)
      expect(outcome.structured).toMatchObject({ outcome: expected, pull_request: 'acme/demo/7' })
    })
  })

  it('PR の読み取りが 3 回続けて失敗すると、待ちを中止して cannot keep waiting の失敗を返す', { timeout: 30_000 }, async (context) => {
    await verifies(context, 'PW-PR-WAIT-04')
    await explains('GitHub の読み取りが失敗し続ける場合のテストです。PR が存在しない場合に、3 回読んだ後に待ちを中止し、`cannot keep waiting` で始まる失敗を返すことを確認します。')
    const { workspace, github } = await givenStep('GitHub に PR 7 が無い', async () => await setUp([get('/repos/acme/demo/issues/7/timeline', 404, { message: 'Not Found' })]))
    const outcome = await whenStep('pr_wait を呼び出す', async () => await callToolOnce(TOOLS, 'pr_wait', { pr_ref: '7', mode: 'ci', interval_seconds: 1, directory: workspace.directory }))
    thenStepSync('3 回読んだ後に、失敗を返す', () => {
      expect(outcome.isError).toBe(true)
      expect(String(outcome.structured['detail'])).toMatch(/^cannot keep waiting for acme\/demo\/7: /u)
      expect(github.requests()).toHaveLength(3)
    })
  })
})
