// github-ops。公式の MCP に手の無い GitHub の操作を 1 つ行い、結果を PECOT_RESULT の 1 行で返す。
// 何を書くかは呼ぶ側（pecot-workflow の計算）が決める。この処理は渡された中身を書くか、読んだ値を返すだけにする。
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはワークフローと RUNNER_TEMP の下だけ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- GitHubClient は内部の状態を持つ */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { setSecret } from '@actions/core'
import { createAppAuth } from '@octokit/auth-app'
import { z } from 'zod'

import type { CommandIo } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { readSettingNames } from '@pecot/workflow-core/commands-shared/actions-setting-names.js'
import { kindOfFailure } from '@pecot/workflow-core/commands-shared/failure.js'
import type { FailureKind } from '@pecot/workflow-core/commands-shared/failure-kind.js'
import { createGitHubClient, requireRemainingRequests } from '@pecot/workflow-core/commands-shared/github-client.js'
import { linkIssueBranch } from '@pecot/workflow-core/commands-shared/link-branch.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { LINK_BRANCH_PARAMS, MARKDOWN_RENDER_PARAMS, NO_PARAMS, PROJECT_FIELDS_PARAMS, PROJECT_LINK_PARAMS, PROJECT_VIEW_PARAMS, PR_ATTACH_PARAMS, STACK_REGISTER_PARAMS, WORKFLOW_DOCTOR_TOKEN_PERMISSIONS } from '@pecot/workflow-core/commands-shared/github-ops-parameters.js'
import { ATTACH_LIMIT, attachNameProblem, opsFileNameProblem } from '@pecot/workflow-core/domain/attachments.js'
import type { FieldChange, FieldOption } from '@pecot/workflow-core/commands-shared/github-ops-parameters.js'
import { fieldNodesOf } from '@pecot/workflow-core/commands-shared/project-sync.js'
import { planStackRegistration } from '@pecot/workflow-core/commands-shared/stack-registration.js'
import { describeApiError } from '@pecot/workflow-core/domain/api-error-detail.js'
import type { FieldOptionInput } from '@pecot/workflow-core/domain/field-options.js'
import type { SettingList, SettingNames } from '@pecot/workflow-core/domain/workflow-template.js'
import { hasPecotActionStep, npxWorkflowMcpLines, pecotActionReferences, readTemplateVersion, WORKFLOW_TEMPLATES } from '@pecot/workflow-core/domain/workflow-template.js'
import { TransportFailure } from '@pecot/workflow-core/infra/github/client.js'
import { GitHubAPIError, GitHubNotFoundError, RateLimitStop } from '@pecot/workflow-core/infra/github/errors.js'
import { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { MutationInterval } from '@pecot/workflow-core/infra/github/mutation-interval.js'
import type { BranchHead, RepositoryInstallation, TreeEntry } from '@pecot/workflow-core/infra/github/repos.js'
import { asArray, requireNumber, requireString } from '@pecot/workflow-core/infra/github/payload.js'
import { jsonField } from '@pecot/workflow-core/domain/json.js'
import type { JsonObject } from '@pecot/workflow-core/domain/json.js'
import type { JsonValue } from '@pecot/workflow-core/domain/python-format.js'
import { runProcess } from '@pecot/workflow-core/infra/process-run.js'
import type { ProcessOptions, ProcessResult } from '@pecot/workflow-core/infra/process-run.js'
import { runGhWithRetries } from '../infra/gh-retry.js'
import { exportRateLimited, rateLimitResetOfText, rateLimitStopOf } from '../infra/rate-limit.js'
import { serverHost } from '../infra/server-host.js'

export const GITHUB_OPS_INPUT = z.strictObject({
  operation: z.string(),
  request_id: z.string(),
  params: z.string(),
  attach_token: z.string().default(''),
  has_token: z.boolean().default(true),
  client_id: z.string().default(''),
  private_key: z.string().default(''),
  registered: z.string().default(''),
})

/**
結果の行の先頭。スキルは job のログからこの行を探す
*/
export const RESULT_PREFIX = 'PECOT_RESULT'

/**
GitHub が断ったのではなく、渡された中身では書けないと action が決めたときの失敗
*/
class OperationRefused extends Error {
  constructor(readonly kind: FailureKind, message: string) {
    super(message)
  }
}

interface OperationContext {
  readonly client: GitHubClient
  /**
  すべてのクライアントと gh pr edit が共有する、変更の要求の間隔
  */
  readonly mutationInterval: MutationInterval
  readonly owner: string
  readonly repository: string
  readonly workspace: string
  /**
  pr-attach が gh にだけ渡す fine-grained PAT。無ければ空
  */
  readonly attachToken: string
  /**
  token の input があるか。無ければ workflow-doctor は名前の一覧を読まない
  */
  readonly hasToken: boolean
  /**
  workflow-doctor が App の JWT を作る Client ID と秘密鍵。無ければ空
  */
  readonly app: { readonly clientId: string, readonly privateKey: string }
  /**
  ワークフローが式で書いた、secret と variable の登録の有無の JSON。無ければ空
  */
  readonly registered: string
  /**
  action のログに 1 行を書く
  */
  readonly log: (line: string) => void
  readonly output: Output
}

interface Operation<Schema extends z.ZodType> {
  readonly params: Schema
  readonly run: (parameters: z.output<Schema>, context: OperationContext) => Promise<JsonValue>
}

function operation<Schema extends z.ZodType>(parameters: Schema, run: Operation<Schema>['run']): Operation<Schema> {
  return { params: parameters, run }
}

// レート制限の残りを確認してから run を実行する。確認する順序か対象が異なる workflow-doctor と pr-attach は、処理の中で確認する
function afterRemainingCheck<Parameters>(run: (parameters: Parameters, context: OperationContext) => Promise<JsonValue>): typeof run {
  return async (parameters, context) => {
    await requireRemainingRequests(context.client)
    return await run(parameters, context)
  }
}

const DEFAULT_COLOR = 'GRAY'

// link-branch

async function linkBranch(parameters: Readonly<{ issue: number, branch: string, base?: string | undefined }>, context: OperationContext): Promise<JsonValue> {
  const { client, owner, repository } = context
  const { issue, branch, base, sha } = await linkIssueBranch(client, { owner, repository, ...parameters })
  return { issue, branch, base, sha }
}

// stack-register

async function registerStack(parameters: Readonly<{ pr: number, parent_pr: number }>, context: OperationContext): Promise<JsonValue> {
  const { client, owner, repository } = context
  const parentStack = await client.getStackOfPullRequest(owner, repository, parameters.parent_pr)
  const childStack = await client.getStackOfPullRequest(owner, repository, parameters.pr)
  const plan = planStackRegistration(parameters.parent_pr, parameters.pr, parentStack, childStack)
  switch (plan.kind) {
    case 'conflict': {
      throw new OperationRefused('order-conflict', plan.reason)
    }
    case 'already': {
      return { change: 'unchanged', number: plan.stack.number, pull_requests: [...plan.stack.pullRequests] }
    }
    case 'create': {
      const created = await client.createStack(owner, repository, plan.pullRequests)
      return { change: 'created', number: created.number, pull_requests: [...created.pullRequests] }
    }
    case 'add': {
      const added = await client.addToStack(owner, repository, plan.stackNumber, plan.pullRequests)
      return { change: 'added', number: added.number, pull_requests: [...added.pullRequests] }
    }
  }
}

// project-fields

interface BoardFields {
  readonly projectId: string
  readonly fields: readonly JsonObject[]
}

async function readBoardFields(client: GitHubClient, owner: string, project: number): Promise<BoardFields> {
  const info = await client.getProjectFields(owner, project)
  if (info === undefined) throw new GitHubNotFoundError(`project not found: ${owner} #${String(project)}`)
  const fields = fieldNodesOf(info).filter((field): field is JsonObject => typeof jsonField(field, 'name') === 'string')
  return { projectId: requireString(info['id'], 'projectV2.id'), fields }
}

function fieldNamed(fields: readonly JsonObject[], name: string): JsonObject {
  const found = fields.find(field => field['name'] === name)
  if (found === undefined) throw new GitHubNotFoundError(`field not found on the board: ${name}`)
  return found
}

/**
渡した選択肢に、名前の合う既存の選択肢の ID・色・説明を引き継ぐ。ID を外すと選択肢が作り直され、カードの値が消える
*/
export function mergeOptions(existing: readonly JsonValue[], given: readonly FieldOption[]): readonly FieldOptionInput[] {
  return given.map((option) => {
    const current = existing.find(item => jsonField(item, 'name') === option.name)
    const id = jsonField(current, 'id')
    const color = option.color ?? jsonField(current, 'color')
    const description = option.description ?? jsonField(current, 'description')
    return {
      ...typeof id === 'string' && { id },
      name: option.name,
      color: typeof color === 'string' ? color : DEFAULT_COLOR,
      description: typeof description === 'string' ? description : '',
    }
  })
}

async function applyFieldChange(client: GitHubClient, owner: string, project: number, change: FieldChange): Promise<void> {
  const board = await readBoardFields(client, owner, project)
  const findField = async (name: string): Promise<JsonObject | undefined> => {
    const { fields } = await readBoardFields(client, owner, project)
    return fields.find(field => field['name'] === name)
  }
  switch (change.action) {
    case 'create': {
      if (board.fields.some(field => field['name'] === change.name)) throw new OperationRefused('already-exists', `field already exists on the board: ${change.name}`)
      await client.createProjectField(board.projectId, change.name, mergeOptions([], change.options), async () => await findField(change.name))
      return
    }
    case 'rename': {
      await client.renameProjectField(requireString(fieldNamed(board.fields, change.name)['id'], 'field.id'), change.to, async () => await findField(change.to))
      return
    }
    case 'delete': {
      const field = fieldNamed(board.fields, change.name)
      await client.deleteProjectField(requireString(field['id'], 'field.id'), async () => (await findField(change.name) === undefined ? field : undefined))
      return
    }
    case 'set-options': {
      const field = fieldNamed(board.fields, change.name)
      if (!Array.isArray(field['options'])) throw new OperationRefused('invalid-input', `field is not a single select field: ${change.name}`)
      await client.updateProjectFieldOptions(requireString(field['id'], 'field.id'), mergeOptions(asArray(field['options']), change.options))
    }
  }
}

function fieldSummary(field: JsonObject): JsonValue {
  const options = field['options']
  return {
    name: requireString(field['name'], 'field.name'),
    id: requireString(field['id'], 'field.id'),
    ...Array.isArray(options) && { options: asArray(options).map(option => ({ name: requireString(jsonField(option, 'name'), 'option.name'), id: requireString(jsonField(option, 'id'), 'option.id') })) },
  }
}

async function changeProjectFields(parameters: Readonly<{ project: number, changes: readonly FieldChange[] }>, context: OperationContext): Promise<JsonValue> {
  const { client, owner } = context
  // 1 つ書くたびに読み直し、次の変更が前の変更の後の欄を名前で引けるようにする
  for (const change of parameters.changes) await applyFieldChange(client, owner, parameters.project, change)
  const after = await readBoardFields(client, owner, parameters.project)
  return { project: parameters.project, applied: parameters.changes.length, fields: after.fields.map(field => fieldSummary(field)) }
}

// project-view

async function createProjectView(parameters: Readonly<{ project: number, name: string, column: string, row: string }>, context: OperationContext): Promise<JsonValue> {
  const { client, owner } = context
  const target = await client.getProjectViewTarget(owner, parameters.project)
  const existing = target.views.find(view => view.name === parameters.name)
  if (existing !== undefined) return { created: false, number: existing.number, url: `${target.url}/views/${String(existing.number)}` }
  const databaseId = (name: string): number => {
    const id = target.fieldDatabaseIds.get(name)
    if (id === undefined) throw new GitHubNotFoundError(`single select field not found on the board: ${name}`)
    return id
  }
  const view = await client.createProjectView(target, { name: parameters.name, layout: 'board', vertical_group_by: [databaseId(parameters.column)], group_by: [databaseId(parameters.row)] })
  const number = requireNumber(view['number'], 'view.number')
  const url = view['html_url']
  return { created: true, number, url: typeof url === 'string' ? url : `${target.url}/views/${String(number)}` }
}

// project-link

async function linkProject(parameters: Readonly<{ project: number, repo?: string | undefined }>, context: OperationContext): Promise<JsonValue> {
  const { client, owner, repository } = context
  const [repositoryOwner = owner, repositoryName = repository] = parameters.repo?.split('/') ?? []
  const result = await client.linkRepositoryToProject(owner, parameters.project, repositoryOwner, repositoryName)
  // linkRepositoryToProject は断られても例外にしないので、ここで失敗にする
  if (result.status === 'failed') throw new OperationRefused('github-api', result.detail)
  return { project: parameters.project, repo: `${repositoryOwner}/${repositoryName}`, status: result.status }
}

// repo-settings

async function readRepositorySettings(_parameters: Readonly<Record<string, never>>, context: OperationContext): Promise<JsonValue> {
  const { client, owner, repository } = context
  const settings = await client.getRepositorySettings(owner, repository)
  // merge の設定は contents: write の無い token では返らない。値の無い成功にせず、token の不足として返す
  if (settings.deleteBranchOnMerge === undefined) throw new OperationRefused('github-auth', 'delete_branch_on_merge was not returned; the token needs contents: write')
  return {
    delete_branch_on_merge: settings.deleteBranchOnMerge,
    default_branch: settings.defaultBranch,
    ...settings.ownerType !== undefined && { owner_type: settings.ownerType },
  }
}

// workflow-doctor

function settingListOf(list: Readonly<SettingList>): JsonValue {
  return { names: [...list.names].toSorted((left, right) => left.localeCompare(right)), complete: list.complete }
}

function installedWorkflow(workspace: string, destination: string): JsonValue {
  const file = path.join(workspace, destination)
  if (!existsSync(file)) return { path: destination, present: false }
  const text = readFileSync(file, 'utf8')
  const version = readTemplateVersion(text)
  return {
    path: destination,
    present: true,
    ...version !== undefined && { template: version.name, version: version.version },
    has_pecot_action_step: hasPecotActionStep(text),
    pecot_actions: pecotActionReferences(text).map(reference => ({ action: reference.action, tag: reference.tag })),
    npx_lines: [...npxWorkflowMcpLines(text)],
  }
}

const REGISTERED_NAMES = z.record(z.string(), z.boolean())
const REGISTERED = z.strictObject({ secrets: REGISTERED_NAMES, variables: REGISTERED_NAMES })
const UNREAD_NAMES: SettingNames = { secrets: { names: new Set(), complete: false }, variables: { names: new Set(), complete: false } }

function registeredOf(text: string): z.output<typeof REGISTERED> | undefined {
  if (text.trim() === '') return undefined
  const json = parseJson(text)
  const parsed = REGISTERED.safeParse(json.ok ? json.value : undefined)
  if (!parsed.success) throw new OperationRefused('invalid-input', 'registered is not a JSON object of the form {"secrets": {"NAME": true}, "variables": {"NAME": false}}')
  return parsed.data
}

// App の JWT のクライアント。JWT は runner の中で署名し、GitHub に送るのは JWT だけ
async function appClientOf(context: OperationContext): Promise<GitHubClient> {
  const { token } = await createAppAuth({ appId: context.app.clientId, privateKey: context.app.privateKey })({ type: 'app' })
  return new GitHubClient({ host: serverHost(), token, bearer: true, mutationInterval: context.mutationInterval, diagnostics: context.output, signal: context.output.signal })
}

type Read<Value> = { readonly ok: true, readonly value: Value } | { readonly ok: false, readonly error: unknown }

// レート制限のエラーは、残りの要求を送信しないように、そのまま投げる
async function attempt<Value>(read: () => Promise<Value>): Promise<Read<Value>> {
  try {
    return { ok: true, value: await read() }
  }
  catch (error: unknown) {
    if (error instanceof RateLimitStop) throw error
    return { ok: false, error }
  }
}

// インストールのトークンを発行して名前の一覧を読み、読んだ後にトークンを失効させる。レート制限のエラーの後は、失効の要求も送信しない。トークンは、このリポと 2 つの権限だけに届く
async function readSettingNamesWithAppToken(appClient: GitHubClient, installationId: number, context: OperationContext): Promise<Read<SettingNames>> {
  const { owner, repository, mutationInterval, output } = context
  const issued = await attempt(async () => await appClient.createInstallationToken(installationId, [repository], WORKFLOW_DOCTOR_TOKEN_PERMISSIONS))
  if (!issued.ok) return issued
  setSecret(issued.value)
  const namesClient = new GitHubClient({ host: serverHost(), token: issued.value, bearer: true, mutationInterval, diagnostics: output, signal: output.signal })
  const warnNotRevoked = (error: unknown): void => {
    output.warning(`the token that read the names of the secrets and variables was not revoked: ${failureOf(error).message}`)
  }
  try {
    await requireRemainingRequests(namesClient)
    const names = await attempt(async () => await readSettingNames(namesClient, owner, repository))
    const revoked = await attempt(async () => {
      await namesClient.revokeInstallationToken()
    })
    if (!revoked.ok) warnNotRevoked(revoked.error)
    return names
  }
  catch (error: unknown) {
    warnNotRevoked(error)
    throw error
  }
}

// 名前の一覧は、token の入力があればそのトークンで読む。無ければ、App の鍵から発行したトークンを使う
async function readNames(context: OperationContext, appClient: Read<GitHubClient> | undefined, installation: Read<RepositoryInstallation> | undefined): Promise<Read<SettingNames> | undefined> {
  const { client, owner, repository } = context
  if (context.hasToken) return await attempt(async () => await readSettingNames(client, owner, repository))
  if (appClient === undefined || installation === undefined) return undefined
  if (!appClient.ok) return appClient
  if (!installation.ok) return installation
  return await readSettingNamesWithAppToken(appClient.value, installation.value.id, context)
}

// 名前の一覧とインストールの権限は別々に読み、片方が失敗しても他方を返す
async function readWorkflowSetup(_parameters: Readonly<Record<string, never>>, context: OperationContext): Promise<JsonValue> {
  const { owner, repository, workspace } = context
  const registered = registeredOf(context.registered)
  if (context.hasToken) await requireRemainingRequests(context.client)
  const hasApp = context.app.clientId !== '' && context.app.privateKey !== ''
  const appClient = hasApp ? await attempt(async () => await appClientOf(context)) : undefined
  const installation = appClient?.ok === true ? await attempt(async () => await appClient.value.getRepositoryInstallation(owner, repository)) : appClient
  const names = await readNames(context, appClient, installation)
  if (registered === undefined && names?.ok === false && installation?.ok !== true) throw names.error
  if (names?.ok === false && !context.hasToken) context.log(`workflow-doctor: the names of the secrets and variables were not read: ${failureOf(names.error).message.replaceAll(/\s*\n\s*/gu, ' ')}`)
  const listed = names?.ok === true ? names.value : UNREAD_NAMES
  return {
    secrets: settingListOf(listed.secrets),
    variables: settingListOf(listed.variables),
    workflows: WORKFLOW_TEMPLATES.map(template => installedWorkflow(workspace, template.destination)),
    ...registered !== undefined && { registered },
    ...installation?.ok === true && { installation: { permissions: installation.value.permissions } },
    ...installation?.ok === false && { installation_error: failureOf(installation.error).message },
  }
}

// pr-attach・markdown-render の一時ブランチ

const ATTACH_PREFIX = 'pecot-attach/'
const RENDER_PREFIX = 'pecot-render/'
// どちらの operation も、両方の一時ブランチを掃除する。クラウドのセッションからは一時ブランチを消せないため
const OPS_BRANCH_PREFIXES: readonly string[] = [ATTACH_PREFIX, RENDER_PREFIX]
const STALE_MILLISECONDS = 24 * 60 * 60 * 1000
const SYMLINK_MODE = '120000'
const UNPROCESSABLE = 422
// 拡張子が .md なので、載せる画像の名前と重ならない
const ATTACH_BODY = 'pecot-attach-body.md'

// Claude Code のクラウドのセッションは、相対パスを指す画像の記法の先頭の感嘆符を落として保存する。載せる画像を指すリンクを画像の記法に戻す
function restoreImageMarks(body: string, names: readonly string[]): string {
  const targets = new Set(names.map(name => `./${name}`))
  return body.replaceAll(/(!?)\[([^\]\n]*)\]\((\.\/[\w.-]+)\)/gu, (match, mark: string, alt: string, target: string) => mark === '' && targets.has(target) ? `![${alt}](${target})` : match)
}

