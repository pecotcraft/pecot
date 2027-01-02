/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World を step で書き換える */
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは Scenario の一時ディレクトリの下だけ */
// 4 つのワークフローを、runner のテストダブルで最後まで実行して確認する step
import { spawnSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { After, Given, Then, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { readFakeCalls, readFakeTokens } from '../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { createGheRelay, requireRequestsTo } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/ghe-relay.js'
import type { GheRelay } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/ghe-relay.js'
import { startFakeGithub } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, RecordedRequest, ResponseRule } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { attachmentCalls, attachmentCompletedAt, attachmentRejectedAt, createAttachmentScenario } from '../../support/attachments.js'
import type { AttachmentScenario } from '../../support/attachments.js'
import { remainingRequests } from '../../../tests/_helpers/github-rules.js'
import type { RemainingRequests } from '../../../tests/_helpers/github-rules.js'
import { boardRules, configFiles, factsOf, findBoardScenario, recordBoardRun } from '../../support/board.js'
import type { BoardScenario } from '../../support/board.js'
import { createImageBranch, createMarkdownBranch, createStackPulls, createUnlinkedIssue, createWaitingIssue, postFindings, requireBranchCreated, requireBranchLinked, requireCurrentSettings, requireEyes, requireOnlyJob, requireSettingsUnchanged, requireSynced, requireWaitingColumn, requireWaitingFields } from '../../../../../tools/scenario-runs/src/cucumber-github/workflows.js'
import { COMMENT_ID, dispatchEvent, MAINTAINER, pullRequestEvent, pullRequestFactsOf, READER } from '../../support/events.js'
import type { Event, EventFactory } from '../../support/events.js'
import { hasErrorReply } from '../../support/github-errors.js'
import { addIssues } from '../../support/issues.js'
import { addPullRequest, findPullRequest, pullRequestRules } from '../../support/pull-request.js'
import { setServer } from '../../support/received-requests.js'
import { addEarlierFindings, EARLIER_REVIEW_FILTER, earlierReviews, findReviewScenario, postReview, reviewRules, reviewScenarioOf } from '../../support/review.js'
import type { ReviewScenario } from '../../support/review.js'
import { setStepLog } from '../../support/step-log.js'
import { SANDBOX_TIMEOUT, sandboxWorldOf, testMethodOf } from '../../support/test-methods.js'
import { ConcurrencyGroups } from '../../support/concurrency-groups.js'
import { installExecutable, installGit } from '../../support/executables.js'
import type { ExecutableResponse } from '../../support/executables.js'
import { requireFailed } from '../../support/action-results.js'
import {
  boardForNewFields,
  boardWithWaitingIssue,
  emptyBoard,
  HEAD_SHA,
  HTML,
  imageBranch,
  ISSUE,
  issueWithoutBranch,
  maintainerPermission,
  markdownBranch,
  NEEDS_ATTENTION_OPTION,
  OTHER_PULL_REQUEST,
  PARENT_PULL_REQUEST,
  projectConfig,
  PULL_REQUEST,
  pullRequestsWithoutStack,
  pullRequestWithoutStoppedComment,
  READY_OPTION,
  RENDER_BRANCH,
  RENDERED_SHA,
  REPOSITORY,
  REPOSITORY_SETTINGS,
  repositorySettings,
  TASK_BRANCH,
  TOKEN_REVOKE_PATH,
  tokenRevocation,
  WAITING_ISSUE,
  WAITING_ITEM,
  workflowSetup,
} from '../../support/repository-responses.js'
import { parseWorkflowFile, readWorkflowFile, templateOf, WORKFLOWS } from '../../support/workflow-file.js'
import type { WorkflowFile } from '../../support/workflow-file.js'
import { GITHUB_TOKEN, runWorkflow } from '../../support/workflow-runner.js'
import type { ActionDouble, ActionResult, RunRequest, StepRun, WorkflowRun } from '../../support/workflow-runner.js'

const APP_TOKEN = 'app-installation-token'
const APP_CLIENT_ID = 'Iv23li0000000000'
// 導入の設定の診断は、この鍵で App の JWT に署名する
const APP_PRIVATE_KEY = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs1', format: 'pem' } }).privateKey
const ATTACH_TOKEN = 'github_pat_attach'
const COMMIT_BEFORE_COMMENT = '2026-01-01T00:00:00Z'
const COMMIT_AFTER_COMMENT = '2026-01-01T02:00:00Z'
const PERMISSIONS = { [MAINTAINER]: 'write', [READER]: 'read' }

/**
ボードに 2 つの欄を作成する Scenario の、欄の名前
*/
export const NEW_FIELDS = ['size', 'risk']
export const FIELD_OPTIONS = ['S', 'M']

const SYNC_STEP = 'Sync the board'
const FINISH_STEP = 'Finish the merged PR'

// 自動レビューの step の後に review-finish の action を実行する、利用者のワークフロー
const REVIEW_WORKFLOW = `
on:
  pull_request:
    types: [opened]
jobs:
  review:
    runs-on: ubuntu-latest
    steps:
      - name: Review
        id: claude
        uses: anthropics/claude-code-action@v1
        with:
          claude_code_oauth_token: \${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}
      - name: Finish
        if: \${{ always() }}
        uses: pecotcraft/pecot/packages/pecot-actions/review-finish@main
        with:
          token: \${{ github.token }}
          pr: \${{ github.event.pull_request.number }}
          job-status: \${{ job.status }}
          review-outcome: \${{ steps.claude.outcome }}
          review-conclusion: \${{ steps.claude.outputs.conclusion }}
          review-has-token: \${{ steps.claude.outputs.github_token != '' }}
          execution-file: \${{ steps.claude.outputs.execution_file }}
`

// session-finish の action を実行する、利用者のワークフロー
function finishWorkflow(trigger: string, condition: string, pull: string): string {
  return `
on:
${trigger}
jobs:
  finish:
    if: \${{ ${condition} }}
    runs-on: ubuntu-latest
    steps:
      - name: Checkout
        uses: actions/checkout@v7
      - name: Finish the merged PR
        uses: pecotcraft/pecot/packages/pecot-actions/session-finish@main
        with:
          token: \${{ secrets.ISSUES_TOKEN }}
          pr: ${pull}
`
}

const FINISH_WORKFLOW = finishWorkflow('  pull_request:\n    types: [closed]', 'github.event.pull_request.merged', '${{ github.event.pull_request.number }}')
const FINISH_MANUALLY_WORKFLOW = finishWorkflow('  workflow_dispatch:', 'true', String(PULL_REQUEST))

// 並列に送信された要求を、GitHub のテストダブルが応答の前に受信するための時間
export const RESPONSE_DELAY_MILLISECONDS = 20

const MANUAL_RUN = dispatchEvent()
const RUNNER_REPOSITORY = { owner: 'acme', name: 'demo' }
const GHE_URL = 'https://octocorp.ghe.com'
const FIRST_LINE = /^# pecot-workflow-template: [\w-]+ \d+$/u

// claude-code-action を実行する環境
interface ClaudeCodeEnvironment {
  /**
  利用者のリポに、Claude の GitHub App がインストールされているか
  */
  readonly isAppInstalled: boolean
  /**
  claude-code-action が、トークンの取得を開始できる状態か
  */
  readonly isReady: boolean
}

/**
gh がエラーで終了する、PR か PR の差分の読み取り
*/
export interface GhFailure {
  readonly call: 'diff' | 'read'
  /**
  gh の標準エラーの行
  */
  readonly message: string
  readonly isOnce: boolean
}

interface RunState {
  readonly root: string
  readonly bin: string
  workflow: WorkflowFile | undefined
  variables: Record<string, string>
  secrets: Record<string, string>
  hasWaitingIssue: boolean
  claudeCode: ClaudeCodeEnvironment
  readonly responses: ResponseRule[]
  /**
  GitHub がエラーを返す要求。responses より優先する
  */
  readonly rejections: ResponseRule[]
  readonly ghFailures: GhFailure[]
  readonly remaining: RemainingRequests
  readonly attachments: AttachmentScenario
  /**
  job の実行の回数。再実行では 2 になる
  */
  attempt: number
  headCommitAt: string
  serverUrl: string
  runnerVariables: Record<string, string>
  ownerType: 'Organization' | 'User'
  // checkout のテストダブルが、ボードの設定のほかに書くファイルのパスと内容
  readonly files: Map<string, string>
  // checkout したリポジトリに、ボードの設定があるか
  hasBoardConfig: boolean
  nodeOptions: string | undefined
  github: FakeGithub | undefined
  relay: GheRelay | undefined
  run: WorkflowRun | undefined
}

// World は scenario-runs の AssertWorld を共有するので、この step の状態は World ごとの WeakMap で持つ
const STATES = new WeakMap<World, RunState>()

export function stateOf(world: World): RunState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const prefix = path.join(tmpdir(), 'pecot-workflow-run-')
  const root = realpathSync(mkdtempSync(prefix))
  const bin = path.join(root, 'bin')
  mkdirSync(bin)
  const created: RunState = {
    root,
    bin,
    workflow: undefined,
    variables: { PECOT_WORKFLOW_APP_CLIENT_ID: APP_CLIENT_ID },
    secrets: { PECOT_WORKFLOW_APP_PRIVATE_KEY: APP_PRIVATE_KEY, CLAUDE_CODE_OAUTH_TOKEN: 'claude-code-oauth-token' },
    hasWaitingIssue: false,
    claudeCode: { isAppInstalled: true, isReady: true },
    responses: [],
    rejections: [],
    ghFailures: [],
    remaining: { core: 5000, graphql: 5000 },
    attachments: createAttachmentScenario(),
    attempt: 1,
    headCommitAt: COMMIT_BEFORE_COMMENT,
    serverUrl: 'https://github.com',
    runnerVariables: {},
    ownerType: 'User',
    files: new Map(),
    hasBoardConfig: true,
    nodeOptions: undefined,
    github: undefined,
    relay: undefined,
    run: undefined,
  }
  STATES.set(world, created)
  return created
}

