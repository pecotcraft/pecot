// pr_wait の振る舞い（PW-PR-WAIT-*）を、ツールをプロセス内で呼んで確かめる。GitHub はサーバのテストダブルで置き換える。
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { TasksClientExtension } from '@modelcontextprotocol/client/ext/tasks'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { afterEach, describe, expect, it } from 'vitest'

import { getEnvironmentVariableName } from '@pecot/workflow-core/infra/github/auth.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { startFakeGithub } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, ResponseRule } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { TOOLS } from '../../src/commands/registry.js'
import { createMcpServer } from '../../src/mcp/server.js'
import { explains } from '../_helpers/explains.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import { givenStep, thenStepSync, whenStep } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'
import { HOST, openWorkspace } from '../_helpers/workspace.js'
import type { Workspace } from '../_helpers/workspace.js'

useIsolatedEnvironment()

const HEAD_SHA = '1111111111111111111111111111111111111111'
const PULL = '/repos/acme/demo/pulls/7'
const TIMELINE = '/repos/acme/demo/issues/7/timeline'
const REMOVED = { event: 'removed_from_merge_queue' }
const ADDED = { event: 'added_to_merge_queue' }
const PASSED = [{ name: 'ci-result', status: 'completed', conclusion: 'success' }]
const RUNNING = [{ name: 'ci-result', status: 'in_progress' }]

function get(path_: string, status: number, body: unknown): ResponseRule {
  return { match: { method: 'GET', path: path_ }, respond: { status, body }, times: 100 }
}

function once(status: number, body: unknown): ResponseRule {
  return { match: { method: 'GET', path: TIMELINE }, respond: { status, body }, times: 1 }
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

  it.for([
    { name: '待ち始める前に merge queue から外れていた PR', timeline: [once(200, [REMOVED]), get(TIMELINE, 200, [REMOVED])], mode: 'ci', runs: PASSED, limit: 60, expected: 'CI_PASSED' },
    { name: '待っている間に merge queue から外れた PR', timeline: [once(200, []), get(TIMELINE, 200, [REMOVED])], mode: 'ci', runs: RUNNING, limit: 60, expected: 'DEQUEUED' },
    { name: '外れた後に merge queue へ入れ直された PR', timeline: [once(200, []), get(TIMELINE, 200, [REMOVED, ADDED])], mode: 'ci', runs: RUNNING, limit: 2, expected: 'TIMEOUT' },
    { name: '最初の読み取りが 1 回だけ失敗する PR', timeline: [once(500, { message: 'Server Error' }), get(TIMELINE, 200, [])], mode: 'ci', runs: PASSED, limit: 60, expected: 'CI_PASSED' },
    { name: '2 ページ目の timeline で merge queue から外れた PR', timeline: [once(200, []), { match: { method: 'GET', path: TIMELINE }, respond: { status: 200, body: [], headers: { link: `<{{GITHUB_API}}${TIMELINE}-next>; rel="next"` } }, times: 100 }, get(`${TIMELINE}-next`, 200, [REMOVED])], mode: 'ci', runs: RUNNING, limit: 60, expected: 'DEQUEUED' },
    { name: 'チェックの無い PR', timeline: [get(TIMELINE, 200, [])], mode: 'ci', runs: [], limit: 60, expected: 'NO_CHECKS' },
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

  it('間隔と上限を渡さずにマージ済みの PR を待つと、既定の間隔と上限のまま outcome に MERGED を返す', async () => {
    await explains('間隔と上限の既定のテストです。`interval_seconds` と `limit_seconds` を渡さない場合に、マージ済みの PR の `outcome` が `MERGED` になることを確認します。')
    const { workspace } = await givenStep('GitHub に、マージ済みの PR 7 がある', async () => await setUp(pullRequest({ state: 'closed', merged: true }, PASSED)))
    const outcome = await whenStep('pr_ref と mode だけで pr_wait を呼び出す', async () => await callToolOnce(TOOLS, 'pr_wait', { pr_ref: '7', mode: 'merge', directory: workspace.directory }))
    thenStepSync('outcome に MERGED を返す', () => {
      expect(outcome.structured).toMatchObject({ outcome: 'MERGED', pull_request: 'acme/demo/7' })
    })
  })

  it('クライアントが MCP の tasks を宣言していると、待ちを task にして、task の結果で outcome を返す', async () => {
    await explains('MCP の tasks での待ちのテストです。tasks を宣言したクライアントから呼び出した場合に、task が返り、完了した task の結果の `outcome` が `MERGED` になることを確認します。')
    const { workspace } = await givenStep('GitHub に、マージ済みの PR 7 がある', async () => await setUp(pullRequest({ state: 'closed', merged: true }, PASSED)))
    const { kind, settled } = await whenStep('tasks を宣言したクライアントから pr_wait を呼び出し、task の終わりを待つ', async () => {
      const tasks = new TasksClientExtension()
      const client = new Client({ name: 'test-client', version: '0.0.0' }, { extensions: [tasks], versionNegotiation: { mode: { pin: '2026-07-28' } } })
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      const handle = serveStdio(() => createMcpServer(TOOLS), { transport: serverTransport })
      await client.connect(clientTransport)
      try {
        const called = await tasks.callTool({ name: 'pr_wait', arguments: { pr_ref: '7', mode: 'merge', directory: workspace.directory } })
        return { kind: called.kind, settled: called.kind === 'task' ? await tasks.waitFor(called.task.taskId, { pollIntervalMs: 10 }) : undefined }
      }
      finally {
        await client.close()
        await handle.close()
      }
    })
    thenStepSync('task が completed になり、結果の outcome が MERGED になる', () => {
      expect(kind).toBe('task')
      expect(settled?.status === 'completed' ? settled.result['structuredContent'] : undefined).toMatchObject({ outcome: 'MERGED', pull_request: 'acme/demo/7' })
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
})