function attachEntryProblem(entry: Readonly<TreeEntry>): string | undefined {
  return entry.type !== 'blob' || entry.mode === SYMLINK_MODE ? `${entry.path} is not a file` : attachNameProblem(entry.path)
}

async function readAttachEntries(client: GitHubClient, owner: string, repository: string, head: Readonly<BranchHead>): Promise<readonly TreeEntry[]> {
  const entries = await client.getTreeEntries(owner, repository, head.sha)
  if (entries.length === 0) throw new OperationRefused('invalid-input', `${head.name} has no file`)
  if (entries.length > ATTACH_LIMIT) throw new OperationRefused('invalid-input', `${head.name} has ${String(entries.length)} entries; gh attaches at most ${String(ATTACH_LIMIT)}`)
  const problems = entries.map(entry => attachEntryProblem(entry)).filter(problem => problem !== undefined)
  if (problems.length > 0) throw new OperationRefused('invalid-input', `${head.name} has entries that cannot be attached: ${problems.join('; ')}`)
  return entries
}

interface OpsBranches {
  /**
  渡されたブランチの先頭。無ければ undefined
  */
  readonly head: BranchHead | undefined
  readonly deleted: readonly string[]
}

// 残った一時ブランチのうち、渡されたブランチのほかで古いものを消す。ほかの実行が先に消していた（422）ものは数えない
async function deleteStaleOpsBranches(client: GitHubClient, owner: string, repository: string, branch: string): Promise<OpsBranches> {
  let head: BranchHead | undefined
  const deleted: string[] = []
  for (const prefix of OPS_BRANCH_PREFIXES) {
    const heads = await client.listBranchesWithPrefix(owner, repository, prefix)
    for (const item of heads) {
      if (item.name === branch) {
        head = item
        continue
      }
      if (Date.now() - Date.parse(await client.getCommitDate(owner, repository, item.sha)) <= STALE_MILLISECONDS) continue
      try {
        await client.deleteBranch(owner, repository, item.name)
        deleted.push(item.name)
      }
      catch (error: unknown) {
        if (!(error instanceof GitHubAPIError && error.statusCode === UNPROCESSABLE)) throw error
      }
    }
  }
  return { head, deleted }
}