// Given で決めた応答が使われたかと、想定に無い要求が無いかは、Then の後に確認する
After({ name: 'ワークフローの実行のテストダブルを片付ける' }, async function (this: World) {
  const state = STATES.get(this)
  if (state === undefined) return
  rmSync(state.root, { recursive: true, force: true })
  await state.github?.close()
  // ボードと PR のコメントの状態から作成した応答は、action が読まないものも含むので、使われなかった応答を確認しない
  const isStateful = findBoardScenario(this) !== undefined || findReviewScenario(this) !== undefined
  const unused = isStateful ? [] : state.github?.unused() ?? []
  const problems = [...state.github?.problems() ?? [], ...unused]
  if (problems.length > 0) throw new Error(`GitHub への要求が、想定と違います: ${problems.join(' / ')}`)
})

// Given

/**
利用者のリポに、配布するワークフローを配置する
*/
export async function placeWorkflow(world: World, file: string): Promise<void> {
  const [firstLine = ''] = readFileSync(path.join(WORKFLOWS, file), 'utf8').split('\n', 1)
  if (!FIRST_LINE.test(firstLine)) throw new Error(`${file} の 1 行目に、名前と版の番号がありません: ${firstLine}`)
  stateOf(world).workflow = await readWorkflowFile(file)
}

export function requireAppRegistered(world: World): void {
  const { variables, secrets } = stateOf(world)
  expectEqual('GitHub App の設定', [variables['PECOT_WORKFLOW_APP_CLIENT_ID'], secrets['PECOT_WORKFLOW_APP_PRIVATE_KEY']], [APP_CLIENT_ID, APP_PRIVATE_KEY])
}

Given(/^GHE\.com のリポに、(.+)のワークフローがある$/, async function (this: World, name: string) {
  stateOf(this).serverUrl = GHE_URL
  await placeWorkflow(this, `${templateOf(name)}.yml`)
})

const PROJECT_HOST = z.object({ host: z.string() })

Given('そのリポのプロジェクトの設定が、GHE.com のボードを指定している', function (this: World) {
  const { content } = projectConfig(new URL(stateOf(this).serverUrl).hostname)
  const { host } = PROJECT_HOST.parse(JSON.parse(content))
  expectEqual('プロジェクトの設定の host', host, new URL(GHE_URL).hostname)
})

Given('GHE.com のリポのワークフローが、自動レビューの後に review-finish を実行する', async function (this: World) {
  const state = stateOf(this)
  state.serverUrl = GHE_URL
  state.workflow = await parseWorkflowFile('review.yml', REVIEW_WORKFLOW)
  state.responses.push(...pullRequestWithoutStoppedComment())
})

Given(/^利用者のワークフローは、PR がマージされると `?session-finish`? を実行する$/u, async function (this: World) {
  const state = stateOf(this)
  state.workflow = await parseWorkflowFile('finish.yml', FINISH_WORKFLOW)
  state.secrets = { ...state.secrets, ISSUES_TOKEN: 'issues-token' }
})

