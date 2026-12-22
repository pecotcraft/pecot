// pr_attachment_render と pr_attachment_create の振る舞いを、ツールをプロセス内で呼んで確かめる。
// GitHub はサーバのテストダブルで置き換える。git は一時リポ（origin は bare）で、実際の git を動かす。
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

const DISPATCH = '/repos/acme/demo/actions/workflows/pecot-github-ops.yml/dispatches'
// 既定のブランチに pecot-github-ops.yml が無いリポ
const WITHOUT_WORKFLOW: readonly ResponseRule[] = [
  { match: { method: 'GET', path: '/repos/acme/demo' }, respond: { status: 200, body: { full_name: 'acme/demo', default_branch: 'main' } }, times: 10 },
  { match: { method: 'POST', path: DISPATCH }, respond: { status: 404, body: { message: 'Not Found' } }, times: 10 },
]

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

function temporaryBranches(workspace: Readonly<Workspace>, prefix: string): readonly string[] {
  return workspace.remoteGit(['for-each-ref', '--format=%(refname:short)', `refs/heads/${prefix}/`]).split('\n').filter(line => line !== '')
}

function snapshotOf(workspace: Readonly<Workspace>): string {
  return [workspace.git(['rev-parse', 'HEAD']), workspace.git(['ls-files', '--stage']), workspace.git(['status', '--porcelain'])].join('\n')
}

describe('pr_attachment_render', () => {
  it('.md でないファイルを渡すと、push せずに invalid-input の失敗を返す', async (context) => {
    await verifies(context, 'PW-PR-ATTACHMENT-RENDER-01')
    await explains('描画できないファイルを渡した場合のテストです。`.txt` のファイルを渡した場合に、一時ブランチを push せず、GitHub も呼び出さずに失敗を返すことを確認します。')
    const { workspace, github } = await givenStep('作業リポの外に notes.txt がある', async () => await setUp([]))
    const file = workspace.scratch('notes.txt', 'plain')
    const outcome = await whenStep('pr_attachment_render を呼び出す', async () => await callToolOnce(TOOLS, 'pr_attachment_render', { files: [file], destination: 'pages', directory: workspace.directory }))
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
    const outcome = await whenStep('pr_attachment_render を呼び出す', async () => await callToolOnce(TOOLS, 'pr_attachment_render', { files: [file], destination: 'pages', directory: workspace.directory }))
    thenStepSync('repo-setting-missing の失敗を返し、作業ツリー・index・HEAD は変わらない', () => {
      expect(outcome.isError).toBe(true)
      expect(outcome.structured['kind']).toBe('repo-setting-missing')
      expect(String(outcome.structured['detail'])).toMatch(/workflow_install with name: "github-ops"/u)
      expect(temporaryBranches(workspace, 'pecot-render')).toHaveLength(1)
      expect(snapshotOf(workspace)).toBe(before)
    })
  })
})

describe('pr_attachment_create', () => {
  it('directory のリポと違うリポの PR を渡すと、画像を push せずに invalid-input の失敗を返す', async (context) => {
    await verifies(context, 'PW-PR-ATTACHMENT-CREATE-01')
    await explains('添付先の PR の確認のテストです。`directory` のリポと違うリポの PR を渡した場合に、画像を一時ブランチへ push せずに失敗を返すことを確認します。')
    const { workspace, github } = await givenStep('作業リポが acme/demo で、画像がある', async () => await setUp([]))
    const file = workspace.scratch('shot.png', 'png')
    const outcome = await whenStep('other/app の PR で pr_attachment_create を呼び出す', async () => await callToolOnce(TOOLS, 'pr_attachment_create', { pr_ref: '7', repo: 'other/app', files: [file], directory: workspace.directory }))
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
    const outcome = await whenStep('pr_attachment_create を呼び出す', async () => await callToolOnce(TOOLS, 'pr_attachment_create', { pr_ref: '7', files: [file], directory: workspace.directory }))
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
})