function runnerTemporary(): string {
  const directory = process.env['RUNNER_TEMP']?.trim() ?? ''
  if (directory === '') throw new OperationRefused('invalid-input', 'RUNNER_TEMP is not set; run this action in a GitHub Actions job')
  return directory
}

// gh が PAT の期限切れか権限の不足を返したら、secret の更新か権限の確認を案内する
function ghFailure(command: string, exitCode: number | null, stderr: string): OperationRefused {
  const message = `${command} failed (exit ${String(exitCode)}): ${stderr.trim()}`
  if (stderr.includes('HTTP 401')) return new OperationRefused('github-auth', `${message}\nthe token is expired or revoked; update the secret PECOT_ATTACH_TOKEN with a new fine-grained personal access token`)
  if (stderr.includes('attaching files requires write access to the repository')) return new OperationRefused('github-auth', `${message}\ncheck the permissions of the personal access token in the secret PECOT_ATTACH_TOKEN: Contents and Pull requests need Read and write`)
  return new OperationRefused('github-api', message)
}

// gh に渡す環境変数。リポは GH_REPO で渡す
function attachEnvironment(context: OperationContext): Readonly<Record<string, string | undefined>> {
  const host = serverHost()
  // interface-env: none
  return { ...process.env, GH_TOKEN: context.attachToken, GH_HOST: host, GH_REPO: `${host}/${context.owner}/${context.repository}`, GH_PROMPT_DISABLED: '1' }
}

