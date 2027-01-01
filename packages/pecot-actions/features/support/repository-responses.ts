/* eslint-disable unicorn/no-null -- サーバのテストダブルの応答に JSON の null を使う */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- エラーの応答は、応答した時刻を書き換える */
// シナリオのリポ（acme/demo）とボードの状態を、GitHub サーバのテストダブルの応答にする。
import { compareCodePoints } from '@pecot/workflow-core/domain/code-points.js'
import type { ResponseRule } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { prerequisitesRule } from '../../../../libs/workflow-core/tests/_helpers/prerequisites.js'
import type { IssueSpec } from '../../../../libs/workflow-core/tests/_helpers/prerequisites.js'
import { graphqlRule, restRule } from '../../tests/_helpers/github-rules.js'
import { blob, commitAt, deleted, file, OPS_REPO, opsBranches, treeOf } from '../../tests/_helpers/ops-branch-rules.js'
import { respondWithError } from './github-errors.js'
import type { ErrorReply } from './github-errors.js'

export const REPOSITORY = 'acme/demo'
export const ISSUE = 12
export const WAITING_ISSUE = 13
export const PULL_REQUEST = 21
export const OTHER_PULL_REQUEST = 22
export const PARENT_PULL_REQUEST = 20
export const WAITING_ITEM = 'PVTI_13'
export const READY_OPTION = 'o3'
export const NEEDS_ATTENTION_OPTION = 'st4'
export const TASK_BRANCH = 'feature/12'
export const ATTACH_BRANCH = 'pecot-attach/k3v9q2xa'
export const RENDER_BRANCH = 'pecot-render/k3v9q2xa'
export const MARKDOWN = '# 見出し\n'
export const HTML = '<h1>見出し</h1>\n'
export const HEAD_SHA = 'c'.repeat(40)
export const RENDERED_SHA = 'e'.repeat(40)
const INSTALLATION = 1
export const TOKEN_ISSUE_PATH = `/app/installations/${String(INSTALLATION)}/access_tokens`
export const TOKEN_REVOKE_PATH = '/installation/token'
export const REPOSITORY_SETTINGS = { default_branch: 'main', delete_branch_on_merge: true, owner: { type: 'Organization' } }

export const FIELDS = {
  workflow: { id: 'PVTSSF_workflow', options: { backlog: 'o1', blocked: 'ob', pending: 'o2', ready: READY_OPTION, active: 'o4', in_review: 'o5', archived: 'o6' } },
  status: { id: 'PVTSSF_status', options: { todo: 'st1', in_progress: 'st2', done: 'st3', needs_attention: NEEDS_ATTENTION_OPTION } },
}

/**
checkout のテストダブルが作業ディレクトリに書く、host の GitHub にあるボードの設定のファイル
*/
export function projectConfig(host: string): { readonly path: string, readonly content: string } {
  const project = { number: 1, id: 'PVT_1', board_url: `https://${host}/orgs/acme/projects/1`, fields: FIELDS }
  return {
    path: `.pecot/config/projects/${host}_acme_board_acme.json`,
    content: `${JSON.stringify({ host, owner: 'acme', project, repositories: [{ owner: 'acme', name: 'demo', develop_branch: 'main' }] }, undefined, 2)}\n`,
  }
}

const MERGED_BY_PULL_REQUEST: IssueSpec = { number: ISSUE, state: 'CLOSED', branch: TASK_BRANCH, pullRequests: [{ number: PULL_REQUEST, head: TASK_BRANCH, state: 'MERGED' }] }
const CLOSED_WITHOUT_PULL_REQUEST: IssueSpec = { number: ISSUE, state: 'CLOSED' }

function rateLimit(): ResponseRule {
  return restRule('GET', '/rate_limit', 200, { resources: { graphql: { limit: 5000, used: 100, remaining: 4900, reset: 1_800_000_000 } } })
}

function boardItem(id: string, number: number, column: string, state: string): unknown {
  return {
    id,
    updatedAt: '2026-01-02T03:04:05Z',
    fieldValues: { nodes: [{ field: { id: FIELDS.workflow.id, name: 'pecot-status' }, name: column }] },
    content: { id: `I_${String(number)}`, number, title: `課題${String(number)}`, state, url: `https://github.com/${REPOSITORY}/issues/${String(number)}`, labels: { nodes: [] }, repository: { owner: { login: 'acme' }, name: 'demo' } },
  }
}

function boardRead(items: readonly unknown[]): ResponseRule {
  return graphqlRule('ListProjectItems', { node: { items: { nodes: items, pageInfo: { hasNextPage: false, endCursor: null } } } })
}

function fieldWrite(optionId: string): ResponseRule {
  return graphqlRule('UpdateProjectItemField', { updateProjectV2ItemFieldValue: { projectV2Item: { id: WAITING_ITEM } } }, { itemId: WAITING_ITEM, optionId })
}

/**
Issue の無いボードを読む、board-sync の action への応答
*/
export function emptyBoard(): readonly ResponseRule[] {
  return [rateLimit(), boardRead([]), rateLimit()]
}