Given(/^利用者のリポジトリに、`(packages\/pecot-actions\/session-finish)` を指定したワークフローがある$/, async function (this: World, action: string) {
  if (!FINISH_WORKFLOW.includes(`uses: pecotcraft/pecot/${action}@`)) throw new Error(`ワークフローに ${action} の step がありません`)
  const state = stateOf(this)
  state.workflow = await parseWorkflowFile('finish.yml', FINISH_WORKFLOW)
  state.secrets = { ...state.secrets, ISSUES_TOKEN: 'issues-token' }
  addPullRequest(this, TASK_BRANCH, 'main')
  addIssues(this, [ISSUE], 'task')
})

Given(/^環境変数 `(\w+)` に、`(\S+)` が設定されている$/, function (this: World, name: string, value: string) {
  const state = stateOf(this)
  state.runnerVariables = { ...state.runnerVariables, [name]: value }
})

Given('そのリポに、紐づくブランチの無い Issue がある', async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    await createUnlinkedIssue(sandbox)
    return
  }
  stateOf(this).responses.push(...issueWithoutBranch())
})

Given('そのリポに、Markdown のファイルを含む一時ブランチがある', function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    createMarkdownBranch(sandbox)
    return
  }
  stateOf(this).responses.push(...markdownBranch())
})

Given('そのリポに、スタックに入っていない親と子の PR がある', async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    await createStackPulls(sandbox)
    return
  }
  stateOf(this).responses.push(...pullRequestsWithoutStack())
})

Given('ボードに、作成する欄が無い', function (this: World) {
  stateOf(this).responses.push(...boardForNewFields(['size'], FIELD_OPTIONS))
})

Given('ボードに、作成する 2 つの欄が無い', function (this: World) {
  stateOf(this).responses.push(...boardForNewFields(NEW_FIELDS, FIELD_OPTIONS))
})

Given('そのリポに、2 件の Markdown のファイルを含む一時ブランチがある', function (this: World) {
  stateOf(this).responses.push(...markdownBranch(['notes.md', 'plan.md']))
})

/**
names の画像を含む一時ブランチを用意し、添付に使用する fine-grained PAT を登録する
*/
export function prepareImageBranch(world: World, names: readonly string[]): void {
  const state = stateOf(world)
  state.secrets = { ...state.secrets, PECOT_ATTACH_TOKEN: ATTACH_TOKEN }
  state.responses.push(...imageBranch(names))
}

Given('そのリポに、画像を含む一時ブランチがある', function (this: World) {
  prepareImageBranch(this, ['shot.png'])
})

Given('Organization のリポに、GitHub の操作のワークフローがある', async function (this: World) {
  stateOf(this).ownerType = 'Organization'
  await placeWorkflow(this, `${templateOf('GitHub の操作')}.yml`)
})

Given('PR の本文で指定した画像が、一時ブランチにある', async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    await createImageBranch(sandbox)
    return
  }
  stateOf(this).responses.push(...imageBranch())
})

Given(/^変数 `(\w+)` と `(\w+)` が登録されていない$/, function (this: World, first: string, second: string) {
  const state = stateOf(this)
  state.variables = Object.fromEntries(Object.entries(state.variables).filter(([name]) => name !== first && name !== second))
})

Given(/^secret `(\w+)` に、fine-grained PAT が登録されている$/, function (this: World, secret: string) {
  const state = stateOf(this)
  state.secrets = { ...state.secrets, [secret]: ATTACH_TOKEN }
})

Given('モデルの認証の設定が登録されていない', function (this: World) {
  const state = stateOf(this)
  state.secrets = Object.fromEntries(Object.entries(state.secrets).filter(([name]) => name !== 'CLAUDE_CODE_OAUTH_TOKEN'))
  state.variables = Object.fromEntries(Object.entries(state.variables).filter(([name]) => !name.startsWith('PECOT_AGENT_ANTHROPIC_')))
})

Given('利用者のリポに、Claude の GitHub App がインストールされていない', function (this: World) {
  const state = stateOf(this)
  state.claudeCode = { ...state.claudeCode, isAppInstalled: false }
})

// review-finish は、Claude Code が実行されずに失敗すると、実行を開始した人の権限を読む
Given('Claude Code の準備が、GitHub Actions の実行環境で失敗する', function (this: World) {
  const state = stateOf(this)
  state.claudeCode = { ...state.claudeCode, isReady: false }
  state.responses.push(maintainerPermission())
})

Given('ボードに、前提の Issue と、それを待つ Blocked の Issue がある', async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    await createWaitingIssue(sandbox)
    return
  }
  stateOf(this).hasWaitingIssue = true
})

Given('ブランチの名前が前提の Issue の番号で終わる PR がある', function (this: World) {
  addPullRequest(this, TASK_BRANCH, 'main')
  addIssues(this, [ISSUE], 'task')
})

Given('ブランチの名前が番号で終わらない PR がある', function (this: World) {
  Object.assign(pullRequestFactsOf(this), { branch: 'develop', base: 'release' })
})

// session-finish が PR を読まないことを確認するので、PR の応答は用意しない。読めば、想定に無い要求として失敗する
Given('その PR の本文に、Issue を閉じるキーワードがある', function (this: World) {
  stateOf(this)
})

Given('その PR に、bot の投稿した指摘の一覧のコメントがある', async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    await postFindings(sandbox)
    return
  }
  addEarlierFindings(reviewScenarioOf(this), 'Bot')
})

Given('その PR に、人の投稿した指摘の一覧のコメントだけがある', function (this: World) {
  addEarlierFindings(reviewScenarioOf(this), 'User')
})

// コメントのイベントは、commit を push するかレビューを開始する When で送信する
Given(/^書き込みの権限を持つ人が、(?:その )?PR に `@pecotbot review` とコメントした$/, function (this: World) {
  stateOf(this).headCommitAt = COMMIT_BEFORE_COMMENT
})

// When

function checkoutWith(files: ReadonlyMap<string, string>): ActionDouble {
  return (_inputs, { workspace }) => {
    for (const [relative, content] of files) {
      const file = path.join(workspace, relative)
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(file, content)
    }
    return { isSuccess: true, outputs: {} }
  }
}

const MAX_TURNS = /--max-turns (\d+)/u

// ターンの上限を超えると、claude-code-action は成功の結果を実行のファイルに書き、conclusion を出力せずに失敗する
function endReview(review: ReviewScenario | undefined, inputs: Readonly<Record<string, string>>, temporary: string, token: string): ActionResult {
  const ending = review?.ending ?? { kind: 'finished', turns: 1 }
  if (ending.kind === 'interrupted') return { isSuccess: false, outputs: { conclusion: 'failure', github_token: token }, minutes: ending.minutes }
  const executionFile = path.join(temporary, 'execution.json')
  writeFileSync(executionFile, JSON.stringify([{ type: 'result', subtype: 'success', is_error: false, num_turns: ending.turns }]))
  const limit = MAX_TURNS.exec(inputs['claude_args'] ?? '')?.[1]
  const outputs = { execution_file: executionFile, github_token: token }
  const isOverLimit = limit !== undefined && ending.turns > Number(limit)
  return isOverLimit ? { isSuccess: false, outputs } : { isSuccess: true, outputs: { ...outputs, conclusion: 'success' } }
}

