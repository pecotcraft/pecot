/**
@module-tag component-integration
*/
// session-finish の action を、inputs を指定してプロセス内で呼び出して確認する。GitHub はサーバのテストダブルにする。
import { describe, expect, it } from 'vitest'

import { main } from '../../src/session-finish.js'
import { useIsolatedEnvironment } from '../../../../libs/workflow-core/tests/_helpers/environment.js'
import type { ResponseRule } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { runActionCase, setUpProject, startGithub } from '../_helpers/action-case.js'
import { explains } from '../_helpers/explains.js'
import { graphqlRule, requestLabels, restRule } from '../_helpers/github-rules.js'
import { notStopped, runLimitedAtEach } from '../_helpers/rate-limit-case.js'
import { givenStep, givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { testFeature } from '../_helpers/test-feature.js'

testFeature('PA-ACTION-SESSION_FINISH')

useIsolatedEnvironment()

const TOKEN = 'dummy-token'

function pullRequestRule(): ResponseRule {
  const closing = { nodes: [{ number: 14, repository: { name: 'demo', owner: { login: 'acme' } } }] }
  return graphqlRule('GetPullRequestForFinish', { repository: { pullRequest: {
    number: 21, state: 'MERGED', body: '', headRefName: 'feat/demo/12', baseRefName: 'main', isDraft: false, closingIssuesReferences: closing, baseRepository: { defaultBranchRef: { name: 'main' } },
  } } })
}

function kindRule(number: number): ResponseRule {
  // eslint-disable-next-line unicorn/no-null -- 応答の形（種類の無い Issue は null）
  return graphqlRule('GetIssueKind', { repository: { issue: { number, state: 'OPEN', issueType: null, subIssues: { totalCount: 0 } } } }, { number })
}

const closeRule = (number: number): ResponseRule => restRule('PATCH', `/repos/acme/demo/issues/${String(number)}`, 200, { number, state: 'closed' })

function mergedRules(): readonly ResponseRule[] {
  return [pullRequestRule(), kindRule(12), kindRule(14), closeRule(12), closeRule(14)]
}

describe('session finish', () => {
  it('`owner/repo/N` の PR の参照を渡すと、そのリポジトリの PR の Issue を閉じ、ほかの要求を送信しない', async () => {
    await explains('`session-finish` の action のテストです。`pr` に `owner/repo/N` の形の参照を渡した場合に、PR と Issue を読み取り、Issue を閉じる要求だけを送信することを確認します。')
    const github = await givenStep('マージされた PR と、開いた Issue #12 と #14 を返す GitHub のテストダブルがある', async () => await startGithub(mergedRules()))
    const result = await whenStep('session-finish の action を呼び出す', async () => await runActionCase(main, { token: TOKEN, pr: 'acme/demo/21' }))
    await thenStep('終了コード 0 で 2 件の Issue を閉じ、結果の行を表示する', () => {
      expect(result).toEqual({ code: 0, stdout: '', stderr: 'count: Issues to close: 2\nclosed: Issue #12\nclosed: Issue #14\n' })
      expect(requestLabels(github.requests()).filter(label => label !== 'GET /rate_limit')).toEqual([
        'GetPullRequestForFinish', 'GetIssueKind', 'GetIssueKind', 'PATCH /repos/acme/demo/issues/12', 'PATCH /repos/acme/demo/issues/14',
      ])
    })
  })

  it('PR の参照の形が誤っていると、GitHub に要求を送信せず、終了コード 2 を返す', async () => {
    await explains('`session-finish` の action のテストです。`pr` の形式が誤っている場合に、GitHub に要求を送信せず、入力の誤りとして終了コード 2 を返すことを確認します。')
    const github = await givenStep('応答を用意していない GitHub のテストダブルがある', async () => await startGithub([]))
    const result = await whenStep('形式の誤った参照を渡して、action を呼び出す', async () => await runActionCase(main, { token: TOKEN, pr: 'not-a-ref' }))
    await thenStep('終了コード 2 とエラーの行を返し、要求を送信しない', () => {
      expect(result.code).toBe(2)
      expect(result.stderr).toMatch(/^error: invalid reference: not-a-ref\n/u)
      expect(github.requests()).toEqual([])
    })
  })

  it('閉じられない Issue があると、残りの Issue を閉じてから、番号をエラーの行に表示して終了コード 1 を返す', async () => {
    await explains('`session-finish` の action のテストです。GitHub が Issue #12 を閉じる要求を拒否した場合に、#14 を閉じた後で、#12 の番号をエラーの行に表示して失敗することを確認します。')
    await givenStep('Issue #12 を閉じる要求を拒否する GitHub のテストダブルがある', async () => await startGithub([
      pullRequestRule(), kindRule(12), kindRule(14), restRule('PATCH', '/repos/acme/demo/issues/12', 403, { message: 'Resource not accessible by integration' }), closeRule(14),
    ]))
    const result = await whenStep('session-finish の action を呼び出す', async () => await runActionCase(main, { token: TOKEN, pr: 'acme/demo/21' }))
    await thenStep('#14 を閉じた行の後に、#12 のエラーの行を表示し、終了コード 1 を返す', () => {
      expect(result.code).toBe(1)
      expect(result.stderr).toMatch(/\nclosed: Issue #14\nerror: could not close #12; /u)
    })
  })

  it('どの要求にレート制限のエラーが返っても、次の要求を送信せずに失敗する', async () => {
    await explains('`session-finish` のレート制限のテストです。Issue を 2 件閉じる実行の要求の 1 件ずつにレート制限のエラーを返した場合に、後の要求を送信せずに、終了コード 1 と再実行の案内を返すことを確認します。')
    givenStepSync('ワークフローが動くリポジトリの作業ディレクトリがある', () => setUpProject())
    const runs = await whenStep('エラーを返す要求を 1 件ずつ変えて、action を呼び出す', async () => await runLimitedAtEach(mergedRules, async (each) => {
      const github = await startGithub(each)
      return { ...await runActionCase(main, { token: TOKEN, pr: '21' }), github }
    }))
    await thenStep('どの実行も、エラーの後に要求を送信せず、終了コード 1 と再実行の案内を返す', () => {
      expect(notStopped(runs)).toEqual([])
      expect(runs.length).toBeGreaterThanOrEqual(mergedRules().length)
    })
  })
})