function oneLine(text: string): string {
  return text.trim().replaceAll(/\s*\n\s*/gu, ' ')
}

// gh の標準出力を返す。レート制限のエラーは、gh の標準エラーを警告に出力してから RateLimitStop にする
function outputOf(name: string, result: Readonly<ProcessResult>, output: Output): string {
  if (result.exitCode === 0) return result.stdout
  const stop = rateLimitStopOf(result.stderr, Date.now())
  if (stop !== undefined) {
    output.warning(`${name} failed (exit ${String(result.exitCode)}): ${oneLine(result.stderr)}`)
    throw stop
  }
  throw ghFailure(name, result.exitCode, result.stderr)
}

async function readPullRequestBody(pullRequest: string, options: Readonly<ProcessOptions>, output: Output): Promise<string> {
  const result = await runGhWithRetries(async () => await runProcess('gh', ['pr', 'view', pullRequest, '--json', 'body', '--jq', '.body'], options))
  return outputOf('gh pr view', result, output).replace(/\n$/u, '')
}

// PAT のレート制限の残りを確認する。レート制限が無効の GHES は 404 を返すので、残りを読めなければ続ける
async function requireRemainingAttachRequests(context: OperationContext): Promise<void> {
  const result = await runGhWithRetries(async () => await runProcess('gh', ['api', 'rate_limit'], { env: attachEnvironment(context) }))
  if (result.exitCode !== 0) {
    const stop = rateLimitStopOf(result.stderr, Date.now())
    if (stop !== undefined) throw stop
    return
  }
  const reset = rateLimitResetOfText(result.stdout)
  if (reset !== undefined) throw new RateLimitStop(reset, true)
}