// w-pr-review は、レート制限のエラーの後は投稿せずに終了する。ほかの理由で差分を読み取れなければ、MCP で読み取って投稿する
function isRateLimited(environment: Readonly<Record<string, string>>): boolean {
  const { status, stderr } = spawnSync('gh', ['pr', 'diff', String(PULL_REQUEST)], { env: environment, encoding: 'utf8' })
  return status !== 0 && /rate limit/iu.test(stderr)
}

// claude-code-action と同じく、github_token の入力を使用する。入力が無ければ、Claude の GitHub App のトークンを取得する
function claudeCodeWith({ isAppInstalled, isReady }: ClaudeCodeEnvironment, review: ReviewScenario | undefined): ActionDouble {
  return (inputs, { temporary }, environment) => {
    const given = inputs['github_token'] ?? ''
    const token = given === '' && isAppInstalled ? 'claude-app-token' : given
    if (!isReady || token === '') return { isSuccess: false, outputs: { github_token: '' } }
    const credentials = [inputs['claude_code_oauth_token'], inputs['anthropic_federation_rule_id']]
    const isAuthenticated = credentials.some(value => value !== undefined && value !== '')
    if (!isAuthenticated) return { isSuccess: false, outputs: { github_token: token } }
    if (review !== undefined && !isRateLimited(environment)) postReview(review)
    return endReview(review, inputs, temporary, token)
  }
}

// create-github-app-token と同じく、job の終了時に skip-token-revoke を評価し直し、true でなければトークンを失効させる
function createAppTokenWith(state: RunState): ActionDouble {
  return (inputs) => {
    const isRegistered = inputs['client-id'] === APP_CLIENT_ID && inputs['private-key'] === APP_PRIVATE_KEY
    if (!isRegistered) throw new Error('create-github-app-token に、利用者の GitHub App の Client ID と秘密鍵が渡されていません')
    return {
      isSuccess: true,
      outputs: { token: APP_TOKEN },
      atJobEnd: async (latest) => {
        if (latest['skip-token-revoke'] === 'true') return
        await fetch(`${state.github?.url ?? ''}${TOKEN_REVOKE_PATH}`, { method: 'DELETE', headers: { authorization: `token ${APP_TOKEN}` } })
      },
    }
  }
}

function actionsWith(state: RunState, files: ReadonlyMap<string, string>, review?: ReviewScenario): ReadonlyMap<string, ActionDouble> {
  return new Map<string, ActionDouble>([
    ['actions/checkout', checkoutWith(files)],
    ['actions/setup-node', () => ({ isSuccess: true, outputs: {} })],
    ['actions/create-github-app-token', createAppTokenWith(state)],
    ['anthropics/claude-code-action', claudeCodeWith(state.claudeCode, review)],
  ])
}

/**
画像の添付が完了した時刻（performance.now のミリ秒）
*/
export function attachedAt(world: World): number {
  const at = attachmentCompletedAt(stateOf(world).root)
  if (at === undefined) throw new Error('画像の添付が完了していません')
  return at - performance.timeOrigin
}

function failingCalls(state: RunState, endpoint: string, body: string): readonly ExecutableResponse[] {
  return state.ghFailures.map(({ call, message, isOnce }, index) => {
    const flag = path.join(state.root, `gh-failure-${String(index)}`)
    const failure = String.raw`printf '%s\n' '${message}' >&2; exit 1`
    const script = isOnce ? String.raw`if [ ! -e '${flag}' ]; then : > '${flag}'; ${failure}; fi; printf '%s\n' '${body}'` : failure
    return { start: call === 'diff' ? 'pr diff ' : endpoint, script }
  })
}

function installExecutables(world: World, state: RunState, review: ReviewScenario | undefined): void {
  const { state: pullState, isDraft, forkOwner } = pullRequestFactsOf(world)
  const head = `${forkOwner ?? RUNNER_REPOSITORY.owner}/${RUNNER_REPOSITORY.name}`
  const repository = `repos/${REPOSITORY}`
  const pull = { state: pullState, draft: isDraft, head: { sha: HEAD_SHA, repo: { full_name: head } } }
  const endpoint = `api ${repository}/pulls/${String(PULL_REQUEST)}`
  installExecutable(state.bin, 'gh', [
    ...failingCalls(state, endpoint, JSON.stringify(pull)),
    { start: endpoint, stdout: JSON.stringify(pull) },
    { start: 'pr diff ', stdout: '' },
    ...Object.entries(PERMISSIONS).map(([login, permission]) => ({ start: `api ${repository}/collaborators/${login}/permission --jq .permission`, stdout: permission })),
    { start: `api ${repository}/commits/${HEAD_SHA} --jq .commit.committer.date`, stdout: state.headCommitAt },
    { start: `api --paginate ${repository}/issues/${String(PULL_REQUEST)}/comments --jq ${EARLIER_REVIEW_FILTER}`, stdout: earlierReviews(review) },
    { start: `api -X POST ${repository}/issues/comments/${String(COMMENT_ID)}/reactions -f content=eyes --silent`, stdout: '' },
    ...attachmentCalls(state.root, state.attachments),
  ])
  installExecutable(state.bin, 'jq', [
    { start: '-r .head.repo.full_name // ""', stdout: head },
    { start: '-r .draft', stdout: String(isDraft) },
    { start: '-r .state', stdout: pullState },
    { start: '-r .head.sha', stdout: HEAD_SHA },
    { start: '-r --arg effort', stdout: '実行の記録' },
  ])
  installGit(state.bin)
}

function boardResponses(state: RunState, event: Event): readonly ResponseRule[] {
  if (state.workflow?.name !== 'pecot-board-sync.yml' || state.variables['PECOT_WORKFLOW_APP_CLIENT_ID'] === undefined) return []
  return state.hasWaitingIssue ? boardWithWaitingIssue(event.event_name === 'issues' ? 'hand' : 'pull-request') : emptyBoard()
}

// 利用者のワークフロー。配布するワークフローの board-sync の action の step に、with を追加したもの
function withInputs(workflow: WorkflowFile, inputs: Readonly<Record<string, string>>): WorkflowFile {
  const added = Object.entries(inputs).map(([name, text]): [string, { text: string }] => [name, { text }])
  const jobs = workflow.jobs.map(job => ({ ...job, steps: job.steps.map(step => (step.name === SYNC_STEP ? { ...step, with: new Map([...step.with, ...added]) } : step)) }))
  return { ...workflow, jobs }
}

