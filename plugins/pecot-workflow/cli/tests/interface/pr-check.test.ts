/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時 root 配下のみ */
// pr_check の振る舞いを、MCP のツールの結果で確かめる。git は一時リポ（origin は bare）、設定は一時ディレクトリのファイルにする。
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { tool } from '../../src/commands/pr-check.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import type { ToolOutcome } from '../_helpers/mcp-client.js'
import { stateFile } from '../_helpers/workspace-inspect.js'
import { HOST, openWorkspace } from '../_helpers/workspace.js'
import type { Workspace, WorkspaceOptions } from '../_helpers/workspace.js'

testFeature('PW-MCP-PR_CHECK')

useIsolatedEnvironment()

const BRANCH = 'feat/demo/12'
const LOWER = 'feat/demo/11'
const THREAD_BRANCH = 'claude/project-thread-abc123'
const TITLE = 'feat(demo): #12 見本の変更'
const HEAD_SHA = '89abcdef0123456789abcdef0123456789abcdef'

const BODY_BEFORE_CLOSES = `## Summary — 見本の変更を取り込む

見本の変更を取り込みます。

## Changes

なし

## Verified — 見本の確認を終えた

確認しました。

- 見本の確認 — 通過

## Risks — 残る懸念はない

なし。

- 見本の懸念 — なし
`

const VALID_BODY = `${BODY_BEFORE_CLOSES}\nCloses #12\n`

const PROBLEMS = z.array(z.record(z.string(), z.unknown()))

// 作業リポジトリに入り、pr_check を同じプロセスの中のクライアントから 1 回呼ぶ
async function check(workspace: Readonly<Workspace>, arguments_: Readonly<Record<string, unknown>>): Promise<ToolOutcome> {
  const previous = process.cwd()
  process.chdir(workspace.directory)
  try {
    return await callToolOnce([tool], 'pr_check', arguments_)
  }
  finally {
    process.chdir(previous)
  }
}

function createArguments(extra: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return { method: 'create', owner: 'acme', repo: 'demo', title: TITLE, head: BRANCH, base: 'main', body: VALID_BODY, ...extra }
}

function problemsOf(outcome: Readonly<ToolOutcome>): readonly Readonly<Record<string, unknown>>[] {
  expect(outcome.isError).toBe(false)
  return PROBLEMS.parse(outcome.structured['problems'])
}

function codesOf(outcome: Readonly<ToolOutcome>): readonly (readonly unknown[])[] {
  return problemsOf(outcome).map(problem => [problem['field'], problem['code']])
}

function pushedBranch(extra: Readonly<WorkspaceOptions> = {}): Workspace {
  return openWorkspace({ branch: BRANCH, branches: [{ name: BRANCH }], ...extra })
}

function commitFile(workspace: Readonly<Workspace>, file: string, content: string): void {
  writeFileSync(path.join(workspace.directory, file), content)
  workspace.git(['add', file])
  workspace.git(['commit', '-q', '-m', `change ${file}`])
}

function writeRecord(workspace: Readonly<Workspace>, content: string): void {
  const record = path.join(workspace.directory, stateFile('.pecot-base'))
  mkdirSync(path.dirname(record), { recursive: true })
  writeFileSync(record, content)
}

// head を push して今のブランチにする。baseRecord を false にしなければ、openWorkspace が開発ブランチから着手した記録を置く
function pushedHead(head: string, options: Readonly<WorkspaceOptions> = {}): Workspace {
  return openWorkspace({ branch: head, branches: [{ name: head }], ...options })
}

function headIssueMessage(head: string): string {
  return `the head ${head} does not end with /<Issue number>: push the commits to the branch linked to the Issue, whose name ends with /<Issue number>, and use it as head`
}

// 親ブランチの上に子ブランチ（BRANCH）をスタックして push し、親ブランチの今の remote の先頭で base の記録を書く
function openStackedUpper(): Workspace {
  const workspace = givenStepSync('一時リポがある', () => openWorkspace({ branches: [{ name: LOWER, commits: [{ message: 'lower', files: { 'lower.txt': '1\n' } }] }] }))
  workspace.git(['checkout', '-q', '-b', BRANCH, `origin/${LOWER}`])
  commitFile(workspace, 'upper.txt', 'upper\n')
  workspace.git(['push', '-q', '-u', 'origin', BRANCH])
  writeRecord(workspace, `${LOWER} ${workspace.git(['rev-parse', `origin/${LOWER}`]).trim()} acme/demo#11\n`)
  return workspace
}

// 親ブランチにコミットを足して origin へ push し、子ブランチに戻る
function advanceLower(workspace: Readonly<Workspace>): void {
  workspace.git(['checkout', '-q', '-b', 'work-lower', `origin/${LOWER}`])
  commitFile(workspace, 'lower-fix.txt', 'fix\n')
  workspace.git(['push', '-q', '--force', 'origin', `HEAD:refs/heads/${LOWER}`])
  workspace.git(['checkout', '-q', BRANCH])
}

// remote の子ブランチだけを、onto の上に作り直して置き換える。手元の子ブランチは古いまま残る
function restackUpperOnRemote(workspace: Readonly<Workspace>, onto: string): void {
  workspace.git(['checkout', '-q', '-b', 'rewritten', onto])
  workspace.git(['cherry-pick', BRANCH])
  workspace.git(['push', '-q', '--force', 'origin', `HEAD:refs/heads/${BRANCH}`])
  workspace.git(['checkout', '-q', BRANCH])
}

// list_pull_requests の 1 件。親ブランチ（LOWER）を head に持つ PR #11
function listedLower(state: 'open' | 'closed', isMerged = false): Record<string, unknown> {
  return {
    number: 11,
    state,
    ...(isMerged && { merged_at: '2026-11-01T00:00:00Z' }),
    html_url: `https://${HOST}/acme/demo/pull/11`,
    head: { ref: LOWER, repo: { full_name: 'acme/demo' } },
    base: { ref: 'main', repo: { full_name: 'acme/demo' } },
  }
}

function mergedInto(pullRequest: Readonly<Record<string, unknown>>, base: string): Record<string, unknown> {
  return { ...pullRequest, base: { ref: base, repo: { full_name: 'acme/demo' } } }
}