// job の再実行か。再実行では、前の実行が添付した画像を重複して添付しない
function isRerun(): boolean {
  return Number(process.env['GITHUB_RUN_ATTEMPT'] ?? '1') > 1
}

// gh は、添付した画像の参照を ./<名前> から URL に置き換える。./<名前> が残る画像だけが、まだ添付していないと分かる
function referencedNames(body: string, names: readonly string[]): readonly string[] {
  const references = new Set(Array.from(body.matchAll(/(?<![\w./-])\.\/([\w.-]+)/gu), match => match[1]))
  return names.filter(name => references.has(name))
}

async function uploadAttachments(parameters: Readonly<{ pr: number, branch: string }>, context: OperationContext, head: Readonly<BranchHead>): Promise<readonly string[]> {
  const { client, owner, repository, output } = context
  if (context.attachToken === '') throw new OperationRefused('github-auth', 'attach-token is empty; set a fine-grained personal access token as the secret PECOT_ATTACH_TOKEN')
  const temporary = runnerTemporary()
  const entries = await readAttachEntries(client, owner, repository, head)
  const directory = mkdtempSync(path.join(temporary, 'pecot-attach-'))
  try {
    for (const entry of entries) writeFileSync(path.join(directory, entry.path), await client.getBlobBytes(owner, repository, entry.sha))
    // gh は本文の ./<名前> を cwd から解くので、画像のディレクトリで起こす
    const options = { cwd: directory, env: attachEnvironment(context) }
    const pullRequest = String(parameters.pr)
    const current = await readPullRequestBody(pullRequest, options, output)
    const all = entries.map(entry => entry.path)
    const restored = restoreImageMarks(current, all)
    const names = isRerun() ? referencedNames(restored, all) : all
    const skipped = all.filter(name => !names.includes(name))
    if (skipped.length > 0) output.warning(`not attached on this re-run, because the PR body has no ./<name> reference to them: ${skipped.join(', ')}; check that the PR shows each of them`)
    if (restored !== current) writeFileSync(path.join(directory, ATTACH_BODY), restored)
    // 1 回に 1 件だけ添付する。まとめて渡すと、レート制限のエラーの後に gh が本文の更新の要求を送信する
    for (const [index, name] of names.entries()) {
      const bodyArguments = index === 0 && restored !== current ? ['--body-file', `./${ATTACH_BODY}`] : []
      const edit = async (): Promise<ProcessResult> => await runProcess('gh', ['pr', 'edit', pullRequest, ...bodyArguments, '--attach', `./${name}`], options)
      // 本文に参照が無かった画像は、添付が完了したかを判定できないので再送しない
      const isReferenced = referencedNames(restored, [name]).length > 0
      const isAttached = async (): Promise<boolean> => referencedNames(await readPullRequestBody(pullRequest, options, output), [name]).length === 0
      await context.mutationInterval.run(async () => outputOf('gh pr edit', isReferenced ? await runGhWithRetries(edit, isAttached) : await edit(), output))
    }
    return names
  }
  finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

interface AttachResult {
  readonly files: readonly string[]
  /**
  古いブランチのうち、消したもの
  */
  readonly stale: readonly string[]
}

async function attachFromBranch(parameters: Readonly<{ pr: number, branch: string }>, context: OperationContext): Promise<AttachResult> {
  const { client, owner, repository } = context
  await requireRemainingRequests(client)
  if (context.attachToken !== '') await requireRemainingAttachRequests(context)
  const { head, deleted } = await deleteStaleOpsBranches(client, owner, repository, parameters.branch)
  if (head === undefined) throw new GitHubNotFoundError(`branch not found: ${parameters.branch}`)
  return { files: await uploadAttachments(parameters, context, head), stale: deleted }
}

// レート制限のエラーの後は、一時ブランチの削除の要求も送信しない。job の再実行が、残りの画像を添付して削除する
async function attachToPullRequest(parameters: Readonly<{ pr: number, branch: string }>, context: OperationContext): Promise<JsonValue> {
  const { client, owner, repository, output } = context
  let attached: Read<AttachResult> | undefined
  try {
    attached = await attempt(async () => await attachFromBranch(parameters, context))
    // 成否にかかわらず渡されたブランチを消す
    const deleted = await attempt(async () => {
      await client.deleteBranch(owner, repository, parameters.branch)
    })
    if (!attached.ok) throw attached.error
    if (!deleted.ok) throw deleted.error
    return { pr: parameters.pr, files: [...attached.value.files], deleted_branches: [...attached.value.stale, parameters.branch] }
  }
  catch (error: unknown) {
    if (error instanceof RateLimitStop) {
      exportRateLimited()
      output.warning(`the temporary branch ${parameters.branch} was not deleted: ${error.message}`)
    }
    // 先の失敗があれば、そちらを返す
    throw attached?.ok === false ? attached.error : error
  }
}

// markdown-render

const RENDER_EXTENSION = '.md'
const RENDER_LIMIT = 50
const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true })