// GHE.com のリポジトリの action は、製品が決めた URL に要求を送信する。その要求を、テストダブルに転送する
function githubEnvironment(state: RunState, github: FakeGithub): Readonly<Record<string, string>> {
  if (state.serverUrl === 'https://github.com') return { PECOT_GITHUB_API_URL: github.url, ...state.nodeOptions !== undefined && { NODE_OPTIONS: state.nodeOptions } }
  state.relay = createGheRelay(github.url, state.root)
  return { ...state.runnerVariables, NODE_OPTIONS: state.relay.nodeOptions }
}

// 途中で停止する実行は、停止の後の要求を送信しない。送信された要求を、想定外の要求として扱わないように、応答は用意する
function responsesOf(world: World, state: RunState, responses: readonly ResponseRule[]): readonly ResponseRule[] {
  const isStopping = hasErrorReply(world) || Math.min(state.remaining.core, state.remaining.graphql, state.attachments.remaining) === 0
  const prepared = isStopping ? responses.map(rule => ({ ...rule, isOptional: true })) : responses
  return [...state.rejections, ...prepared, remainingRequests(state.remaining), tokenRevocation()]
}

async function startGithub(world: World, state: RunState, responses: readonly ResponseRule[]): Promise<FakeGithub> {
  const github = await startFakeGithub(responsesOf(world, state, responses), { responseDelayMilliseconds: RESPONSE_DELAY_MILLISECONDS })
  state.github = github
  setServer(world, github)
  return github
}

function runRequestOf(state: RunState, github: FakeGithub, workflow: WorkflowFile, event: Event, actions: ReadonlyMap<string, ActionDouble>): RunRequest {
  return {
    workflow,
    repository: REPOSITORY,
    eventName: event.event_name,
    actor: event.actor,
    event: event.event,
    variables: state.variables,
    secrets: state.secrets,
    actions,
    bin: state.bin,
    serverUrl: state.serverUrl,
    githubEnvironment: githubEnvironment(state, github),
    root: state.root,
    attempt: state.attempt,
  }
}

async function execute(world: World, state: RunState, workflow: WorkflowFile, event: Event, responses: readonly ResponseRule[], actions: ReadonlyMap<string, ActionDouble>): Promise<FakeGithub> {
  const github = await startGithub(world, state, responses)
  state.run = await runWorkflow(runRequestOf(state, github, workflow, event, actions))
  const { rejected } = state.attachments
  if (rejected !== undefined) rejected.reply.sentAt = attachmentRejectedAt(state.root)
  setStepLog(world, state.run?.jobs.flatMap(job => job.steps).map(step => step.log).join('\n') ?? '')
  return github
}

/**
name の step が失敗したことを確認する
*/
export function requireStepFailure(world: World, name: string): void {
  expectEqual(`${name} の step の結果`, stepOf(world, name).outcome, 'failure')
}

/**
name の step が成功したことを確認する
*/
export function requireStepSuccess(world: World, name: string): void {
  const { outcome, log } = stepOf(world, name)
  if (outcome !== 'success') throw new Error(`${name} の step の結果が、success でなく ${outcome} です: ${log}`)
}

/**
ワークフローの実行が失敗したことを確認する
*/
export function requireWorkflowFailure(world: World): void {
  expectEqual('ワークフローの実行の結果', runOf(world).conclusion, 'failure')
}

/**
1 つの Scenario で 2 回以上実行するときに、次の実行の前に、GitHub のテストダブルを終了して想定に無い要求を確認する
*/
export async function finishRun(world: World): Promise<void> {
  const { github } = stateOf(world)
  await github?.close()
  const problems = github?.problems() ?? []
  if (problems.length > 0) throw new Error(`GitHub への要求が、想定と違います: ${problems.join(' / ')}`)
}

// Scenario のボードの状態から応答を作成して実行し、action の書き込みをボードの状態に反映する
async function runOnBoard(world: World, state: RunState, board: BoardScenario, workflow: WorkflowFile, event: Event): Promise<void> {
  const github = await execute(world, state, withInputs(workflow, board.with), event, [...state.responses, ...boardRules(board)], actionsWith(state, configFiles(board)))
  const step = state.run?.jobs.flatMap(job => job.steps).find(each => each.name === SYNC_STEP)
  recordBoardRun(board, github.requests(), step?.outcome ?? 'skipped', step?.log ?? '')
}

/**
session-finish に Scenario の PR を指定する、利用者のワークフローを手動で実行する
*/
export async function finishManually(world: World): Promise<void> {
  const state = stateOf(world)
  state.workflow = await parseWorkflowFile('finish.yml', FINISH_MANUALLY_WORKFLOW)
  state.secrets = { ...state.secrets, ISSUES_TOKEN: 'issues-token' }
  await runOnEvent(world, MANUAL_RUN)
}

/**
イベントを runner のテストダブルに渡し、ワークフローを最後まで実行する
*/
export async function runOnEvent(world: World, create: EventFactory): Promise<void> {
  const state = stateOf(world)
  const board = findBoardScenario(world)
  if (board !== undefined) state.workflow ??= await readWorkflowFile('pecot-board-sync.yml')
  const { workflow } = state
  if (workflow === undefined) throw new Error('ワークフローをまだ読んでいません')
  const event = create(RUNNER_REPOSITORY)
  const review = workflow.name === 'pecot-review.yml' ? reviewScenarioOf(world) : undefined
  installExecutables(world, state, review)
  const pull = findPullRequest(world)
  if (pull !== undefined) {
    if (event.event_name === 'pull_request' && event.event['action'] === 'closed') pull.state = 'MERGED'
    state.responses.push(...pullRequestRules(world, pull))
  }
  if (board === undefined) {
    const config = projectConfig(new URL(state.serverUrl).hostname)
    const files = new Map(state.files)
    if (state.hasBoardConfig) files.set(config.path, config.content)
    const responses = [...state.responses, ...boardResponses(state, event), ...review === undefined ? [] : reviewRules(review)]
    await execute(world, state, workflow, event, responses, actionsWith(state, files, review))
  }
  else {
    for (let earlier = 0; earlier < board.earlierRuns; earlier += 1) {
      await runOnBoard(world, state, board, workflow, MANUAL_RUN(RUNNER_REPOSITORY))
      await finishRun(world)
    }
    const closed = event.event_name === 'issues' && event.event['action'] === 'closed' ? z.object({ number: z.number() }).parse(event.event['issue']).number : undefined
    if (closed !== undefined) factsOf(board, closed).state = 'CLOSED'
    await runOnBoard(world, state, board, workflow, event)
  }
  world.attach(JSON.stringify(state.run?.jobs, undefined, 2), { mediaType: 'application/json', fileName: `${workflow.name} の job と step` })
}