/**
閉じた Issue と、それを待つ Blocked の Issue があるボードへの、board-sync の action への応答
*/
export function boardWithWaitingIssue(closedBy: 'pull-request' | 'hand'): readonly ResponseRule[] {
  const isMerged = closedBy === 'pull-request'
  return [
    rateLimit(),
    boardRead([boardItem('PVTI_12', ISSUE, 'Archived', 'CLOSED'), boardItem(WAITING_ITEM, WAITING_ISSUE, 'Blocked', 'OPEN')]),
    prerequisitesRule({ number: WAITING_ISSUE, blockedBy: [isMerged ? MERGED_BY_PULL_REQUEST : CLOSED_WITHOUT_PULL_REQUEST] }),
    fieldWrite(isMerged ? READY_OPTION : NEEDS_ATTENTION_OPTION),
    rateLimit(),
  ]
}

/**
マージされた PR を読む、session-finish の action への応答
*/
export function mergedPullRequestRead(pull: Readonly<{ number: number, body: string, head: string, base: string }>): ResponseRule {
  return graphqlRule('GetPullRequestForFinish', { repository: { pullRequest: {
    number: pull.number,
    state: 'MERGED',
    body: pull.body,
    headRefName: pull.head,
    baseRefName: pull.base,
    isDraft: false,
    closingIssuesReferences: { nodes: [] },
    baseRepository: { defaultBranchRef: { name: 'main' } },
  } } }, { number: pull.number })
}

function issuePath(number: number): string {
  return `${OPS_REPO}/issues/${String(number)}`
}

/**
開いている Issue を読む、session-finish の action への応答
*/
export function openIssueRead(number: number): ResponseRule {
  return graphqlRule('GetIssueKind', { repository: { issue: { number, state: 'OPEN', issueType: { name: 'Task' }, subIssues: { totalCount: 0 } } } }, { number })
}

/**
Issue を閉じる要求へのエラーの応答
*/
export function rejectedClose(number: number, reply: ErrorReply): ResponseRule {
  return { match: { method: 'PATCH', path: issuePath(number) }, respond: respondWithError(reply), times: 1 }
}

/**
開いている Issue を閉じ、その Issue を待つ Issue の一覧を読む、session-finish の action への応答
*/
export function openIssueToClose(number: number, waiting: readonly number[]): readonly ResponseRule[] {
  const nodes = waiting.map(other => ({ id: `I_${String(other)}`, number: other, state: 'OPEN', repository: { owner: { login: 'acme' }, name: 'demo' } }))
  return [
    openIssueRead(number),
    restRule('PATCH', issuePath(number), 200, { number, state: 'closed' }),
    graphqlRule('GetIssueBlockingReferences', { repository: { issue: { blocking: { totalCount: nodes.length, nodes } } } }, { number }),
  ]
}

/**
本文に Issue を閉じるキーワードの無い PR がマージされたときの、session-finish の action への応答
*/
export function mergedPullRequest(): readonly ResponseRule[] {
  return [
    mergedPullRequestRead({ number: PULL_REQUEST, body: '変更の説明です。\n', head: TASK_BRANCH, base: 'main' }),
    ...openIssueToClose(ISSUE, [WAITING_ISSUE]),
    // 組織のボードは GITHUB_TOKEN で読めない
    { match: { operation: 'GetIssueBoardItem' }, respond: { status: 200, body: { errors: [{ type: 'FORBIDDEN', message: 'Resource not accessible by integration' }] } }, times: 1 },
  ]
}

export function issueWithoutBranch(): readonly ResponseRule[] {
  return [
    repositorySettings(),
    restRule('GET', `${OPS_REPO}/git/ref/heads/main`, 200, { object: { sha: HEAD_SHA } }),
    graphqlRule('GetIssueLinkedBranches', { repository: { issue: { id: 'I_12', linkedBranches: { nodes: [] } } } }, { number: ISSUE }),
    graphqlRule('CreateLinkedBranch', { createLinkedBranch: { linkedBranch: { ref: { name: TASK_BRANCH, prefix: 'refs/heads/' } } } }),
  ]
}

/**
names の Markdown のファイルを含む一時ブランチへの、markdown-render の応答。ファイルの内容はどれも MARKDOWN にする
*/
export function markdownBranch(names: readonly string[] = ['notes.md']): readonly ResponseRule[] {
  const files = names.map((name, index) => file(name, `b${String(index + 1)}`))
  return [
    ...opsBranches([], [[RENDER_BRANCH, HEAD_SHA]]),
    treeOf(HEAD_SHA, files),
    ...files.map((_file, index) => blob(`b${String(index + 1)}`, MARKDOWN)),
    { match: { method: 'POST', path: '/markdown', body: { text: MARKDOWN } }, respond: { status: 200, text: HTML, headers: { 'Content-Type': 'text/html;charset=utf-8' } }, times: names.length },
    commitAt(HEAD_SHA, 0),
    restRule('POST', `${OPS_REPO}/git/trees`, 201, { sha: 'f'.repeat(40), tree: [] }),
    restRule('POST', `${OPS_REPO}/git/commits`, 201, { sha: RENDERED_SHA }),
    restRule('PATCH', `${OPS_REPO}/git/refs/heads/${RENDER_BRANCH}`, 200, { ref: `refs/heads/${RENDER_BRANCH}`, object: { sha: RENDERED_SHA } }),
  ]
}

