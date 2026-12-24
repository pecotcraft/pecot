// branch_check のテストのうち、features/branch_check.feature のシナリオ以外のもの。作業の Issue は acme/demo/7、前提は acme/demo/5
import { describe, expect, it } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { installFakeExecutable, prependToPath } from '../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { makeTemporaryDirectory } from '../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { BRANCH_CHECK_TOOLS } from '../../src/commands/branch-check.js'
import { explains } from '../_helpers/explains.js'
import { setUpProject } from '../_helpers/interface-case.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import type { ToolOutcome } from '../_helpers/mcp-client.js'

useIsolatedEnvironment()

const TASK_BODY = '## Goal — 一覧画面から状態を確認できる\n\n利用者が一覧画面で各項目の状態を確認できる。\n'

function issueRead(number: number, extra: Readonly<Record<string, unknown>> = {}): Readonly<Record<string, unknown>> {
  return { issue: { number, title: `[Task] Issue ${String(number)}`, state: 'open', body: TASK_BODY, html_url: `https://ghes.example.com/acme/demo/issues/${String(number)}`, ...extra } }
}

// issue_read（get）の結果に足す、開いた PR が閉じる旨の項目
function closing(pullRequest: number): Readonly<Record<string, unknown>> {
  return { closed_by_pull_requests: { references: [{ number: pullRequest, state: 'OPEN', url: `https://ghes.example.com/acme/demo/pull/${String(pullRequest)}` }] } }
}

function pullRequestRead(number: number, head: string, base: string): Readonly<Record<string, unknown>> {
  const branch = (reference: string): Readonly<Record<string, unknown>> => ({ ref: reference, sha: '0123456789abcdef0123456789abcdef01234567', repo: { full_name: 'acme/demo' } })
  return { number, title: `PR ${String(number)}`, state: 'open', draft: false, merged: false, html_url: `https://ghes.example.com/acme/demo/pull/${String(number)}`, head: branch(head), base: branch(base) }
}

// #7 の前提の読み取り
function blockedBy(numbers: readonly number[]): Readonly<Record<string, unknown>> {
  return { issue: 'acme/demo/7', result: { issues: numbers.map(number => ({ number, state: 'open', html_url: `https://ghes.example.com/acme/demo/issues/${String(number)}` })) } }
}

// 前提の 5 は、main へ向く開いた PR #11（head は feat/5）を持つ
const STACK_READS = {
  issues: [issueRead(7), issueRead(5, closing(11))],
  blocked_by: [blockedBy([5])],
  pull_requests: [pullRequestRead(11, 'feat/5', 'main')],
}

const TARGET = { owner: 'acme', repo: 'demo', issue: 7, branch: 'feat/7' }

// git は、remote が acme/demo を指すテストダブルにする
const FAKE_GIT = `case "$*" in
  "rev-parse --is-inside-work-tree") echo true ;;
  "remote") echo origin ;;
  "remote get-url origin") echo https://ghes.example.com/acme/demo.git ;;
  *) exit 1 ;;
esac
`

function useProject(): void {
  setUpProject()
  const bin = makeTemporaryDirectory('pecot-bin-')
  installFakeExecutable(bin, 'git', FAKE_GIT)
  prependToPath(bin)
}

async function check(arguments_: Readonly<Record<string, unknown>>): Promise<ToolOutcome> {
  return await callToolOnce(BRANCH_CHECK_TOOLS, 'branch_check', { ...TARGET, ...arguments_ })
}

describe('branch_check', () => {
  it('Issue の読み取りを content の text の形で渡すと、structuredContent の形と同じ base-mismatch の problem と stacked_on を返す', async () => {
    await explains('`reads.issues` に、`issue_read` の `get` の `content` の text の形（Issue の object）を渡したテストです。前提の上にスタックできる Issue の判定が、`structuredContent` の形と同じ問題と `stacked_on` になることを確認します。')
    givenStepSync('プロジェクトの設定があり、git の remote が Issue のリポジトリを指している', () => {
      useProject()
    })
    const structured = await whenStep('branch_check を呼ぶ', () => check({ base: 'main', reads: STACK_READS }))
    const text = await whenStep('branch_check を呼ぶ（2 回目）', () => check({ base: 'main', reads: { ...STACK_READS, issues: STACK_READS.issues.map(read => read['issue']) } }))
    await thenStep('structuredContent の形と同じ base-mismatch の problem と stacked_on が返る', () => {
      expect(text.isError).toBe(false)
      expect(text.structured).toEqual(structured.structured)
      expect(text.structured).toEqual({
        problems: [{ field: 'base', code: 'base-mismatch', message: 'the branch stacks on #5: base must be feat/5, not main', candidates: ['feat/5'] }],
        stacked_on: 'acme/demo/5',
      })
    })
  })
})