function renderEntryProblem(entry: Readonly<TreeEntry>): string | undefined {
  if (entry.type !== 'blob' || entry.mode === SYMLINK_MODE) return `${entry.path} is not a file`
  const problem = opsFileNameProblem(entry.path)
  if (problem !== undefined) return problem
  return path.extname(entry.path) === RENDER_EXTENSION ? undefined : `${entry.path} is not a ${RENDER_EXTENSION} file`
}

async function readRenderEntries(client: GitHubClient, owner: string, repository: string, head: Readonly<BranchHead>): Promise<readonly TreeEntry[]> {
  const entries = await client.getTreeEntries(owner, repository, head.sha)
  if (entries.length === 0) throw new OperationRefused('invalid-input', `${head.name} has no file`)
  if (entries.length > RENDER_LIMIT) throw new OperationRefused('invalid-input', `${head.name} has ${String(entries.length)} entries; markdown-render renders at most ${String(RENDER_LIMIT)}`)
  const problems = entries.map(entry => renderEntryProblem(entry)).filter(problem => problem !== undefined)
  if (problems.length > 0) throw new OperationRefused('invalid-input', `${head.name} has entries that cannot be rendered: ${problems.join('; ')}`)
  return entries
}

function decodeMarkdown(name: string, bytes: Readonly<Uint8Array>): string {
  try {
    return UTF8_DECODER.decode(bytes)
  }
  catch {
    throw new OperationRefused('invalid-input', `${name} is not UTF-8`)
  }
}

