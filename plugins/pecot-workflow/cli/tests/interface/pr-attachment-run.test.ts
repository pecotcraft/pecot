// pr_attachment_render と pr_attachment_create の、operation を起動した後の結果の扱いを確かめる。
// 一時ブランチの ID と待ちの間隔は固定の値に差し替え、GitHub はサーバのテストダブルで置き換える。
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { TasksClientExtension } from '@modelcontextprotocol/client/ext/tasks'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { getEnvironmentVariableName } from '@pecot/workflow-core/infra/github/auth.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { startFakeGithub } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, ResponseRule } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { TOOLS } from '../../src/commands/registry.js'
import type * as OpsRunModule from '../../src/infra/github-ops-run.js'
import { createMcpServer } from '../../src/mcp/server.js'
import { explains } from '../_helpers/explains.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import { givenStep, thenStepSync, whenStep } from '../_helpers/step.js'
import { HOST, openWorkspace } from '../_helpers/workspace.js'
import type { Workspace } from '../_helpers/workspace.js'

vi.mock('../../src/infra/github-ops-run.js', async (importOriginal) => {
  const original = await importOriginal<typeof OpsRunModule>()
  return { ...original, newOpsId: () => 'abc12345', DEFAULT_OPS_TIMING: { pollMilliseconds: 10, limitMilliseconds: 2000 } }
})

useIsolatedEnvironment()

const ID = 'abc12345'
const BASE = '/repos/acme/demo'
const WORKFLOW = `${BASE}/actions/workflows/pecot-github-ops.yml`
const RUN_URL = `https://${HOST}/acme/demo/actions/runs/5`

function rule(method: string, path_: string, status: number, body: unknown): ResponseRule {
  return { match: { method, path: path_ }, respond: typeof body === 'string' ? { status, text: body } : { status, body }, times: 100 }
}

// 起動を受け、完了した実行を返し、job のログに結果の行を出す
function finishedRun(operation: string, resultLine: string): readonly ResponseRule[] {
  const run = { id: 5, name: `pecot github-ops ${operation} ${ID}`, status: 'completed', html_url: RUN_URL }
  return [
    rule('GET', BASE, 200, { full_name: 'acme/demo', default_branch: 'main' }),
    rule('POST', `${WORKFLOW}/dispatches`, 204, {}),
    rule('GET', `${WORKFLOW}/runs`, 200, { workflow_runs: [run] }),
    rule('GET', `${BASE}/actions/runs/5`, 200, run),
    rule('GET', `${BASE}/actions/runs/5/jobs`, 200, { jobs: [{ id: 9, conclusion: 'success' }] }),
    rule('GET', `${BASE}/actions/jobs/9/logs`, 200, `2026-01-01T00:00:01Z ${resultLine}\n`),
  ]
}

const opened: FakeGithub[] = []

afterEach(async () => {
  await Promise.all(opened.splice(0).map(async (github) => {
    await github.close()
  }))
})

async function setUp(rules: readonly ResponseRule[]): Promise<Workspace> {
  const github = await startFakeGithub(rules)
  opened.push(github)
  const workspace = openWorkspace()
  setEnvironment({ PECOT_GITHUB_API_URL: github.url, [getEnvironmentVariableName(HOST)]: 'ghs_faketoken' })
  return workspace
}

