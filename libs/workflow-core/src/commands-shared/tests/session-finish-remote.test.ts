/**
@module-tag component-integration
*/
/* eslint-disable unicorn/no-null -- サーバのテストダブルの応答に JSON の null を使う */
// マージされた PR の Issue を閉じる処理。GitHub はサーバのテストダブルにする。
import { describe, expect, it, vi } from 'vitest'
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../tests/_helpers/step.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'

import { capture } from '../../../tests/_helpers/captured-io.js'
import type { CapturedIo } from '../../../tests/_helpers/captured-io.js'
import { setEnvironment } from '../../../tests/_helpers/environment.js'
import { useFakeDelay } from '../../../tests/_helpers/fake-delay.js'
import { timesOf } from '../../../tests/_helpers/fake-github/server.js'
import type { ResponseRule } from '../../../tests/_helpers/fake-github/server.js'
import { createRepositoryReference } from '../../domain/repository-resolver.js'
import { TransportFailure } from '../../infra/github/client.js'
import { RateLimitStop } from '../../infra/github/errors.js'
import type { PullRequestForFinish } from '../../infra/github/pulls.js'
import { graphqlRequests, rejection, remainingRequests, restRequests, startClient, startServer, useFakeGithub } from '../../infra/github/tests/fake-client.js'
import { CommandExit } from '../command-definition.js'
import { createOutput } from '../output.js'
import type { Output } from '../output.js'
import { closeIssuesOfPullRequest, collectClosingIssueNumbers, requireMergedPullRequest } from '../session-finish-remote.js'

testFeature('PA-ACTION-SESSION_FINISH')

// vi.useFakeTimers は HTTP の待ちも進めてしまうので、待機だけを fake-delay のテストダブルに替える
vi.mock('node:timers/promises', async () => await import('../../../tests/_helpers/fake-delay.js'))

useFakeGithub()
useFakeDelay()

const HOST = 'github.com'
const HOME = createRepositoryReference('acme', 'demo')
const BRANCH = 'feat/demo/12'
const LOCATION = { ...HOME, number: 21 }
const BOOM = { status: 500, body: { message: 'Server Error' } }

const graphql = (operation: string, data: unknown, variables?: Readonly<Record<string, unknown>>): ResponseRule => ({ match: { operation, ...variables !== undefined && { variables } }, respond: { status: 200, body: { data } }, times: 1 })
const rest = (method: string, path: string, status: number, body: unknown): ResponseRule => ({ match: { method, path }, respond: { status, body }, times: timesOf({ status }) })

function pullRequest(sample: Partial<PullRequestForFinish> = {}): PullRequestForFinish {
  return { state: 'MERGED', body: '', head_ref: BRANCH, base_ref: 'main', is_draft: false, closing_issues: [], default_branch: 'main', ...sample }
}

function pullRequestData(state = 'MERGED'): unknown {
  return { repository: { pullRequest: { number: 21, state, body: '', headRefName: BRANCH, baseRefName: 'main', isDraft: false, closingIssuesReferences: { nodes: [] }, baseRepository: { defaultBranchRef: { name: 'main' } } } } }
}

function kindRule(number: number, options: Readonly<{ subIssues?: number, issueType?: string, state?: string }> = {}): ResponseRule {
  const issueType = options.issueType === undefined ? null : { name: options.issueType }
  return graphql('GetIssueKind', { repository: { issue: { number, state: options.state ?? 'OPEN', issueType, subIssues: { totalCount: options.subIssues ?? 0 } } } }, { number })
}

const closeRule = (number: number, status = 200, body?: unknown): ResponseRule => rest('PATCH', `/repos/acme/demo/issues/${String(number)}`, status, body ?? { number, state: 'closed' })

