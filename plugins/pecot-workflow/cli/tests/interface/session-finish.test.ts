/**
@module-tag component-integration
*/
// session_finish の振る舞いを、ツールをプロセス内で呼んで確かめる。GitHub の読み取りは reads に渡す。
// git は一時リポ（origin は bare）、設定は一時ディレクトリのファイルにする
import { describe, expect, it } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { TOOLS } from '../../src/commands/registry.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import type { ToolOutcome } from '../_helpers/mcp-client.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { HOST, openWorkspace } from '../_helpers/workspace.js'
import type { Workspace } from '../_helpers/workspace.js'

testFeature('PW-MCP-SESSION_FINISH')

useIsolatedEnvironment()

type Json = Readonly<Record<string, unknown>>

const BRANCH = 'feat/demo/12'

const UNKNOWN_SHA = '0123456789abcdef0123456789abcdef01234567'

function branchOf(reference: string, sha = UNKNOWN_SHA, repository = 'acme/demo'): Json {
  return { ref: reference, sha, repo: { full_name: repository } }
}

interface PullRequestSpec {
  readonly number?: number
  readonly head?: string
  readonly headSha?: string
  readonly headRepository?: string
  readonly base?: string
  readonly state?: 'open' | 'merged'
}

// pull_request_read（get）の結果
function pullRequestRead(spec: Readonly<PullRequestSpec> = {}): Json {
  const { number = 21, head = BRANCH, headSha, headRepository, base = 'main', state = 'merged' } = spec
  return {
    number,
    title: `PR ${String(number)}`,
    body: '',
    state: state === 'open' ? 'open' : 'closed',
    draft: false,
    merged: state === 'merged',
    html_url: `https://${HOST}/acme/demo/pull/${String(number)}`,
    head: branchOf(head, headSha, headRepository),
    base: branchOf(base),
  }
}

function currentBranch(workspace: Readonly<Workspace>): string {
  return workspace.git(['rev-parse', '--abbrev-ref', 'HEAD']).trim()
}

function hasBranch(workspace: Readonly<Workspace>): boolean {
  return workspace.git(['branch', '--list', BRANCH]).trim() !== ''
}

function cleanupBranch(): Workspace {
  return openWorkspace({
    branch: BRANCH,
    branches: [{ name: BRANCH, commits: [{ message: '機能を追加する', files: { 'feature.txt': 'x\n' } }] }],
  })
}

// 手元の head ブランチの commit をすべて含む、マージされた PR の読み取り
function mergedRead(workspace: Readonly<Workspace>): Json {
  return pullRequestRead({ headSha: workspace.git(['rev-parse', BRANCH]).trim() })
}

// コマンドは process.cwd() を作業リポジトリとして読むので、呼ぶ間だけ移る
async function finish(workspace: Readonly<Workspace>, arguments_: Json = {}): Promise<ToolOutcome> {
  const reads = { pull_request: mergedRead(workspace), open_pull_requests: [[]] }
  const previous = process.cwd()
  process.chdir(workspace.directory)
  try {
    return await callToolOnce(TOOLS, 'session_finish', { pr_ref: 'acme/demo/21', reads, ...arguments_ })
  }
  finally {
    process.chdir(previous)
  }
}