// 同時に実行するボードの同期の件数。手動の同期と、2 件の PR の同期
const CONCURRENT_SYNCS = 3

type SyncName = 'manual' | 'pull' | 'other-pull'

interface ConcurrentSyncs {
  readonly github: FakeGithub
  readonly groups: ConcurrencyGroups
  /**
  手動の同期の checkout を完了させる処理。完了までは、手動の同期が実行中のままになる
  */
  readonly release: () => void
  readonly released: Promise<void>
  readonly runs: Map<SyncName, Promise<WorkflowRun | undefined>>
}

const CONCURRENT = new WeakMap<World, ConcurrentSyncs>()

function concurrentOf(world: World): ConcurrentSyncs {
  const found = CONCURRENT.get(world)
  if (found === undefined) throw new Error('ボードの同期を、まだ開始していません')
  return found
}

function startConcurrentSync(world: World, name: SyncName, create: EventFactory): void {
  const state = stateOf(world)
  const { github, groups, released, runs } = concurrentOf(world)
  if (state.workflow === undefined) throw new Error('ワークフローをまだ読んでいません')
  const config = projectConfig(new URL(state.serverUrl).hostname)
  const checkout = checkoutWith(new Map([[config.path, config.content]]))
  const actions = new Map(actionsWith(state, new Map()))
  actions.set('actions/checkout', async (inputs, directories, environment) => {
    if (name === 'manual') await released
    return await checkout(inputs, directories, environment)
  })
  const request = runRequestOf(state, github, state.workflow, create(RUNNER_REPOSITORY), actions)
  runs.set(name, runWorkflow({ ...request, groups, root: path.join(state.root, name) }))
}

/**
ボードの同期を手動で開始し、実行中のままにする
*/
export async function startManualSync(world: World): Promise<void> {
  const responses = Array.from({ length: CONCURRENT_SYNCS }, () => emptyBoard()).flat()
  installExecutables(world, stateOf(world), undefined)
  const github = await startGithub(world, stateOf(world), responses)
  const { promise, resolve } = Promise.withResolvers<undefined>()
  CONCURRENT.set(world, { github, groups: new ConcurrencyGroups(), release: () => {
    resolve(undefined)
  }, released: promise, runs: new Map() })
  startConcurrentSync(world, 'manual', MANUAL_RUN)
  const { running, waiting } = concurrentOf(world).groups
  expectEqual('実行中と待機中の同期の件数', [running, waiting], [1, 0])
}

/**
PR の作成でボードの同期を開始し、待機中になったことを確認する
*/
export function startWaitingSync(world: World): void {
  startConcurrentSync(world, 'pull', pullRequestEvent('opened', MAINTAINER, pullRequestFactsOf(world)))
  const { running, waiting } = concurrentOf(world).groups
  expectEqual('実行中と待機中の同期の件数', [running, waiting], [1, 1])
}

/**
別の PR の作成でボードの同期を開始し、すべての同期の完了を待つ
*/
export async function startOtherSync(world: World): Promise<void> {
  const other = { ...pullRequestFactsOf(world), number: OTHER_PULL_REQUEST, branch: `feature/${String(WAITING_ISSUE)}` }
  startConcurrentSync(world, 'other-pull', pullRequestEvent('opened', MAINTAINER, other))
  const { release, runs } = concurrentOf(world)
  release()
  const finished = await Promise.all([...runs].map(async ([name, run]) => [name, await run]))
  world.attach(JSON.stringify(Object.fromEntries(finished), undefined, 2), { mediaType: 'application/json', fileName: '同時に開始した同期の job と step' })
}

/**
同時に開始した同期の sync の job が、成功したことを確認する
*/
export async function requireConcurrentSync(world: World, name: SyncName): Promise<void> {
  const run = await concurrentOf(world).runs.get(name)
  const job = run?.jobs.find(each => each.id === 'sync')
  if (job?.result !== 'success') throw new Error(`${name} の sync の job の結果が、success でなく ${job?.result ?? '無し'} です: ${job?.steps.map(step => step.log).join('\n') ?? ''}`)
}

/**
レビューが始まる前に、コメントより後の日時の commit を PR のブランチに追加する
*/
export function pushAfterComment(world: World): void {
  stateOf(world).headCommitAt = COMMIT_AFTER_COMMENT
}

/**
repo-settings が読む、リポの設定の応答を用意する
*/
export function prepareRepositorySettings(world: World): void {
  stateOf(world).responses.push(repositorySettings())
}

/**
workflow-doctor が読む、リポの持ち主・App のインストール・secret と変数の名前の応答を用意する
*/
export function prepareWorkflowSetup(world: World): void {
  const { responses, ownerType } = stateOf(world)
  responses.push(...workflowSetup(ownerType))
}

// Then

function runOf(world: World): WorkflowRun {
  const found = stateOf(world).run
  if (found === undefined) throw new Error('イベントが契機に当たらず、ワークフローが実行されていません')
  return found
}

function githubOf(world: World): FakeGithub {
  const { github } = stateOf(world)
  if (github === undefined) throw new Error('ワークフローをまだ実行していません')
  return github
}

function expectEqual(what: string, actual: unknown, expected: unknown): void {
  const [actualText, expectedText] = [JSON.stringify(actual), JSON.stringify(expected)]
  if (actualText !== expectedText) throw new Error(`${what}が期待結果と違います。期待結果: ${expectedText}、実際: ${actualText}`)
}

function requireSuccess(world: World): void {
  const { conclusion, jobs } = runOf(world)
  const failed = jobs.flatMap(job => job.steps).filter(step => step.outcome === 'failure').map(step => `${step.name}: ${step.log}`)
  if (conclusion !== 'success' || failed.length > 0) throw new Error(`ワークフローの実行が成功していません（${conclusion}）: ${failed.join(' / ')}`)
}

function stepOf(world: World, name: string): StepRun {
  const found = runOf(world).jobs.flatMap(job => job.steps).find(step => step.name === name)
  if (found === undefined) throw new Error(`${name} の step が実行の対象になっていません`)
  return found
}

function bodyOf(request: RecordedRequest | undefined): unknown {
  return request?.type === 'rest' ? request.body : undefined
}

function restRequest(world: World, method: string, requestPath: string): RecordedRequest | undefined {
  return githubOf(world).requests().find(request => request.type === 'rest' && request.method === method && request.path === requestPath)
}