describe('pr_attachment_create', () => {
  it('pr-attach の実行が成功すると、添付した画像の名前と実行の URL を返す', async () => {
    await explains('`pr-attach` の実行が成功した場合のテストです。PR を URL で渡した場合に、添付した画像の名前・PR・実行の URL を結果に返すことを確認します。')
    const workspace = await givenStep('pr-attach の実行が完了し、ok が true の結果を出す', async () => await setUp(finishedRun('pr-attach', 'PECOT_RESULT {"ok":true,"result":{}}')))
    const file = workspace.scratch('shot.png', 'png')
    const outcome = await whenStep('PR の URL で pr_attachment_create を呼び出す', async () => await callToolOnce(TOOLS, 'pr_attachment_create', { pr_ref: `https://${HOST}/acme/demo/pull/7`, files: [file], directory: workspace.directory }))
    thenStepSync('添付した画像の名前・PR・実行の URL を返す', () => {
      expect(outcome.isError).toBe(false)
      expect(outcome.structured).toMatchObject({ pull_request: 'acme/demo/7', attached: ['shot.png'], run_url: RUN_URL })
    })
  })

  it('pr-attach の実行が ok が false の結果を出すと、operation の失敗の文を含む github-api の失敗を返す', async () => {
    await explains('`pr-attach` の実行が失敗した場合のテストです。job のログの結果が `ok: false` の場合に、失敗の文と実行の URL を含む失敗を返すことを確認します。')
    const workspace = await givenStep('pr-attach の実行が完了し、ok が false の結果を出す', async () => await setUp(finishedRun('pr-attach', 'PECOT_RESULT {"ok":false,"error":{"kind":"github-auth","message":"bad token"}}')))
    const file = workspace.scratch('shot.png', 'png')
    const outcome = await whenStep('pr_attachment_create を呼び出す', async () => await callToolOnce(TOOLS, 'pr_attachment_create', { pr_ref: '7', files: [file], directory: workspace.directory }))
    thenStepSync('github-api の失敗を返す', () => {
      expect(outcome.isError).toBe(true)
      expect(outcome.structured['kind']).toBe('github-api')
      expect(String(outcome.structured['detail'])).toContain(`pr-attach stopped: github-auth: bad token (${RUN_URL})`)
    })
  })

  it('remote が push を拒否すると、operation を起動せずに git-unresolved の失敗を返す', async () => {
    await explains('一時ブランチの push の失敗のテストです。remote が push を拒否した場合に、`pr-attach` を起動せず、git の失敗の文を返すことを確認します。')
    const workspace = await givenStep('remote のリポが、すべての push を拒否する', async () => {
      const opened = await setUp([])
      const hook = path.join(opened.remoteGit(['rev-parse', '--absolute-git-dir']).trim(), 'hooks', 'pre-receive')
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- テストが作成した一時の bare リポに書く
      mkdirSync(path.dirname(hook), { recursive: true })
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- テストが作成した一時の bare リポに書く
      writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 })
      return opened
    })
    const file = workspace.scratch('shot.png', 'png')
    const outcome = await whenStep('pr_attachment_create を呼び出す', async () => await callToolOnce(TOOLS, 'pr_attachment_create', { pr_ref: '7', files: [file], directory: workspace.directory }))
    thenStepSync('git-unresolved の失敗を返す', () => {
      expect(outcome.isError).toBe(true)
      expect(outcome.structured['kind']).toBe('git-unresolved')
      expect(String(outcome.structured['detail'])).toMatch(/git push failed/u)
    })
  })

  it('クライアントが MCP の tasks を宣言していると、push の後の待ちを task にして、task の結果で添付の結果を返す', async () => {
    await explains('MCP の tasks での待ちのテストです。tasks を宣言したクライアントから呼び出した場合に、task が返り、完了した task の結果に添付した画像の名前が入ることを確認します。')
    const workspace = await givenStep('pr-attach の実行が完了し、ok が true の結果を出す', async () => await setUp(finishedRun('pr-attach', 'PECOT_RESULT {"ok":true,"result":{}}')))
    const file = workspace.scratch('shot.png', 'png')
    const { kind, settled } = await whenStep('tasks を宣言したクライアントから pr_attachment_create を呼び出し、task の終わりを待つ', async () => {
      const tasks = new TasksClientExtension()
      const client = new Client({ name: 'test-client', version: '0.0.0' }, { extensions: [tasks], versionNegotiation: { mode: { pin: '2026-07-28' } } })
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      const handle = serveStdio(() => createMcpServer(TOOLS), { transport: serverTransport })
      await client.connect(clientTransport)
      try {
        const called = await tasks.callTool({ name: 'pr_attachment_create', arguments: { pr_ref: '7', files: [file], directory: workspace.directory } })
        return { kind: called.kind, settled: called.kind === 'task' ? await tasks.waitFor(called.task.taskId, { pollIntervalMs: 10 }) : undefined }
      }
      finally {
        await client.close()
        await handle.close()
      }
    })
    thenStepSync('task が completed になり、結果に添付した画像の名前が入る', () => {
      expect(kind).toBe('task')
      expect(settled?.status === 'completed' ? settled.result['structuredContent'] : undefined).toMatchObject({ attached: ['shot.png'], run_url: RUN_URL })
    })
  })
})

describe('pr_attachment_render', () => {
  it.for([
    { name: '起動が 422 になる', rules: [rule('GET', BASE, 200, { full_name: 'acme/demo', default_branch: 'main' }), rule('POST', `${WORKFLOW}/dispatches`, 422, { message: 'Unexpected inputs' })], kind: 'repo-setting-missing', detail: /the workflow file is older than this operation/u },
    { name: '起動が 500 になる', rules: [rule('GET', BASE, 200, { full_name: 'acme/demo', default_branch: 'main' }), rule('POST', `${WORKFLOW}/dispatches`, 500, { message: 'Server Error' })], kind: 'github-api', detail: /markdown-render stopped/u },
    { name: '実行の結果に sha が無い', rules: finishedRun('markdown-render', 'PECOT_RESULT {"ok":true,"result":{}}'), kind: 'github-api', detail: /markdown-render reported no sha/u },
    { name: '実行の結果の sha が一時ブランチの先頭と違う', rules: finishedRun('markdown-render', 'PECOT_RESULT {"ok":true,"result":{"sha":"1111111111111111111111111111111111111111"}}'), kind: 'git-unresolved', detail: /is not the commit that markdown-render reported/u },
  ])('$name と、ページを保存せずに $kind の失敗を返す', async ({ name, rules, kind, detail }) => {
    await explains(`\`markdown-render\` を起動した後の失敗のテストです。条件が「${name}」の場合に、失敗の種類が \`${kind}\` になり、理由を示す文を返すことを確認します。`)
    const workspace = await givenStep('GitHub が、条件どおりの応答を返す', async () => await setUp(rules))
    const file = workspace.scratch('body.md', '# title\n')
    const outcome = await whenStep('pr_attachment_render を呼び出す', async () => await callToolOnce(TOOLS, 'pr_attachment_render', { files: [file], destination: 'pages', directory: workspace.directory }))
    thenStepSync('理由を示す失敗を返す', () => {
      expect(outcome.isError).toBe(true)
      expect(outcome.structured['kind']).toBe(kind)
      expect(String(outcome.structured['detail'])).toMatch(detail)
    })
  })
})