interface Closed {
  readonly io: CapturedIo
  readonly failed: readonly number[]
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- client の状態が変わる
async function close(client: Awaited<ReturnType<typeof startClient>>['client'], sample: Partial<PullRequestForFinish> = {}): Promise<Closed> {
  const io = capture()
  const failed = await closeIssuesOfPullRequest(createOutput(false, io), HOST, { client, pr: pullRequest(sample), location: HOME })
  return { io, failed }
}

function captured(): { readonly io: CapturedIo, readonly out: Output } {
  const io = capture()
  return { io, out: createOutput(false, io) }
}

describe('requireMergedPullRequest', () => {
  it('マージ済みの PR を読むと、PR と場所を返す', async () => {
    await explains('マージ済みの PR を読み取る `requireMergedPullRequest` のテストです。マージ済みの PR の場合に、PR の内容とリポジトリの場所を返すことを確認します。')
    await givenStep('マージ済みの PR を返す GitHub のサーバのテストダブルがある', async () => {
      await startServer([remainingRequests(), graphql('GetPullRequestForFinish', pullRequestData())])
    })
    givenStepSync('GitHub のトークンの環境変数がある', () => {
      setEnvironment({ PECOT_GITHUB_COM_TOKEN: 'test_token' })
    })
    const merged = await whenStep('マージ済みの PR を確かめる', async () => await requireMergedPullRequest(captured().out, HOST, LOCATION))
    thenStepSync('PR の内容とリポジトリの場所を返す', () => {
      expect({ pr: merged.pr, location: merged.location }).toEqual({ pr: pullRequest(), location: HOME })
    })
  })

  it.for([
    { name: 'マージされていない', rule: graphql('GetPullRequestForFinish', pullRequestData('OPEN')), expected: /^error: PR #21 is not merged yet \(state: OPEN\); merge it on GitHub first\n$/u, kind: 'pr-state' },
    { name: 'PR が無い', rule: graphql('GetPullRequestForFinish', { repository: { pullRequest: null } }), expected: /^error: PR not found: acme\/demo\/21\n$/u, kind: 'github-not-found' },
    { name: 'PR を読めない', rule: { match: { operation: 'GetPullRequestForFinish' }, respond: BOOM, times: timesOf(BOOM) }, expected: /^error: GraphQL query error: /u, kind: 'github-api' },
  ])('PR が次のとき（$name）、error の行を出して止める', async (row) => {
    await explains(`マージ済みの PR を読み取る \`requireMergedPullRequest\` のテストです。PR が使えない場合（\`${row.name}\`）に、\`error\` の行を出力して止めることを確認します。`)
    await givenStep(`${row.name}場合の応答を返す GitHub のサーバのテストダブルがある`, async () => {
      await startServer([remainingRequests(), row.rule])
    })
    givenStepSync('GitHub のトークンの環境変数がある', () => {
      setEnvironment({ PECOT_GITHUB_COM_TOKEN: 'test_token' })
    })
    const { io, out } = givenStepSync('出力を捕捉している', () => captured())
    const error = await whenStep('マージ済みの PR を確かめる', async () => await rejection(requireMergedPullRequest(out, HOST, LOCATION)))
    thenStepSync(`error の行を出力し、種類 ${row.kind} で終了コード 1 の CommandExit で止める`, () => {
      expect(error).toBeInstanceOf(CommandExit)
      expect(error).toMatchObject({ exitCode: 1, kind: row.kind })
      expect(io.err.join('')).toMatch(row.expected)
    })
  })
})

describe('collectClosingIssueNumbers', () => {
  it.for([
    { name: '既定ブランチ宛て', sample: { base_ref: 'main' }, expected: [10, 12] },
    { name: '既定ブランチでない base', sample: { base_ref: 'develop' }, expected: [10, 11, 12] },
    { name: '既定ブランチが無い', sample: { default_branch: undefined }, expected: [10, 11, 12] },
    { name: 'head の末尾が番号でない', sample: { head_ref: 'feat/demo/x' }, expected: [10] },
  ])('PR が次のとき（$name）、閉じる Issue の番号を集める', async (row) => {
    await explains(`閉じる Issue の番号を集める \`collectClosingIssueNumbers\` のテストです。PR の宛先とブランチ名の場合（\`${row.name}\`）に、閉じる対象の Issue の番号を返すことを確認します。`)
    const sample = givenStepSync(`${row.name}の PR がある`, (): Partial<PullRequestForFinish> => ({ body: 'Closes #11\n', closing_issues: [{ owner: 'acme', repository: 'demo', number: 10 }, { owner: 'acme', repository: 'other', number: 13 }], ...row.sample }))
    const numbers = whenStepSync('閉じる Issue の番号を集める', () => [...collectClosingIssueNumbers(pullRequest(sample), HOME, HOST)].toSorted((a, b) => a - b))
    thenStepSync(`閉じる対象の番号 ${row.expected.join('・')} を返す`, () => {
      expect(numbers).toEqual(row.expected)
    })
  })
})

describe('closeIssuesOfPullRequest', () => {
  it('開いた Issue を閉じ、読み取りに失敗した Issue の番号を返す', async () => {
    await explains('PR の Issue を閉じる `closeIssuesOfPullRequest` のテストです。Epic・閉じた Issue・存在しない Issue・読み取りに失敗する Issue がある場合に、開いた Issue だけを閉じ、読み取りに失敗した番号だけを返すことを確認します。')
    const closing = givenStepSync('PR にリンクされた Issue が 5 件ある', () => [10, 11, 12, 13, 14].map(number => ({ owner: 'acme', repository: 'demo', number })))
    const { client, server } = await givenStep('Epic・閉じた Issue・読み取りのエラー・開いた Issue・存在しない Issue を返す GitHub のサーバのテストダブルがある', async () => await startClient([
      kindRule(10, { issueType: 'Epic' }),
      kindRule(11, { state: 'CLOSED' }),
      { match: { operation: 'GetIssueKind', variables: { number: 12 } }, respond: BOOM, times: timesOf(BOOM) },
      kindRule(13),
      graphql('GetIssueKind', { repository: { issue: null } }, { number: 14 }),
      closeRule(13),
    ]))
    const closed = await whenStep('PR の Issue を閉じる', async () => await close(client, { closing_issues: closing, head_ref: 'feat/demo/13' }))
    thenStepSync('Issue #13 だけを閉じ、読み取りに失敗した #12 を返す', () => {
      expect(restRequests(server).map(request => `${request.method} ${request.path}`)).toEqual(['PATCH /repos/acme/demo/issues/13'])
      expect(closed.failed).toEqual([12])
    })
    thenStepSync('Issue ごとの結果の行を表示する', () => {
      const stderr = closed.io.err.join('')
      expect(stderr).toMatch(/^skipped: closing Issue #10 \(Epic\)\nunchanged: Issue #11 \(already closed\)\nwarning: reading Issue #12 failed: GraphQL query error: /u)
      expect(stderr).toContain('; not closed\nskipped: closing Issue #14 (not found)\ncount: Issues to close: 1\nclosed: Issue #13\n')
    })
  })

  it.for([
    { name: '404', rule: closeRule(12, 404, { message: 'Not Found' }), line: 'warning: closing Issue #12 failed: ', failed: [12] },
    { name: '別の要求が先に閉じたことを示す 422', rule: closeRule(12, 422, { message: 'Validation Failed: closed by another request' }), line: 'unchanged: Issue #12 (already closed)\n', failed: [] },
    { name: '500', rule: closeRule(12, 500, { message: 'Server Error' }), line: 'warning: closing Issue #12 failed: ', failed: [12] },
  ])('Issue を閉じる要求の応答が $name の場合は、結果を表示して残りの Issue を閉じる', async (row) => {
    await explains(`PR の Issue を閉じる \`closeIssuesOfPullRequest\` のテストです。Issue を閉じる要求の応答が ${row.name} の場合も、結果の行を表示し、次の Issue を閉じることを確認します。`)
    const { client, server } = await givenStep(`Issue #12 を閉じる要求に ${row.name} を返す GitHub のサーバのテストダブルがある`, async () => await startClient([kindRule(12), kindRule(13), row.rule, closeRule(13)]))
    const closed = await whenStep('PR の Issue を閉じる', async () => await close(client, { closing_issues: [{ owner: 'acme', repository: 'demo', number: 13 }] }))
    thenStepSync('閉じられなかった Issue の番号を返し、#13 も閉じる', () => {
      expect(closed.failed).toEqual(row.failed)
      expect(closed.io.err.join('')).toContain(row.line)
      expect(restRequests(server).at(-1)?.path).toBe('/repos/acme/demo/issues/13')
    })
  })

  it('GitHub に接続できない場合は、Issue の番号を失敗として返す', async () => {
    await explains('PR の Issue を閉じる `closeIssuesOfPullRequest` のテストです。読み取りと閉じる要求で接続に失敗した場合も、例外を発生させず、2 件の Issue の番号を返すことを確認します。')
    const { client } = await givenStep('2 件の開いた Issue を返す GitHub のサーバのテストダブルがある', async () => await startClient([kindRule(13)]))
    givenStepSync('#12 の読み取りと #13 を閉じる要求で、接続に失敗する', () => {
      vi.spyOn(client, 'getIssueKind').mockRejectedValueOnce(new TransportFailure('connection refused'))
      vi.spyOn(client, 'closeIssue').mockRejectedValueOnce(new TransportFailure('connection refused'))
    })
    const closed = await whenStep('PR の Issue を閉じる', async () => await close(client, { closing_issues: [{ owner: 'acme', repository: 'demo', number: 13 }] }))
    thenStepSync('両方の番号を返し、警告を表示する', () => {
      expect(closed.failed).toEqual([12, 13])
      expect(closed.io.err.join('')).toContain('warning: reading Issue #12 failed: ')
      expect(closed.io.err.join('')).toContain('warning: closing Issue #13 failed: ')
    })
  })

  it.for<{ readonly name: string, readonly method: 'getIssueKind' | 'closeIssue' }>([
    { name: '読み取り', method: 'getIssueKind' },
    { name: '閉じる要求', method: 'closeIssue' },
  ])('$name でレート制限に達すると、残りの Issue の要求を送信せずに終了する', async (row) => {
    await explains(`PR の Issue を閉じる \`closeIssuesOfPullRequest\` のテストです。${row.name}でレート制限に達した場合は、残りの Issue を処理せず、レート制限の例外で終了することを確認します。`)
    const { client, server } = await givenStep('開いた Issue を返す GitHub のサーバのテストダブルがある', async () => await startClient(row.method === 'closeIssue' ? [kindRule(12), kindRule(13)] : []))
    const stop = givenStepSync(`${row.name}でレート制限に達する`, () => {
      const error = new RateLimitStop(0, true)
      vi.spyOn(client, row.method).mockRejectedValueOnce(error)
      return error
    })
    const error = await whenStep('PR の Issue を閉じる', async () => await rejection(close(client, { closing_issues: [{ owner: 'acme', repository: 'demo', number: 13 }] })))
    thenStepSync('レート制限の例外を返し、残りの要求を送信しない', () => {
      expect(error).toBe(stop)
      expect(restRequests(server)).toEqual([])
      expect(graphqlRequests(server)).toHaveLength(row.method === 'closeIssue' ? 2 : 0)
    })
  })
})