// 渡されたブランチは消さない。エージェントが描いた HTML を後で fetch する
async function renderMarkdownBranch(parameters: Readonly<{ branch: string }>, context: OperationContext): Promise<JsonValue> {
  const { client, owner, repository } = context
  const { head, deleted } = await deleteStaleOpsBranches(client, owner, repository, parameters.branch)
  if (head === undefined) throw new GitHubNotFoundError(`branch not found: ${parameters.branch}`)
  const entries = await readRenderEntries(client, owner, repository, head)
  const rendered: { readonly markdown: string, readonly html: string, readonly content: string }[] = []
  for (const entry of entries) {
    const text = decodeMarkdown(entry.path, await client.getBlobBytes(owner, repository, entry.sha))
    rendered.push({ markdown: entry.path, html: `${entry.path.slice(0, -RENDER_EXTENSION.length)}.html`, content: await client.renderMarkdown(owner, repository, text) })
  }
  const message = `markdown-render ${parameters.branch.slice(RENDER_PREFIX.length)} [skip ci]`
  const sha = await client.commitFiles(owner, repository, parameters.branch, head.sha, rendered.map(file => ({ path: file.html, content: file.content })), message)
  return { branch: parameters.branch, sha, files: rendered.map(file => ({ markdown: file.markdown, html: file.html })), deleted_branches: [...deleted] }
}

