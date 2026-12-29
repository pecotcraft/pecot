// pr_attachment_create の振る舞いを、ツールをプロセス内で呼んで確かめる。git は一時リポ（origin は bare）で、実際の git を動かす。
// 一時ブランチの ID と待ちの間隔は固定の値に差し替え、GitHub はサーバのテストダブルで置き換える。
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { TasksClientExtension } from '@modelcontextprotocol/client/ext/tasks'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { describe, expect, it, vi } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { tool } from '../../src/commands/pr-attachment-create.js'
import type * as OpsRunModule from '../../src/infra/github-ops-run.js'
import { createMcpServer } from '../../src/mcp/server.js'
import { DISPATCH, finishedRun, RUN_URL, temporaryBranches, useAttachmentWorkspace, WITHOUT_WORKFLOW } from '../_helpers/attachment-case.js'
import { explains } from '../_helpers/explains.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import { givenStep, thenStepSync, whenStep } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'
import { HOST } from '../_helpers/workspace.js'

vi.mock('../../src/infra/github-ops-run.js', async (importOriginal) => {
  const original = await importOriginal<typeof OpsRunModule>()
  return { ...original, newOpsId: () => 'abc12345', DEFAULT_OPS_TIMING: { pollMilliseconds: 10, startMilliseconds: 1000, limitMilliseconds: 2000 } }
})

useIsolatedEnvironment()

const setUp = useAttachmentWorkspace()

