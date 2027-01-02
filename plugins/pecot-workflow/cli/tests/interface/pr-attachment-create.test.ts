/**
@module-tag component-integration
*/
// pr_attachment_create の振る舞いを、ツールをプロセス内で呼んで確かめる。git は一時リポ（origin は bare）で、実際の git を動かす。
// 一時ブランチの ID と待ちの間隔は固定の値に差し替え、GitHub はサーバのテストダブルで置き換える。
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import type { ResponseRule } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { tool } from '../../src/commands/pr-attachment-create.js'
import type * as OpsRunModule from '../../src/infra/github-ops-run.js'
import { attachable, BASE, DISPATCH, finishedRun, remaining, rule, RUN_URL, temporaryBranches, useAttachmentWorkspace } from '../_helpers/attachment-case.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import { givenStep, thenStepSync, whenStep } from '../_helpers/step.js'
import { HOST } from '../_helpers/workspace.js'
import type { Workspace } from '../_helpers/workspace.js'

testFeature('PW-MCP-PR_ATTACHMENT_CREATE')

vi.mock('../../src/infra/github-ops-run.js', async (importOriginal) => {
  const original = await importOriginal<typeof OpsRunModule>()
  return { ...original, newOpsId: () => 'abc12345', DEFAULT_OPS_TIMING: { pollMilliseconds: 10, startMilliseconds: 1000, limitMilliseconds: 2000 } }
})

useIsolatedEnvironment()

const setUp = useAttachmentWorkspace()

const BODY = `画面の様子です。\n\n${String.fromCodePoint(0x21)}[画面](./shot.png)\n`
const BRANCH = 'pecot-attach/abc12345'
const FAILED_RUN = finishedRun('pr-attach', 'PECOT_RESULT {"ok":false,"error":{"kind":"invalid-input","message":"cannot attach"}}')
const ATTACH_INPUT = { pr_ref: '7' }

async function attachShot(workspace: Readonly<Workspace>, input: Readonly<Record<string, unknown>> = ATTACH_INPUT): Promise<Awaited<ReturnType<typeof callToolOnce>>> {
  return await callToolOnce([tool], 'pr_attachment_create', { ...input, files: [workspace.scratch('shot.png', 'png')], directory: workspace.directory })
}

