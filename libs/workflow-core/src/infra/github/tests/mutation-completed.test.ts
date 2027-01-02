/**
@module-tag component-integration
*/
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- GitHubClient は内部の状態を持つ */
// 変更の完了の後に一時的なエラーが返ったときの、再送の前の確認のテスト。
import { describe, expect, it, vi } from 'vitest'

import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { useFakeDelay } from '../../../../tests/_helpers/fake-delay.js'
import type { ResponseRule, ResponseSpec } from '../../../../tests/_helpers/fake-github/server.js'
import { givenStep, replayAsync, settledOf, thenStep, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import { JSON_NULL } from '../../../domain/json-null.js'
import type { GitHubClient } from '../index.js'
import type { ProjectViewBody, ProjectViewTarget } from '../projects.js'
import { graphqlData, notCompleted, restResponse, startClient, useFakeGithub } from './fake-client.js'

testFeature('PW-MCP-COMMON')

vi.mock('node:timers/promises', async () => await import('../../../../tests/_helpers/fake-delay.js'))

useFakeGithub()
useFakeDelay()

const REPOSITORY = '/repos/acme/demo'
const ISSUES = `${REPOSITORY}/issues`
const STACKS = `${REPOSITORY}/stacks`
const REF = `${REPOSITORY}/git/refs/heads/feat/12`
const LABEL = `${ISSUES}/7/labels/x`
const TOKEN = '/installation/token'
const SENT_AT = '2026-12-31T01:00:00Z'
const DATE = new Date(SENT_AT).toUTCString()
const VIEW_TARGET: ProjectViewTarget = { owner: 'acme', number: 3, ownerKind: 'Organization', userId: undefined, url: 'https://github.com/orgs/acme/projects/3', views: [], fieldDatabaseIds: new Map<string, number>() }
const VIEW: ProjectViewBody = { name: '進行', layout: 'board', vertical_group_by: [1], group_by: [1] }
const STACK = { number: 4, pull_requests: [{ number: 11 }, { number: 12 }] }

const BAD_GATEWAY: ResponseSpec = { status: 502, body: { message: 'Bad Gateway' } }

// 変更は完了したが、応答は 502 になる
function completed(method: string, path: string): ResponseRule {
  return restResponse(method, path, BAD_GATEWAY, 1)
}

function completedGraphql(operation: string): ResponseRule {
  return { match: { operation }, respond: BAD_GATEWAY, times: 1 }
}

function viewTarget(...names: readonly string[]): ResponseRule {
  const nodes = names.map((name, index) => ({ number: index + 1, name }))
  return graphqlData('GetProjectViewTarget', { repositoryOwner: { __typename: 'Organization', projectV2: { url: VIEW_TARGET.url, views: { nodes }, fields: { nodes: [] } } } })
}

interface Mutation {
  readonly name: string
  readonly rules: readonly ResponseRule[]
  readonly send: (client: GitHubClient) => Promise<unknown>
  readonly expected: unknown
}

async function found<Result>(result: Result): Promise<Result> {
  await Promise.resolve()
  return result
}

const COMPLETED: readonly Mutation[] = [
  {
    name: 'スタックの作成',
    rules: [completed('POST', STACKS), restResponse('GET', STACKS, { status: 200, body: [STACK] })],
    send: async client => await client.createStack('acme', 'demo', [11, 12]),
    expected: { number: 4, pullRequests: [11, 12] },
  },
  {
    name: 'スタックへの追加',
    rules: [completed('POST', `${STACKS}/4/add`), restResponse('GET', STACKS, { status: 200, body: [STACK] })],
    send: async client => await client.addToStack('acme', 'demo', 4, [12]),
    expected: { number: 4, pullRequests: [11, 12] },
  },
  {
    name: 'ボードの欄の作成',
    rules: [completedGraphql('CreateProjectField')],
    send: async client => await client.createProjectField('PVT_1', '優先度', [], async () => await found({ id: 'F_1', name: '優先度' })),
    expected: { id: 'F_1', name: '優先度' },
  },
  {
    name: 'ボードの欄の名前の変更',
    rules: [completedGraphql('RenameProjectField')],
    send: async client => await client.renameProjectField('F_1', '優先度', async () => await found({ id: 'F_1', name: '優先度' })),
    expected: { id: 'F_1', name: '優先度' },
  },
  {
    name: 'ボードの欄の削除',
    rules: [completedGraphql('DeleteProjectField')],
    send: async client => await client.deleteProjectField('F_1', async () => await found({ id: 'F_1', name: '優先度' })),
    expected: { id: 'F_1', name: '優先度' },
  },
  {
    name: 'ボードのビューの作成',
    rules: [completed('POST', '/orgs/acme/projectsV2/3/views'), viewTarget('全体', '進行')],
    send: async client => await client.createProjectView(VIEW_TARGET, VIEW),
    expected: { number: 2, name: '進行' },
  },
  {
    name: 'ボードのカードの削除',
    rules: [completedGraphql('DeleteProjectItem'), { match: { operation: 'DeleteProjectItem' }, respond: { status: 200, body: { data: JSON_NULL, errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a node' }] } }, times: 1 }],
    send: async client => await client.deleteProjectItem('PVT_1', 'PVTI_1'),
    expected: 'PVTI_1',
  },
  {
    name: 'Issue につないだブランチの作成',
    rules: [completedGraphql('CreateLinkedBranch')],
    send: async client => await client.createLinkedBranch('I_1', 'abc', 'feat/12', async () => await found('feat/12')),
    expected: 'feat/12',
  },
  {
    name: 'ブランチの削除',
    rules: [completed('DELETE', REF), restResponse('GET', `${REPOSITORY}/git/ref/heads/feat/12`, { status: 404, body: { message: 'Not Found' } })],
    send: async (client) => {
      await client.deleteBranch('acme', 'demo', 'feat/12')
    },
    expected: undefined,
  },
  {
    name: 'Issue の作成',
    rules: [completed('POST', ISSUES), restResponse('GET', ISSUES, { status: 200, body: [{ number: 9, title: 'Tracker', created_at: '2999-01-01T00:00:00Z', labels: [{ name: 'tracker' }] }] })],
    send: async client => await client.createIssue('acme', 'demo', 'Tracker', 'body', ['tracker']),
    expected: { number: 9, title: 'Tracker', created_at: '2999-01-01T00:00:00Z', labels: [{ name: 'tracker' }] },
  },
  {
    name: 'コメントの投稿',
    rules: [completed('POST', `${ISSUES}/7/comments`)],
    send: async client => await client.addIssueComment('acme', 'demo', 7, 'body', async () => await found({ id: 5 })),
    expected: { id: 5 },
  },
  {
    name: 'ラベルの削除',
    rules: [completed('DELETE', LABEL), restResponse('DELETE', LABEL, { status: 404, body: { message: 'Label does not exist' } })],
    send: async client => await client.removeIssueLabel('acme', 'demo', 7, 'x'),
    expected: 'removed',
  },
  {
    name: 'App のトークンの失効',
    rules: [completed('DELETE', TOKEN), restResponse('DELETE', TOKEN, { status: 401, body: { message: 'Bad credentials' } })],
    send: async (client) => {
      await client.revokeInstallationToken()
    },
    expected: undefined,
  },
]

describe('変更の完了の後の一時的なエラー', () => {
  it.for(COMPLETED)('$name が完了した後に 502 が返ると、変更を重複させずに、完了した結果を返す', async ({ name, rules, send, expected }) => {
    await explains(`クライアントのテストです。${name}が完了した後に 502 が返る場合に、変更の完了を検出し、2 つ目の変更を作成せずに、完了した結果を返すことを確認します。`)
    const { client } = await givenStep(`${name}を完了した後に、502 を返すサーバがある`, async () => await startClient(rules))
    const result = await whenStep(`${name}を実行する`, async () => await send(client))
    thenStepSync('完了した変更の結果を返す', () => {
      expect(result).toEqual(expected)
    })
  })

  it.for<Omit<Mutation, 'expected'>>([
    {
      name: 'スタックの作成',
      rules: [completed('POST', STACKS), restResponse('GET', STACKS, { status: 200, body: [{ number: 4, pull_requests: [{ number: 12 }] }] }), restResponse('POST', STACKS, { status: 201, body: STACK })],
      send: async client => await client.createStack('acme', 'demo', [11, 12]),
    },
    {
      name: 'ビューの作成',
      rules: [completed('POST', '/orgs/acme/projectsV2/3/views'), viewTarget('全体'), restResponse('POST', '/orgs/acme/projectsV2/3/views', { status: 201, body: { number: 2 } })],
      send: async client => await client.createProjectView(VIEW_TARGET, VIEW),
    },
    {
      name: 'ブランチの削除',
      rules: [completed('DELETE', REF), restResponse('GET', `${REPOSITORY}/git/ref/heads/feat/12`, { status: 200, body: { object: { sha: 'abc' } } }), restResponse('DELETE', REF, { status: 204, text: '' })],
      send: async (client) => {
        await client.deleteBranch('acme', 'demo', 'feat/12')
      },
    },
    {
      name: 'コメントの投稿',
      rules: [completed('POST', `${ISSUES}/7/comments`), restResponse('POST', `${ISSUES}/7/comments`, { status: 201, body: { id: 5 } })],
      send: async client => await client.addIssueComment('acme', 'demo', 7, 'body', notCompleted),
    },
  ])('$name が完了していないと、変更の要求を再送する', async ({ name, rules, send }) => {
    await explains(`クライアントのテストです。${name}に 502 が返り、変更が完了していない場合に、変更の要求を 1 回再送することを確認します。`)
    const { client, server } = await givenStep(`${name}をせずに、1 回だけ 502 を返すサーバがある`, async () => await startClient(rules))
    await whenStep(`${name}を実行する`, async () => await send(client))
    thenStepSync('変更の要求を 2 回送信する', () => {
      const mutations = server.requests().filter(request => request.type === 'rest' && request.method !== 'GET')
      expect(mutations).toHaveLength(2)
    })
  })

  it.for([
    { name: '最初の要求より前に作成された', issue: { title: 'Tracker', created_at: '2026-12-31T00:59:59Z', labels: [{ name: 'tracker' }] } },
    { name: '題が異なる', issue: { title: 'Other', created_at: SENT_AT, labels: [{ name: 'tracker' }] } },
    { name: 'ラベルの無い', issue: { title: 'Tracker', created_at: SENT_AT, labels: [] } },
  ])('$name Issue だけがあると、Issue の作成の要求を再送する', async ({ name, issue }) => {
    await explains(`\`createIssue\` のテストです。作成の要求に 502 が返り、${name} Issue だけがある場合に、作成が完了していないと判定し、要求を再送することを確認します。時刻は、GitHub の応答の \`Date\` と比べます。`)
    const { client } = await givenStep(`${name} Issue だけがあり、Issue の作成に 1 回だけ 502 を返すサーバがある`, async () => await startClient([
      restResponse('GET', '/user', { status: 200, body: {}, headers: { date: DATE } }),
      completed('POST', ISSUES),
      restResponse('GET', ISSUES, { status: 200, body: [issue] }),
      restResponse('POST', ISSUES, { status: 201, body: { number: 10 } }),
    ]))
    const result = await whenStep('GitHub の時刻を受信した後に、Issue を作成する', async () => {
      await client.restJson('GET', '/user')
      return await client.createIssue('acme', 'demo', 'Tracker', 'body', ['tracker'])
    })
    thenStepSync('再送した要求で作成された Issue を返す', () => {
      expect(result).toEqual({ number: 10 })
    })
  })

  it('変更の完了の確認がレート制限で失敗すると、再送せずに RateLimitStop を発生させる', async () => {
    await explains('クライアントのテストです。変更の要求に 502 が返り、完了の確認の要求にレート制限のエラーが返る場合に、変更の要求を再送せずに停止することを確認します。')
    const { client } = await givenStep('スタックの作成に 502、スタックの取得にレート制限のエラーを返すサーバがある', async () => await startClient([
      completed('POST', STACKS),
      restResponse('GET', STACKS, { status: 403, body: { message: 'API rate limit exceeded' } }),
    ]))
    const outcome = await whenStep('スタックを作成する', async () => await settledOf(async () => await client.createStack('acme', 'demo', [11, 12])))
    await thenStep('RateLimitStop を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject({ name: 'RateLimitStop' })
    })
  })
})
