/* eslint-disable unicorn/no-null -- サーバのテストダブルの応答に JSON の null を使う */
// github-ops のすべての operation が、レート制限のエラーの後に要求を送信しないことを確かめる。
import { generateKeyPairSync } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { useFakeDelay } from '../../../../../libs/workflow-core/tests/_helpers/fake-delay.js'
import { installFakeResponses } from '../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import type { ResponseRule, ResponseSpec } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { makeTemporaryDirectory } from '../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { OPERATIONS } from '../../../src/commands/github-ops.js'
import { explains } from '../../_helpers/explains.js'
import { callOperation, startOperation } from '../../_helpers/github-ops-case.js'
import type { OpsSetup } from '../../_helpers/github-ops-case.js'
import { graphqlRule, requestLabels, restRule } from '../../_helpers/github-rules.js'
import { blob, commitAt, deleted, file, OPS_REPO, opsBranches, treeOf } from '../../_helpers/ops-branch-rules.js'
import { runLimitedAtEach } from '../../_helpers/rate-limit-case.js'
import { givenStep, givenStepSync, thenStep, whenStep } from '../../_helpers/step.js'

// 変更の要求の間隔の待機を、待たずに終える
vi.mock('node:timers/promises', async () => await import('../../../../../libs/workflow-core/tests/_helpers/fake-delay.js'))

useIsolatedEnvironment()
useFakeDelay()

const HEAD = 'c'.repeat(40)
const OLD = 'd'.repeat(40)
const ATTACH = 'pecot-attach/k3v9q2xa'
const RENDER = 'pecot-render/k3v9q2xa'
const OLD_BRANCH = 'pecot-attach/old00001'
const BOARD_URL = 'https://github.com/orgs/acme/projects/3'
const FIELD = { id: 'F_size', name: 'size', options: [{ id: 'o1', name: 'S' }] }

function boardRead(fields: readonly unknown[]): readonly ResponseRule[] {
  return [
    graphqlRule('GetProjectFieldsUser', { user: null }),
    graphqlRule('GetProjectFieldsOrg', { organization: { projectV2: { id: 'PVT_3', title: 'board', url: BOARD_URL, views: { nodes: [] }, fields: { nodes: fields } } } }),
  ]
}

function settingNames(): readonly ResponseRule[] {
  return [
    restRule('GET', OPS_REPO, 200, { default_branch: 'main', owner: { type: 'User' } }),
    restRule('GET', `${OPS_REPO}/actions/secrets`, 200, { total_count: 0, secrets: [] }),
    restRule('GET', `${OPS_REPO}/actions/variables`, 200, { total_count: 0, variables: [] }),
  ]
}

interface OperationCase {
  readonly name: string
  readonly operation: keyof typeof OPERATIONS
  readonly parameters: unknown
  readonly rules: () => readonly ResponseRule[]
  readonly setup?: () => OpsSetup
}

function appSetup(): OpsSetup {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs1', format: 'pem' } })
  return { inputs: { 'token': '', 'client-id': 'Iv23li0000000000', 'private-key': privateKey } }
}

function attachSetup(): OpsSetup {
  const bin = makeTemporaryDirectory('pecot-rate-limit-gh-')
  installFakeResponses(bin, 'gh', [
    { pattern: '"api rate_limit"', body: `echo '{"resources":{}}'` },
    { pattern: '"pr view "*', body: 'echo "![shot](./shot.png)"' },
    { pattern: '"pr edit "*', body: ':' },
  ])
  return { environment: { RUNNER_TEMP: makeTemporaryDirectory('pecot-runner-temp-') }, inputs: { 'attach-token': 'github_pat_attach' }, path: bin }
}

// レート制限の残りの取得に、接続の切断か、JSON でない応答を返す
const UNREADABLE: readonly { readonly name: string, readonly respond: ResponseSpec }[] = [
  { name: '接続が切れて', respond: { status: 200, disconnect: true } },
  { name: 'JSON でない応答が返って', respond: { status: 200, text: '<html></html>' } },
]