// 親 PR のマージ先の feat/demo/10 を head に持ち、base へマージ済みの PR #10
function listedBottom(base: string): Record<string, unknown> {
  return mergedInto({ ...listedLower('closed', true), number: 10, html_url: `https://${HOST}/acme/demo/pull/10`, head: { ref: 'feat/demo/10', repo: { full_name: 'acme/demo' } } }, base)
}

// pull_request_read（method get）の結果。PR #21 の head は BRANCH
function readPullRequest(extra: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    number: 21,
    title: TITLE,
    body: VALID_BODY,
    state: 'open',
    draft: false,
    merged: false,
    html_url: `https://${HOST}/acme/demo/pull/21`,
    head: { ref: BRANCH, sha: HEAD_SHA },
    base: { ref: 'main' },
    ...extra,
  }
}

// octocat の fork のブランチから acme/demo への PR
function readForkPullRequest(): Record<string, unknown> {
  return readPullRequest({ head: { ref: BRANCH, sha: HEAD_SHA, repo: { full_name: 'octocat/demo' } }, base: { ref: 'main', repo: { full_name: 'acme/demo' } } })
}

// issue_read（method get）の結果。Epic なら Issue の種別を Epic にする
function readIssue(isEpic: boolean): Record<string, unknown> {
  return { issue: { number: 12, html_url: `https://${HOST}/acme/demo/issues/12`, issue_type: isEpic ? 'Epic' : 'Task' } }
}