export function pullRequestsWithoutStack(): readonly ResponseRule[] {
  const pulls = [PARENT_PULL_REQUEST, PULL_REQUEST]
  const stacks = `${OPS_REPO}/stacks`
  return [
    ...pulls.map((pull): ResponseRule => ({ match: { method: 'GET', path: stacks, query: { pull_request: String(pull) } }, respond: { status: 200, body: [] }, times: 1 })),
    restRule('POST', stacks, 201, { number: 5, pull_requests: pulls.map(number => ({ number })) }),
  ]
}

/**
単一選択の欄を names の順に 1 つずつ作成するときの、組織のボードへの応答。欄は、作成の前と後に読まれる
*/
export function boardForNewFields(names: readonly string[], options: readonly string[]): readonly ResponseRule[] {
  const fields = names.map((name, position) => ({ id: `F_new${String(position)}`, name, options: options.map((option, index) => ({ id: `n${String(position)}${String(index)}`, name: option })) }))
  const title = { id: 'F_title', name: 'Title' }
  const read = (existing: readonly unknown[]): ResponseRule[] => [
    graphqlRule('GetProjectFieldsUser', { user: null }),
    graphqlRule('GetProjectFieldsOrg', { organization: { projectV2: { id: 'PVT_3', title: 'board', url: 'https://github.com/orgs/acme/projects/3', views: { nodes: [] }, fields: { nodes: existing } } } }),
  ]
  return [
    ...read([title]),
    ...fields.flatMap((field, index) => [graphqlRule('CreateProjectField', { createProjectV2Field: { projectV2Field: field } }, { name: field.name }), ...read([title, ...fields.slice(0, index + 1)])]),
  ]
}

/**
names の画像を含む一時ブランチへの、pr-attach の応答。画像は、git の tree と同じ名前の順に並べる
*/
export function imageBranch(names: readonly string[] = ['shot.png']): readonly ResponseRule[] {
  const files = names.toSorted(compareCodePoints).map((name, index) => file(name, `b${String(index + 1)}`))
  return [...opsBranches([[ATTACH_BRANCH, HEAD_SHA]], []), treeOf(HEAD_SHA, files), ...files.map((_file, index) => blob(`b${String(index + 1)}`, 'PNG')), deleted(ATTACH_BRANCH)]
}

/**
一時ブランチが無いリポへの、pr-attach の応答
*/
export function withoutImageBranch(): readonly ResponseRule[] {
  return [...opsBranches([], []), restRule('DELETE', `${OPS_REPO}/git/refs/heads/${ATTACH_BRANCH}`, 422, { message: 'Reference does not exist' })]
}

/**
実行を開始した人の、リポへの権限を読む要求への応答
*/
export function maintainerPermission(): ResponseRule {
  return restRule('GET', `${OPS_REPO}/collaborators/maintainer/permission`, 200, { permission: 'write' })
}

/**
レビューの停止を知らせるコメントの無い、開いている PR への、review-finish の action への応答
*/
export function pullRequestWithoutStoppedComment(): readonly ResponseRule[] {
  const comments = `${OPS_REPO}/issues/${String(PULL_REQUEST)}/comments`
  return [
    restRule('GET', `${OPS_REPO}/pulls/${String(PULL_REQUEST)}`, 200, { number: PULL_REQUEST, state: 'open' }),
    maintainerPermission(),
    restRule('GET', comments, 200, []),
    restRule('POST', comments, 201, { id: 701 }),
  ]
}

/**
導入の設定の診断で読む、リポの持ち主・App のインストール・secret と変数の名前と、トークンの発行と失効への応答
*/
export function workflowSetup(ownerType: 'Organization' | 'User'): readonly ResponseRule[] {
  const kinds = [['secrets', 'secrets'], ['variables', 'variables'], ...ownerType === 'Organization' ? [['organization-secrets', 'secrets'], ['organization-variables', 'variables']] : []]
  return [
    restRule('GET', `${OPS_REPO}/installation`, 200, { id: INSTALLATION, permissions: { secrets: 'read', actions_variables: 'read', metadata: 'read' } }),
    restRule('POST', TOKEN_ISSUE_PATH, 201, { token: 'ghs_issuedInstallationToken', expires_at: '2099-01-01T00:00:00Z' }),
    restRule('GET', OPS_REPO, 200, { default_branch: 'main', owner: { type: ownerType } }),
    ...kinds.map(([kind = '', key = '']) => restRule('GET', `${OPS_REPO}/actions/${kind}`, 200, { total_count: 0, [key]: [] })),
    restRule('DELETE', TOKEN_REVOKE_PATH, 204),
  ]
}

export function repositorySettings(): ResponseRule {
  return restRule('GET', OPS_REPO, 200, REPOSITORY_SETTINGS)
}