describe('pr_attachment_create', () => {
  it('PR の URL を渡すと、PR の番号と一時ブランチで pr-attach を起動し、添付した画像の名前と実行の URL を返す', async () => {
    await explains('`pr-attach` の起動と成功のテストです。PR を URL で渡した場合に、画像を `pecot-attach/<ID>` へ push し、PR の番号と一時ブランチを params に渡して起動することを確認します。')
    const { workspace, github } = await givenStep('pr-attach の実行が完了し、ok が true の結果を出す', async () => await setUp([...attachable(BODY), ...finishedRun('pr-attach', 'PECOT_RESULT {"ok":true,"result":{}}')]))
    const outcome = await whenStep('PR の URL で pr_attachment_create を呼び出す', async () => await attachShot(workspace, { pr_ref: `https://${HOST}/acme/demo/pull/7` }))
    thenStepSync('push した一時ブランチで起動し、添付した画像の名前・PR・実行の URL を返す', () => {
      const dispatched = github.requests().find(request => request.type === 'rest' && request.method === 'POST')
      expect(outcome.structured).toEqual({ pull_request: 'acme/demo/7', attached: ['shot.png'], run_url: RUN_URL })
      expect(workspace.remoteGit(['ls-tree', '--name-only', BRANCH]).trim()).toBe('shot.png')
      expect(dispatched).toMatchObject({ path: DISPATCH, body: { ref: 'main', inputs: { operation: 'pr-attach', params: JSON.stringify({ pr: 7, branch: BRANCH }) } } })
    })
  })

  it('本文が空の PR を渡すと、画像を push せずに invalid-input の失敗を返す', async () => {
    await explains('本文が空の PR のテストです。GitHub が PR の本文を `null` で返した場合に、参照の無い画像として失敗を返すことを確認します。')
    const { workspace } = await givenStep('本文が空の PR がある', async () => await setUp(attachable()))
    const outcome = await whenStep('pr_attachment_create を呼び出す', async () => await attachShot(workspace))
    thenStepSync('invalid-input の失敗を返し、push しない', () => {
      expect(outcome.structured['kind']).toBe('invalid-input')
      expect(temporaryBranches(workspace, 'pecot-attach')).toEqual([])
    })
  })

  it('pecot-github-ops.yml を YAML として読めないと、画像を push せずに workflow_install の案内を返す', async () => {
    await explains('壊れたワークフローのテストです。既定のブランチの `pecot-github-ops.yml` が YAML として読めない場合に、`workflow_install` の案内を返すことを確認します。')
    const { workspace } = await givenStep('pecot-github-ops.yml の内容が壊れている', async () => await setUp([
      rule('GET', `${BASE}/contents/.github/workflows/pecot-github-ops.yml`, 200, { type: 'file', encoding: 'base64', content: Buffer.from('on: [').toString('base64') }),
      ...attachable(BODY),
    ]))
    const outcome = await whenStep('pr_attachment_create を呼び出す', async () => await attachShot(workspace))
    thenStepSync('repo-setting-missing の失敗を返し、push しない', () => {
      expect(outcome.structured['kind']).toBe('repo-setting-missing')
      expect(String(outcome.structured['detail'])).toContain('workflow_install with name: "github-ops"')
      expect(temporaryBranches(workspace, 'pecot-attach')).toEqual([])
    })
  })

  it('pr-attach の実行が ok が false の結果を出すと、operation の失敗の文と、残った一時ブランチの名前を返す', async () => {
    await explains('`pr-attach` の実行が失敗した場合のテストです。PAT のほかの理由の失敗を `github-api` で返し、添付した画像が無いことと、残った一時ブランチの名前を返すことを確認します。')
    const { workspace } = await givenStep('pr-attach の実行が ok が false の結果を出し、一時ブランチが残っている', async () => await setUp([...attachable(BODY), ...FAILED_RUN, remaining([BRANCH, 'pecot-attach/other000'])]))
    const outcome = await whenStep('pr_attachment_create を呼び出す', async () => await attachShot(workspace))
    thenStepSync('github-api の失敗と、添付した画像・一時ブランチの名前を返す', () => {
      expect(outcome.isError).toBe(true)
      expect(outcome.structured).toEqual({ kind: 'github-api', detail: `pr-attach stopped: invalid-input: cannot attach (${RUN_URL})`, attached: [], branch: BRANCH })
    })
  })

  it('失敗の後に PR の本文と一時ブランチの一覧を読めないと、2 つの項目を省き、確認の案内を warnings に入れる', async () => {
    await explains('失敗の後の読み取りの失敗のテストです。PR の本文と一時ブランチの一覧を読めない場合に、もとの失敗を返したまま、利用者が確認するものを `warnings` で案内することを確認します。')
    const { workspace } = await givenStep('pr-attach の実行が失敗し、その後の GitHub の読み取りも失敗する', async () => await setUp([
      { ...rule('GET', `${BASE}/pulls/7`, 200, { number: 7, body: BODY }), times: 1 },
      rule('GET', `${BASE}/pulls/7`, 500, {}),
      ...attachable(BODY),
      ...FAILED_RUN,
      rule('GET', `${BASE}/git/matching-refs/heads/pecot-attach/`, 500, {}),
    ]))
    const outcome = await whenStep('pr_attachment_create を呼び出す', async () => await attachShot(workspace))
    thenStepSync('github-api の失敗と、本文と一時ブランチの確認の案内を返す', () => {
      expect(outcome.structured).toMatchObject({ kind: 'github-api', warnings: [expect.stringContaining('cannot read the body of acme/demo/7'), expect.stringContaining(BRANCH)] })
      expect(outcome.structured).not.toHaveProperty('attached')
      expect(outcome.structured).not.toHaveProperty('branch')
    })
  })

  it('起動がレート制限で失敗すると、GitHub に続けて要求を送らずに、確認の案内を warnings に入れる', async () => {
    await explains('レート制限の後のテストです。`pr-attach` の起動がレート制限で失敗した場合に、PR の本文を読み直さず、利用者が確認するものを `warnings` で案内することを確認します。')
    const limited: ResponseRule = { match: { method: 'POST', path: DISPATCH }, respond: { status: 403, body: { message: 'API rate limit exceeded' }, headers: { 'x-ratelimit-remaining': '0' } }, times: 10 }
    const { workspace, github } = await givenStep('GitHub が、起動をレート制限で拒否する', async () => await setUp([...attachable(BODY), limited, ...FAILED_RUN]))
    const outcome = await whenStep('pr_attachment_create を呼び出す', async () => await attachShot(workspace))
    thenStepSync('github-rate-limit の失敗を返し、起動の後に要求を送らない', () => {
      expect(outcome.structured).toMatchObject({ kind: 'github-rate-limit', warnings: [expect.stringContaining('check the body of acme/demo/7'), expect.stringContaining(BRANCH)] })
      expect(github.requests().at(-1)).toMatchObject({ method: 'POST', path: DISPATCH })
    })
  })

  it('失敗の後の PR の本文の読み取りがレート制限になると、続けて要求を送らずに、再開できる時刻を warnings に入れる', async () => {
    await explains('失敗の後の読み取りのレート制限のテストです。もとの失敗を返したまま、一時ブランチの一覧を読み取らず、再開できる時刻を `warnings` で案内することを確認します。')
    const { workspace, github } = await givenStep('pr-attach の実行が失敗し、その後の PR の読み取りがレート制限になる', async () => await setUp([
      { ...rule('GET', `${BASE}/pulls/7`, 200, { number: 7, body: BODY }), times: 1 },
      { match: { method: 'GET', path: `${BASE}/pulls/7` }, respond: { status: 403, body: { message: 'API rate limit exceeded' }, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1798678800' } }, times: 10 },
      ...attachable(BODY),
      ...FAILED_RUN,
    ]))
    const outcome = await whenStep('pr_attachment_create を呼び出す', async () => await attachShot(workspace))
    thenStepSync('もとの失敗と、再開できる時刻・一時ブランチの案内を返し、読み取りの後に要求を送らない', () => {
      expect(outcome.structured).toMatchObject({ kind: 'github-api', warnings: [expect.stringContaining('try again after 2026-12-31T01:00:00Z'), expect.stringContaining(BRANCH)] })
      expect(github.requests().at(-1)).toMatchObject({ method: 'GET', path: `${BASE}/pulls/7` })
    })
  })

  it('pr-attach の実行がレート制限で停止すると、github-rate-limit の失敗と、再実行できる時刻を返す', async () => {
    await explains('`pr-attach` の実行がレート制限で停止した場合のテストです。失敗の種類が `github-rate-limit` になり、実行が出力した時刻を返すことを確認します。')
    const stopped = finishedRun('pr-attach', 'PECOT_RESULT {"ok":false,"error":{"kind":"github-rate-limit","message":"re-run this job after 2026-12-31T01:00:00Z"}}')
    const { workspace } = await givenStep('pr-attach の実行がレート制限で停止した', async () => await setUp([...attachable(BODY), ...stopped, remaining([BRANCH])]))
    const outcome = await whenStep('pr_attachment_create を呼び出す', async () => await attachShot(workspace))
    thenStepSync('github-rate-limit の失敗と時刻を返す', () => {
      expect(outcome.structured['kind']).toBe('github-rate-limit')
      expect(outcome.structured['detail']).toContain('2026-12-31T01:00:00Z')
    })
  })

  it('remote が push を拒否すると、operation を起動せずに git-unresolved の失敗を返す', async () => {
    await explains('一時ブランチの push の失敗のテストです。remote が push を拒否した場合に、`pr-attach` を起動せず、git の失敗の文を返すことを確認します。')
    const { workspace } = await givenStep('remote のリポが、すべての push を拒否する', async () => {
      const opened = await setUp(attachable(BODY))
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
})
