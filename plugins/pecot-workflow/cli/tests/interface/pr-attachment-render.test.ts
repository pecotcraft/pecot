/**
@module-tag component-integration
*/
// pr_attachment_render の振る舞いを、ツールをプロセス内で呼んで確かめる。git は一時リポ（origin は bare）で、実際の git を動かす。
// 一時ブランチの ID と待ちの間隔は固定の値に差し替え、GitHub はサーバのテストダブルで置き換える。
import { describe, expect, it, vi } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { tool } from '../../src/commands/pr-attachment-render.js'
import type * as OpsRunModule from '../../src/infra/github-ops-run.js'
import { BASE, finishedRun, rule, temporaryBranches, useAttachmentWorkspace, WITHOUT_WORKFLOW, WORKFLOW } from '../_helpers/attachment-case.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import { givenStep, thenStepSync, whenStep } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'
import type { Workspace } from '../_helpers/workspace.js'

testFeature('PW-MCP-PR_ATTACHMENT_RENDER')

vi.mock('../../src/infra/github-ops-run.js', async (importOriginal) => {
  const original = await importOriginal<typeof OpsRunModule>()
  return { ...original, newOpsId: () => 'abc12345', DEFAULT_OPS_TIMING: { pollMilliseconds: 10, startMilliseconds: 1000, limitMilliseconds: 2000 } }
})

useIsolatedEnvironment()

const setUp = useAttachmentWorkspace()

function snapshotOf(workspace: Readonly<Workspace>): string {
  return [workspace.git(['rev-parse', 'HEAD']), workspace.git(['ls-files', '--stage']), workspace.git(['status', '--porcelain'])].join('\n')
}

describe('pr_attachment_render', () => {
  it('.md でないファイルを渡すと、push せずに invalid-input の失敗を返す', async (context) => {
    await verifies(context, 'PW-PR-ATTACHMENT-RENDER-01')
    await explains('描画できないファイルを渡した場合のテストです。`.txt` のファイルを渡した場合に、一時ブランチを push せず、GitHub も呼び出さずに失敗を返すことを確認します。')
    const { workspace, github } = await givenStep('作業リポの外に notes.txt がある', async () => await setUp([]))
    const file = workspace.scratch('notes.txt', 'plain')
    const outcome = await whenStep('pr_attachment_render を呼び出す', async () => await callToolOnce([tool], 'pr_attachment_render', { files: [file], destination: 'pages', directory: workspace.directory }))
    thenStepSync('invalid-input の失敗を返し、push せず、ワークフローも起動しない', () => {
      expect(outcome.isError).toBe(true)
      expect(outcome.structured['kind']).toBe('invalid-input')
      expect(temporaryBranches(workspace, 'pecot-render')).toEqual([])
      expect(github.requests()).toEqual([])
    })
  })

  it('リポに pecot-github-ops.yml が無いと、Markdown を一時ブランチへ push した後に、workflow_install の案内の付いた失敗を返す', async (context) => {
    await verifies(context, 'PW-PR-ATTACHMENT-RENDER-02')
    await explains('導入先のリポにワークフローが無い場合のテストです。作業ツリーを変更せずに Markdown を `pecot-render/<ID>` へ push し、起動が 404 になると `workflow_install` の案内を返すことを確認します。')
    const { workspace } = await givenStep('GitHub のリポの既定のブランチに pecot-github-ops.yml が無い', async () => await setUp(WITHOUT_WORKFLOW))
    const file = workspace.scratch('body.md', '# title\n')
    const before = snapshotOf(workspace)
    const outcome = await whenStep('pr_attachment_render を呼び出す', async () => await callToolOnce([tool], 'pr_attachment_render', { files: [file], destination: 'pages', directory: workspace.directory }))
    thenStepSync('repo-setting-missing の失敗を返し、作業ツリー・index・HEAD は変わらない', () => {
      expect(outcome.isError).toBe(true)
      expect(outcome.structured['kind']).toBe('repo-setting-missing')
      expect(String(outcome.structured['detail'])).toMatch(/workflow_install with name: "github-ops"/u)
      expect(temporaryBranches(workspace, 'pecot-render')).toHaveLength(1)
      expect(snapshotOf(workspace)).toBe(before)
    })
  })

  it.for([
    { name: '起動が 422 になる', rules: [rule('GET', BASE, 200, { full_name: 'acme/demo', default_branch: 'main' }), rule('POST', `${WORKFLOW}/dispatches`, 422, { message: 'Unexpected inputs' })], kind: 'repo-setting-missing', detail: /the workflow file is older than this operation/u },
    { name: '起動が 500 になる', rules: [rule('GET', BASE, 200, { full_name: 'acme/demo', default_branch: 'main' }), rule('POST', `${WORKFLOW}/dispatches`, 500, { message: 'Server Error' })], kind: 'github-api', detail: /markdown-render stopped/u },
    { name: '実行の結果に sha が無い', rules: finishedRun('markdown-render', 'PECOT_RESULT {"ok":true,"result":{}}'), kind: 'github-api', detail: /markdown-render reported no sha/u },
    { name: '実行の結果の sha が一時ブランチの先頭と違う', rules: finishedRun('markdown-render', 'PECOT_RESULT {"ok":true,"result":{"sha":"1111111111111111111111111111111111111111"}}'), kind: 'git-unresolved', detail: /is not the commit that markdown-render reported/u },
  ])('$name と、ページを保存せずに $kind の失敗を返す', async ({ name, rules, kind, detail }) => {
    await explains(`\`markdown-render\` を起動した後の失敗のテストです。条件が「${name}」の場合に、失敗の種類が \`${kind}\` になり、理由を示す文を返すことを確認します。`)
    const { workspace } = await givenStep('GitHub が、条件どおりの応答を返す', async () => await setUp(rules))
    const file = workspace.scratch('body.md', '# title\n')
    const outcome = await whenStep('pr_attachment_render を呼び出す', async () => await callToolOnce([tool], 'pr_attachment_render', { files: [file], destination: 'pages', directory: workspace.directory }))
    thenStepSync('理由を示す失敗を返す', () => {
      expect(outcome.isError).toBe(true)
      expect(outcome.structured['kind']).toBe(kind)
      expect(String(outcome.structured['detail'])).toMatch(detail)
    })
  })
})