/**
operation の一覧。鍵はワークフローの choice と同じ順にする
*/
export const OPERATIONS = {
  'link-branch': operation(LINK_BRANCH_PARAMS, afterRemainingCheck(linkBranch)),
  'stack-register': operation(STACK_REGISTER_PARAMS, afterRemainingCheck(registerStack)),
  'project-fields': operation(PROJECT_FIELDS_PARAMS, afterRemainingCheck(changeProjectFields)),
  'project-view': operation(PROJECT_VIEW_PARAMS, afterRemainingCheck(createProjectView)),
  'project-link': operation(PROJECT_LINK_PARAMS, afterRemainingCheck(linkProject)),
  'repo-settings': operation(NO_PARAMS, afterRemainingCheck(readRepositorySettings)),
  'workflow-doctor': operation(NO_PARAMS, readWorkflowSetup),
  'pr-attach': operation(PR_ATTACH_PARAMS, attachToPullRequest),
  'markdown-render': operation(MARKDOWN_RENDER_PARAMS, afterRemainingCheck(renderMarkdownBranch)),
} satisfies Record<string, Operation<z.ZodType>>

type OperationName = keyof typeof OPERATIONS

function isOperationName(name: string): name is OperationName {
  return Object.hasOwn(OPERATIONS, name)
}

interface Failure {
  readonly kind: FailureKind
  readonly message: string
}

function invalidInput(message: string): Failure {
  return { kind: 'invalid-input', message }
}

function failureOf(error: unknown): Failure {
  if (error instanceof OperationRefused) return { kind: error.kind, message: error.message }
  if (error instanceof TransportFailure) return { kind: 'github-api', message: error.message }
  if (error instanceof GitHubAPIError) return { kind: kindOfFailure(error), message: describeApiError(error) }
  return { kind: kindOfFailure(error), message: error instanceof Error ? error.message : String(error) }
}

function parseJson(text: string): { readonly ok: true, readonly value: unknown } | { readonly ok: false } {
  try {
    const value: unknown = JSON.parse(text)
    return { ok: true, value }
  }
  catch {
    return { ok: false }
  }
}

function repositoryOf(): readonly [string, string] | undefined {
  const [owner, repository, ...rest] = (process.env['GITHUB_REPOSITORY'] ?? '').split('/')
  return owner === undefined || owner === '' || repository === undefined || repository === '' || rest.length > 0 ? undefined : [owner, repository]
}

type Outcome = { readonly ok: true, readonly result: JsonValue } | { readonly ok: false, readonly error: Failure }

async function perform(input: Readonly<z.output<typeof GITHUB_OPS_INPUT>>, io: CommandIo): Promise<Outcome> {
  if (!isOperationName(input.operation)) return { ok: false, error: invalidInput(`unknown operation: ${input.operation} (choose one of ${Object.keys(OPERATIONS).join(', ')})`) }
  const parsedJson = parseJson(input.params === '' ? '{}' : input.params)
  if (!parsedJson.ok) return { ok: false, error: invalidInput('params is not JSON') }
  const selected: Operation<z.ZodType> = OPERATIONS[input.operation]
  const parameters = selected.params.safeParse(parsedJson.value)
  if (!parameters.success) return { ok: false, error: invalidInput(`invalid params for ${input.operation}: ${z.prettifyError(parameters.error)}`) }
  const repository = repositoryOf()
  if (repository === undefined) return { ok: false, error: invalidInput('GITHUB_REPOSITORY is not owner/repo') }
  const output = createOutput(false, io)
  const mutationInterval = new MutationInterval()
  const client = createGitHubClient(output, serverHost(), { mutationInterval })
  const context: OperationContext = {
    client,
    mutationInterval,
    owner: repository[0],
    repository: repository[1],
    workspace: process.env['GITHUB_WORKSPACE'] ?? process.cwd(),
    attachToken: input.attach_token,
    hasToken: input.has_token,
    app: { clientId: input.client_id, privateKey: input.private_key },
    registered: input.registered,
    log: (line) => {
      io.stderr(`${line}\n`)
    },
    output,
  }
  try {
    return { ok: true, result: await selected.run(parameters.data, context) }
  }
  catch (error: unknown) {
    if (error instanceof RateLimitStop) exportRateLimited()
    return { ok: false, error: failureOf(error) }
  }
}

/**
operation を 1 つ行い、成否にかかわらず PECOT_RESULT の行を 1 つ出す。失敗なら 1 を返して step を失敗にする
*/
export async function runGithubOps(input: Readonly<z.output<typeof GITHUB_OPS_INPUT>>, io: CommandIo): Promise<number> {
  const outcome = await perform(input, io)
  const line = outcome.ok
    ? { operation: input.operation, request_id: input.request_id, ok: true, result: outcome.result }
    : { operation: input.operation, request_id: input.request_id, ok: false, error: outcome.error }
  io.stdout(`${RESULT_PREFIX} ${JSON.stringify(line)}\n`)
  if (outcome.ok) return 0
  io.stderr(`error: ${outcome.error.message}\n`)
  return 1
}