const CASES: readonly OperationCase[] = [
  {
    name: 'link-branch',
    operation: 'link-branch',
    parameters: { issue: 12, branch: 'feat/x/12' },
    rules: () => [
      restRule('GET', OPS_REPO, 200, { default_branch: 'main' }),
      restRule('GET', `${OPS_REPO}/git/ref/heads/main`, 200, { object: { sha: HEAD } }),
      graphqlRule('GetIssueLinkedBranches', { repository: { issue: { id: 'I_12', linkedBranches: { nodes: [] } } } }),
      graphqlRule('CreateLinkedBranch', { createLinkedBranch: { linkedBranch: { ref: { name: 'feat/x/12', prefix: 'refs/heads/' } } } }),
    ],
  },
  {
    name: 'stack-register',
    operation: 'stack-register',
    parameters: { pr: 21, parent_pr: 20 },
    rules: () => [
      { ...restRule('GET', `${OPS_REPO}/stacks`, 200, []), times: 2 },
      restRule('POST', `${OPS_REPO}/stacks`, 201, { number: 5, pull_requests: [{ number: 20 }, { number: 21 }] }),
    ],
  },
  {
    name: 'project-fields',
    operation: 'project-fields',
    parameters: { project: 3, changes: [{ action: 'create', name: 'size', options: [{ name: 'S' }] }] },
    rules: () => [...boardRead([]), graphqlRule('CreateProjectField', { createProjectV2Field: { projectV2Field: FIELD } }), ...boardRead([FIELD])],
  },
  {
    name: 'project-view',
    operation: 'project-view',
    parameters: { project: 3, name: 'Lanes', column: 'Status', row: 'size' },
    rules: () => [
      graphqlRule('GetProjectViewTarget', { repositoryOwner: { __typename: 'Organization', projectV2: { url: BOARD_URL, views: { nodes: [] }, fields: { nodes: [{ databaseId: 456, name: 'Status' }, { databaseId: 789, name: 'size' }] } } } }),
      restRule('POST', '/orgs/acme/projectsV2/3/views', 201, { number: 4, html_url: `${BOARD_URL}/views/4` }),
    ],
  },
  {
    name: 'project-link',
    operation: 'project-link',
    parameters: { project: 3 },
    rules: () => [
      graphqlRule('GetProjectIdUser', { user: null }),
      graphqlRule('GetProjectIdOrg', { organization: { projectV2: { id: 'PVT_3' } } }),
      graphqlRule('GetRepositoryId', { repository: { id: 'R_1' } }),
      graphqlRule('LinkProjectRepository', { linkProjectV2ToRepository: { repository: { id: 'R_1', nameWithOwner: 'acme/demo' } } }),
    ],
  },
  { name: 'repo-settings', operation: 'repo-settings', parameters: {}, rules: () => [restRule('GET', OPS_REPO, 200, { default_branch: 'main', delete_branch_on_merge: true })] },
  { name: 'トークンを使用する workflow-doctor', operation: 'workflow-doctor', parameters: {}, rules: settingNames },
  {
    name: 'GitHub App の鍵を使用する workflow-doctor',
    operation: 'workflow-doctor',
    parameters: {},
    rules: () => [
      restRule('GET', `${OPS_REPO}/installation`, 200, { id: 7, permissions: { secrets: 'read' } }),
      restRule('POST', '/app/installations/7/access_tokens', 201, { token: 'ghs_issuedInstallationToken' }),
      ...settingNames(),
      restRule('DELETE', '/installation/token', 204),
    ],
    setup: appSetup,
  },
  {
    name: 'pr-attach',
    operation: 'pr-attach',
    parameters: { pr: 21, branch: ATTACH },
    rules: () => [
      ...opsBranches([[OLD_BRANCH, OLD], [ATTACH, HEAD]], []),
      commitAt(OLD, 25),
      deleted(OLD_BRANCH),
      treeOf(HEAD, [file('shot.png', 'b1')]),
      blob('b1', 'PNG'),
      deleted(ATTACH),
    ],
    setup: attachSetup,
  },
  {
    name: 'markdown-render',
    operation: 'markdown-render',
    parameters: { branch: RENDER },
    rules: () => [
      ...opsBranches([], [[RENDER, HEAD]]),
      treeOf(HEAD, [file('notes.md', 'b1')]),
      blob('b1', '# 見出し\n'),
      { match: { method: 'POST', path: '/markdown' }, respond: { status: 200, text: '<h1>見出し</h1>\n' }, times: 1 },
      commitAt(HEAD, 0),
      restRule('POST', `${OPS_REPO}/git/trees`, 201, { sha: 'f'.repeat(40), tree: [] }),
      restRule('POST', `${OPS_REPO}/git/commits`, 201, { sha: 'e'.repeat(40) }),
      restRule('PATCH', `${OPS_REPO}/git/refs/heads/${RENDER}`, 200, { object: { sha: 'e'.repeat(40) } }),
    ],
  },
]