function mutations(world: World, operation: string): unknown[] {
  return githubOf(world).requests().flatMap(request => request.type === 'graphql' && request.operation === operation ? [request.variables] : [])
}

// 製品が GitHub に渡した要求の本文のうち、比べる欄
const FILE_IN_TREE = z.object({ path: z.string(), content: z.string() })
const SENT_TREE = z.object({ tree: z.array(FILE_IN_TREE) })
const SENT_COMMIT = z.object({ parents: z.array(z.string()) })
const SENT_OPTION = z.object({ name: z.string() })
const SENT_FIELD = z.object({ name: z.string(), options: z.array(SENT_OPTION) })
const WRITTEN_FIELD = z.object({ itemId: z.string(), optionId: z.string() })

function boardWrites(world: World): z.infer<typeof WRITTEN_FIELD>[] {
  return mutations(world, 'UpdateProjectItemField').map(variables => WRITTEN_FIELD.parse(variables))
}

function pecotResult(world: World): { readonly ok: boolean, readonly result: Record<string, unknown> } {
  const log = stepLogs(world).join('\n')
  const line = /^PECOT_RESULT (\{.*\})$/mu.exec(log)?.[1]
  if (line === undefined) throw new Error(`PECOT_RESULT の行がありません: ${log}`)
  return z.object({ ok: z.boolean(), result: z.record(z.string(), z.unknown()) }).parse(JSON.parse(line))
}

function stepLogs(world: World): string[] {
  return runOf(world).jobs.flatMap(job => job.steps).map(step => step.log)
}

Then('PR の Issue が閉じる', function (this: World) {
  requireSuccess(this)
  const request = restRequest(this, 'PATCH', `/repos/${REPOSITORY}/issues/${String(ISSUE)}`)
  expectEqual('Issue を閉じる要求', bodyOf(request), { state: 'closed', state_reason: 'completed' })
})

Then('待っていた Issue が、Ready の列に移動する', { timeout: SANDBOX_TIMEOUT }, async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    await requireWaitingFields(sandbox, { 'pecot-status': 'Ready' })
    return
  }
  requireSuccess(this)
  expectEqual('ボードへの書き込み', boardWrites(this), [{ itemId: WAITING_ITEM, optionId: READY_OPTION }])
})

Then('待っていた Issue は、Blocked の列に残る', async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    await requireWaitingColumn(sandbox, 'Blocked')
    return
  }
  requireSuccess(this)
  expectEqual('Status でない欄への書き込み', boardWrites(this).filter(({ optionId }) => optionId !== NEEDS_ATTENTION_OPTION), [])
})

Then('待っていた Issue の Status が、Needs Attention になる', { timeout: SANDBOX_TIMEOUT }, async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    await requireWaitingFields(sandbox, { Status: 'Needs Attention' })
    return
  }
  expectEqual('ボードへの書き込み', boardWrites(this), [{ itemId: WAITING_ITEM, optionId: NEEDS_ATTENTION_OPTION }])
})

Then('本文のキーワードの Issue は、開いたまま残る', function (this: World) {
  expectEqual('session-finish の step の結果', stepOf(this, FINISH_STEP).outcome, 'skipped')
  expectEqual('Issue を閉じる要求', githubOf(this).requests().filter(request => request.type === 'rest' && request.method === 'PATCH'), [])
})

Then(/^(?:ボードの同期|board-sync の step )は(成功|失敗)する$/, { timeout: SANDBOX_TIMEOUT }, async function (this: World, result: string) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    await requireSynced(sandbox)
    return
  }
  if (result === '成功') requireSuccess(this)
  expectEqual('board-sync の step の結果', stepOf(this, SYNC_STEP).outcome, result === '成功' ? 'success' : 'failure')
})

Then(/^`?session-finish`? の step は失敗する$/u, function (this: World) {
  if (testMethodOf(this) === 'action') requireFailed(this, 'session-finish')
  else requireStepFailure(this, FINISH_STEP)
})

Then(/^`session-finish` の step [がは]成功する$/u, function (this: World) {
  requireStepSuccess(this, FINISH_STEP)
})

Then('finish と sync の job は実行されない', function (this: World) {
  expectEqual('job の結果', runOf(this).jobs.map(job => [job.id, job.result]), [['finish', 'skipped'], ['sync', 'skipped']])
})

Then('ワークフローの実行は、失敗にならない', function (this: World) {
  expectEqual('実行の結果', runOf(this).conclusion, 'skipped')
})

Then('ボードは更新されない', function (this: World) {
  expectEqual('GitHub への要求', githubOf(this).requests(), [])
})

function requireSingleJob(world: World, job: string): void {
  const sandbox = sandboxWorldOf(world)
  if (sandbox !== undefined) {
    requireOnlyJob(sandbox, job)
    return
  }
  requireSuccess(world)
  expectEqual('実行された job', runOf(world).jobs.filter(({ result }) => result !== 'skipped').map(({ id }) => id), [job])
}

Then('{word} の job だけが実行される', function (this: World, job: string) {
  requireSingleJob(this, job)
})

Then(/^(描画|診断)の処理だけが実行される$/, function (this: World, name: string) {
  requireSingleJob(this, name === '描画' ? 'render' : 'app')
})

const SENT_LINK = z.object({ input: z.object({ name: z.string() }) })

Then('指定した名前のブランチが作成される', function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    requireBranchCreated(sandbox)
    return
  }
  requireSuccess(this)
  expectEqual('作成されたブランチの名前', mutations(this, 'CreateLinkedBranch').map(sent => SENT_LINK.parse(sent).input.name), [TASK_BRANCH])
})

Then('作成されたブランチが、Issue に紐づく', function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    requireBranchLinked(sandbox)
    return
  }
  expectEqual('ブランチを紐づけた Issue', mutations(this, 'CreateLinkedBranch'), [{ input: { issueId: 'I_12', oid: HEAD_SHA, name: TASK_BRANCH } }])
})

Then(/^見出しが `(.+)` で始まるコメントが、PR に投稿される$/, function (this: World, heading: string) {
  const sent = bodyOf(restRequest(this, 'POST', `/repos/${REPOSITORY}/issues/${String(PULL_REQUEST)}/comments`))
  const { body } = z.object({ body: z.string() }).safeParse(sent).data ?? { body: '' }
  if (!body.startsWith(`## ${heading}`)) throw new Error(`見出しが ${heading} で始まるコメントが投稿されていません: ${JSON.stringify(sent)} / ${stepLogs(this).join(' / ')}`)
})

