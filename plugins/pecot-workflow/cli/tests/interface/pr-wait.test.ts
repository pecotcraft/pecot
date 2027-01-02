/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 作成するのは、テストの作業場の一時ディレクトリの中だけ */
// pr_wait の、pw-mcp-pr-wait.feature のシナリオに無い動作を、ツールをプロセス内で呼んで確かめる。GitHub はサーバのテストダブルで置き換える。
import { execFileSync } from 'node:child_process'
import { mkdirSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { getEnvironmentVariableName } from '@pecot/workflow-core/infra/github/auth.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { startFakeGithub } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, ResponseRule } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { TOOLS } from '../../src/commands/registry.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { settleWithFakeDelays } from '../_helpers/interface-case.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import { givenStep, thenStepSync, whenStep } from '../_helpers/step.js'
import { HOST, openWorkspace } from '../_helpers/workspace.js'
import type { Workspace } from '../_helpers/workspace.js'

testFeature('PW-MCP-PR_WAIT')

useIsolatedEnvironment()

const HEAD_SHA = '1111111111111111111111111111111111111111'
const PULL = '/repos/acme/demo/pulls/7'
const TIMELINE = '/repos/acme/demo/issues/7/timeline'
const REMOVED = { event: 'removed_from_merge_queue' }
const ADDED = { event: 'added_to_merge_queue' }
const FULL_PAGE = Array.from({ length: 100 }, () => ({ event: 'commented' }))
const PASSED = [{ name: 'ci-result', status: 'completed', conclusion: 'success' }]
const RUNNING = [{ name: 'ci-result', status: 'in_progress' }]

function get(path_: string, status: number, body: unknown): ResponseRule {
  return { match: { method: 'GET', path: path_ }, respond: { status, body }, times: 100 }
}

function once(body: unknown): ResponseRule {
  return { match: { method: 'GET', path: TIMELINE }, respond: { status: 200, body }, times: 1 }
}

function pullRequest(extra: Readonly<Record<string, unknown>>, checkRuns: readonly unknown[]): readonly ResponseRule[] {
  return [
    get('/repos/acme/demo/issues/7/timeline', 200, []),
    get(PULL, 200, { number: 7, state: 'open', merged: false, mergeable: true, head: { sha: HEAD_SHA }, ...extra }),
    get('/repos/acme/demo/actions/runs', 200, { total_count: 0, workflow_runs: [] }),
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
    { name: '外れた後に merge queue へ入れ直された PR', timeline: [once([]), get(TIMELINE, 200, [REMOVED, ADDED])], mode: 'ci', runs: RUNNING, limit: 2, expected: 'TIMEOUT' },
    { name: '2 ページ目の timeline で merge queue から外れた PR', timeline: [once(FULL_PAGE), { match: { method: 'GET', path: TIMELINE }, respond: { status: 200, body: FULL_PAGE, headers: { link: `<{{GITHUB_API}}${TIMELINE}-next>; rel="next"` } }, times: 100 }, get(`${TIMELINE}-next`, 200, [REMOVED])], mode: 'ci', runs: RUNNING, limit: 60, expected: 'DEQUEUED' },
    { name: 'チェックがすべて成功した PR を merge で待つ', timeline: [get(TIMELINE, 200, [])], mode: 'merge', runs: PASSED, limit: 1, expected: 'TIMEOUT' },
  ])('$name を待つと、outcome に $expected を返す', { timeout: 30_000 }, async ({ name, timeline, mode, runs, limit, expected }) => {
    await explains(`読み直しをまたぐ状態のテストです。条件が「${name}」の場合に、結果の \`outcome\` が \`${expected}\` になることを確認します。`)
    const { workspace } = await givenStep('GitHub に PR 7 があり、timeline の応答が読むたびに進む', async () => await setUp([...timeline, ...pullRequest({}, runs).slice(1)]))
    const outcome = await whenStep('pr_wait を呼び出す', async () => await callToolOnce(TOOLS, 'pr_wait', { pr_ref: '7', mode, interval_seconds: 0.2, limit_seconds: limit, directory: workspace.directory }))
    thenStepSync('outcome を返す', () => {
      expect(outcome.isError).toBe(false)
      expect(outcome.structured).toMatchObject({ outcome: expected })
    })
  })

  it('PR の読み取りが 3 回続けて失敗すると、待ちを中止して cannot keep waiting の失敗を返す', { timeout: 30_000 }, async () => {
    await explains('GitHub の読み取りが失敗し続ける場合のテストです。PR が存在しない場合に、3 回読んだ後に待ちを中止し、`cannot keep waiting` で始まる失敗を返すことを確認します。')
    const { workspace, github } = await givenStep('GitHub に PR 7 が無い', async () => await setUp([get('/repos/acme/demo/issues/7/timeline', 404, { message: 'Not Found' })]))
    const outcome = await whenStep('pr_wait を呼び出す', async () => await callToolOnce(TOOLS, 'pr_wait', { pr_ref: '7', mode: 'ci', interval_seconds: 1, directory: workspace.directory }))
    thenStepSync('3 回読んだ後に、失敗を返す', () => {
      expect(outcome.isError).toBe(true)
      expect(String(outcome.structured['detail'])).toMatch(/^cannot keep waiting for acme\/demo\/7: /u)
      expect(github.requests()).toHaveLength(3)
    })
  })

  it('間隔と上限を渡さずにマージ済みの PR を待つと、既定の間隔と上限のまま outcome に MERGED を返す', async () => {
    await explains('間隔と上限の既定のテストです。`interval_seconds` と `limit_seconds` を渡さない場合に、マージ済みの PR の `outcome` が `MERGED` になることを確認します。')
    const { workspace } = await givenStep('GitHub に、マージ済みの PR 7 がある', async () => await setUp(pullRequest({ state: 'closed', merged: true }, PASSED)))
    const outcome = await whenStep('pr_ref と mode だけで pr_wait を呼び出す', async () => await callToolOnce(TOOLS, 'pr_wait', { pr_ref: '7', mode: 'merge', directory: workspace.directory }))
    thenStepSync('outcome に MERGED を返す', () => {
      expect(outcome.structured).toMatchObject({ outcome: 'MERGED', pull_request: 'acme/demo/7' })
    })
  })

  it('head の commit を読めない PR を ci で待つと、outcome に NO_CHECKS を返す', async () => {
    await explains('チェックを読めない PR のテストです。PR の `head` が commit の sha を持たない場合に、`outcome` が `NO_CHECKS` になることを確認します。')
    const { workspace } = await givenStep('GitHub の PR 7 は、head の sha を持たない', async () => await setUp(pullRequest({ head: {} }, [])))
    const outcome = await whenStep('pr_wait を ci で呼び出す', async () => await callToolOnce(TOOLS, 'pr_wait', { pr_ref: '7', mode: 'ci', interval_seconds: 1, limit_seconds: 60, directory: workspace.directory }))
    thenStepSync('outcome に NO_CHECKS を返す', () => {
      expect(outcome.structured).toMatchObject({ outcome: 'NO_CHECKS' })
    })
  })

  it('環境変数に GitHub のトークンがあると、`gh` が無くても PR を待つ', async () => {
    await explains('トークンの取得のテストです。環境変数に GitHub のトークンがあり、`PATH` に `gh` が無い場合に、`outcome` が `CI_PASSED` になることを確認します。')
    const { workspace } = await givenStep('GitHub に PR 7 があり、PATH に git だけがある', async () => {
      const prepared = await setUp(pullRequest({}, PASSED))
      const bin = path.join(prepared.workspace.directory, '..', 'bin-without-gh')
      mkdirSync(bin)
      symlinkSync(execFileSync('which', ['git'], { encoding: 'utf8' }).trim(), path.join(bin, 'git'))
      setEnvironment({ PATH: bin })
      return prepared
    })
    const outcome = await whenStep('pr_wait を ci で呼び出す', async () => await callToolOnce(TOOLS, 'pr_wait', { pr_ref: '7', mode: 'ci', directory: workspace.directory }))
    thenStepSync('outcome に CI_PASSED を返す', () => {
      expect(outcome.structured).toMatchObject({ outcome: 'CI_PASSED' })
    })
  })

  it('レート制限の応答に解除の時刻が無いと、1 分と 2 分待ち、3 回目の応答で失敗を返す', async () => {
    await explains('解除の時刻が無いレート制限のテストです。制限が続く場合に、最初の要求から 1 分後と 3 分後に要求を送信し、3 回目の応答で `github-rate-limit` の失敗を返すことを確認します。失敗の文は、GitHub が解除の時刻を返さなかったことを示します。')
    const { workspace, sentAt } = await givenStep('GitHub が、解除の時刻の無いレート制限の応答を返す', async () => {
      const times: number[] = []
      const prepared = await setUp([{
        match: { method: 'GET', path: TIMELINE },
        respond: () => {
          times.push(Date.now())
          return { status: 403, body: { message: 'You have exceeded a secondary rate limit' } }
        },
        times: 100,
      }])
      return { ...prepared, sentAt: times }
    })
    const outcome = await whenStep('pr_wait を呼び出し、時刻を進める', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'Date'], fakeNodeBuiltins: true })
      try {
        return await callToolOnce(TOOLS, 'pr_wait', { pr_ref: '7', mode: 'ci', directory: workspace.directory }, settleWithFakeDelays)
      }
      finally {
        vi.useRealTimers()
      }
    })
    thenStepSync('3 回だけ要求を送信し、レート制限の失敗を返す', () => {
      const [first = 0, second = 0, third = 0] = sentAt
      expect(sentAt).toHaveLength(3)
      expect(Math.round((second - first) / 60_000)).toBe(1)
      expect(Math.round((third - second) / 60_000)).toBe(2)
      expect(outcome.structured).toMatchObject({ kind: 'github-rate-limit' })
      expect(outcome.structured['detail']).toContain('GitHub did not return the time when it ends')
      expect(outcome.structured['detail']).not.toContain('no request can be sent before')
    })
  })

  it('レート制限の解除が上限より後だと、同じ入力で待ち直す案内を返す', async () => {
    await explains('レート制限の失敗の案内のテストです。`allowed_failures`・間隔・上限・`repo` を渡した場合に、失敗の文の案内が、同じ値を含むことを確認します。')
    const { workspace } = await givenStep('GitHub が、1 時間後に解除されるレート制限の応答を返す', async () => await setUp([
      { match: { method: 'GET', path: TIMELINE }, respond: { status: 429, headers: { 'retry-after': '3600' }, body: { message: 'API rate limit exceeded' } }, times: 100 },
    ]))
    const outcome = await whenStep('自動レビューの失敗を許可して pr_wait を呼び出す', async () => await callToolOnce(TOOLS, 'pr_wait', { pr_ref: '7', repo: 'acme/demo', mode: 'ci', allowed_failures: ['review'], interval_seconds: 5, limit_seconds: 60, directory: workspace.directory }))
    thenStepSync('案内に、渡した入力を含める', () => {
      expect(outcome.structured['detail']).toContain('call pr_wait with pr_ref: "7", mode: "ci", allowed_failures: ["review"], interval_seconds: 5, limit_seconds: 60, repo: "acme/demo"')
    })
  })

  it('レート制限の解除の時刻が過去だと、間隔の時間を待ってから次の要求を送信する', async () => {
    await explains('解除の時刻が過去のレート制限のテストです。`interval_seconds` が 0.5 で `limit_seconds` が 1 の場合に、要求が 3 回以下になり、`outcome` が `TIMEOUT` になることを確認します。')
    const { workspace, github } = await givenStep('GitHub が、解除の時刻が過去のレート制限の応答を返す', async () => await setUp([
      { match: { method: 'GET', path: TIMELINE }, respond: { status: 403, body: { message: 'API rate limit exceeded' }, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1' } }, times: 100 },
    ]))
    const outcome = await whenStep('pr_wait を呼び出す', async () => await callToolOnce(TOOLS, 'pr_wait', { pr_ref: '7', mode: 'ci', interval_seconds: 0.5, limit_seconds: 1, directory: workspace.directory }))
    thenStepSync('間隔の時間を待ち、上限に達したことを返す', () => {
      expect(outcome.structured).toMatchObject({ outcome: 'TIMEOUT' })
      expect(github.requests().length).toBeLessThanOrEqual(3)
    })
  })
})