describe('pr_attachment_create', () => {
  it('directory のリポと違うリポの PR を渡すと、画像を push せずに invalid-input の失敗を返す', async (context) => {
    await verifies(context, 'PW-PR-ATTACHMENT-CREATE-01')
    await explains('添付先の PR の確認のテストです。`directory` のリポと違うリポの PR を渡した場合に、画像を一時ブランチへ push せずに失敗を返すことを確認します。')
    const { workspace, github } = await givenStep('作業リポが acme/demo で、画像がある', async () => await setUp([]))
    const file = workspace.scratch('shot.png', 'png')
    const outcome = await whenStep('other/app の PR で pr_attachment_create を呼び出す', async () => await callToolOnce([tool], 'pr_attachment_create', { pr_ref: '7', repo: 'other/app', files: [file], directory: workspace.directory }))
    thenStepSync('invalid-input の失敗を返し、push せず、ワークフローも起動しない', () => {
      expect(outcome.isError).toBe(true)
      expect(outcome.structured['kind']).toBe('invalid-input')
      expect(temporaryBranches(workspace, 'pecot-attach')).toEqual([])
      expect(github.requests()).toEqual([])
    })
  })

  it('画像を渡すと、一時ブランチへ push して pr-attach を起動し、リポに pecot-github-ops.yml が無いと workflow_install の案内の付いた失敗を返す', async (context) => {
    await verifies(context, 'PW-PR-ATTACHMENT-CREATE-02')
    await explains('`pr-attach` の起動のテストです。画像を `pecot-attach/<ID>` へ push し、PR の番号と一時ブランチを params に渡して起動することを確認します。起動が 404 の場合に、`workflow_install` の案内を返すことも確認します。')
    const { workspace, github } = await givenStep('GitHub のリポの既定のブランチに pecot-github-ops.yml が無い', async () => await setUp(WITHOUT_WORKFLOW))
    const file = workspace.scratch('shot.png', 'png')
    const outcome = await whenStep('pr_attachment_create を呼び出す', async () => await callToolOnce([tool], 'pr_attachment_create', { pr_ref: '7', files: [file], directory: workspace.directory }))
    thenStepSync('push した一時ブランチと PR の番号で起動し、repo-setting-missing の失敗を返す', () => {
      const [branch = ''] = temporaryBranches(workspace, 'pecot-attach')
      const dispatched = github.requests().find(request => request.type === 'rest' && request.method === 'POST')
      expect(workspace.remoteGit(['ls-tree', '--name-only', branch]).trim()).toBe('shot.png')
      expect(dispatched).toMatchObject({ path: DISPATCH, body: { ref: 'main', inputs: { operation: 'pr-attach', params: JSON.stringify({ pr: 7, branch }) } } })
      expect(outcome.isError).toBe(true)
      expect(outcome.structured['kind']).toBe('repo-setting-missing')
      expect(String(outcome.structured['detail'])).toMatch(/workflow_install with name: "github-ops"/u)
    })
  })

  it('pr-attach の実行が成功すると、添付した画像の名前と実行の URL を返す', async () => {
    await explains('`pr-attach` の実行が成功した場合のテストです。PR を URL で渡した場合に、添付した画像の名前・PR・実行の URL を結果に返すことを確認します。')
    const { workspace } = await givenStep('pr-attach の実行が完了し、ok が true の結果を出す', async () => await setUp(finishedRun('pr-attach', 'PECOT_RESULT {"ok":true,"result":{}}')))
    const file = workspace.scratch('shot.png', 'png')
    const outcome = await whenStep('PR の URL で pr_attachment_create を呼び出す', async () => await callToolOnce([tool], 'pr_attachment_create', { pr_ref: `https://${HOST}/acme/demo/pull/7`, files: [file], directory: workspace.directory }))
    thenStepSync('添付した画像の名前・PR・実行の URL を返す', () => {
      expect(outcome.isError).toBe(false)
      expect(outcome.structured).toMatchObject({ pull_request: 'acme/demo/7', attached: ['shot.png'], run_url: RUN_URL })
    })
  })

  it('pr-attach の実行が ok が false の結果を出すと、operation の失敗の文を含む github-api の失敗を返す', async () => {
    await explains('`pr-attach` の実行が失敗した場合のテストです。job のログの結果が `ok: false` の場合に、失敗の文と実行の URL を含む失敗を返すことを確認します。')
    const { workspace } = await givenStep('pr-attach の実行が完了し、ok が false の結果を出す', async () => await setUp(finishedRun('pr-attach', 'PECOT_RESULT {"ok":false,"error":{"kind":"github-auth","message":"bad token"}}')))
    const file = workspace.scratch('shot.png', 'png')
    const outcome = await whenStep('pr_attachment_create を呼び出す', async () => await callToolOnce([tool], 'pr_attachment_create', { pr_ref: '7', files: [file], directory: workspace.directory }))
    thenStepSync('github-api の失敗を返す', () => {
      expect(outcome.isError).toBe(true)
      expect(outcome.structured['kind']).toBe('github-api')
      expect(String(outcome.structured['detail'])).toContain(`pr-attach stopped: github-auth: bad token (${RUN_URL})`)
    })
  })

  it('remote が push を拒否すると、operation を起動せずに git-unresolved の失敗を返す', async () => {
    await explains('一時ブランチの push の失敗のテストです。remote が push を拒否した場合に、`pr-attach` を起動せず、git の失敗の文を返すことを確認します。')
    const { workspace } = await givenStep('remote のリポが、すべての push を拒否する', async () => {
      const opened = await setUp([])
      const hook = path.join(opened.workspace.remoteGit(['rev-parse', '--absolute-git-dir']).trim(), 'hooks', 'pre-receive')
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- テストが作成した一時の bare リポに書く
      mkdirSync(path.dirname(hook), { recursive: true })
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- テストが作成した一時の bare リポに書く
      writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 })
      return opened
    })
    const file = workspace.scratch('shot.png', 'png')
    const outcome = await whenStep('pr_attachment_create を呼び出す', async () => await callToolOnce([tool], 'pr_attachment_create', { pr_ref: '7', files: [file], directory: workspace.directory }))
    thenStepSync('git-unresolved の失敗を返す', () => {
      expect(outcome.isError).toBe(true)
      expect(outcome.structured['kind']).toBe('git-unresolved')
      expect(String(outcome.structured['detail'])).toMatch(/git push failed/u)
    })
  })

  it('クライアントが MCP の tasks を宣言していると、push の後の待ちを task にして、task の結果で添付の結果を返す', async () => {
    await explains('MCP の tasks での待ちのテストです。tasks を宣言したクライアントから呼び出した場合に、task が返り、完了した task の結果に添付した画像の名前が入ることを確認します。')
    const { workspace } = await givenStep('pr-attach の実行が完了し、ok が true の結果を出す', async () => await setUp(finishedRun('pr-attach', 'PECOT_RESULT {"ok":true,"result":{}}')))
    const file = workspace.scratch('shot.png', 'png')
    const { kind, settled } = await whenStep('tasks を宣言したクライアントから pr_attachment_create を呼び出し、task の終わりを待つ', async () => {
      const tasks = new TasksClientExtension()
      const client = new Client({ name: 'test-client', version: '0.0.0' }, { extensions: [tasks], versionNegotiation: { mode: { pin: '2026-07-28' } } })
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      const handle = serveStdio(() => createMcpServer([tool]), { transport: serverTransport })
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