describe('pr_check', () => {
  describe('create・update の値', () => {
    it('push 済みのブランチで決まりに合う create の値を渡すと、GitHub を読み書きせずに problem の無い結果を返す', async () => {
      await explains('push 済みのブランチで、同梱の `create` のテンプレートに合う値を渡すテストです。問題の無い結果と `ok` を返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments()))
      await thenStep('結果が期待どおりになっている', () => {
        expect(outcome).toMatchObject({ isError: false, structured: { problems: [] }, text: 'ok' })
      })
    })

    it('create に title・head・base が無いと、それぞれの required の problem を返す', async () => {
      await explains('`method` が `create` で、`title`・`head`・`base` を渡さないテストです。不足している引数ごとに `required` の問題を返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ title: undefined, head: undefined, base: '' })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(codesOf(outcome)).toStrictEqual([['title', 'required'], ['head', 'required'], ['base', 'required']])
      })
    })

    it('create に pullNumber を渡すと、pullNumber の unexpected の problem を返す', async () => {
      await explains('`method` が `create` で `pullNumber` を渡すテストです。新しい PR を作る `create` には不要な `pullNumber` を、`unexpected` の問題として返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ pullNumber: 21 })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(codesOf(outcome)).toStrictEqual([['pullNumber', 'unexpected']])
      })
    })

    it('create の head が owner:branch の形でないと、head の value の problem を返す', async () => {
      await explains('`method` が `create` で、owner の無い `:branch` を `head` に渡すテストです。`head` の `value` の問題を返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ head: `:${BRANCH}` })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(codesOf(outcome)).toStrictEqual([['head', 'value']])
      })
    })

    it('update に pullNumber が無いと、pullNumber の required の problem を返す', async () => {
      await explains('`method` が `update` で `pullNumber` を渡さないテストです。書き換える PR を示す `pullNumber` が不足している問題を返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, { method: 'update', owner: 'acme', repo: 'demo', body: VALID_BODY }))
      await thenStep('結果が期待どおりになっている', () => {
        expect(codesOf(outcome)).toStrictEqual([['pullNumber', 'required']])
      })
    })

    it('update に reads.pull_request が無いと、pull_request_read で読むよう read-required の problem で案内する', async () => {
      await explains('`method` が `update` で、PR の読み取りの結果を渡さないテストです。`pull_request_read` で読んで `reads.pull_request` に渡すよう案内する問題を返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, { method: 'update', owner: 'acme', repo: 'demo', pullNumber: 21, body: VALID_BODY }))
      await thenStep('結果が期待どおりになっている', () => {
        expect(problemsOf(outcome)).toStrictEqual([{ field: 'reads.pull_request', code: 'read-required', message: 'read acme/demo#21 with pull_request_read (method get) and pass its result as reads.pull_request' }])
      })
    })

    it('update の reads.pull_request が別の番号の PR だと、pullNumber の not-found の problem を返す', async () => {
      await explains('`method` が `update` で、`pullNumber` と異なる番号の PR の読み取りの結果を渡すテストです。`pullNumber` の `not-found` の問題を返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, { method: 'update', owner: 'acme', repo: 'demo', pullNumber: 21, body: VALID_BODY, reads: { pull_request: readPullRequest({ number: 22 }) } }))
      await thenStep('結果が期待どおりになっている', () => {
        expect(codesOf(outcome)).toStrictEqual([['pullNumber', 'not-found']])
      })
    })

    it('update で base と title を省くと、読み取った PR の base と題で照らし、problem の無い結果を返す', async () => {
      await explains('`method` が `update` で本文だけを渡すテストです。`reads.pull_request` の PR の `base` と題を使って照らし、問題の無い結果を返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, { method: 'update', owner: 'acme', repo: 'demo', pullNumber: 21, body: VALID_BODY, reads: { pull_request: readPullRequest() } }))
      await thenStep('結果が期待どおりになっている', () => {
        expect(outcome.structured).toStrictEqual({ problems: [] })
      })
    })

    it('本文が Issue を閉じず、Issue を content の text の形で渡すと、structuredContent の形と同じ missing-closes の problem を返す', async () => {
      await explains('本文に `Closes` が無く、`reads.issue` に `issue_read` の `get` の `content` の text の形（Issue の object）を渡したテストです。`structuredContent` の形と同じ `missing-closes` の問題を返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const structured = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ body: BODY_BEFORE_CLOSES, reads: { issue: { method: 'get', ...readIssue(false) } } })))
      const text = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ body: BODY_BEFORE_CLOSES, reads: { issue: readIssue(false)['issue'] } })))
      await thenStep('2 つの形の結果が同じになっている', () => {
        expect(text.structured).toStrictEqual(structured.structured)
        expect(problemsOf(text)).toStrictEqual([expect.objectContaining({ field: 'body', code: 'missing-closes', candidates: ['Closes #12'] })])
      })
    })

    it('本文が Issue を閉じず、reads.issue が無いと、issue_read で読むよう read-required の problem で案内する', async () => {
      await explains('本文に `Closes` が無く、ブランチの Issue の読み取りの結果を渡さない場合のテストです。`issue_read` で読んで `reads.issue` に渡すよう案内する問題を返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ body: BODY_BEFORE_CLOSES })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(codesOf(outcome)).toStrictEqual([['reads.issue', 'read-required']])
        expect(problemsOf(outcome)[0]?.['message']).toContain('read acme/demo#12 with issue_read (method get)')
      })
    })

    it('本文が Issue を閉じず、reads.issue が別の番号の Issue だと、reads.issue の not-found の problem を返す', async () => {
      await explains('本文に `Closes` が無く、ブランチの Issue #12 と異なる番号の Issue の読み取りの結果を渡すテストです。`reads.issue` の `not-found` の問題を返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const read = { issue: { number: 13, html_url: `https://${HOST}/acme/demo/issues/13`, issue_type: 'Task' } }
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ body: BODY_BEFORE_CLOSES, reads: { issue: read } })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(codesOf(outcome)).toStrictEqual([['reads.issue', 'not-found']])
      })
    })

    it('本文が別のリポジトリの同じ番号の Issue だけを閉じると、ブランチの Issue を閉じる行を候補に missing-closes の problem を返す', async () => {
      await explains('本文に `Closes acme/other#12` だけがある場合のテストです。ブランチの Issue の `acme/demo#12` は閉じないため、`Closes #12` を候補に含む `missing-closes` の問題を返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ body: `${BODY_BEFORE_CLOSES}\nCloses acme/other#12\n`, reads: { issue: readIssue(false) } })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(problemsOf(outcome)).toStrictEqual([{
          field: 'body',
          code: 'missing-closes',
          message: 'the body does not close #12: add Closes #12 at the end, so that the merge closes the Issue of the branch',
          candidates: ['Closes #12'],
        }])
      })
    })

    it('update で本文を省くと、本文を変更しないので、problem の無い結果を返す', async () => {
      await explains('`method` が `update` で題だけを渡し、`reads.issue` を渡さないテストです。変更しない本文は確認の対象にせず、問題の無い結果を返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, { method: 'update', owner: 'acme', repo: 'demo', pullNumber: 21, title: TITLE, reads: { pull_request: readPullRequest() } }))
      await thenStep('結果が期待どおりになっている', () => {
        expect(outcome.structured).toStrictEqual({ problems: [] })
      })
    })

    it('ブランチの Issue が Epic だと、本文に Closes が無くても problem の無い結果を返す', async () => {
      await explains('本文に `Closes` が無く、`reads.issue` の Issue #12 の種別が Epic の場合のテストです。`Closes` を求めず、問題の無い結果を返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ body: BODY_BEFORE_CLOSES, reads: { issue: readIssue(true) } })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(outcome.structured).toStrictEqual({ problems: [] })
      })
    })

    it('開発ブランチから release_branch への PR の値を渡すと、Issue の決まりを当てない', async () => {
      await explains('開発ブランチの `main` から `release_branch` の `release` への PR の値を渡すテストです。本文に `Closes` が無い場合に、問題の無い結果を返すことを確認します。')
      const workspace = givenStepSync('一時リポがある', () => openWorkspace({ config: { releaseBranch: 'release' } }))
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ title: 'chore: v0.5.0 を公開する', head: 'main', base: 'release', body: BODY_BEFORE_CLOSES })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(outcome.structured).toStrictEqual({ problems: [] })
      })
    })
  })

  describe('スタックした base', () => {
    it.for([
      { name: '親 PR が開いていて base が親ブランチ', base: LOWER, isOpen: true },
      { name: '親 PR がマージ済みで base が開発ブランチ', base: 'main', isOpen: false },
    ])('$name だと、problem の無い結果を返す', async ({ name, base, isOpen }) => {
      await explains(`スタックの記録のある head で、${name}の場合のテストです。記録と親 PR の状態から決まる base に合うため、問題の無い結果を返すことを確認します。`)
      const workspace = givenStepSync('親ブランチの上にスタックして push した子ブランチのある一時リポがある', () => openStackedUpper())
      const lower = isOpen ? listedLower('open') : listedLower('closed', true)
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ base, reads: { pull_requests: [lower] } })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(outcome.structured).toStrictEqual({ problems: [] })
      })
    })

    it('親ブランチに開いた PR もマージ済みの PR も無いと、PR を開く案内を添えて base-mismatch の problem を返す', async () => {
      await explains('スタックの記録のある head で、親ブランチの PR が閉じたものだけの場合のテストです。親ブランチの PR を開き直す案内を含む `base-mismatch` の問題を返すことを確認します。')
      const workspace = givenStepSync('親ブランチの上にスタックして push した子ブランチのある一時リポがある', () => openStackedUpper())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ base: LOWER, reads: { pull_requests: [listedLower('closed')] } })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(problemsOf(outcome)).toStrictEqual([{
          field: 'base',
          code: 'base-mismatch',
          message: `base branch ${LOWER} has no open PR\nreopen the PR of ${LOWER}, or create a new one, then call pr_check again`,
        }])
      })
    })

    it('スタックの記録のある head で reads.pull_requests が無いと、list_pull_requests で読むよう read-required の problem で案内する', async () => {
      await explains('スタックの記録のある head で、親ブランチの PR の読み取りの結果を渡さないテストです。`list_pull_requests` で読んで `reads.pull_requests` に渡すよう案内する問題を返すことを確認します。')
      const workspace = givenStepSync('親ブランチの上にスタックして push した子ブランチのある一時リポがある', () => openStackedUpper())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ base: LOWER })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(problemsOf(outcome)).toStrictEqual([{
          field: 'reads.pull_requests',
          code: 'read-required',
          message: `the head is stacked on ${LOWER}: read its PRs with list_pull_requests (owner acme, repo demo, head acme:${LOWER}, state all) and pass its result as reads.pull_requests`,
        }])
      })
    })

    it('スタックの記録が無い head で base に開発ブランチと違うブランチを渡すと、開発ブランチを候補に base-mismatch の problem を返す', async () => {
      await explains('開発ブランチから着手した記録を持つ head で、`base` に別のブランチを渡すテストです。開発ブランチの `main` を候補に含む `base-mismatch` の問題を返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ base: LOWER })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(problemsOf(outcome)).toStrictEqual([expect.objectContaining({ field: 'base', code: 'base-mismatch', candidates: ['main'] })])
      })
    })

    it('親 PR が開発ブランチ以外のブランチへマージ済みで base に開発ブランチを渡すと、親 PR のマージ先を候補に base-mismatch の problem を返す', async () => {
      await explains('スタックの記録のある head で、親 PR が `feat/demo/10` へマージ済みの場合のテストです。`base` に開発ブランチを渡すと、マージ先を候補と理由の文に含む `base-mismatch` の問題を返すことを確認します。')
      const workspace = givenStepSync('親ブランチの上にスタックして push した子ブランチのある一時リポがある', () => openStackedUpper())
      givenStepSync('親 PR のマージ先の feat/demo/10 が remote にある', () => workspace.git(['push', '-q', 'origin', 'origin/main:refs/heads/feat/demo/10']))
      const lower = mergedInto(listedLower('closed', true), 'feat/demo/10')
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ base: 'main', reads: { pull_requests: [lower] } })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(problemsOf(outcome)).toStrictEqual([{
          field: 'base',
          code: 'base-mismatch',
          message: `base must be feat/demo/10 (given: main): the PR of ${LOWER} is merged into feat/demo/10`,
          candidates: ['feat/demo/10'],
        }])
      })
    })

    it('親 PR のマージ先のブランチがマージされて削除されていると、たどった順の理由と、削除されたブランチの PR のマージ先を候補に、base-mismatch の problem を返す', async () => {
      await explains('親 PR のマージ先の `feat/demo/10` が、`main` へマージされて remote から削除されている場合のテストです。`base` に `feat/demo/10` を渡すと、`main` を候補に含み、マージ先をたどった順に理由を示す `base-mismatch` の問題を返すことを確認します。')
      const workspace = givenStepSync('親ブランチの上にスタックして push した子ブランチのある一時リポがある', () => openStackedUpper())
      const pullRequests = [mergedInto(listedLower('closed', true), 'feat/demo/10'), listedBottom('main')]
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ base: 'feat/demo/10', reads: { pull_requests: pullRequests } })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(problemsOf(outcome)).toStrictEqual([{
          field: 'base',
          code: 'base-mismatch',
          message: `base must be main (given: feat/demo/10): the PR of ${LOWER} is merged into feat/demo/10, which is deleted after its PR was merged into main`,
          candidates: ['main'],
        }])
      })
    })

    it('削除されたブランチの PR のマージ先が循環していると、候補の無い base-mismatch の problem を返す', async () => {
      await explains('削除された 2 つのブランチの PR が、互いのブランチへマージ済みの場合のテストです。`base` を決めずに、利用者への確認を案内する `base-mismatch` の問題を返すことを確認します。')
      const workspace = givenStepSync('親ブランチの上にスタックして push した子ブランチのある一時リポがある', () => openStackedUpper())
      givenStepSync('親ブランチが remote から削除されている', () => workspace.remoteGit(['update-ref', '-d', `refs/heads/${LOWER}`]))
      const pullRequests = [mergedInto(listedLower('closed', true), 'feat/demo/10'), listedBottom(LOWER)]
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ base: 'main', reads: { pull_requests: pullRequests } })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(problemsOf(outcome)).toStrictEqual([{
          field: 'base',
          code: 'base-mismatch',
          message: `the PR of ${LOWER} is merged into feat/demo/10, which is deleted after its PR was merged into ${LOWER}, which is deleted: the merged PRs form a loop\nask the user which branch to use as the base`,
        }])
      })
    })

    it('remote に接続できないと、親 PR のマージ先を base として確認する', async () => {
      await explains('remote に接続できない場合のテストです。親 PR のマージ先の `feat/demo/10` の有無を確認せずに、`feat/demo/10` を候補に含む `base-mismatch` の問題を返すことを確認します。')
      const workspace = givenStepSync('親ブランチの上にスタックして push した子ブランチのある一時リポがある', () => openStackedUpper())
      givenStepSync('remote に接続できない', () => {
        rmSync(workspace.remoteGit(['rev-parse', '--absolute-git-dir']).trim(), { recursive: true })
      })
      const pullRequests = [mergedInto(listedLower('closed', true), 'feat/demo/10')]
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ base: 'main', reads: { pull_requests: pullRequests } })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(problemsOf(outcome)).toStrictEqual([expect.objectContaining({ field: 'base', code: 'base-mismatch', candidates: ['feat/demo/10'] })])
      })
    })

    it('開発ブランチ以外のブランチから着手した記録を持つ head で base に開発ブランチを渡すと、記録のブランチを候補に base-mismatch の problem を返す', async () => {
      await explains('スタック先の Issue が無く、`integration/demo` から着手した記録を持つ head のテストです。`base` に開発ブランチを渡すと、記録のブランチを候補と理由の文に含む `base-mismatch` の問題を返すことを確認します。')
      const workspace = givenStepSync('integration/demo から着手した記録と、push 済みのブランチのある一時リポがある', () => {
        const opened = pushedBranch()
        opened.git(['push', '-q', 'origin', 'origin/main:refs/heads/integration/demo'])
        writeRecord(opened, `integration/demo ${opened.git(['rev-parse', 'HEAD']).trim()}\n`)
        return opened
      })
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ base: 'main' })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(problemsOf(outcome)).toStrictEqual([{
          field: 'base',
          code: 'base-mismatch',
          message: 'base must be integration/demo (given: main): .pecot-base records integration/demo as the branch the work started from, with no stacked Issue',
          candidates: ['integration/demo'],
        }])
      })
    })

    it.for([
      {
        name: 'マージ先の feat/demo/10 も、マージされて削除されている',
        bottomBase: 'main',
        expected: { message: `base must be main (given: ${LOWER}): .pecot-base records ${LOWER}, which is deleted after its PR was merged into feat/demo/10, which is deleted after its PR was merged into main`, candidates: ['main'] },
      },
      {
        name: 'マージ先が循環している',
        bottomBase: LOWER,
        expected: { message: `.pecot-base records ${LOWER}, which is deleted after its PR was merged into feat/demo/10, which is deleted after its PR was merged into ${LOWER}, which is deleted: the merged PRs form a loop\nask the user which branch to use as the base` },
      },
    ])('スタック先の Issue の無い記録のブランチがマージされて削除され、$name と、たどった順の理由を添えて base-mismatch の problem を返す', async (row) => {
      await explains(`スタック先の Issue を含まずに記録した \`${LOWER}\` が、\`feat/demo/10\` へマージされて削除された場合のテストです。${row.name}と、マージ先をたどった順に理由を示す \`base-mismatch\` の問題を返すことを確認します。`)
      const workspace = givenStepSync('親ブランチの上にスタックして push した子ブランチのある一時リポがある', () => openStackedUpper())
      givenStepSync('スタック先の Issue の無い記録のブランチが、remote から削除されている', () => {
        writeRecord(workspace, `${LOWER} ${workspace.git(['rev-parse', `origin/${LOWER}`]).trim()}\n`)
        workspace.remoteGit(['update-ref', '-d', `refs/heads/${LOWER}`])
      })
      const pullRequests = [mergedInto(listedLower('closed', true), 'feat/demo/10'), listedBottom(row.bottomBase)]
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ base: LOWER, reads: { pull_requests: pullRequests } })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(problemsOf(outcome)).toStrictEqual([{ field: 'base', code: 'base-mismatch', ...row.expected }])
      })
    })

    it('スタック先の Issue の無い記録があり、remote に接続できないと、記録のブランチを base として確認する', async () => {
      await explains('スタック先の Issue を含まずに `integration/demo` を記録していて、remote に接続できない場合のテストです。PR の読み取りを案内せずに、`integration/demo` を候補に含む `base-mismatch` の問題を返すことを確認します。')
      const workspace = givenStepSync('integration/demo から着手した記録と、push 済みのブランチのある一時リポがある', () => pushedBranch())
      givenStepSync('remote に接続できない', () => {
        writeRecord(workspace, `integration/demo ${workspace.git(['rev-parse', 'HEAD']).trim()}\n`)
        rmSync(workspace.remoteGit(['rev-parse', '--absolute-git-dir']).trim(), { recursive: true })
      })
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ base: 'main' })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(problemsOf(outcome)).toStrictEqual([expect.objectContaining({ field: 'base', code: 'base-mismatch', candidates: ['integration/demo'] })])
      })
    })

    it('スタックしたブランチが remote とずれ、親ブランチが動いていると、Push Status の直し方を pr_restack にする', async () => {
      await explains('親ブランチが動き、remote の子ブランチだけがその上にスタックし直された場合のテストです。`unpushed-commits` の問題の直し方が `pr_restack` になることを確認します。')
      const workspace = givenStepSync('親ブランチの上にスタックして push した子ブランチのある一時リポがある', () => openStackedUpper())
      givenStepSync('親ブランチが動き、remote の子ブランチだけがスタックし直されている', () => {
        advanceLower(workspace)
        restackUpperOnRemote(workspace, `origin/${LOWER}`)
      })
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ base: LOWER, reads: { pull_requests: [listedLower('open')] } })))
      await thenStep('結果が期待どおりになっている', () => {
        const problems = problemsOf(outcome)
        expect(problems.map(problem => [problem['field'], problem['code']])).toStrictEqual([['head', 'unpushed-commits']])
        expect(problems[0]?.['message']).toMatch(/^Push Status: diverged: .*\(fix: pr_restack\)$/u)
      })
    })

    it.for([
      { name: '記録のブランチが動いている', isDeleted: false, reads: undefined, codes: ['unpushed-commits'], expected: /\(fix: pr_restack\)$/u, hint: 'pr_restack' },
      { name: '記録のブランチが削除され、PR を読み取っていない', isDeleted: true, reads: undefined, codes: ['read-required', 'unpushed-commits'], expected: /\(fix: pr_restack\)$/u, hint: 'pr_restack' },
      { name: '記録のブランチが、マージされずに削除されている', isDeleted: true, reads: { pull_requests: [listedLower('closed')] }, codes: ['base-mismatch', 'unpushed-commits'], expected: /\(fix: git pull --rebase, or /u, hint: 'git pull --rebase' },
    ])('スタック先の Issue の無い記録を持つブランチが remote とずれ、$name と、Push Status の直し方を $hint にする', async (row) => {
      await explains(`スタック先の Issue を含まずに \`feat/demo/11\` を記録したブランチが、remote と異なる場合のテストです。${row.name}と、\`unpushed-commits\` の問題の直し方が \`${row.hint}\` になることを確認します。`)
      const workspace = givenStepSync('親ブランチの上にスタックして push した子ブランチのある一時リポがある', () => openStackedUpper())
      givenStepSync(row.name, () => {
        writeRecord(workspace, `${LOWER} ${workspace.git(['rev-parse', `origin/${LOWER}`]).trim()}\n`)
        advanceLower(workspace)
        restackUpperOnRemote(workspace, `origin/${LOWER}`)
        if (row.isDeleted) workspace.remoteGit(['update-ref', '-d', `refs/heads/${LOWER}`])
      })
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ base: LOWER, reads: row.reads })))
      await thenStep('結果が期待どおりになっている', () => {
        const problems = problemsOf(outcome)
        expect(problems.map(problem => problem['code'])).toStrictEqual(row.codes)
        expect(problems.at(-1)?.['message']).toMatch(row.expected)
      })
    })

    it('base の記録のコミットが head の履歴に無いと、git-unresolved の失敗を返す', async () => {
      await explains('`.pecot-base` の記録のコミットが head の履歴に含まれない場合のテストです。種別 `git-unresolved` の失敗を返し、記録の位置と書き直し方を示すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const foreign = givenStepSync('base の記録が head の履歴に無いコミットを指している', () => {
        const tree = workspace.git(['rev-parse', 'HEAD^{tree}']).trim()
        const sha = workspace.git(['commit-tree', tree, '-m', 'elsewhere']).trim()
        writeRecord(workspace, `${LOWER} ${sha} acme/demo#11\n`)
        return sha
      })
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ base: LOWER, reads: { pull_requests: [listedLower('open')] } })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(outcome.isError).toBe(true)
        expect(outcome.structured['kind']).toBe('git-unresolved')
        expect(outcome.structured['detail']).toContain(`.pecot-base records ${LOWER} at ${foreign.slice(0, 7)}, which is not in the history of ${BRANCH}`)
        expect(outcome.structured['detail']).toContain('pr_restack')
      })
    })
  })

  describe('create の事前の確認', () => {
    it('push していないブランチと、commit していないファイルがあると、それぞれの problem を直し方を添えて返す', async () => {
      await explains('push していないブランチに、未追跡のファイルがある場合のテストです。`unpushed-commits` と `uncommitted-changes` の問題を直し方を添えて返すことを確認します。')
      const workspace = givenStepSync('push していないブランチのある一時リポがある', () => openWorkspace({ branch: BRANCH }))
      givenStepSync('未追跡のファイルがある', () => {
        writeFileSync(path.join(workspace.directory, 'untracked.txt'), 'untracked\n')
      })
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments()))
      await thenStep('結果が期待どおりになっている', () => {
        expect(problemsOf(outcome)).toStrictEqual([
          { field: 'head', code: 'unpushed-commits', message: `Push Status: origin/${BRANCH} does not exist (not pushed) (fix: git push)` },
          { field: 'head', code: 'uncommitted-changes', message: 'Git Status: modified or untracked files (fix: commit)' },
        ])
      })
    })

    it('fork の owner のリポジトリを指す remote が fork と alpha の 2 つあると、git remote の出力の最初の alpha へ push する直し方を返す', async () => {
      await explains('`octocat` のリポジトリを指す remote を `fork`・`alpha` の順に追加し、push していないブランチから fork の PR を作る値を渡すテストです。直し方が `git push alpha` になることを確認します。')
      const workspace = givenStepSync('fork と alpha の remote があり、push していないブランチのある一時リポがある', () => {
        const opened = openWorkspace({ branch: BRANCH })
        opened.git(['remote', 'add', 'fork', `https://${HOST}/octocat/demo.git`])
        opened.git(['remote', 'add', 'alpha', `https://${HOST}/octocat/other.git`])
        return opened
      })
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ head: `octocat:${BRANCH}` })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(problemsOf(outcome)).toStrictEqual([
          { field: 'head', code: 'unpushed-commits', message: `Push Status: alpha/${BRANCH} does not exist (not pushed) (fix: git push alpha ${BRANCH})` },
        ])
      })
    })

    it('update では事前の確認をせず、push していないブランチでも problem の無い結果を返す', async () => {
      await explains('`method` が `update` で、push していないブランチから呼ぶテストです。事前の確認は `create` のときだけ行うため、問題の無い結果を返すことを確認します。')
      const workspace = givenStepSync('push していないブランチのある一時リポがある', () => openWorkspace({ branch: BRANCH }))
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, { method: 'update', owner: 'acme', repo: 'demo', pullNumber: 21, body: VALID_BODY, reads: { pull_request: readPullRequest() } }))
      await thenStep('結果が期待どおりになっている', () => {
        expect(outcome.structured).toStrictEqual({ problems: [] })
      })
    })
  })

  describe('head の Issue の番号', () => {
    it('作業の記録があり、末尾の番号が 0 の head で create すると、head の head-issue の problem を返す', async () => {
      await explains('作業の記録がある作業ディレクトリで、末尾の番号が 0 の `feat/x/0` から PR を作る値を渡すテストです。Issue に紐づくブランチを使うよう案内する `head-issue` の問題を返すことを確認します。')
      const head = 'feat/x/0'
      const workspace = givenStepSync('head を push した一時リポがある', () => pushedHead(head))
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ head })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(problemsOf(outcome)).toStrictEqual([{ field: 'head', code: 'head-issue', message: headIssueMessage(head) }])
      })
    })

    it('作業の記録があり、今のブランチと違う番号の無い head で create すると、head の head-issue の problem を返す', async () => {
      await explains(`作業の記録がある作業ディレクトリで、今のブランチの \`${BRANCH}\` とは別の、push 済みの \`${THREAD_BRANCH}\` から PR を作る値を渡すテストです。今のブランチでない head でも \`head-issue\` の問題を返すことを確認します。`)
      const workspace = givenStepSync('一時リポがある', () => openWorkspace({ branch: BRANCH, branches: [{ name: BRANCH }, { name: THREAD_BRANCH }] }))
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ head: THREAD_BRANCH })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(problemsOf(outcome)).toStrictEqual([{ field: 'head', code: 'head-issue', message: headIssueMessage(THREAD_BRANCH) }])
      })
    })

    it('作業の記録が無ければ、末尾に番号の無い head の create でも head-issue を返さない', async () => {
      await explains('作業の記録が存在しない作業ディレクトリで、CHANGELOG の更新に使う `docs/changelog-v1.2.3` から PR を作る値を渡すテストです。問題の無い結果を返すことを確認します。')
      const head = 'docs/changelog-v1.2.3'
      const workspace = givenStepSync('head を push した一時リポがある', () => pushedHead(head, { baseRecord: false }))
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ head, body: BODY_BEFORE_CLOSES })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(outcome.structured).toStrictEqual({ problems: [] })
      })
    })

    it('作業の記録があっても、末尾に番号の無い head の PR の update では head-issue を返さない', async () => {
      await explains('作業の記録がある作業ディレクトリで、末尾に番号の無い head を持つ既存の PR を書き換える値を渡すテストです。`head-issue` の問題を返さないことを確認します。')
      const workspace = givenStepSync('head を push した一時リポがある', () => pushedHead(THREAD_BRANCH))
      const pullRequest = readPullRequest({ head: { ref: THREAD_BRANCH, sha: HEAD_SHA } })
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, { method: 'update', owner: 'acme', repo: 'demo', pullNumber: 21, body: VALID_BODY, reads: { pull_request: pullRequest } }))
      await thenStep('結果が期待どおりになっている', () => {
        expect(outcome.structured).toStrictEqual({ problems: [] })
      })
    })

    it('作業の記録があっても、fork の head の create では head-issue を返さない', async () => {
      await explains('作業の記録がある作業ディレクトリで、fork の `someone:claude/project-thread-abc123` から PR を作る値を渡すテストです。fork の remote が存在しない問題だけを返し、`head-issue` を返さないことを確認します。')
      const workspace = givenStepSync('head を push した一時リポがある', () => pushedHead(THREAD_BRANCH))
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ head: `someone:${THREAD_BRANCH}` })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(codesOf(outcome)).toStrictEqual([['head', 'unpushed-commits']])
      })
    })
  })

  describe('作業ディレクトリのリポジトリ', () => {
    it.for([
      { name: '別のリポジトリの clone で create を渡すと', head: BRANCH, method: 'create' },
      { name: '別のリポジトリの clone で update を渡すと', head: BRANCH, method: 'update' },
      { name: '同じ owner の別のリポジトリの clone で、head に owner を付けると', head: `acme:${BRANCH}`, method: 'create' },
    ])('$name、git の確認をせずに repository-mismatch の problem を返す', async ({ name, head, method }) => {
      await explains(`\`acme/other\` の clone で \`acme/demo\` の PR を確認するテストです。${name}、commit していないファイルがあっても、PR のリポジトリの clone を \`directory\` に渡す案内だけを返すことを確認します。`)
      const workspace = givenStepSync('origin が PR のリポジトリと異なり、commit していないファイルのある一時リポがある', () => {
        const opened = pushedBranch()
        opened.git(['remote', 'set-url', 'origin', `git@${HOST}:acme/other.git`])
        writeFileSync(path.join(opened.directory, 'untracked.txt'), 'untracked\n')
        return opened
      })
      const update = { method, owner: 'acme', repo: 'demo', pullNumber: 21, body: VALID_BODY, reads: { pull_request: readPullRequest() } }
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, method === 'update' ? update : createArguments({ head })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(codesOf(outcome)).toStrictEqual([['repo', 'repository-mismatch']])
        expect(problemsOf(outcome)[0]?.['message']).toContain('call pr_check with directory: <path of a clone of acme/demo>')
      })
    })

    it('origin が fork で、upstream が PR のリポジトリを指していると、problem の無い結果を返す', async () => {
      await explains('`origin` が `octocat/demo`、`upstream` が `acme/demo` を指す clone から、fork のブランチの PR を作る値を渡すテストです。どれかの remote が一致するため、問題の無い結果を返すことを確認します。')
      const workspace = givenStepSync('origin が fork で、upstream が PR のリポジトリを指す一時リポがある', () => {
        const opened = pushedBranch()
        opened.git(['remote', 'set-url', 'origin', `git@${HOST}:octocat/demo.git`])
        opened.git(['remote', 'add', 'upstream', `git@${HOST}:acme/demo.git`])
        return opened
      })
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ head: `octocat:${BRANCH}` })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(outcome.structured).toStrictEqual({ problems: [] })
      })
    })

    it('fork の PR を fork の clone で update すると、problem の無い結果を返す', async () => {
      await explains('`octocat/demo` だけを指す clone で、`head.repo` が `octocat/demo` の PR の本文を更新するテストです。fork の clone なので、問題の無い結果を返すことを確認します。')
      const workspace = givenStepSync('origin が fork を指す一時リポがある', () => {
        const opened = pushedBranch()
        opened.git(['remote', 'set-url', 'origin', `git@${HOST}:octocat/demo.git`])
        return opened
      })
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, { method: 'update', owner: 'acme', repo: 'demo', pullNumber: 21, body: VALID_BODY, reads: { pull_request: readForkPullRequest() } }))
      await thenStep('結果が期待どおりになっている', () => {
        expect(outcome.structured).toStrictEqual({ problems: [] })
      })
    })
  })

  describe('チェックアウトしているブランチ', () => {
    it('update で base を指定し、PR のブランチをチェックアウトしていないと、head-not-checked-out の problem を返す', async () => {
      await explains('`main` をチェックアウトした作業ディレクトリで、`method` が `update` の PR の `base` を変更するテストです。PR のブランチをチェックアウトするよう案内する問題を返すことを確認します。')
      const workspace = givenStepSync('main をチェックアウトした一時リポがある', () => pushedBranch({ branch: 'main' }))
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, { method: 'update', owner: 'acme', repo: 'demo', pullNumber: 21, base: 'main', reads: { pull_request: readPullRequest() } }))
      await thenStep('結果が期待どおりになっている', () => {
        expect(problemsOf(outcome)).toStrictEqual([{
          field: 'head',
          code: 'head-not-checked-out',
          message: `${BRANCH} is not checked out in the directory, so its base cannot be checked: check out ${BRANCH}, or call pr_check with directory: <path of the worktree where ${BRANCH} is checked out>`,
        }])
      })
    })

    it.for([
      { name: 'PR のブランチをチェックアウトしている', branch: BRANCH, field: 'base', code: 'base-mismatch' },
      { name: 'main をチェックアウトしている', branch: 'main', field: 'head', code: 'head-not-checked-out' },
    ])('create の head に PR のリポジトリの owner を付け、$name と、$code の problem を返す', async ({ name, branch, field, code }) => {
      await explains(`\`head\` に \`Acme:${BRANCH}\`、\`base\` に \`release\` を渡すテストです。${name}場合に、owner の無い \`head\` と同じ \`${code}\` の問題を返すことを確認します。`)
      const workspace = givenStepSync('main から着手した記録と、push 済みのブランチのある一時リポがある', () => pushedBranch({ branch }))
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ head: `Acme:${BRANCH}`, base: 'release' })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(codesOf(outcome)).toStrictEqual([[field, code]])
      })
    })

    it('fork の PR のブランチと同じ名前のブランチをチェックアウトして update で base を指定しても、base-mismatch を返さない', async () => {
      await explains('`main` から着手した記録のある、fork の PR と同じ名前のブランチで、PR の `base` を `release` に変更するテストです。fork の PR の `base` は確認しないため、問題の無い結果を返すことを確認します。')
      const workspace = givenStepSync('main から着手した記録と、push 済みのブランチのある一時リポがある', () => pushedBranch())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, { method: 'update', owner: 'acme', repo: 'demo', pullNumber: 21, base: 'release', reads: { pull_request: readForkPullRequest() } }))
      await thenStep('結果が期待どおりになっている', () => {
        expect(outcome.structured).toStrictEqual({ problems: [] })
      })
    })

    it.for([
      { name: 'base を省いた update', input: { method: 'update', pullNumber: 21, reads: { pull_request: readPullRequest() } } },
      { name: 'fork の PR の update', input: { method: 'update', pullNumber: 21, base: 'main', reads: { pull_request: readForkPullRequest() } } },
    ])('別の Issue の作業の記録があっても、$name では start-unknown を返さない', async ({ input }) => {
      await explains('別の Issue の作業の記録がある作業ディレクトリで、`base` を確認しない呼び出しをするテストです。作業を開始したブランチの記録を案内せず、問題の無い結果を返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチと、別の Issue の作業の記録がある', () => {
        const opened = pushedBranch()
        writeFileSync(path.join(opened.directory, stateFile('.pecot-session-title')), '#99 other\n')
        return opened
      })
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, { owner: 'acme', repo: 'demo', ...input }))
      await thenStep('問題の無い結果が返る', () => {
        expect(outcome.structured).toStrictEqual({ problems: [] })
      })
    })

    it('別の Issue の作業の記録があると、create では base を判定せずに start-unknown だけを返す', async () => {
      await explains('別の Issue の作業の記録がある作業ディレクトリで、`base` に `release` を渡す `create` のテストです。`base-mismatch` を返さずに、作業を開始したブランチの記録を案内することを確認します。')
      const workspace = givenStepSync('push 済みのブランチと、別の Issue の作業の記録がある', () => {
        const opened = pushedBranch()
        writeFileSync(path.join(opened.directory, stateFile('.pecot-session-title')), '#99 other\n')
        return opened
      })
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ base: 'release' })))
      await thenStep('start-unknown だけが返る', () => {
        expect(codesOf(outcome)).toStrictEqual([['base', 'start-unknown']])
      })
    })

    it('fork の PR の update で base を指定しても、head-not-checked-out を返さない', async () => {
      await explains('`main` をチェックアウトした作業ディレクトリで、fork の PR の `base` を変更するテストです。fork の PR の `base` は確認しないため、問題の無い結果を返すことを確認します。')
      const workspace = givenStepSync('main をチェックアウトした一時リポがある', () => pushedBranch({ branch: 'main' }))
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, { method: 'update', owner: 'acme', repo: 'demo', pullNumber: 21, base: 'main', reads: { pull_request: readForkPullRequest() } }))
      await thenStep('結果が期待どおりになっている', () => {
        expect(outcome.structured).toStrictEqual({ problems: [] })
      })
    })
  })

  describe('設定と入力の誤り', () => {
    it('対象のリポを含む設定が無いと、repo の not-in-project の problem を返す', async () => {
      await explains('設定に含まれないリポ（`acme/other`）を `owner`・`repo` に渡すテストです。`repo` の `not-in-project` の問題を返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ repo: 'other' })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(codesOf(outcome)).toStrictEqual([['repo', 'not-in-project']])
      })
    })

    it('develop_branch が設定に無いと、設定ファイルに追加する案内を添えて repo-setting-missing の失敗を返す', async () => {
      await explains('設定のリポに `develop_branch` が無い場合のテストです。種別 `repo-setting-missing` の失敗を返し、設定ファイルの `repositories` に追加する案内を含めることを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch({ config: { developBranch: false } }))
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments()))
      await thenStep('結果が期待どおりになっている', () => {
        expect(outcome.isError).toBe(true)
        expect(outcome.structured['kind']).toBe('repo-setting-missing')
        expect(outcome.structured['detail']).toContain('develop_branch is not set for acme/demo')
        expect(outcome.structured['detail']).toContain('add "develop_branch" to the entry of acme/demo in repositories of ')
      })
    })

    it('reads.pull_request が公式の MCP の結果の形でないと、github-mcp-shape の失敗を返す', async () => {
      await explains('`reads.pull_request` に必須の `head` と `base` を持たない値を渡すテストです。公式の GitHub MCP の結果の形と異なるため、種別 `github-mcp-shape` の失敗を返すことを確認します。')
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, { method: 'update', owner: 'acme', repo: 'demo', pullNumber: 21, body: VALID_BODY, reads: { pull_request: { number: 21, state: 'open', html_url: `https://${HOST}/acme/demo/pull/21` } } }))
      await thenStep('結果が期待どおりになっている', () => {
        expect(outcome.isError).toBe(true)
        expect(outcome.structured['kind']).toBe('github-mcp-shape')
        expect(outcome.structured['detail']).toContain('reads.pull_request')
      })
    })

    it.for([{ method: 'merge' }, { method: 'close' }])('method に create・update のほかの $method を渡すと、invalid-input の失敗を返す', async ({ method }) => {
      await explains(`\`method\` に \`${method}\` を渡すテストです。種別 \`invalid-input\` のツールの失敗を返し、\`detail\` に \`method\` の誤りを示すことを確認します。`)
      const workspace = givenStepSync('push 済みのブランチのある一時リポがある', () => pushedBranch())
      const outcome = await whenStep('pr_check を呼ぶ', () => check(workspace, createArguments({ method })))
      await thenStep('結果が期待どおりになっている', () => {
        expect(outcome.isError).toBe(true)
        expect(outcome.structured['kind']).toBe('invalid-input')
        expect(outcome.structured['detail']).toContain('method')
      })
    })
  })
})