describe('session_finish', () => {
  it('手元のブランチの commit が PR にすべて含まれていると、削除したブランチと、片付けの後のブランチを返す', async () => {
    await explains('結果の項目のテストです。`feat/demo/12` の PR の片付けが完了した場合に、`deletedBranches`・`restack`・`currentBranch` だけを返すことを確認します。')
    const workspace = givenStepSync('作業ブランチのある一時リポがある', () => cleanupBranch())
    const outcome = await whenStep('session_finish を呼ぶ', () => finish(workspace))
    await thenStep('3 つの項目だけを返す', () => {
      expect(outcome.isError).toBe(false)
      expect(outcome.structured).toEqual({ deletedBranches: [{ branch: BRANCH, location: 'local' }], restack: [], currentBranch: 'main' })
    })
  })

  it('origin という名前の remote が無いと、最初の remote の開発ブランチの変更を取り込む', async () => {
    await explains('変更を取り込む remote のテストです。remote の名前が `upstream` だけの場合に、`upstream` の `main` の変更を手元の `main` に取り込むことを確認します。')
    const workspace = givenStepSync('作業ブランチのある一時リポがある', () => cleanupBranch())
    givenStepSync('origin が upstream に改名され、remote の main が進んでいる', () => {
      workspace.git(['remote', 'rename', 'origin', 'upstream'])
      workspace.advanceRemote('main')
    })
    await whenStep('session_finish を呼ぶ', () => finish(workspace))
    await thenStep('手元の main が、remote の main と同じ commit を指す', () => {
      expect(workspace.git(['rev-parse', 'main'])).toBe(workspace.remoteGit(['rev-parse', 'main']))
    })
  })

  it.for([
    { name: 'remote が 1 つも無い', git: ['remote', 'remove', 'origin'], warning: 'cannot read the remote URL; skipped local cleanup' },
    { name: 'remote の URL がリポジトリの形でない', git: ['remote', 'set-url', 'origin', '/nonexistent/local/path'], warning: 'cannot read the repository from the remote URL; skipped local cleanup' },
  ])('$name と、warnings に 1 つ入れ、ローカルの片付けを飛ばす', async (row) => {
    await explains(`手元の remote からリポジトリを読めない場合のテストです。${row.name}ときに、警告を 1 つ入れ、ブランチを切り替えずにローカルの後始末を実施しないことを確認します。`)
    const workspace = givenStepSync('作業ブランチのある一時リポがある', () => cleanupBranch())
    givenStepSync('手元の remote が変わっている', () => {
      workspace.git(row.git)
    })
    const outcome = await whenStep('session_finish を呼ぶ', () => finish(workspace))
    await thenStep('結果と手元が期待どおりになっている', () => {
      expect(outcome.structured['warnings']).toEqual([row.warning])
      expect(currentBranch(workspace)).toBe(BRANCH)
      expect(hasBranch(workspace)).toBe(true)
    })
  })

  it('開いた PR の一覧を渡さないと、スタックした PR を確認していないことを警告し、片付けを続行する', async () => {
    await explains('`reads.open_pull_requests` を省略した場合のテストです。一覧の読み取りを案内する警告を 1 つ返し、手元の `feat/demo/12` を削除することを確認します。')
    const workspace = givenStepSync('作業ブランチのある一時リポがある', () => cleanupBranch())
    const outcome = await whenStep('session_finish を、開いた PR の一覧を渡さずに呼ぶ', () => finish(workspace, { reads: { pull_request: mergedRead(workspace) } }))
    await thenStep('警告を 1 つ返し、手元のブランチを削除する', () => {
      expect(outcome.structured['warnings']).toEqual([`the PRs stacked on ${BRANCH} are not checked: pass the results of list_pull_requests (state open, every page) in reads.open_pull_requests`])
      expect(hasBranch(workspace)).toBe(false)
    })
  })

  it('スタックした PR が 2 ページ目にあると、番号の無いブランチは issue を省略して restack に含め、fork の PR は含めない', async () => {
    await explains('`restack` の項目のテストです。一覧の 2 ページ目の `fix/typo` と `feat/demo/14` だけを `restack` に含め、番号の無い `fix/typo` では `issue` を省略することを確認します。')
    const workspace = givenStepSync('作業ブランチのある一時リポがある', () => cleanupBranch())
    const pages = givenStepSync('1 ページ目に fork の PR、2 ページ目に 2 件のスタックした PR がある', () => [
      [pullRequestRead({ number: 22, head: 'feat/demo/13', headRepository: 'contributor/demo', base: BRANCH, state: 'open' })],
      [pullRequestRead({ number: 23, head: 'fix/typo', base: BRANCH, state: 'open' }), pullRequestRead({ number: 24, head: 'feat/demo/14', base: BRANCH, state: 'open' })],
    ])
    const outcome = await whenStep('session_finish を呼ぶ', () => finish(workspace, { reads: { pull_request: mergedRead(workspace), open_pull_requests: pages } }))
    await thenStep('2 ページ目の 2 件だけを返す', () => {
      expect(outcome.structured['restack']).toEqual([{ branch: 'fix/typo' }, { issue: '#14', branch: 'feat/demo/14' }])
    })
  })

  it.for([
    { name: 'pr_ref の形が誤っている', arguments_: { pr_ref: 'not-a-ref' } },
    { name: 'reads.pull_request が別の PR の読み取り', arguments_: { reads: { pull_request: pullRequestRead({ number: 30 }) } } },
  ])('$name と、kind が invalid-input の失敗を返す', async ({ name, arguments_ }) => {
    await explains(`${name}場合のテストです。手元を変えずに、\`kind\` が \`invalid-input\` の失敗を返すことを確認します。`)
    const workspace = givenStepSync('作業ブランチのある一時リポがある', () => cleanupBranch())
    const outcome = await whenStep('session_finish を呼ぶ', () => finish(workspace, arguments_))
    await thenStep('結果と手元が期待どおりになっている', () => {
      expect(outcome).toMatchObject({ isError: true, structured: { kind: 'invalid-input' } })
      expect(currentBranch(workspace)).toBe(BRANCH)
    })
  })

  it('短い形 N の pr_ref を repo なしで渡し、remote から owner/repo を読めないと、案内と理由を detail に入れて invalid-input の失敗を返す', async () => {
    await explains('短い形の `N` で `pr_ref` を指定し、`repo` も指定せず、remote の URL から `owner/repo` を取得できない場合のテストです。`kind` が `invalid-input` の失敗を返し、`detail` に短い形の案内と取得できない理由が入ることを確認します。')
    const workspace = givenStepSync('作業ブランチのある一時リポがある', () => cleanupBranch())
    givenStepSync('origin の URL が owner/repo の形でない', () => {
      workspace.git(['remote', 'set-url', 'origin', '/srv/git/demo.git'])
    })
    const outcome = await whenStep('session_finish を呼ぶ', () => finish(workspace, { pr_ref: '21' }))
    await thenStep('失敗の種類と detail が期待どおりになっている', () => {
      expect(outcome.isError).toBe(true)
      expect(outcome.structured['kind']).toBe('invalid-input')
      expect(outcome.structured['detail']).toBe([
        'the short form \'N\' needs a base_repo: pass repo: <owner/repo> or use the full form \'owner/repo/N\'',
        '  could not read the repository from the URL of the Git remote origin',
      ].join('\n'))
    })
  })
})