describe('github ops', () => {
  it('レート制限のテストの一覧に、すべての operation がある', async () => {
    await explains('レート制限のテストの対象のテストです。operation を追加したときに、レート制限のテストの一覧への追加が漏れないことを確認します。')
    const names = givenStepSync('github-ops の operation の名前を集める', () => Object.keys(OPERATIONS).toSorted((first, second) => first.localeCompare(second)))
    const tested = await whenStep('テストの一覧の operation の名前を集める', () => [...new Set<string>(CASES.map(each => each.operation))].toSorted((first, second) => first.localeCompare(second)))
    await thenStep('2 つの名前の一覧が同じになる', () => {
      expect(tested).toEqual(names)
    })
  })

  it.for(CASES)('$name のどの要求にレート制限のエラーが返っても、次の要求を送信せずに失敗する', async ({ operation, parameters, rules, setup = () => ({}) }) => {
    await explains('`github-ops` のレート制限のテストです。正常な実行が送信する要求の 1 件ずつにレート制限のエラーを返し、どの場合も、後の要求を送信せずに終了コード 1 と再実行の案内を返すことを確認します。')
    const prepared = givenStepSync('operation の入力と、gh のテストダブルを作成する', () => setup())
    const runs = await whenStep('エラーを返す要求を 1 件ずつ変えて、operation を呼び出す', async () => await runLimitedAtEach(rules, async (each) => {
      const github = await startOperation(each, prepared)
      return await callOperation(operation, parameters, github, prepared)
    }))
    await thenStep('どの実行も、エラーの後に要求を送信せず、終了コード 1 と再実行の案内を返す', () => {
      expect(runs.filter(run => run.later.length > 0 || run.code !== 1 || !run.stderr.includes('error: GitHub API rate limit reached'))).toEqual([])
      expect(runs.length).toBeGreaterThanOrEqual(rules().length)
    })
  })

  it.for(UNREADABLE)('$name、レート制限の残りを読めないとき、workflow-doctor は、結果を返してトークンを失効させる', async ({ respond }) => {
    await explains('`workflow-doctor` の、レート制限の残りの確認の失敗のテストです。発行したトークンで残りを読めない場合に、名前の一覧とインストールの権限を返し、トークンを失効させることを確認します。')
    const prepared = givenStepSync('空の token と App の鍵がある', () => appSetup())
    const github = await givenStep('残りの取得だけに失敗する GitHub のテストダブルを起動する', async () => await startOperation([
      { match: { method: 'GET', path: '/rate_limit' }, respond, times: 1 },
      restRule('GET', `${OPS_REPO}/installation`, 200, { id: 7, permissions: { secrets: 'read' } }),
      restRule('POST', '/app/installations/7/access_tokens', 201, { token: 'ghs_issuedInstallationToken' }),
      ...settingNames(),
      restRule('DELETE', '/installation/token', 204),
    ], prepared))
    const result = await whenStep('workflow-doctor を呼び出す', async () => await callOperation('workflow-doctor', {}, github, prepared))
    await thenStep('終了コード 0 で、名前の一覧と権限を返し、最後にトークンを失効させる', () => {
      expect(result.code).toBe(0)
      expect(result.result).toMatchObject({ secrets: { complete: true }, variables: { complete: true }, installation: { permissions: { secrets: 'read' } } })
      expect(requestLabels(github.requests()).at(-1)).toBe('DELETE /installation/token')
    })
  })

  it('接続が切れてレート制限の残りを読めないとき、token を渡した workflow-doctor は、名前の一覧を返す', async () => {
    await explains('`workflow-doctor` の、レート制限の残りの確認の失敗のテストです。`token` の入力で残りを読めない場合に、処理を続けて名前の一覧を返すことを確認します。')
    const github = await givenStep('残りの取得だけに失敗する GitHub のテストダブルを起動する', async () => await startOperation([
      { match: { method: 'GET', path: '/rate_limit' }, respond: { status: 200, disconnect: true }, times: 1 },
      ...settingNames(),
    ]))
    const result = await whenStep('workflow-doctor を呼び出す', async () => await callOperation('workflow-doctor', {}, github))
    await thenStep('終了コード 0 で、名前の一覧を返す', () => {
      expect(result.code).toBe(0)
      expect(result.result).toMatchObject({ secrets: { complete: true }, variables: { complete: true } })
    })
  })
})