Then(/^(?:(REST|GraphQL) API の要求が、すべて|すべての要求が、) ?`(\S+)` に届く$/, function (this: World, api: string | null, url: string) {
  const { relay } = stateOf(this)
  if (relay === undefined) throw new Error('GHE.com のリポジトリのワークフローを、まだ実行していません')
  requireRequestsTo(url, relay.urls(), api === 'REST' ? 'rest' : (api === 'GraphQL' ? 'graphql' : 'all'))
})

Then('操作の結果に、作成されたブランチの名前が入る', function (this: World) {
  const { ok, result } = pecotResult(this)
  expectEqual('結果', { ok, branch: result['branch'] }, { ok: true, branch: TASK_BRANCH })
})

Then('一時ブランチに、描画した HTML のファイルが追加される', function (this: World) {
  const git = `/repos/${REPOSITORY}/git`
  const sent = (method: string, name: string): unknown => bodyOf(restRequest(this, method, `${git}/${name}`))
  const { tree } = SENT_TREE.parse(sent('POST', 'trees'))
  expectEqual('commit に追加されたファイル', tree, [{ path: 'notes.html', content: HTML }])
  const { parents } = SENT_COMMIT.parse(sent('POST', 'commits'))
  expectEqual('commit の親', parents, [HEAD_SHA])
  expectEqual('一時ブランチの更新', sent('PATCH', `refs/heads/${RENDER_BRANCH}`), { sha: RENDERED_SHA, force: false })
})

Then('操作の結果に、追加された commit と HTML のファイルの名前が入る', function (this: World) {
  const { ok, result } = pecotResult(this)
  expectEqual('結果', { ok, sha: result['sha'], files: result['files'] }, { ok: true, sha: RENDERED_SHA, files: [{ markdown: 'notes.md', html: 'notes.html' }] })
})

Then('親、子の順のスタックが 1 つ作成される', function (this: World) {
  const writes = githubOf(this).requests().filter(request => request.type === 'rest' && request.method === 'POST').map(request => bodyOf(request))
  expectEqual('スタックを作成する要求', writes, [{ pull_requests: [PARENT_PULL_REQUEST, PULL_REQUEST] }])
})

Then('GitHub App のトークンで、ボードに欄と選択肢が作成される', function (this: World) {
  const [created] = z.array(SENT_FIELD).parse(mutations(this, 'CreateProjectField'))
  expectEqual('作成された欄', created, { name: 'size', options: [{ name: 'S' }, { name: 'M' }] })
  expectEqual('使用されたトークン', [...new Set(githubOf(this).tokens())], [APP_TOKEN])
})

Then('`PECOT_ATTACH_TOKEN` の PAT で、画像が PR の本文に添付される', function (this: World) {
  const { bin } = stateOf(this)
  expectEqual('gh の呼び出し', readFakeCalls(bin, 'gh').at(-1), ['pr', 'edit', String(PULL_REQUEST), '--attach', './shot.png'])
  expectEqual('gh に渡されたトークン', [...new Set(readFakeTokens(bin, 'gh'))], [ATTACH_TOKEN])
  expectEqual('一時ブランチを読んだトークン', [...new Set(githubOf(this).tokens())], [GITHUB_TOKEN])
})

Then('操作の結果が、リポの今の設定と同じになる', function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    requireCurrentSettings(sandbox)
    return
  }
  requireSuccess(this)
  const { result } = pecotResult(this)
  const { delete_branch_on_merge, default_branch } = REPOSITORY_SETTINGS
  expectEqual('結果', { delete_branch_on_merge: result['delete_branch_on_merge'], default_branch: result['default_branch'] }, { delete_branch_on_merge, default_branch })
})

Then('リポの設定は変更されない', function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    requireSettingsUnchanged(sandbox)
    return
  }
  const writes = githubOf(this).requests().filter(request => request.type === 'graphql' || request.method !== 'GET')
  expectEqual('書き込みの要求', writes, [])
})

function requireSkill(world: World, step: string, skill: string): void {
  requireSuccess(world)
  expectEqual(`${skill} スキルを実行する prompt`, stepOf(world, step).inputs['prompt'], `/pecot-w:${skill} ${REPOSITORY}/${String(PULL_REQUEST)}`)
}

Then('w-handoff スキルが、マージされた PR を指定して実行される', function (this: World) {
  requireSkill(this, 'Hand off', 'w-handoff')
})

Then('w-pr-review スキルが、その PR を指定して実行される', function (this: World) {
  requireSkill(this, 'Review', 'w-pr-review')
})

Then('レビューの停止を知らせるコメントは、PR に投稿されない', function (this: World) {
  expectEqual('Finish の step の結果', stepOf(this, 'Finish').outcome, 'success')
  expectEqual('PR に投稿されたコメント', reviewScenarioOf(this).notices, [])
})

/**
PR がレビューされたかを、w-pr-review スキルを実行する step の結果で確認する
*/
export function requireReviewed(world: World, isReviewed: boolean): void {
  if (isReviewed) {
    requireSkill(world, 'Review', 'w-pr-review')
    return
  }
  requireSuccess(world)
  expectEqual('Review の step の結果', stepOf(world, 'Review').outcome, 'skipped')
}

function reactions(world: World): (readonly string[])[] {
  return readFakeCalls(stateOf(world).bin, 'gh').filter(call => call.some(argument => argument.endsWith('/reactions')))
}

Then('そのコメントに、eyes のリアクションが付く', function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    requireEyes(sandbox)
    return
  }
  const endpoint = `repos/${REPOSITORY}/issues/comments/${String(COMMENT_ID)}/reactions`
  expectEqual('リアクションを付ける呼び出し', reactions(this), [['api', '-X', 'POST', endpoint, '-f', 'content=eyes', '--silent']])
})

Then('そのコメントに、eyes のリアクションは付かない', function (this: World) {
  expectEqual('リアクションを付ける呼び出し', reactions(this), [])
})

Then('PR のコードは checkout されない', function (this: World) {
  expectEqual('review の job の結果', runOf(this).jobs.find(each => each.id === 'review')?.result, 'success')
  expectEqual('Checkout の step の結果', stepOf(this, 'Checkout').outcome, 'skipped')
})

Then('PR に、コメントとリアクションは追加されない', function (this: World) {
  expectEqual('リアクションを付ける呼び出し', reactions(this), [])
  expectEqual('GitHub への要求', githubOf(this).requests(), [])
})

Then('指定されたトークンの値が、ログで隠す値として GitHub に登録される', function (this: World) {
  requireSuccess(this)
  const lines = stepOf(this, SYNC_STEP).log.split('\n', 1)
  if (!lines.includes(`::add-mask::${APP_TOKEN}`)) throw new Error(`board-sync の action が、token の値をマスクしていません: ${lines.join(' / ')}`)
})
