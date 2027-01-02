/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
// session_finish が、git の応答に応じて選ぶ操作と警告。git はテストダブルに替え、応答の無い呼び出しを失敗にする
import { existsSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { fetchPullRequestHeads, GIT_TIMED_OUT } from '@pecot/workflow-core/infra/git.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { prependToPath } from '../../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { installFakeGit, repositoryReads } from '../../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import type { FakeGit, GitResponse } from '../../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import { makeTemporaryDirectory, writeTree } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { callToolOnce } from '../../../tests/_helpers/mcp-client.js'
import type { ToolOutcome } from '../../../tests/_helpers/mcp-client.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { stateFile } from '../../../tests/_helpers/workspace-inspect.js'
import { TOOLS } from '../registry.js'

testFeature('PW-MCP-SESSION_FINISH')

// 時間切れの 60 秒を待たずに、時間切れの結果を返すために差し替える
vi.mock(import('@pecot/workflow-core/infra/git.js'), async (importOriginal) => {
  const original = await importOriginal()
  return { ...original, fetchPullRequestHeads: vi.fn(original.fetchPullRequestHeads) }
})

useIsolatedEnvironment()

type Responses = Readonly<Record<string, GitResponse>>
type Json = Readonly<Record<string, unknown>>

const BRANCH = 'feat/demo/12'
const WORKTREE_BRANCH = 'worktree-bold-oak'
const HEAD_SHA = '1'.repeat(40)
const MAIN_SHA = '2'.repeat(40)
const CHILD_SHA = '3'.repeat(40)
const SHARED_SHA = '4'.repeat(40)
const RECORDS = ['.pecot-base', '.pecot-session-title']
const FAILED_FETCH = { stderr: 'fatal: could not read from remote repository\n', status: 128 }

const TO_MAIN = 'checkout --no-overwrite-ignore main'
const MERGE_MAIN = `merge --ff-only --no-overwrite-ignore ${MAIN_SHA}`
const DELETE_BRANCH = `branch -D ${BRANCH}`
const UNMERGED = `rev-list refs/heads/${BRANCH} ^${HEAD_SHA} ^${MAIN_SHA} --`
const PULL_COMMITS = `rev-list ${HEAD_SHA} ^${MAIN_SHA} --`
const PEEL_TO_COMMIT = '^{commit}'
const FETCH_MAIN = 'fetch origin refs/heads/main'
const FETCH_PULL = 'fetch origin refs/pull/21/head'
const UNMERGED_WITHOUT_HEAD = `rev-list refs/heads/${BRANCH} ^${MAIN_SHA} --`

// sha を省くと、手元に commit が無いときの応答にする
function commitAt(reference: string, sha?: string): Responses {
  return { [`rev-parse --verify --quiet ${reference}${PEEL_TO_COMMIT}`]: { ...sha === undefined ? { status: 1 } : { stdout: `${sha}\n` }, isOptional: true } }
}

// PR に無い変更が無く、切り替え・取り込み・削除がすべて成功する応答
const CLEAN: Responses = {
  ...commitAt(HEAD_SHA, HEAD_SHA),
  ...commitAt(`refs/heads/${BRANCH}`, HEAD_SHA),
  ...commitAt('FETCH_HEAD', MAIN_SHA),
  [FETCH_MAIN]: {},
  'status --porcelain -z --untracked-files=no --no-renames': { isOptional: true },
  [UNMERGED]: { isOptional: true },
  [TO_MAIN]: { isOptional: true },
  [`merge-base --is-ancestor ${MAIN_SHA} HEAD`]: { status: 1, isOptional: true },
  [`merge-base --is-ancestor HEAD ${MAIN_SHA}`]: { isOptional: true },
  [MERGE_MAIN]: { isOptional: true },
  [DELETE_BRANCH]: { isOptional: true },
}

interface Checkout {
  readonly directory: string
  readonly git: FakeGit
}

interface CheckoutSpec {
  readonly branch?: string
  readonly gitDirectory?: string
  readonly title?: string
  readonly repository?: Json
  /**
  clone のディレクトリの、一時ディレクトリからの相対パス
  */
  readonly location?: string
}

// 作業の記録がある、acme/demo の clone
function checkout(responses: Responses = {}, spec: CheckoutSpec = {}): Checkout {
  const { branch = BRANCH, gitDirectory, title = '#12 機能を追加する\n', repository = {}, location = '' } = spec
  const directory = path.join(makeTemporaryDirectory('pecot-finish-'), location)
  const config = { host: 'github.com', owner: 'acme', project: { number: 1, id: 'BOARD', fields: { workflow: { id: 'FIELD', options: { ready: 'o1' } } } }, repositories: [{ owner: 'acme', name: 'demo', develop_branch: 'main', ...repository }] }
  writeTree(directory, {
    '.pecot/config/projects/github.com_acme_1.json': `${JSON.stringify(config)}\n`,
    [stateFile('.pecot-base')]: `main ${MAIN_SHA}\n`,
    [stateFile('.pecot-session-title')]: title,
  })
  setEnvironment({ CLAUDE_PROJECT_DIR: directory })
  const bin = makeTemporaryDirectory('pecot-bin-')
  const git = installFakeGit(bin)
  git.respond(directory, { ...repositoryReads(directory, { branch, remotes: { origin: 'https://github.com/acme/demo.git' }, ...gitDirectory !== undefined && { gitDirectory } }), ...CLEAN, ...responses })
  prependToPath(bin)
  return { directory, git }
}

interface PullSpec {
  readonly number?: number
  readonly head?: string
  /**
  空文字列なら、読み取りに sha を入れない
  */
  readonly headSha?: string
  readonly base?: string
}

function pullRequest(spec: PullSpec = {}): Json {
  const { number = 21, head = BRANCH, headSha = HEAD_SHA, base = 'main' } = spec
  const repository = { full_name: 'acme/demo' }
  return {
    number,
    title: `PR ${String(number)}`,
    body: '',
    state: number === 21 ? 'closed' : 'open',
    draft: false,
    merged: number === 21,
    html_url: `https://github.com/acme/demo/pull/${String(number)}`,
    head: { ref: head, repo: repository, ...headSha !== '' && { sha: headSha } },
    base: { ref: base, sha: MAIN_SHA, repo: repository },
  }
}

async function finish({ directory }: Checkout, merged: Json = pullRequest(), open: readonly Json[] = []): Promise<ToolOutcome> {
  const previous = process.cwd()
  process.chdir(directory)
  try {
    return await callToolOnce(TOOLS, 'session_finish', { pr_ref: 'acme/demo/21', reads: { pull_request: merged, open_pull_requests: [open] } })
  }
  finally {
    process.chdir(previous)
  }
}

function hasRecords({ directory }: Checkout): boolean {
  return RECORDS.every(name => existsSync(path.join(directory, stateFile(name))))
}

function warningsOf(outcome: ToolOutcome): string {
  const warnings = outcome.structured['warnings']
  return Array.isArray(warnings) ? warnings.join('\n') : ''
}

function didCall({ git }: Checkout, line: string): boolean {
  return git.calls().some(call => call.arguments.join(' ') === line)
}

const KEPT_ROWS: readonly { readonly name: string, readonly responses: Responses, readonly warning: string, readonly current: string }[] = [
  {
    name: 'PR に無い commit がある',
    responses: { [UNMERGED]: { stdout: `${CHILD_SHA}\n` }, [`log --no-walk=unsorted --format=%H%x09%cI%x09%s ${CHILD_SHA} --`]: { stdout: `${CHILD_SHA}\t2026-12-01T00:00:00Z\t誤字を修正する\n` } },
    warning: '- 3333333 誤字を修正する',
    current: BRANCH,
  },
  { name: 'commit していない変更がある', responses: { 'status --porcelain -z --untracked-files=no --no-renames': { stdout: ' M README.md\0' } }, warning: '- README.md', current: BRANCH },
  {
    name: 'PR の commit を取得できず、PR に無い commit の有無を確認できない',
    responses: { ...commitAt(HEAD_SHA), [FETCH_PULL]: FAILED_FETCH, [UNMERGED_WITHOUT_HEAD]: { stdout: `${HEAD_SHA}\n` } },
    warning: 'cannot confirm whether it has commits that are not in PR #21\n  fetching the commits of PR #21 from origin failed: fatal: could not read from remote repository',
    current: BRANCH,
  },
  {
    name: '取得した PR の参照に、PR の head の commit が無い',
    responses: { ...commitAt(HEAD_SHA), [FETCH_PULL]: {}, [UNMERGED_WITHOUT_HEAD]: { stdout: `${HEAD_SHA}\n` } },
    warning: 'fetching the commits of PR #21 from origin failed: the commit is not in the fetched refs',
    current: BRANCH,
  },
  { name: '開発ブランチへの切り替えに失敗する', responses: { [TO_MAIN]: { stderr: 'fatal: \'main\' is already used by worktree at \'/work/other\'\n', status: 128 } }, warning: 'checking out main failed: fatal: \'main\' is already used by worktree at \'/work/other\'', current: BRANCH },
  { name: '手元のブランチの削除に失敗する', responses: { [DELETE_BRANCH]: { status: 1 } }, warning: `deleting local branch ${BRANCH} failed: Command`, current: 'main' },
]

describe('手元のブランチの片付け', () => {
  it.for(KEPT_ROWS)('$name と、作業の記録を残して理由を警告する', async ({ responses, warning, current }) => {
    await explains('片付けを完了できない場合のテストです。PR のブランチと作業の記録を残し、完了できない理由を `warnings` で返すことを確認します。')
    const work = givenStepSync('片付けを完了できない clone がある', () => checkout(responses))
    const outcome = await whenStep('session_finish を呼ぶ', () => finish(work))
    thenStepSync('ブランチを削除せず、記録を残し、理由を警告する', () => {
      expect(work.git.problems()).toEqual([])
      expect(outcome.structured).toMatchObject({ deletedBranches: [], currentBranch: current })
      expect(warningsOf(outcome)).toContain(warning)
      expect(hasRecords(work)).toBe(true)
    })
  })

  it.for([
    { name: '開発ブランチを取得できない', responses: { ...commitAt('FETCH_HEAD'), [FETCH_MAIN]: FAILED_FETCH, [`rev-list refs/heads/${BRANCH} ^${HEAD_SHA} --`]: {} }, warning: 'main does not have the latest changes of origin/main: fetching main from origin failed: fatal: could not read from remote repository' },
    { name: '手元の開発ブランチと remote の開発ブランチが分岐している', responses: { [`merge-base --is-ancestor HEAD ${MAIN_SHA}`]: { status: 1 } }, warning: 'main and origin/main have diverged' },
    { name: '取り込みで手元のファイルを上書きする', responses: { [MERGE_MAIN]: { stderr: 'error: The following untracked working tree files would be overwritten by merge:\n\t.env\n', status: 1 } }, warning: '.env' },
  ])('$name と、最新の変更が無い理由を警告し、PR のブランチを削除する', async ({ responses, warning }) => {
    await explains('開発ブランチの最新の変更を取り込めない場合のテストです。理由を `warnings` で返し、PR のブランチと作業の記録は削除することを確認します。')
    const work = givenStepSync('開発ブランチの最新の変更を取り込めない clone がある', () => checkout(responses))
    const outcome = await whenStep('session_finish を呼ぶ', () => finish(work))
    thenStepSync('理由を警告し、PR のブランチと作業の記録を削除する', () => {
      expect(work.git.problems()).toEqual([])
      expect(warningsOf(outcome)).toContain(warning)
      expect(outcome.structured).toMatchObject({ deletedBranches: [{ branch: BRANCH, location: 'local' }], currentBranch: 'main' })
      expect(hasRecords(work)).toBe(false)
    })
  })

  it('開発ブランチに最新の変更があり、PR のブランチが手元に無いと、作業の記録だけを削除する', async () => {
    await explains('片付けが既に終わっている場合のテストです。`git merge` と `git branch -D` を実行せず、警告も返さずに、作業の記録を削除することを確認します。')
    const work = givenStepSync('PR のブランチを削除した、最新の main の clone がある', () => checkout({ ...commitAt(`refs/heads/${BRANCH}`), [`merge-base --is-ancestor ${MAIN_SHA} HEAD`]: {} }, { branch: 'main' }))
    const outcome = await whenStep('session_finish を呼ぶ', () => finish(work))
    thenStepSync('作業の記録だけを削除する', () => {
      expect(outcome.structured).toEqual({ deletedBranches: [], restack: [], currentBranch: 'main' })
      expect([MERGE_MAIN, DELETE_BRANCH].filter(line => didCall(work, line))).toEqual([])
      expect(hasRecords(work)).toBe(false)
    })
  })

  it('PR の読み取りに head の sha が無いと、PR の番号の参照を取得して、PR に無い commit の有無を確認する', async () => {
    await explains('`reads.pull_request` の `head.sha` が無い場合のテストです。`refs/pull/21/head` を取得して確認し、PR のブランチを削除することを確認します。')
    const work = givenStepSync('PR の番号の参照を取得できる clone がある', () => checkout({ [FETCH_PULL]: { changedOutputs: { [`rev-parse --verify --quiet FETCH_HEAD${PEEL_TO_COMMIT}`]: `${HEAD_SHA}\n` } }, [UNMERGED]: {} }))
    const outcome = await whenStep('session_finish を呼ぶ', () => finish(work, pullRequest({ headSha: '' })))
    thenStepSync('PR のブランチを削除する', () => {
      expect(work.git.problems()).toEqual([])
      expect(outcome.structured['deletedBranches']).toEqual([{ branch: BRANCH, location: 'local' }])
    })
  })

  it('PR の commit の取得が時間切れになると、時間切れを理由として警告する', async () => {
    await explains('PR の番号の参照の取得が時間切れになった場合のテストです。git が理由を出力しなくても、時間切れの秒数を `warnings` で返し、PR のブランチと作業の記録を残すことを確認します。')
    const work = givenStepSync('PR の commit の取得が時間切れになる clone がある', () => {
      vi.mocked(fetchPullRequestHeads).mockResolvedValueOnce({ succeeded: false, exitCode: GIT_TIMED_OUT, stderr: '' })
      return checkout({ ...commitAt(HEAD_SHA), [UNMERGED_WITHOUT_HEAD]: { stdout: `${HEAD_SHA}\n` } })
    })
    const outcome = await whenStep('session_finish を呼ぶ', () => finish(work))
    thenStepSync('時間切れを警告し、ブランチと記録を残す', () => {
      expect(work.git.problems()).toEqual([])
      expect(warningsOf(outcome)).toContain('fetching the commits of PR #21 from origin failed: timed out after 60 seconds')
      expect(outcome.structured['deletedBranches']).toEqual([])
      expect(hasRecords(work)).toBe(true)
    })
  })

  it.for([
    { name: 'PR に無い commit が無い', unmerged: '', warnings: [], isKept: false },
    { name: 'PR に無い commit がある', unmerged: `${CHILD_SHA}\n`, warnings: [expect.stringContaining('- 3333333 誤字を修正する')], isKept: true },
  ])('Claude Code の worktree のブランチから作成した PR を片付けると、$name 場合も、チェックアウトしているブランチを削除しない', async ({ unmerged, warnings, isKept }) => {
    await explains('PR のブランチが、次の作業を開始する `worktree-<name>` と同じ場合のテストです。`git branch -D` を実行せず、PR に無い commit があるときだけ、警告を返して作業の記録を残すことを確認します。')
    const work = givenStepSync('worktree-bold-oak をチェックアウトした worktree がある', () => checkout({
      ...commitAt(`refs/heads/${WORKTREE_BRANCH}`, HEAD_SHA),
      [`show-ref --verify --quiet refs/heads/${WORKTREE_BRANCH}`]: {},
      [`rev-list refs/heads/${WORKTREE_BRANCH} ^${HEAD_SHA} ^${MAIN_SHA} --`]: { stdout: unmerged },
      [`log --no-walk=unsorted --format=%H%x09%cI%x09%s ${CHILD_SHA} --`]: { stdout: `${CHILD_SHA}\t2026-12-01T00:00:00Z\t誤字を修正する\n`, isOptional: true },
    }, { branch: WORKTREE_BRANCH, location: '.claude/worktrees/bold-oak', gitDirectory: '/work/demo/.git/worktrees/bold-oak' }))
    const outcome = await whenStep('session_finish を呼ぶ', () => finish(work, { ...pullRequest({ head: WORKTREE_BRANCH }), body: 'Closes #12\n' }))
    thenStepSync('ブランチを削除せず、最新の変更を取り込む', () => {
      expect(work.git.problems()).toEqual([])
      expect(outcome.structured).toMatchObject({ deletedBranches: [], currentBranch: WORKTREE_BRANCH })
      expect(outcome.structured['warnings'] ?? []).toEqual(warnings)
      expect(didCall(work, `branch -D ${WORKTREE_BRANCH}`)).toBe(false)
      expect(didCall(work, MERGE_MAIN)).toBe(true)
      expect(hasRecords(work)).toBe(isKept)
    })
  })

  it('戻るブランチの決まらない worktree だと、手元のブランチを変更せずに警告する', async () => {
    await explains('Claude Code が作成していない worktree のテストです。次の作業を開始するブランチを決定できないことを `warnings` で返し、手元のブランチを変更しないことを確認します。')
    const work = givenStepSync('Claude Code が作成していない worktree がある', () => checkout({}, { gitDirectory: '/work/demo/.git/worktrees/demo' }))
    const outcome = await whenStep('session_finish を呼ぶ', () => finish(work))
    thenStepSync('警告だけを返す', () => {
      expect(warningsOf(outcome)).toContain('cannot determine the branch to return to in this worktree')
      expect([TO_MAIN, DELETE_BRANCH].filter(line => didCall(work, line))).toEqual([])
      expect(hasRecords(work)).toBe(true)
    })
  })

  it('PR のブランチがリリースブランチだと、開発ブランチに切り替え、リリースブランチと作業の記録を残す', async () => {
    await explains('リリースブランチから開発ブランチへの PR のテストです。`develop` に切り替えた後も、手元の `main` と作業の記録を残すことを確認します。')
    const work = givenStepSync('リリースブランチの main をチェックアウトした clone がある', () => checkout({
      ...commitAt('refs/heads/main', HEAD_SHA),
      [FETCH_MAIN]: { isOptional: true },
      'fetch origin refs/heads/develop': {},
      'checkout --no-overwrite-ignore develop': {},
    }, { branch: 'main', repository: { develop_branch: 'develop', release_branch: 'main' } }))
    const outcome = await whenStep('session_finish を呼ぶ', () => finish(work, pullRequest({ head: 'main', base: 'develop' })))
    thenStepSync('develop に切り替え、main と記録を残す', () => {
      expect(work.git.problems()).toEqual([])
      expect(outcome.structured).toEqual({ deletedBranches: [], restack: [], currentBranch: 'develop' })
      expect(hasRecords(work)).toBe(true)
    })
  })

  it('設定に開発ブランチが無いと、手元のブランチを変更せずに警告する', async () => {
    await explains('設定の `develop_branch` が空の場合のテストです。手元の片付けを飛ばしたことを `warnings` で返し、PR のブランチと作業の記録を残すことを確認します。')
    const work = givenStepSync('開発ブランチの設定が空の clone がある', () => checkout({ [FETCH_MAIN]: { isOptional: true } }, { repository: { develop_branch: '' } }))
    const outcome = await whenStep('session_finish を呼ぶ', () => finish(work))
    thenStepSync('警告だけを返す', () => {
      expect(outcome.structured).toEqual({ deletedBranches: [], restack: [], warnings: ['develop_branch is not set; skipped local cleanup'] })
      expect(hasRecords(work)).toBe(true)
    })
  })
})

describe('ほかの作業の記録', () => {
  it.for([
    { name: '次の Issue のブランチをチェックアウトしている', branch: 'feat/demo/30', title: '#30 次の作業\n' },
    { name: 'チェックアウトしたブランチが無く、記録が次の Issue のものになっている', branch: 'HEAD', title: '#30 次の作業\n' },
    { name: '同じ Issue の 2 つ目の PR のブランチをチェックアウトしている', branch: 'fix/demo/12', title: '#12 機能を追加する\n' },
  ])('$name と、切り替えずに PR のブランチを削除し、作業の記録を残す', async ({ branch, title }) => {
    await explains('ほかの作業の途中で片付けた場合のテストです。チェックアウトを切り替えずに PR のブランチだけを削除し、作業の記録を残すことを確認します。')
    const work = givenStepSync('ほかの作業の途中の clone がある', () => checkout({}, { branch, title }))
    const outcome = await whenStep('session_finish を呼ぶ', () => finish(work))
    thenStepSync('PR のブランチだけを削除する', () => {
      expect(outcome.structured['deletedBranches']).toEqual([{ branch: BRANCH, location: 'local' }])
      expect(didCall(work, TO_MAIN)).toBe(false)
      expect(hasRecords(work)).toBe(true)
    })
  })
})

const SHARES_COMMITS = { [`merge-base --all ${CHILD_SHA} ${HEAD_SHA}`]: { stdout: `${SHARED_SHA}\n` } }
const UNMERGED_BY_SQUASH = { [PULL_COMMITS]: { stdout: `${HEAD_SHA}\n` } }

describe('マージ先が変更された PR の、スタックの判定', () => {
  it.for([
    { name: 'squash でマージした PR の commit を含む', responses: { ...commitAt(CHILD_SHA, CHILD_SHA), ...UNMERGED_BY_SQUASH, ...SHARES_COMMITS, [`rev-list ${SHARED_SHA} ^${MAIN_SHA} --`]: { stdout: `${SHARED_SHA}\n` } }, restack: [{ issue: '#13', branch: 'feat/demo/13' }], warning: 'feat/demo/13 is stacked on feat/demo/12' },
    { name: 'マージした PR の commit を含まない', responses: { ...commitAt(CHILD_SHA, CHILD_SHA), ...UNMERGED_BY_SQUASH, ...SHARES_COMMITS, [`rev-list ${SHARED_SHA} ^${MAIN_SHA} --`]: {} }, restack: [], warning: '' },
    { name: 'マージした PR と共通の commit が無い', responses: { ...commitAt(CHILD_SHA, CHILD_SHA), ...UNMERGED_BY_SQUASH, [`merge-base --all ${CHILD_SHA} ${HEAD_SHA}`]: { status: 1 } }, restack: [], warning: '' },
    { name: 'マージコミットでマージした PR の後に開いている', responses: { [PULL_COMMITS]: {} }, restack: [], warning: '' },
    { name: 'commit を取得できない', responses: { ...commitAt(CHILD_SHA), ...UNMERGED_BY_SQUASH, 'fetch origin refs/pull/22/head': FAILED_FETCH }, restack: [], warning: 'cannot judge whether to restack feat/demo/13: fetching their commits from origin failed: fatal: could not read from remote repository' },
    { name: 'マージ先のブランチを取得できない', responses: { ...commitAt('FETCH_HEAD'), [FETCH_MAIN]: FAILED_FETCH, [`rev-list refs/heads/${BRANCH} ^${HEAD_SHA} --`]: {} }, restack: [], warning: 'cannot judge whether to restack feat/demo/13: fetching main from origin failed' },
  ])('開いた PR が $name とき、restack と警告で結果を返す', async ({ responses, restack, warning }) => {
    await explains('マージ先が `main` の、開いた PR `feat/demo/13` のテストです。git の commit からスタックを判定し、スタックし直しの案内か、判定できない理由を返すことを確認します。')
    const work = givenStepSync('feat/demo/13 の PR が開いている clone がある', () => checkout(responses))
    const outcome = await whenStep('session_finish を呼ぶ', () => finish(work, pullRequest(), [pullRequest({ number: 22, head: 'feat/demo/13', headSha: CHILD_SHA })]))
    thenStepSync('判定の結果を返す', () => {
      expect(work.git.problems()).toEqual([])
      expect(outcome.structured['restack']).toEqual(restack)
      expect(warningsOf(outcome)).toContain(warning)
      expect(warningsOf(outcome) === '').toBe(warning === '')
    })
  })
})
