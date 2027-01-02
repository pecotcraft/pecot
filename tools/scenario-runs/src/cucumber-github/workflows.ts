/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは実行のディレクトリ・子の作業ディレクトリ・リポの中 */
import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'

import { After, Given, Then, When } from '@cucumber/cucumber'
import { parse } from 'yaml'

import type { AssertWorld } from '../cucumber/assert/world.js'
import { unmetMergeConditions, unmetOpenConditions } from '../domain/merge-runs.js'
import type { CreatedItem } from '../domain/stream.js'
import { failedStepLogs, jobLog, jobsOfRun, withoutRunnerCommands } from '../infra/run-logs.js'
import type { Job } from '../infra/run-logs.js'
import { retryGitRemote } from '../infra/git-remote.js'
import { githubOpsRuns, isProjectLinked, isStackRegistered, unexpectedOperations } from '../infra/github-ops-runs.js'
import type { OpsRun, OpsRuns } from '../infra/github-ops-runs.js'
import { githubRequests } from '../infra/github-requests.js'
import { mergePull } from '../infra/pull-merge.js'
import { readRepositorySettings, requireSameSettings } from '../infra/repository-settings.js'
import type { RepositorySettings } from '../infra/repository-settings.js'
import { closeCreated } from '../infra/sandbox-snapshot.js'
import { requireSandboxGhCall } from '../infra/sandbox-target.js'
import type { SandboxTarget } from '../infra/sandbox-target.js'
import type { Completed } from '../infra/server-error.js'
import { describeRuns, listRuns } from '../infra/workflow-runs.js'
import type { WorkflowRun } from '../infra/workflow-runs.js'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..')
const MINUTE = 60 * 1000
const POLL = 20 * 1000
const RUN_MINUTES = 45
const THEN_TIMEOUT = (RUN_MINUTES + 5) * MINUTE
/**
PR をマージする step の上限。2 回分のマージの待機（40 分）と、作成し直した PR の同期の完了の待機を含む
*/
export const MERGE_TIMEOUT = (40 + RUN_MINUTES + 5) * MINUTE
const WORKFLOW_DIRECTORY = '.github/workflows'
// 最新の Issue の番号に足す数。Scenario の実行の間に作成される Issue と PR の番号と重ならない大きさにする
const UNUSED_NUMBER_DISTANCE = 100_000
/**
1 ピクセルの PNG（base64）
*/
export const ONE_PIXEL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
// Markdown の画像の記法の先頭の文字。文の規則が文字列の感嘆符を止めるため、符号位置で書く
const IMAGE_MARK = String.fromCodePoint(0x21)

type Json = Readonly<Record<string, unknown>>

interface Cleanup {
  readonly name: string
  readonly run: () => Promise<void>
}

// 利用者の操作が開始する実行。Then は、操作より後に開始した実行の終わりを待つ
interface Operation {
  readonly workflow: string
  readonly event: string
  readonly startedAt: number
  readonly isMerge: boolean
  runs: readonly WorkflowRun[] | undefined
}

interface Comment {
  readonly id: number
  readonly login: string
  readonly isBot: boolean
  readonly body: string
}

/**
pecot-actions のワークフロー・フック・導入の確かめが、1 つの Scenario の間に持つ状態
*/
interface WorkflowState {
  readonly requestId: string
  readonly cleanups: Cleanup[]
  readonly environment: Map<string, string | undefined>
  readonly numbers: Map<string, number>
  // PR を準備した Given の処理。マージのやり直しで、同じ順に実行する
  readonly preparations: (() => Promise<void>)[]
  // 同時に開始したボードの同期の、契機ごとの実行の ID
  readonly syncs: Map<string, readonly number[]>
  // 最後に配置したワークフローの、名前・内容・ref
  installed: { readonly name: string, readonly content: string, readonly ref: string } | undefined
  operation: Operation | undefined
  // 起動した pecot-github-ops.yml の操作
  ops: OpsRuns | undefined
  opsRuns: readonly OpsRun[]
  // 操作を起動する前の、リポジトリの設定
  settings: RepositorySettings | undefined
  // PR を作成するブランチと、PR の題
  proposal: { readonly branch: string, readonly title: string } | undefined
  branch: string | undefined
}

const states = new WeakMap<AssertWorld, WorkflowState>()

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function stateOf(world: AssertWorld): WorkflowState {
  const existing = states.get(world)
  if (existing !== undefined) return existing
  const state: WorkflowState = {
    requestId: `cuj-${randomBytes(4).toString('hex')}`,
    cleanups: [],
    environment: new Map(),
    numbers: new Map(),
    preparations: [],
    syncs: new Map(),
    installed: undefined,
    operation: undefined,
    ops: undefined,
    opsRuns: [],
    settings: undefined,
    proposal: undefined,
    branch: undefined,
  }
  states.set(world, state)
  return state
}

// pecot-workflow の step は、値を CUJ_* の環境変数で読む。After で元に戻す
function exportValue(world: AssertWorld, name: string, value: string): void {
  const state = stateOf(world)
  // eslint-disable-next-line security/detect-object-injection -- name はこのファイルが決めた CUJ_* の名前
  if (!state.environment.has(name)) state.environment.set(name, process.env[name])
  Reflect.set(process.env, name, value)
}

function restoreEnvironment(state: WorkflowState): void {
  for (const [name, value] of state.environment) {
    if (value === undefined) Reflect.deleteProperty(process.env, name)
    else Reflect.set(process.env, name, value)
  }
}

function repositoryName(target: SandboxTarget): string {
  return target.repo.split('/', 2)[1] ?? target.repo
}

function sandboxOf(world: AssertWorld): SandboxTarget {
  const target = world.sandbox
  if (target === undefined) {
    throw new Error('テスト環境のリポの設定がありません。Scenario に @github のタグを付けてください')
  }
  const state = stateOf(world)
  if (!state.environment.has('CUJ_REPO')) {
    const work = path.join(world.runDirectory, 'files')
    mkdirSync(work, { recursive: true })
    exportValue(world, 'CUJ_REPO', target.repo)
    exportValue(world, 'CUJ_PREFIX', target.titlePrefix)
    exportValue(world, 'CUJ_CLONE', world.childCwd)
    exportValue(world, 'CUJ_WORK', work)
  }
  return target
}

function remember(world: AssertWorld, key: string, value: number): void {
  stateOf(world).numbers.set(key, value)
  if (key === 'pr') exportValue(world, 'CUJ_PR', String(value))
}

function numberOf(world: AssertWorld, key: string): number {
  const value = stateOf(world).numbers.get(key)
  if (value === undefined) throw new Error(`Scenario の前提の ${key} の番号がありません。前提を作る Given を置いてください`)
  return value
}

const github = githubRequests({
  guard: (arguments_) => {
    requireSandboxGhCall(arguments_)
  },
})

function gh(arguments_: readonly string[]): string {
  return github.gh(arguments_).toString('utf8')
}

function ghJson(arguments_: readonly string[]): unknown {
  const parsed: unknown = JSON.parse(gh(arguments_))
  return parsed
}

function git(arguments_: readonly string[]): string {
  return execFileSync('git', [...arguments_], { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function base64(content: string): string {
  return Buffer.from(content, 'utf8').toString('base64')
}

function blobSha(content: string): string {
  return execFileSync('git', ['hash-object', '--stdin'], { input: content, encoding: 'utf8' }).trim()
}

function isNotFound(error: unknown): boolean {
  const stderr = isRecord(error) ? error['stderr'] : undefined
  return typeof stderr === 'string' && stderr.includes('404')
}

function numberFrom(result: unknown, what: string): number {
  if (isRecord(result) && typeof result['number'] === 'number') return result['number']
  const match = /\/(?:issues|pull)\/(\d+)/.exec(JSON.stringify(result))
  if (match?.[1] === undefined) throw new Error(`${what}の番号を、公式の MCP の結果から読めません: ${JSON.stringify(result)}`)
  return Number(match[1])
}

function arrayIn(result: unknown, key: string): readonly unknown[] {
  if (Array.isArray(result)) return result
  const value = valueAt(result, key)
  return Array.isArray(value) ? value : []
}

// テスト環境のリポに書き込む、このブランチのワークフロー

function pushedHead(): string {
  const sha = git(['rev-parse', 'HEAD'])
  if (git(['branch', '-r', '--contains', sha]) === '') {
    throw new Error(`作業ツリーの HEAD ${sha} が push されていません。ワークフローが読む pecot の action を GitHub から読めるように、先に push してください`)
  }
  return sha
}

// review・handoff は、プラグインを公開のマーケットプレイスでなく、作業ツリーの commit から読む
function useWorkingTreeMarketplace(text: string, step: string, sha: string): string {
  const lines = text.split('\n')
  const start = lines.indexOf(`      - name: ${step}`)
  const checkoutUses = lines.find(line => line.trimStart().startsWith('uses: actions/checkout@'))
  if (start === -1 || checkoutUses === undefined) throw new Error(`ワークフローに ${step} の step か actions/checkout がありません`)
  const next = lines.findIndex((line, index) => index > start && line.startsWith('      - name:'))
  const condition = lines.slice(start, next === -1 ? undefined : next).find(line => line.startsWith('        if:'))
  const checkout = [
    '      - name: Check out the pecot working tree',
    ...(condition === undefined ? [] : [condition]),
    `        ${checkoutUses.trimStart()}`,
    '        with:',
    '          repository: pecotcraft/pecot',
    `          ref: ${sha}`,
    '          path: pecot-src',
    '          persist-credentials: false',
    '',
  ]
  const inserted = [...lines.slice(0, start), ...checkout, ...lines.slice(start)].join('\n')
  const replaced = inserted.replace('plugin_marketplaces: https://github.com/pecotcraft/pecot.git', 'plugin_marketplaces: ./pecot-src')
  if (replaced === inserted) throw new Error(`ワークフローの ${step} の step に、公開のマーケットプレイスの行がありません`)
  return replaced
}

function workingTreeTemplate(name: string, sha: string): string {
  const source = readFileSync(path.join(REPO_ROOT, 'packages', 'pecot-actions', 'workflows', `${name}.yml`), 'utf8')
  const pinned = source.replaceAll(/(pecotcraft\/pecot\/)(?:packages\/pecot-)?(actions\/[\w-]+)@pecot-actions\/v[\d.]+/g, (_match, repository: string, action: string) => `${repository}packages/pecot-${action}@${sha}`)
  // handoff は pecot の action を呼ばず、プラグインだけを作業ツリーから読む
  if (pinned === source && name !== 'pecot-handoff') throw new Error(`${name}.yml に、版の付いた pecot の action の行がありません`)
  if (name === 'pecot-review') return useWorkingTreeMarketplace(pinned, 'Review', sha)
  if (name === 'pecot-handoff') return useWorkingTreeMarketplace(pinned, 'Hand off', sha)
  return pinned
}

// GitHub の読み書き。書き込みはテスト環境のリポだけに、公式の GitHub MCP で行う（workflow のファイルは端末の gh）。書き先の外は、呼ぶ前に止める

async function callGithub(world: AssertWorld, name: string, arguments_: Json, completed?: () => Completed<unknown> | undefined): Promise<unknown> {
  const client = await world.github()
  return client.call(name, arguments_, completed)
}

async function createBranch(world: AssertWorld, branch: string, from: string): Promise<void> {
  const target = sandboxOf(world)
  const sha = branchHead(target.repo, from)
  await callGithub(world, 'create_branch', { owner: target.owner, repo: repositoryName(target), branch, from_branch: from }, () => github.completed(`repos/${target.repo}/git/refs`, 'POST', { ref: `refs/heads/${branch}`, sha }))
}

async function createIssue(world: AssertWorld, title: string, body: string): Promise<number> {
  const target = sandboxOf(world)
  const result = await callGithub(world, 'issue_write', {
    method: 'create',
    owner: target.owner,
    repo: repositoryName(target),
    title: `${target.titlePrefix} ${title}`,
    body,
  })
  return numberFrom(result, 'Issue ')
}

function branchHead(repository: string, branch: string): string {
  return gh(['api', `repos/${repository}/git/ref/heads/${branch}`, '--jq', '.object.sha']).trim()
}

function currentBlob(repository: string, file: string): string | undefined {
  try {
    return gh(['api', `repos/${repository}/contents/${file}?ref=main`, '--jq', '.sha']).trim()
  }
  catch (error) {
    if (isNotFound(error)) return undefined
    throw error
  }
}

interface BranchFile {
  readonly branch: string
  readonly from: string
  readonly file: string
  readonly content: string
  readonly sha?: string | undefined
  readonly message?: string
}

/**
ブランチを作り、ファイルを 1 つ置く。置いた後のブランチの先頭を返す
*/
async function branchWithFile(world: AssertWorld, input: BranchFile): Promise<string> {
  const target = sandboxOf(world)
  await createBranch(world, input.branch, input.from)
  const message = input.message ?? `cuj: ${input.file} を置く`
  if (input.file.startsWith(`${WORKFLOW_DIRECTORY}/`)) {
    putWorkflowFile(target.repo, { file: input.file, content: input.content, message, branch: input.branch, sha: input.sha })
    return branchHead(target.repo, input.branch)
  }
  await callGithub(world, 'create_or_update_file', {
    owner: target.owner,
    repo: repositoryName(target),
    path: input.file,
    content: input.content,
    message,
    branch: input.branch,
    ...(input.sha !== undefined && { sha: input.sha }),
  }, () => github.completed(`repos/${target.repo}/contents/${input.file}`, 'PUT', { branch: input.branch, content: base64(input.content) }))
  return branchHead(target.repo, input.branch)
}

interface WorkflowFileChange {
  readonly file: string
  readonly content: string | undefined
  readonly message: string
  readonly branch: string
  readonly sha: string | undefined
}

// 利用者がワークフローを自分の git の資格情報でコミットするのと同じく、workflow のファイルは端末の gh で書く
function putWorkflowFile(repository: string, change: WorkflowFileChange): void {
  const endpoint = `repos/${repository}/contents/${change.file}`
  const common = { message: change.message, branch: change.branch, ...(change.sha !== undefined && { sha: change.sha }) }
  if (change.content === undefined) github.send(endpoint, 'DELETE', common)
  else github.send(endpoint, 'PUT', { ...common, content: base64(change.content) })
}

async function createPull(world: AssertWorld, title: string, head: string, base: string, body: string, isDraft = false): Promise<number> {
  const target = sandboxOf(world)
  const result = await callGithub(world, 'create_pull_request', {
    owner: target.owner,
    repo: repositoryName(target),
    title: `${target.titlePrefix} ${title}`,
    head,
    base,
    body,
    draft: isDraft,
  }, () => github.completed(`repos/${target.repo}/pulls`, 'POST', { head }))
  return numberFrom(result, 'PR ')
}

// テスト用の App は検証用の main のルールセットを bypass できるので、ワークフローのファイルは PR を作らずに main へ書く。
// 同時に流すほかの Scenario が main に commit すると 409 が返るので、読み直して書き直す。
function writeMainWorkflow(repository: string, file: string, content: string | undefined, message: string, attempts = 5): void {
  const current = currentBlob(repository, file)
  if (current === (content === undefined ? undefined : blobSha(content))) return
  try {
    putWorkflowFile(repository, { file, content, message, branch: 'main', sha: current })
  }
  catch (error) {
    if (attempts <= 1 || !messageOf(error).includes('(HTTP 409)')) throw error
    writeMainWorkflow(repository, file, content, message, attempts - 1)
  }
}

function restoreTemplate(world: AssertWorld, name: string, original: string | undefined): Promise<void> {
  const target = sandboxOf(world)
  writeMainWorkflow(target.repo, `${WORKFLOW_DIRECTORY}/${name}.yml`, original, `cuj: ${name}.yml を${original === undefined ? '消す' : '戻す'}`)
  return Promise.resolve()
}

// GitHub の操作のワークフローは、ref を指定して起動するので、ブランチに配置する。ほかは、契機のイベントが main のファイルを読む
const BRANCH_TEMPLATE = 'pecot-github-ops'

/**
利用者のリポに、このブランチのワークフローを配置する
*/
export async function installWorkflow(world: AssertWorld, name: string): Promise<void> {
  const target = sandboxOf(world)
  const state = stateOf(world)
  const file = `${WORKFLOW_DIRECTORY}/${name}.yml`
  const content = workingTreeTemplate(name, pushedHead())
  const originalPath = path.join(world.childCwd, file)
  const original = existsSync(originalPath) ? readFileSync(originalPath, 'utf8') : undefined
  world.attach(content, { mediaType: 'text/plain', fileName: `このブランチの ${name}.yml` })
  if (name === BRANCH_TEMPLATE) {
    const branch = `${target.branchPrefix}/template-${name}`
    await branchWithFile(world, { branch, from: 'main', file, content, sha: original === undefined ? undefined : blobSha(original) })
    state.installed = { name, content, ref: branch }
    return
  }
  state.cleanups.push({ name: `${name}.yml を戻す`, run: () => restoreTemplate(world, name, original) })
  writeMainWorkflow(target.repo, file, content, `cuj: ${file} を置く`)
  state.installed = { name, content, ref: 'main' }
}

function installedOf(world: AssertWorld): NonNullable<WorkflowState['installed']> {
  const { installed } = stateOf(world)
  if (installed === undefined) throw new Error('ワークフローをまだ配置していません')
  return installed
}

// run と job

/**
利用者の操作の開始を記録する。後の Then は、この時刻より後に、event で開始した workflow の実行を待つ
*/
export function beginOperation(world: AssertWorld, workflow: string, event: string, isMerge = false): void {
  stateOf(world).operation = { workflow, event, startedAt: Date.now(), isMerge, runs: undefined }
}

function operationOf(world: AssertWorld): Operation {
  const { operation } = stateOf(world)
  if (operation === undefined) throw new Error('ワークフローを開始する操作を、まだ実行していません')
  return operation
}

interface RunSelection {
  readonly since: number
  // undefined なら、ブランチで選ばない
  readonly headBranch: string | undefined
}

// マージは merge queue を通るので、PR を作成したときの実行を除くよう、GitHub の merged_at より後の、PR のブランチの実行を選ぶ
function selectionOf(world: AssertWorld, operation: Operation): RunSelection | undefined {
  if (!operation.isMerge) return { since: operation.startedAt - 5000, headBranch: undefined }
  const pull = github.send(`repos/${sandboxOf(world).repo}/pulls/${String(numberOf(world, 'pr'))}`, 'GET')
  const merged = valueAt(pull, 'merged_at')
  return typeof merged === 'string' ? { since: Date.parse(merged), headBranch: textOf(valueAt(pull, 'head.ref')) } : undefined
}

function matchOperationRuns(world: AssertWorld, operation: Operation): WorkflowRun[] {
  const target = sandboxOf(world)
  const selection = selectionOf(world, operation)
  if (selection === undefined) return []
  const { since, headBranch } = selection
  const runs = listRuns(github, target.repo, `${operation.workflow}.yml`, operation.event, since).filter(run => headBranch === undefined || run.headBranch === headBranch)
  return runs.filter(operation.event === 'workflow_dispatch' ? run => run.headBranch === installedOf(world).ref : run => run.displayTitle.includes(target.titlePrefix))
}

async function finishedRuns(world: AssertWorld): Promise<readonly WorkflowRun[]> {
  const operation = operationOf(world)
  if (operation.runs !== undefined) return operation.runs
  const { workflow, event } = operation
  const deadline = Date.now() + RUN_MINUTES * MINUTE
  let runs: WorkflowRun[] = []
  while (Date.now() < deadline) {
    if (operation.isMerge) await world.refreshToken()
    runs = matchOperationRuns(world, operation)
    if (runs.length > 0 && runs.every(run => run.status === 'completed')) break
    await sleep(POLL)
  }
  if (runs.length === 0 || runs.some(run => run.status !== 'completed')) {
    throw new Error(`${workflow}.yml の実行が、契機 ${event} で ${String(RUN_MINUTES)} 分のうちに終わりません: ${describeRuns(runs)}`)
  }
  operation.runs = runs
  world.attach(describeRuns(runs), { mediaType: 'text/plain', fileName: `${workflow}.yml の実行` })
  return runs
}

// 一時的なリポは job の最後に削除されるので、失敗した step のログを、削除の前に CI のログとテストの結果に残す
function attachFailedSteps(world: AssertWorld, runs: readonly WorkflowRun[]): string {
  const { repo } = sandboxOf(world)
  const failed = runs.flatMap(run => failedStepLogs(gh, repo, run.id))
  if (failed.length === 0) return ''
  const text = failed.map(entry => `${entry.title} のログ\n${entry.text}`).join('\n\n')
  world.attach(withoutRunnerCommands(text, `pecot-${randomBytes(8).toString('hex')}`), { mediaType: 'text/plain', fileName: '失敗した step のログ' })
  return `。失敗した箇所: ${failed.map(entry => entry.title).join('、')}`
}

// github-ops の結果

// 使い捨てのボードの欄の名前
async function boardFieldNames(world: AssertWorld, project: number): Promise<readonly string[]> {
  const fields = await callGithub(world, 'projects_list', { method: 'list_project_fields', owner: sandboxOf(world).owner, owner_type: 'org', project_number: project, perPage: 50 })
  return arrayIn(fields, 'fields').map(field => textOf(valueAt(field, 'name') ?? ''))
}

function opsOf(world: AssertWorld): OpsRuns {
  const state = stateOf(world)
  state.ops ??= githubOpsRuns({
    github,
    repository: sandboxOf(world).repo,
    requestId: state.requestId,
    since: Date.parse(world.startedAt),
    attach: (text) => {
      world.attach(withoutRunnerCommands(text, `pecot-${randomBytes(8).toString('hex')}`), { mediaType: 'text/plain', fileName: '再実行した pecot-github-ops.yml の操作' })
    },
    boardFields: async project => boardFieldNames(world, project),
    describeFailure: run => attachFailedSteps(world, [run]),
    limit: RUN_MINUTES * MINUTE,
  })
  return state.ops
}

/**
github-ops の操作を起動する。終わりは待たない
*/
export function startOperation(world: AssertWorld, operation: string, parameters: Json): void {
  opsOf(world).start(operation, parameters, installedOf(world).ref)
}

/**
リポの設定を読み取って保存してから、設定を取得する操作を起動する
*/
export function startSettings(world: AssertWorld): void {
  stateOf(world).settings = readRepositorySettings(github, sandboxOf(world).repo)
  startOperation(world, 'repo-settings', {})
}

function dispatch(world: AssertWorld, workflow: string, reference: string, inputs: Readonly<Record<string, string>>): void {
  const fields = Object.entries(inputs).flatMap(([name, value]) => ['-f', `inputs[${name}]=${value}`])
  github.gh(['api', '-X', 'POST', `repos/${sandboxOf(world).repo}/actions/workflows/${workflow}.yml/dispatches`, '-f', `ref=${reference}`, ...fields])
}

// 起動した github-ops の実行が、すべて終わるまで待つ
async function finishedOperations(world: AssertWorld): Promise<readonly OpsRun[]> {
  const state = stateOf(world)
  const finished = await opsOf(world).finish()
  if (state.opsRuns.length === finished.length) return state.opsRuns
  state.opsRuns = finished
  world.attach(JSON.stringify(state.opsRuns, undefined, 2), { mediaType: 'application/json', fileName: 'pecot-github-ops.yml の PECOT_RESULT' })
  return state.opsRuns
}

/**
起動した github-ops の操作が、すべて成功したか、すべて失敗したことを確認する。実行の結論と、結果の ok を比べる
*/
export async function requireOperations(world: AssertWorld, isSuccess: boolean): Promise<void> {
  const conclusion = isSuccess ? 'success' : 'failure'
  const finished = await finishedOperations(world)
  const others = unexpectedOperations(finished, isSuccess)
  if (finished.length > 0 && others.length === 0) return
  throw new Error(`pecot-github-ops.yml の実行に、${conclusion} でないものがあります: ${describeRuns(others.map(({ run }) => run))}${attachFailedSteps(world, others.map(({ run }) => run))}`)
}

function opsRun(world: AssertWorld, index: number): OpsRun {
  const entry = stateOf(world).opsRuns.at(index)
  if (entry === undefined) throw new Error('pecot-github-ops.yml の実行の終わりを、まだ待っていません')
  return entry
}

/**
最後に起動した github-ops の操作の結果から、key の値を返す
*/
export function operationValue(world: AssertWorld, key: string): unknown {
  return valueAt(opsRun(world, -1).result, key)
}

function valueAt(value: unknown, key: string): unknown {
  let current = value
  for (const part of key.split('.')) {
    if (Array.isArray(current) && /^\d+$/.test(part)) current = current[Number(part)]
    // eslint-disable-next-line security/detect-object-injection -- part は step が決めた API の欄の名前
    else if (isRecord(current)) current = current[part]
    else return undefined
  }
  return current
}

// PR とコメント

function commentsOf(endpoint: string): Comment[] {
  return arrayIn(ghJson(['api', `${endpoint}?per_page=100`]), 'comments').filter(entry => isRecord(entry)).map((entry) => {
    const user = isRecord(entry['user']) ? entry['user'] : {}
    return {
      id: typeof entry['id'] === 'number' ? entry['id'] : 0,
      login: textOf(user['login'] ?? ''),
      isBot: user['type'] === 'Bot',
      body: textOf(entry['body'] ?? ''),
    }
  })
}

function issueComments(world: AssertWorld, number: number): Comment[] {
  const target = sandboxOf(world)
  return commentsOf(`repos/${target.repo}/issues/${String(number)}/comments`)
}

interface LineComment {
  readonly login: string
  readonly file: string
  readonly start: number
  readonly end: number
}

// PR の行へのコメント。1 行だけのコメントには start_line が無い
function lineCommentsOf(world: AssertWorld, number: number): LineComment[] {
  const comments = arrayIn(ghJson(['api', `repos/${sandboxOf(world).repo}/pulls/${String(number)}/comments?per_page=100`]), 'comments')
  return comments.map((entry) => {
    const end = Number(valueAt(entry, 'line') ?? 0)
    return { login: textOf(valueAt(entry, 'user.login') ?? ''), file: textOf(valueAt(entry, 'path') ?? ''), start: Number(valueAt(entry, 'start_line') ?? end), end }
  })
}

function isFindings(comment: Comment): boolean {
  return comment.body.trimStart().startsWith('## Findings')
}

function isStopped(comment: Comment): boolean {
  return comment.body.includes('<!-- pecot-review-stopped')
}

// 自動レビューの後に、指摘の一覧の無いことを知らせるコメント
function isNotPosted(comment: Comment): boolean {
  return comment.body.includes('<!-- pecot-review-not-posted')
}

// 片付け

function openPrefixedItems(target: SandboxTarget, since: string): CreatedItem[] {
  const result = ghJson(['api', '-X', 'GET', `repos/${target.repo}/issues`, '-f', 'state=open', '-f', `since=${since}`, '-f', 'per_page=100'])
  return arrayIn(result, 'items').filter(entry => isRecord(entry)).filter(entry => textOf(entry['title'] ?? '').includes(target.titlePrefix)).map(entry => ({
    kind: 'pull_request' in entry ? 'pull' : 'issue',
    number: typeof entry['number'] === 'number' ? entry['number'] : 0,
    title: textOf(entry['title'] ?? ''),
  }))
}

async function closeScenario(world: AssertWorld, state: WorkflowState | undefined): Promise<void> {
  const failures: string[] = []
  const cleanups = (state?.cleanups ?? []).toReversed()
  for (const cleanup of cleanups) {
    try {
      await cleanup.run()
    }
    catch (error) {
      failures.push(`${cleanup.name}: ${messageOf(error)}`)
    }
  }
  if (state !== undefined) restoreEnvironment(state)
  const target = world.sandbox
  if (target !== undefined) {
    try {
      const open = openPrefixedItems(target, world.startedAt)
      failures.push(...await closeCreated(await world.github(), target, open))
      world.attach(JSON.stringify(open, undefined, 2), { mediaType: 'application/json', fileName: '閉じた題に接頭辞のある Issue・PR' })
    }
    catch (error) {
      failures.push(`題に接頭辞のある Issue・PR を閉じられません: ${messageOf(error)}`)
    }
  }
  if (failures.length === 0) return
  world.cleanupFailure = `確かめの書き込みを戻せません: ${failures.join(' / ')}`
  throw new Error(world.cleanupFailure)
}

// After は定義の逆の順に動く。共通の片付けより先に動き、共通の片付けが呼ぶ afterScenario に足す
After({ name: 'ワークフロー・フックの確かめを片付ける' }, function (this: AssertWorld) {
  const state = states.get(this)
  if (state === undefined) return
  this.afterScenario.push(() => closeScenario(this, state))
})

// pecot-actions のワークフローの確かめの Given

// 同じ名前の変数は、GitHub と同じくリポの値を組織の値より先に使う
function variableValue(repository: string, name: string): string {
  for (const kind of ['variables', 'organization-variables']) {
    const found = gh(['api', '--paginate', `repos/${repository}/actions/${kind}?per_page=30`, '--jq', `.variables[] | select(.name == "${name}") | .value`]).trim()
    if (found !== '') return found
  }
  return ''
}

/**
変数が登録されていることを確認する
*/
export function requireVariable(world: AssertWorld, name: string): void {
  if (variableValue(sandboxOf(world).repo, name) === '') throw new Error(`テスト環境のリポの変数 ${name} が空です`)
}

/**
Claude Code の OAuth トークンの secret を読めることを確認する
*/
export function requireModelToken(world: AssertWorld): void {
  const secrets = ghJson(['api', `repos/${sandboxOf(world).repo}/actions/organization-secrets`, '--jq', '[.secrets[].name]'])
  if (!Array.isArray(secrets) || !secrets.includes('CLAUDE_CODE_OAUTH_TOKEN')) throw new Error(`テスト環境のリポから CLAUDE_CODE_OAUTH_TOKEN が読めません: ${JSON.stringify(secrets)}`)
}

async function prepare(world: AssertWorld, run: () => Promise<void>): Promise<void> {
  stateOf(world).preparations.push(run)
  await run()
}

// 前提の Issue と、前提を待つ Blocked の Issue を作成し、ボードに追加する。waitingBody は、待つ Issue の本文を前提の番号から作成する
async function createWaitingIssues(world: AssertWorld, waitingBody: (prerequisite: number) => string): Promise<void> {
  const target = sandboxOf(world)
  const prerequisite = await createIssue(world, '前提の Issue', 'シナリオのテストの前提の Issue です。')
  const waiting = await createIssue(world, '前提を待つ Issue', waitingBody(prerequisite))
  await callGithub(world, 'issue_dependency_write', { method: 'add', type: 'blocked_by', owner: target.owner, repo: repositoryName(target), issue_number: waiting, related_issue_number: prerequisite })
  for (const number of [prerequisite, waiting]) {
    await callGithub(world, 'projects_write', { method: 'add_project_item', owner: target.owner, owner_type: 'org', project_number: target.projectNumber, item_owner: target.owner, item_repo: repositoryName(target), item_type: 'issue', issue_number: number })
  }
  await callGithub(world, 'projects_write', { method: 'update_project_item', owner: target.owner, owner_type: 'org', project_number: target.projectNumber, item_owner: target.owner, item_repo: repositoryName(target), issue_number: waiting, updated_field: { name: 'pecot-status', value: 'Blocked' } })
  remember(world, 'prerequisite', prerequisite)
  remember(world, 'waiting', waiting)
}

function waitingText(prerequisite: number): string {
  return `#${String(prerequisite)} を待つ、シナリオのテストの Issue です。`
}

/**
ボードに、前提の Issue と、それを待つ Blocked の Issue を用意する
*/
export async function createWaitingIssue(world: AssertWorld): Promise<void> {
  await prepare(world, async () => createWaitingIssues(world, waitingText))
}

// 本文に `## Waits for merge` の節がある Issue は、前提の PR が開いている間は Ready に移動しない
Given('ボードに、前提の Issue と、前提の PR のマージを待つ Blocked の Issue がある', async function (this: AssertWorld) {
  await prepare(this, async () => createWaitingIssues(this, prerequisite => `${waitingText(prerequisite)}\n\n## Waits for merge\n\n- #${String(prerequisite)}: シナリオのテストで、前提の PR のマージを待つため`))
})

async function createClosingPull(world: AssertWorld): Promise<void> {
  const target = sandboxOf(world)
  const prerequisite = numberOf(world, 'prerequisite')
  const branch = `${target.branchPrefix}/${String(prerequisite)}`
  await branchWithFile(world, { branch, from: 'main', file: `cuj/prerequisite-${String(prerequisite)}.md`, content: '# 前提\n\nシナリオの前提の変更です。\n' })
  remember(world, 'pr', await createPull(world, '前提の Issue を閉じる', branch, 'main', `Closes #${String(prerequisite)}`))
}

// ブランチの名前の末尾が number の PR を作成する。マージのやり直しでもブランチを作成できるように、名前を毎回変える
async function createNumberedPull(world: AssertWorld, number: number): Promise<void> {
  const branch = `${sandboxOf(world).branchPrefix}/release-${randomBytes(2).toString('hex')}/${String(number)}`
  await branchWithFile(world, { branch, from: 'main', file: `cuj/numbered-${String(number)}.md`, content: '# 番号で終わるブランチ\n\nシナリオの変更です。\n' })
  remember(world, 'named', number)
  remember(world, 'pr', await createPull(world, '番号で終わるブランチの変更', branch, 'main', 'シナリオのテストの、ブランチの名前の末尾が番号の PR です。'))
}

Given('番号で指定される PR が、開いている', async function (this: AssertWorld) {
  const branch = `${sandboxOf(this).branchPrefix}/named`
  await branchWithFile(this, { branch, from: 'main', file: 'cuj/named.md', content: '# 番号で指定される PR\n\nシナリオの変更です。\n' })
  remember(this, 'named', await createPull(this, '番号で指定される PR', branch, 'main', 'シナリオのテストで、マージせずに開いておく PR です。', true))
})

Given('ブランチの名前の末尾が、その番号の PR がある', async function (this: AssertWorld) {
  await prepare(this, async () => createNumberedPull(this, numberOf(this, 'named')))
})

Given('ブランチの名前の末尾が、リポジトリの Issue と PR に無い番号の PR がある', async function (this: AssertWorld) {
  const latest = ghJson(['api', `repos/${sandboxOf(this).repo}/issues?state=all&per_page=1`, '--jq', '[.[].number]'])
  const [number = 0] = Array.isArray(latest) ? latest.map(Number) : []
  await prepare(this, async () => createNumberedPull(this, number + UNUSED_NUMBER_DISTANCE))
})

interface PullRunsWait {
  readonly pull: number
  readonly events: readonly string[]
  readonly startedBy: string
  readonly deadline: number
  readonly unmet: (runs: readonly WorkflowRun[], mergedAt: string | undefined) => readonly string[]
}

// PR の作成以後の実行の一覧を、満たしていない条件が無くなるまで繰り返し取得する
async function waitPullRuns(world: AssertWorld, name: string, wait: PullRunsWait): Promise<void> {
  const target = sandboxOf(world)
  for (;;) {
    await world.refreshToken()
    const found = ghJson(['api', `repos/${target.repo}/pulls/${String(wait.pull)}`])
    const headBranch = valueAt(found, 'head.ref')
    const mergedAt = valueAt(found, 'merged_at')
    const createdAt = Date.parse(textOf(valueAt(found, 'created_at')))
    const runs = wait.events.flatMap(event => listRuns(github, target.repo, `${name}.yml`, event, createdAt))
      .filter(run => run.displayTitle.includes(target.titlePrefix) && (run.event !== 'pull_request' || run.headBranch === headBranch))
    const unmet = wait.unmet(runs, typeof mergedAt === 'string' ? mergedAt : undefined)
    if (unmet.length === 0) {
      world.attach(describeRuns(runs), { mediaType: 'text/plain', fileName: `PR の${wait.startedBy}で開始した ${name}.yml の実行` })
      return
    }
    if (Date.now() >= wait.deadline) {
      throw new Error(`PR #${String(wait.pull)} の${wait.startedBy}で開始した ${name}.yml の実行が、${String(RUN_MINUTES)} 分のうちに終わりません: ${unmet.join('、')}。実行: ${describeRuns(runs)}`)
    }
    await sleep(POLL)
  }
}

// 待っていた Issue は PR の作成の時点で Ready に移動するので、列の移動だけでは、マージで開始した実行の完了を確認できない。
// 完了の前に手動で起動すると、手動の実行が、マージで開始した実行の完了まで待機する
async function waitMergeRuns(world: AssertWorld, name: string): Promise<void> {
  await waitPullRuns(world, name, { pull: numberOf(world, 'pr'), events: ['pull_request', 'issues'], startedBy: '作成とマージ', deadline: Date.now() + RUN_MINUTES * MINUTE, unmet: unmetMergeConditions })
}

// 用意した PR をマージし、マージの後の実行が作成されるまで待つ。作成されなければ、PR を準備した Given の処理をもう一度実行し、マージをやり直す
async function mergePreparedPull(world: AssertWorld, workflow: string, events: readonly string[]): Promise<void> {
  const target = sandboxOf(world)
  await mergePull({
    github,
    repository: target.repo,
    workflow,
    events,
    titlePrefix: target.titlePrefix,
    prepare: async () => {
      await world.refreshToken()
      for (const run of stateOf(world).preparations) await run()
      return numberOf(world, 'pr')
    },
    attach: (text) => {
      world.attach(text, { mediaType: 'text/plain', fileName: 'マージをやり直した PR' })
    },
    log: (text) => {
      process.stdout.write(`\n${text}\n`)
    },
  }, numberOf(world, 'pr'))
}

Given('前提の Issue を閉じる PR がある', async function (this: AssertWorld) {
  await prepare(this, async () => createClosingPull(this))
})

Given('PR の作成で開始したボードの同期が完了した', { timeout: 60 * MINUTE }, async function (this: AssertWorld) {
  await prepare(this, async () => waitPullRuns(this, 'pecot-board-sync', { pull: numberOf(this, 'pr'), events: ['pull_request'], startedBy: '作成', deadline: Date.now() + RUN_MINUTES * MINUTE, unmet: unmetOpenConditions }))
})

Given('待っていた Issue は、Blocked の列に残っている', async function (this: AssertWorld) {
  await prepare(this, async () => requireWaitingColumn(this, 'Blocked'))
})

Given('前提の Issue を閉じる PR がマージされた', { timeout: MERGE_TIMEOUT + RUN_MINUTES * MINUTE }, async function (this: AssertWorld) {
  await prepare(this, async () => createClosingPull(this))
  await mergePreparedPull(this, 'pecot-board-sync', ['pull_request', 'issues'])
  await waitMergeRuns(this, 'pecot-board-sync')
})

Given('待っていた Issue が、Ready の列に移動した', { timeout: 15 * MINUTE }, async function (this: AssertWorld) {
  await requireWaitingFields(this, { 'pecot-status': 'Ready' })
})

Given('待っていた Issue の Status は、Needs Attention になっている', async function (this: AssertWorld) {
  const target = sandboxOf(this)
  await callGithub(this, 'projects_write', { method: 'update_project_item', owner: target.owner, owner_type: 'org', project_number: target.projectNumber, item_owner: target.owner, item_repo: repositoryName(target), issue_number: numberOf(this, 'waiting'), updated_field: { name: 'Status', value: 'Needs Attention' } })
})

Given('ボードの Archived の列に、Issue のカードが {int} 件ある', { timeout: 15 * MINUTE }, async function (this: AssertWorld, count: number) {
  const target = sandboxOf(this)
  const item = { owner: target.owner, owner_type: 'org', project_number: target.projectNumber, item_owner: target.owner, item_repo: repositoryName(target) }
  for (let index = 0; index < count; index += 1) {
    const number = await createIssue(this, `Archived のカード ${String(index + 1)}`, 'シナリオのテストで、Archived の列に置く Issue です。')
    await callGithub(this, 'projects_write', { ...item, method: 'add_project_item', item_type: 'issue', issue_number: number })
    await callGithub(this, 'projects_write', { ...item, method: 'update_project_item', issue_number: number, updated_field: { name: 'pecot-status', value: 'Archived' } })
    if (index === 0) remember(this, 'archived', number)
  }
})

Given('そのリポに、プロジェクトの設定がある', function (this: AssertWorld) {
  const configs = ghJson(['api', `repos/${sandboxOf(this).repo}/contents/.pecot/config/projects?ref=main`, '--jq', '[.[].name]'])
  if (!Array.isArray(configs) || configs.every(name => typeof name !== 'string' || !name.endsWith('.json'))) throw new Error(`テスト環境のリポの main に pecot のプロジェクトの設定がありません: ${JSON.stringify(configs)}`)
})

async function createHandoffPull(world: AssertWorld): Promise<void> {
  const target = sandboxOf(world)
  const issue = await createIssue(world, '引き継ぎの Issue', 'シナリオのテストで、PR のマージで閉じる Issue です。親の Epic はありません。')
  const branch = `${target.branchPrefix}/${String(issue)}`
  await branchWithFile(world, { branch, from: 'main', file: `cuj/handoff-${String(issue)}.md`, content: '# 引き継ぎ\n\nシナリオの変更です。\n' })
  remember(world, 'pr', await createPull(world, '引き継ぎの Issue を閉じる', branch, 'main', `Closes #${String(issue)}`))
}

Given('親の Epic の無い Issue と、それを閉じる PR がある', async function (this: AssertWorld) {
  await prepare(this, async () => createHandoffPull(this))
})

Given('Issue と、その Issue に紐づかない同じ名前のブランチがある', async function (this: AssertWorld) {
  const target = sandboxOf(this)
  const issue = await createIssue(this, 'ブランチを紐づける Issue', 'シナリオのテストの、ブランチを紐づける Issue です。')
  const branch = `${target.branchPrefix}/${String(issue)}`
  await createBranch(this, branch, 'main')
  remember(this, 'issue', issue)
})

/**
紐づくブランチの無い Issue を作成する
*/
export async function createUnlinkedIssue(world: AssertWorld): Promise<void> {
  remember(world, 'issue', await createIssue(world, 'ブランチを作成する Issue', 'シナリオのテストの、ブランチを作成する Issue です。'))
}

function issueBranch(world: AssertWorld): string {
  return `${sandboxOf(world).branchPrefix}/${String(numberOf(world, 'issue'))}`
}

async function proposeChange(world: AssertWorld, title: string, input: Omit<BranchFile, 'from'>): Promise<void> {
  const branch = `${sandboxOf(world).branchPrefix}/${input.branch}`
  await branchWithFile(world, { ...input, branch, from: 'main' })
  stateOf(world).proposal = { branch, title }
}

// 添字が配列の長さを超える行
const AVERAGE_FILE = 'cuj/average.js'
const AVERAGE_ERROR_LINE = 4

Given(/^(?:指摘の対象になる変更のある|平均の計算に誤りのある)ブランチがある$/, async function (this: AssertWorld) {
  const content = [
    '// 配列の平均を返す',
    'export function average(values) {',
    '  let total = 0',
    '  for (let index = 0; index <= values.length; index++) total += values[index]',
    '  return total / values.length',
    '}',
    '',
  ].join('\n')
  await proposeChange(this, '平均の計算を足す', { branch: 'review-average', file: AVERAGE_FILE, content })
})

Given('自動レビューのワークフローを変更するブランチがある', async function (this: AssertWorld) {
  const { name, content } = installedOf(this)
  if (name !== 'pecot-review') throw new Error('自動レビューのワークフローを、まだ配置していません')
  await proposeChange(this, 'pecot-review.yml を変える', { branch: 'review-template', file: `${WORKFLOW_DIRECTORY}/pecot-review.yml`, content: `${content}# cuj: pecot-review.yml を変える\n`, sha: blobSha(content) })
})

const CHECK_OUTPUT = 'check-the-pr.output'

// pecot-review.yml の job の step の run を、runner と同じ環境変数で実行する
function runReviewStep(world: AssertWorld, step: string, environment: Readonly<Record<string, string>>): void {
  const workflow: unknown = parse(readFileSync(path.join(REPO_ROOT, 'packages', 'pecot-actions', 'workflows', 'pecot-review.yml'), 'utf8'))
  const found = arrayIn(valueAt(workflow, 'jobs.review.steps'), 'steps').find(entry => valueAt(entry, 'name') === step)
  const script = valueAt(found, 'run')
  if (typeof script !== 'string') throw new TypeError(`pecot-review.yml に、run のある ${step} の step がありません`)
  const run = spawnSync('bash', ['-e', '-c', script], { cwd: REPO_ROOT, env: { ...process.env, ...environment }, encoding: 'utf8' })
  world.attach(`${run.stdout}${run.stderr}`, { mediaType: 'text/plain', fileName: `${step} の step の出力` })
  if (run.status !== 0) throw new Error(`${step} の step が終了コード ${String(run.status)} で終了しました: ${run.stderr.slice(-2000)}`)
}

// bot のコメントでは job が実行されないので、コメントした人の名前には、書き込みの権限を持つ人を使用する。
// CI の App のトークンでは collaborators の一覧に人が出ないので、このリポの contributor の権限を 1 人ずつ読む。
function personWithWrite(repository: string): string {
  const logins = gh(['api', 'repos/pecotcraft/pecot/contributors?per_page=100', '--jq', '.[] | select(.type == "User") | .login']).split('\n').filter(login => login !== '')
  const found = logins.find(login => ['admin', 'write'].includes(gh(['api', `repos/${repository}/collaborators/${login}/permission`, '--jq', '.permission']).trim()))
  if (found === undefined) throw new Error(`テスト環境のリポ ${repository} に、書き込みの権限を持つ人がいません`)
  return found
}

async function commentOnPull(world: AssertWorld, pull: number, body: string): Promise<Comment> {
  const target = sandboxOf(world)
  await callGithub(world, 'add_issue_comment', { owner: target.owner, repo: repositoryName(target), issue_number: pull, body })
  const comment = issueComments(world, pull).find(entry => entry.body === body)
  if (comment === undefined) throw new Error(`PR #${String(pull)} に、投稿したコメントがありません`)
  return comment
}

/**
レビューのワークフローを開始せずに、開いている PR を作成する
*/
export async function createOpenPull(world: AssertWorld): Promise<void> {
  const branch = `${sandboxOf(world).branchPrefix}/review`
  // 先頭の commit に [skip ci] があると、GitHub は PR を開いたときの実行を作成しない
  await branchWithFile(world, { branch, from: 'main', file: 'cuj/review-first.md', content: '# 最初の変更\n\nレビューの対象の変更です。\n', message: 'cuj: 最初の変更を追加する [skip ci]' })
  remember(world, 'pr', await createPull(world, 'レビューを依頼する', branch, 'main', 'シナリオのテストの、レビューの対象の PR です。'))
  stateOf(world).branch = branch
}

/**
開いている PR に、bot の指摘の一覧のコメントを投稿する
*/
export async function postFindings(world: AssertWorld): Promise<void> {
  const comment = await commentOnPull(world, numberOf(world, 'pr'), '## Findings\n\n指摘はありません。')
  if (!comment.isBot) throw new TypeError(`指摘の一覧のコメントを投稿したのが bot でなく ${comment.login} です。GH_TOKEN に GitHub App のトークンを設定してください`)
}

// レビューが成功したときに pecot-review.yml が渡す入力で、build した action を実行する
function runReviewFinish(world: AssertWorld, since: string): void {
  const token = process.env['GH_TOKEN'] ?? gh(['auth', 'token']).trim()
  const inputs = { 'token': token, 'pr': String(numberOf(world, 'pr')), 'job-status': 'success', 'review-outcome': 'success', 'review-conclusion': 'success', 'review-has-token': 'true', since }
  const variables = Object.fromEntries(Object.entries(inputs).map(([name, value]) => [`INPUT_${name.toUpperCase()}`, value]))
  const run = { GITHUB_REPOSITORY: sandboxOf(world).repo, GITHUB_SERVER_URL: 'https://github.com', GITHUB_RUN_ID: stateOf(world).requestId, GITHUB_RUN_ATTEMPT: '1' }
  execFileSync(process.execPath, [path.join(REPO_ROOT, 'packages', 'pecot-actions', 'review-finish', 'dist', 'index.mjs')], { env: { ...process.env, ...run, ...variables }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

When('自動レビューが指摘の一覧を投稿せずに成功し、review-finish が 2 回実行される', function (this: AssertWorld) {
  const since = new Date().toISOString()
  runReviewFinish(this, since)
  runReviewFinish(this, since)
})

/**
スタックに入っていない、親と子の下書きの PR を作成する
*/
export async function createStackPulls(world: AssertWorld): Promise<void> {
  const target = sandboxOf(world)
  const parent = `${target.branchPrefix}/stack-parent`
  const child = `${target.branchPrefix}/stack-child`
  await branchWithFile(world, { branch: parent, from: 'main', file: 'cuj/stack-parent.md', content: '# 親\n\nスタックの親の変更です。\n' })
  await branchWithFile(world, { branch: child, from: parent, file: 'cuj/stack-child.md', content: '# 子\n\nスタックの子の変更です。\n' })
  remember(world, 'parentPr', await createPull(world, 'スタックの親', parent, 'main', 'シナリオのテストのスタックの親です。', true))
  remember(world, 'pr', await createPull(world, 'スタックの子', child, parent, 'シナリオのテストのスタックの子です。', true))
}

// 前の job の成功の後に、次の job を実行する CI
function ciWorkflow(jobs: readonly string[]): string {
  const lines = jobs.flatMap((job, index) => {
    const previous = index === 0 ? undefined : jobs.at(index - 1)
    return [`  ${job}:`, ...previous === undefined ? [] : [`    needs: ${previous}`], '    runs-on: ubuntu-latest', '    steps:', '      - run: sleep 20']
  })
  return ['name: cuj-ci', 'on: pull_request', 'permissions: {}', 'jobs:', ...lines, ''].join('\n')
}

/**
GitHub Actions が jobs を順番に実行する、下書きの PR を作成し、最初のチェックの作成を待つ
*/
export async function createWorkflowPull(world: AssertWorld, jobs: readonly string[]): Promise<void> {
  const { repo, branchPrefix } = sandboxOf(world)
  const branch = `${branchPrefix}/ci`
  const boardSync = `${WORKFLOW_DIRECTORY}/pecot-board-sync.yml`
  const sha = currentBlob(repo, boardSync)
  await branchWithFile(world, { branch, from: 'main', file: `${WORKFLOW_DIRECTORY}/cuj-ci.yml`, content: ciWorkflow(jobs) })
  // ほかの Scenario の同期が、この PR の同期を取り消すと CI の失敗になるので、PR では同期を実行しない
  if (sha !== undefined) putWorkflowFile(repo, { file: boardSync, content: undefined, message: 'cuj: PR でボードの同期を実行しない', branch, sha })
  remember(world, 'pr', await createPull(world, 'CI を実行する', branch, 'main', 'シナリオのテストの、CI を実行する PR です。', true))
  const deadline = Date.now() + 4 * MINUTE
  while (pullJobs(world).every(job => job.name !== jobs[0])) {
    if (Date.now() > deadline) throw new Error('PR の CI の実行が、4 分のうちに作成されません')
    await sleep(2000)
  }
}

interface PullJob {
  readonly name: string
  readonly conclusion: string
}

function pullJobs(world: AssertWorld): readonly PullJob[] {
  const { repo } = sandboxOf(world)
  const head = gh(['api', `repos/${repo}/pulls/${String(numberOf(world, 'pr'))}`, '--jq', '.head.sha']).trim()
  const checks = ghJson(['api', `repos/${repo}/commits/${head}/check-runs?per_page=100`])
  return arrayIn(checks, 'check_runs').filter(check => isRecord(check)).map(check => ({ name: textOf(check['name']), conclusion: textOf(check['conclusion'] ?? '') }))
}

/**
PR の CI のチェックのうち、成功していないか、まだ作成されていないものの名前
*/
export function unfinishedJobs(world: AssertWorld, jobs: readonly string[]): readonly string[] {
  const found = pullJobs(world)
  return jobs.filter(name => found.find(job => job.name === name)?.conclusion !== 'success')
}

const IMAGE = 'cuj-shot.png'

/**
本文が body の下書きの PR と、手元の画像を作成する。directory は、画像のディレクトリ
*/
export async function createAttachmentPull(world: AssertWorld, images: readonly string[], body: string): Promise<{ readonly number: number, readonly directory: string }> {
  const branch = `${sandboxOf(world).branchPrefix}/attach`
  const directory = workDirectory(world)
  for (const image of images) writeFileSync(path.join(directory, image), Buffer.from(ONE_PIXEL_PNG, 'base64'))
  await branchWithFile(world, { branch, from: 'main', file: 'cuj/attach.md', content: '# 画像\n\n画像を載せる PR の変更です。\n' })
  const number = await createPull(world, '画像を載せる', branch, 'main', body, true)
  remember(world, 'pr', number)
  return { number, directory }
}

// スキルと同じに、ファイルだけの commit を一時ブランチに push する
function pushTemporaryBranch(world: AssertWorld, prefix: string, file: string): void {
  const run = (arguments_: readonly string[], input = ''): string => execFileSync('git', [...arguments_], { cwd: world.childCwd, encoding: 'utf8', input }).trim()
  const branch = `${prefix}/${randomBytes(4).toString('hex')}`
  const blob = run(['hash-object', '-w', path.join(workDirectory(world), file)])
  const tree = run(['mktree'], `100644 blob ${blob}\t${file}\n`)
  const commit = run(['commit-tree', tree, '-m', `${branch} [skip ci]`])
  retryGitRemote(() => run(['push', '-q', 'origin', `${commit}:refs/heads/${branch}`]))
  stateOf(world).branch = branch
}

/**
本文に画像のパスがある下書きの PR と、その画像を追加した一時ブランチを作成する
*/
export async function createImageBranch(world: AssertWorld): Promise<void> {
  await createAttachmentPull(world, [IMAGE], `画面の様子です。\n\n${IMAGE_MARK}[画面](./${IMAGE})\n`)
  pushTemporaryBranch(world, 'pecot-attach', IMAGE)
}

/**
Markdown のファイルを追加した一時ブランチを作成する
*/
export function createMarkdownBranch(world: AssertWorld): void {
  writeMarkdown(world)
  pushTemporaryBranch(world, 'pecot-render', 'render.md')
}

function workDirectory(world: AssertWorld): string {
  sandboxOf(world)
  const work = process.env['CUJ_WORK']
  if (work === undefined) throw new Error('CUJ_WORK がありません')
  return work
}

function writeMarkdown(world: AssertWorld): void {
  writeFileSync(path.join(workDirectory(world), 'render.md'), '# 描かせる文書\n\n```mermaid\nflowchart LR\n  A[依頼] --> B[計画]\n```\n')
}

Given('手元に、見出しと Mermaid の図がある Markdown のファイル `render.md` がある', function (this: AssertWorld) {
  writeMarkdown(this)
})

Given('リポに紐づいていないボードがある', async function (this: AssertWorld) {
  const target = sandboxOf(this)
  const result = await callGithub(this, 'projects_write', { method: 'create_project', owner: target.owner, owner_type: 'org', title: `${target.titlePrefix} github-ops の確かめ` })
  const number = valueAt(result, 'number') ?? valueAt(result, 'project.number')
  if (typeof number !== 'number') throw new TypeError(`作ったボードの番号を読めません: ${JSON.stringify(result)}`)
  remember(this, 'project', number)
})

// pecot-actions のワークフローを開始する、利用者とスキルの操作

/**
用意した PR をマージし、マージの後の実行が作成されるまで待つ。実行の完了は待たない
*/
export async function startMerge(world: AssertWorld): Promise<void> {
  const { name } = installedOf(world)
  beginOperation(world, name, 'pull_request', true)
  await mergePreparedPull(world, name, ['pull_request'])
}

/**
前提の Issue を、PR 無しで閉じる
*/
export function closePrerequisite(world: AssertWorld): void {
  beginOperation(world, installedOf(world).name, 'issues')
  gh(['api', '-X', 'PATCH', `repos/${sandboxOf(world).repo}/issues/${String(numberOf(world, 'prerequisite'))}`, '-f', 'state=closed', '-f', 'state_reason=completed'])
}

/**
ボードの同期を、手動で開始する
*/
export function startSync(world: AssertWorld): void {
  const { name, ref } = installedOf(world)
  beginOperation(world, name, 'workflow_dispatch')
  dispatch(world, name, ref, {})
}

/**
用意したブランチから PR を作成する
*/
export function startPull(world: AssertWorld): void {
  const { proposal } = stateOf(world)
  if (proposal === undefined) throw new Error('PR を作成するブランチがありません')
  const target = sandboxOf(world)
  beginOperation(world, installedOf(world).name, 'pull_request')
  const created = github.send(`repos/${target.repo}/pulls`, 'POST', { title: `${target.titlePrefix} ${proposal.title}`, head: proposal.branch, base: 'main', body: 'シナリオのテストの PR です。' })
  remember(world, 'pr', numberFrom(created, 'PR '))
  stateOf(world).branch = proposal.branch
}

type SyncEvent = 'workflow_dispatch' | 'pull_request' | 'issues'

// 1 件の同期は十数秒で完了することがあるので、手動の同期を 3 件開始し、PR の同期が待機する時間を長くする
const SYNC_COUNTS: Readonly<Record<SyncEvent, number>> = { workflow_dispatch: 3, pull_request: 1, issues: 1 }

// エラーに表示する、契機ごとの同期の名前
const SYNC_NAMES: Readonly<Record<SyncEvent, string>> = { workflow_dispatch: '手動の同期', pull_request: 'PR の同期', issues: 'Issue の同期' }

function syncJobs(world: AssertWorld, event: SyncEvent): Job[] {
  return (stateOf(world).syncs.get(event) ?? []).flatMap(run => jobsOfRun(gh, sandboxOf(world).repo, run)).filter(job => job.name === 'sync')
}

function describeSyncs(event: SyncEvent, jobs: readonly Job[]): string {
  const states = jobs.map(job => `${job.status} ${job.conclusion || '-'} 作成 ${job.createdAt} 開始 ${job.startedAt} 完了 ${job.completedAt}`)
  // eslint-disable-next-line security/detect-object-injection -- event は SYNC_NAMES のキーだけ
  return `${SYNC_NAMES[event]}: ${states.join('; ') || 'job がありません'}`
}

interface SyncWait {
  readonly minutes: number
  readonly interval: number
}

// 実行中と待機中の状態は十数秒で変わるので短い間隔で読み、要求の回数が増えないよう上限を短くする
const STATE_WAIT: SyncWait = { minutes: 10, interval: 2000 }
const COMPLETION_WAIT: SyncWait = { minutes: RUN_MINUTES, interval: POLL }

// 直前の操作で開始した同期の実行を記録し、sync の job が条件を満たすまで待つ
async function waitSyncJobs(world: AssertWorld, event: SyncEvent, { minutes, interval }: SyncWait, isMet: (jobs: readonly Job[]) => boolean): Promise<Job[]> {
  // eslint-disable-next-line security/detect-object-injection -- event は SYNC_COUNTS のキーだけ
  const count = SYNC_COUNTS[event]
  const deadline = Date.now() + minutes * MINUTE
  for (;;) {
    const { syncs } = stateOf(world)
    if (!syncs.has(event)) {
      const runs = matchOperationRuns(world, operationOf(world))
      if (runs.length === count) syncs.set(event, runs.map(run => run.id))
    }
    const jobs = syncJobs(world, event)
    if (jobs.length === count && isMet(jobs)) return jobs
    if (Date.now() >= deadline) throw new Error(`ボードの同期が期待した状態になるまでの上限の ${String(minutes)} 分を超えました。${describeSyncs(event, jobs)}`)
    await sleep(interval)
  }
}

function isStarted(job: Job): boolean {
  return job.status === 'in_progress' || (job.status === 'completed' && job.conclusion !== 'cancelled')
}

// 同期の実行時間は短いので、PR のブランチと、閉じる Issue を先に作成する
Given('手動で開始した 3 件のボードの同期のうち、1 件が、実行中になっている', { timeout: THEN_TIMEOUT }, async function (this: AssertWorld) {
  remember(this, 'unrelated', await createIssue(this, 'PR と無関係な Issue', 'シナリオのテストで、PR の同期の待機中に閉じる Issue です。'))
  await proposeChange(this, '同期の待機を確認する', { branch: 'sync-waiting', file: 'cuj/sync-waiting.md', content: '# 同期の待機\n\nシナリオの変更です。\n' })
  const { name, ref } = installedOf(this)
  beginOperation(this, name, 'workflow_dispatch')
  for (let index = 0; index < SYNC_COUNTS.workflow_dispatch; index += 1) dispatch(this, name, ref, {})
  await waitSyncJobs(this, 'workflow_dispatch', STATE_WAIT, jobs => jobs.some(job => job.status === 'in_progress'))
})

/**
PR を作成し、手動の同期の完了より先に、PR の同期が待機中になったことを確認する
*/
export async function startWaitingPull(world: AssertWorld): Promise<void> {
  startPull(world)
  const pulls = await waitSyncJobs(world, 'pull_request', STATE_WAIT, () => true)
  const manual = syncJobs(world, 'workflow_dispatch')
  if (pulls.some(job => isStarted(job)) || manual.every(job => job.status === 'completed')) {
    throw new Error(`手動の同期の実行中、PR の同期が待機していません。${describeSyncs('workflow_dispatch', manual)}、${describeSyncs('pull_request', pulls)}`)
  }
}

Given('その PR と無関係な Issue が、開いている', function (this: AssertWorld) {
  const issue = String(numberOf(this, 'unrelated'))
  const state = gh(['api', `repos/${sandboxOf(this).repo}/issues/${issue}`, '--jq', '.state']).trim()
  if (state !== 'open') throw new Error(`Issue #${issue} が開いていません: ${state}`)
})

// Issue の同期の開始より先に PR の同期が開始すると、待機中の同期が残ることを確認できない
When('利用者が、その Issue を閉じる', { timeout: THEN_TIMEOUT }, async function (this: AssertWorld) {
  beginOperation(this, installedOf(this).name, 'issues')
  gh(['api', '-X', 'PATCH', `repos/${sandboxOf(this).repo}/issues/${String(numberOf(this, 'unrelated'))}`, '-f', 'state=closed', '-f', 'state_reason=completed'])
  await waitSyncJobs(this, 'issues', STATE_WAIT, () => true)
  const pulls = syncJobs(this, 'pull_request')
  if (pulls.some(job => isStarted(job))) throw new Error(`Issue の同期の作成より先に、PR の同期が開始しました。${describeSyncs('pull_request', pulls)}`)
})

async function requireSyncJobs(world: AssertWorld, event: SyncEvent): Promise<Job[]> {
  const jobs = await waitSyncJobs(world, event, COMPLETION_WAIT, each => each.every(job => job.status === 'completed'))
  if (jobs.some(job => job.conclusion !== 'success')) throw new Error(`ボードの同期が成功していません。${describeSyncs(event, jobs)}`)
  return jobs
}

/**
PR の作成で開始した同期のチェックが、成功になったことを確認する
*/
export async function requirePullSynced(world: AssertWorld): Promise<void> {
  await requireSyncJobs(world, 'pull_request')
}

Then('Issue を閉じて開始した同期が、成功になる', { timeout: THEN_TIMEOUT }, async function (this: AssertWorld) {
  await requireSyncJobs(this, 'issues')
})

Then('5 件の同期の実行時間が、互いに重ならない', { timeout: THEN_TIMEOUT }, async function (this: AssertWorld) {
  const manual = await requireSyncJobs(this, 'workflow_dispatch')
  const pulls = await requireSyncJobs(this, 'pull_request')
  const issues = await requireSyncJobs(this, 'issues')
  const text = [describeSyncs('workflow_dispatch', manual), describeSyncs('pull_request', pulls), describeSyncs('issues', issues)].join('\n')
  this.attach(text, { mediaType: 'text/plain', fileName: '同期の実行時間' })
  const sorted = [...manual, ...pulls, ...issues].toSorted((left, right) => Date.parse(left.startedAt) - Date.parse(right.startedAt))
  const isOverlapping = sorted.some((job, index) => index > 0 && Date.parse(job.startedAt) < Date.parse(sorted[index - 1]?.completedAt ?? ''))
  if (isOverlapping) throw new Error(`同期の実行時間が重なっています。${text}`)
})

function branchOf(world: AssertWorld): string {
  const { branch } = stateOf(world)
  if (branch === undefined) throw new Error('操作の対象のブランチがありません')
  return branch
}

/**
開いている PR のブランチに、commit を追加する
*/
export function pushCommit(world: AssertWorld): void {
  beginOperation(world, installedOf(world).name, 'pull_request')
  github.send(`repos/${sandboxOf(world).repo}/contents/cuj/review-push.md`, 'PUT', { branch: branchOf(world), message: 'cuj: 変更を追加する', content: base64('追加の変更です。') })
}

/**
開いている PR にコメントし、コメントを受けたレビューのワークフローの 2 つの step を実行する。bot のコメントでは job が実行されないため
*/
export async function requestReview(world: AssertWorld, body: string): Promise<void> {
  const target = sandboxOf(world)
  const pull = numberOf(world, 'pr')
  const { id } = await commentOnPull(world, pull, body)
  remember(world, 'comment', id)
  const createdAt = gh(['api', `repos/${target.repo}/issues/comments/${String(id)}`, '--jq', '.created_at']).trim()
  const common = { GITHUB_REPOSITORY: target.repo, GITHUB_OUTPUT: path.join(workDirectory(world), CHECK_OUTPUT) }
  runReviewStep(world, 'Check the PR', { ...common, PR: String(pull), COMMENTER: personWithWrite(target.repo), COMMENT_AT: createdAt })
  runReviewStep(world, 'Acknowledge the request', { ...common, COMMENT_ID: String(id) })
}

// 開始した実行の、名前が Review の step が実行中になるまで待ち、その実行の ID を返す
async function runningReview(world: AssertWorld): Promise<number> {
  const { repo } = sandboxOf(world)
  const deadline = Date.now() + 15 * MINUTE
  while (Date.now() < deadline) {
    const run = matchOperationRuns(world, operationOf(world)).find(each => each.status === 'in_progress')
    if (run !== undefined) {
      const steps = gh(['api', `repos/${repo}/actions/runs/${String(run.id)}/jobs?per_page=100`, '--jq', '.jobs[].steps[] | select(.status == "in_progress") | .name'])
      if (steps.split('\n').includes('Review')) return run.id
    }
    await sleep(5000)
  }
  throw new Error('レビューの step が、15 分以内に開始しません')
}

Given('利用者が、PR を作成した', function (this: AssertWorld) {
  startPull(this)
})

When('利用者が、実行中のレビューを取り消す', async function (this: AssertWorld) {
  const id = await runningReview(this)
  await sleep(5000)
  gh(['run', 'cancel', String(id), '-R', sandboxOf(this).repo])
})

/**
Issue のブランチの作成を起動する
*/
export function startBranch(world: AssertWorld): void {
  startOperation(world, 'link-branch', { issue: numberOf(world, 'issue'), branch: issueBranch(world) })
}

/**
Markdown の描画を起動する
*/
export function startRender(world: AssertWorld): void {
  startOperation(world, 'markdown-render', { branch: branchOf(world) })
}

/**
PR への画像の添付を起動する
*/
export function startAttach(world: AssertWorld): void {
  startOperation(world, 'pr-attach', { pr: numberOf(world, 'pr'), branch: branchOf(world) })
}

/**
親と子の PR の、スタックへの登録を起動する
*/
export function startStack(world: AssertWorld): void {
  startOperation(world, 'stack-register', { pr: numberOf(world, 'pr'), parent_pr: numberOf(world, 'parentPr') })
}

Given('スキルが、親と子の PR をスタックに登録した', { timeout: THEN_TIMEOUT }, async function (this: AssertWorld) {
  startStack(this)
  await requireOperations(this, true)
})

When('スキルが、ボードに欄とビューを作成し、リポに紐づける', { timeout: THEN_TIMEOUT }, async function (this: AssertWorld) {
  const project = numberOf(this, 'project')
  startOperation(this, 'project-fields', { project, changes: [{ action: 'create', name: 'cuj-size', options: [{ name: 'S' }, { name: 'M' }] }] })
  await finishedOperations(this)
  startOperation(this, 'project-view', { project, name: 'cuj-view', column: 'Status', row: 'cuj-size' })
  startOperation(this, 'project-link', { project })
})

// pecot-actions のワークフローの確かめの Then

/**
操作で開始した実行に、結論が conclusion のものがあることを確認する
*/
export async function requireConclusion(world: AssertWorld, conclusion: string): Promise<void> {
  const runs = await finishedRuns(world)
  if (runs.every(run => run.conclusion !== conclusion)) {
    throw new Error(`${operationOf(world).workflow}.yml の実行に、${conclusion} で終わったものがありません: ${describeRuns(runs)}${attachFailedSteps(world, runs)}`)
  }
}

async function requireJob(world: AssertWorld, job: string): Promise<void> {
  const { repo } = sandboxOf(world)
  const runs = await finishedRuns(world)
  const jobs = runs.flatMap(run => jobsOfRun(gh, repo, run.id))
  if (jobs.every(entry => !(entry.name === job && entry.conclusion === 'success'))) {
    throw new Error(`${operationOf(world).workflow}.yml の実行に、success の ${job} の job がありません: ${jobs.map(entry => `${entry.name}=${entry.conclusion}`).join(', ')}${attachFailedSteps(world, runs)}`)
  }
}

async function requireStep(world: AssertWorld, step: string, conclusion: string): Promise<void> {
  const { repo } = sandboxOf(world)
  const runs = await finishedRuns(world)
  const steps = runs.flatMap(run => jobsOfRun(gh, repo, run.id)).flatMap(job => job.steps)
  if (steps.every(entry => !(entry.name === step && entry.conclusion === conclusion))) {
    throw new Error(`${operationOf(world).workflow}.yml の実行に、${conclusion} の ${step} の step がありません: ${steps.map(entry => `${entry.name}=${entry.conclusion}`).join(', ')}${attachFailedSteps(world, runs)}`)
  }
}

Then('ワークフローの実行は成功する', { timeout: THEN_TIMEOUT }, async function (this: AssertWorld) {
  await requireConclusion(this, 'success')
})

/**
ボードの同期が成功したことを確認する
*/
export async function requireSynced(world: AssertWorld): Promise<void> {
  await requireConclusion(world, 'success')
  await requireJob(world, 'sync')
}

Then('PR の Issue を閉じる処理は成功する', { timeout: THEN_TIMEOUT }, async function (this: AssertWorld) {
  await requireJob(this, 'finish')
})

Then('PR の Issue を閉じる処理のログに、その番号の Issue は存在しないと出力される', { timeout: THEN_TIMEOUT }, async function (this: AssertWorld) {
  const { repo } = sandboxOf(this)
  const runs = await finishedRuns(this)
  const log = runs.flatMap(run => jobsOfRun(gh, repo, run.id)).filter(job => job.name === 'finish').map(job => jobLog(gh, repo, job.id)).join('\n')
  const expected = `closing Issue #${String(numberOf(this, 'named'))} (not found)`
  if (!log.includes(expected)) throw new Error(`finish の job のログに「${expected}」がありません: ${log}`)
})

Then('番号で指定された PR は、開いたまま残る', function (this: AssertWorld) {
  const number = numberOf(this, 'named')
  const state = valueAt(ghJson(['api', `repos/${sandboxOf(this).repo}/pulls/${String(number)}`]), 'state')
  if (state !== 'open') throw new Error(`PR #${String(number)} の状態が open ではありません: ${textOf(state)}`)
})

Then('レビューは取り消される', { timeout: THEN_TIMEOUT }, async function (this: AssertWorld) {
  await requireConclusion(this, 'cancelled')
})

/**
PR がレビューされなかったことを、Review の step の結果で確認する
*/
export async function requireNotReviewed(world: AssertWorld): Promise<void> {
  await requireStep(world, 'Review', 'skipped')
}

Then('操作は成功する', { timeout: THEN_TIMEOUT }, async function (this: AssertWorld) {
  await requireOperations(this, true)
})

Then('失敗の原因が、GitHub の API のエラーになる', function (this: AssertWorld) {
  const kind = textOf(operationValue(this, 'error.kind'))
  if (kind !== 'github-api') throw new Error(`PECOT_RESULT の error.kind が github-api でありません: ${kind}`)
})

Then('エラーの内容に、`{}` が含まれる', function (this: AssertWorld, expected: string) {
  const message = textOf(operationValue(this, 'error.message'))
  if (!message.includes(expected)) throw new Error(`PECOT_RESULT の error.message に ${expected} がありません: ${message}`)
})

/**
指定した名前のブランチがあることを確認する
*/
export function requireBranchCreated(world: AssertWorld): void {
  branchHead(sandboxOf(world).repo, issueBranch(world))
}

/**
指定した名前のブランチが、Issue に紐づいたことを確認する
*/
export function requireBranchLinked(world: AssertWorld): void {
  const issue = String(numberOf(world, 'issue'))
  const branch = issueBranch(world)
  const linked = gh(['issue', 'develop', '--list', issue, '-R', sandboxOf(world).repo])
  if (linked.split('\n').every(line => line.split('\t', 1)[0] !== branch)) throw new Error(`Issue #${issue} に紐づくブランチの中に ${branch} がありません: ${linked}`)
}

/**
操作の結果が、リポの今の設定と同じことを確認する
*/
export function requireCurrentSettings(world: AssertWorld): void {
  const settings = ghJson(['api', `repos/${sandboxOf(world).repo}`])
  const result = operationValue(world, 'result')
  const names = ['default_branch', 'delete_branch_on_merge']
  const different = names.filter(name => valueAt(result, name) === undefined || valueAt(result, name) !== valueAt(settings, name))
  if (different.length > 0) throw new Error(`PECOT_RESULT の ${different.join('・')} が、テスト環境のリポの設定と違います: ${JSON.stringify(result)}`)
}

/**
操作の実行のログに、秘密鍵が出力されていないことを確認する。結果の行もログにある
*/
export function requireNoPrivateKey(world: AssertWorld): void {
  const { run } = opsRun(world, -1)
  const log = gh(['run', 'view', String(run.id), '-R', sandboxOf(world).repo, '--log'])
  if (log.includes('PRIVATE KEY')) throw new Error(`pecot-github-ops.yml の実行 ${String(run.id)} のログに、秘密鍵の値が出力されています`)
}

const UNEXPECTED_INPUT = 'permission-actions-variables'

Then('ワークフローの実行に、定義の無い入力の警告は表示されない', function (this: AssertWorld) {
  const target = sandboxOf(this)
  const { run } = opsRun(this, -1)
  const jobs = arrayIn(ghJson(['api', `repos/${target.repo}/actions/runs/${String(run.id)}/jobs?per_page=100`]), 'jobs').filter(entry => isRecord(entry))
  const annotations = jobs.flatMap((job) => {
    const found = ghJson(['api', `repos/${target.repo}/check-runs/${textOf(job['id'] ?? '')}/annotations?per_page=100`])
    return Array.isArray(found) ? found.filter(entry => isRecord(entry)) : []
  })
  this.attach(JSON.stringify(annotations, undefined, 2), { mediaType: 'application/json', fileName: 'pecot-github-ops.yml の実行の Annotations' })
  const warnings = annotations.filter(entry => entry['annotation_level'] === 'warning' && textOf(entry['message'] ?? '').includes(UNEXPECTED_INPUT))
  if (warnings.length > 0) throw new Error(`pecot-github-ops.yml の実行 ${String(run.id)} の Annotations に、${UNEXPECTED_INPUT} の警告があります: ${warnings.map(entry => textOf(entry['message'] ?? '')).join(' / ')}`)
})

/**
操作のすべての実行で、job だけが実行されたことを確認する
*/
export function requireOnlyJob(world: AssertWorld, job: string): void {
  const target = sandboxOf(world)
  for (const { run } of stateOf(world).opsRuns) {
    const ran = jobsOfRun(gh, target.repo, run.id).filter(entry => entry.conclusion !== 'skipped').map(entry => entry.name)
    if (ran.length !== 1 || ran[0] !== job) throw new Error(`pecot-github-ops.yml の実行 ${String(run.id)} で動いた job が ${job} だけでありません: ${ran.join(', ')}`)
  }
}

function stackOf(result: Json): { change: string, number: unknown, pulls: number[] } {
  const pulls = arrayIn(valueAt(result, 'result.pull_requests'), 'pull_requests').map(entry => (typeof entry === 'number' ? entry : Number(valueAt(entry, 'number'))))
  return { change: textOf(valueAt(result, 'result.change')), number: valueAt(result, 'result.number'), pulls }
}

Then('親、子の順のスタックは、1 つのまま変わらない', function (this: AssertWorld) {
  const first = stackOf(opsRun(this, 0).result)
  const second = stackOf(opsRun(this, 1).result)
  const parent = numberOf(this, 'parentPr')
  const child = numberOf(this, 'pr')
  const problems = [
    ...(isStackRegistered(opsRun(this, 0)) ? [] : [`1 件目の change が created・added でない: ${first.change}`]),
    ...(second.change === 'unchanged' ? [] : [`2 件目の change が unchanged でない: ${second.change}`]),
    ...(first.number === second.number ? [] : [`スタックの番号が変わった: ${textOf(first.number)} → ${textOf(second.number)}`]),
    ...(first.pulls.includes(parent) && first.pulls.indexOf(parent) < first.pulls.indexOf(child) ? [] : [`親 #${String(parent)}・子 #${String(child)} の順に並ばない: ${first.pulls.join(', ')}`]),
  ]
  if (problems.length > 0) throw new Error(`stack-register の結果が期待と違います: ${problems.join(' / ')}`)
})

function optionNames(field: unknown): string {
  // 公式の MCP は選択肢の名前を { html, raw } で返す
  return arrayIn(valueAt(field, 'options'), 'options').map(option => valueAt(option, 'name')).map(name => textOf(typeof name === 'object' && name !== null && 'raw' in name ? name.raw : name))
    .toSorted((left, right) => left.localeCompare(right)).join(',')
}

Then('操作の結果の欄と選択肢が、ボードの欄と同じになる', async function (this: AssertWorld) {
  const target = sandboxOf(this)
  const reported = arrayIn(valueAt(opsRun(this, 0).result, 'result.fields'), 'fields')
  const board = arrayIn(await callGithub(this, 'projects_list', { method: 'list_project_fields', owner: target.owner, owner_type: 'org', project_number: numberOf(this, 'project'), perPage: 50 }), 'fields')
  const boardFields = new Map(board.map(field => [textOf(valueAt(field, 'name')), optionNames(field)]))
  const reportedFields = new Map(reported.map(field => [textOf(valueAt(field, 'name')), optionNames(field)]))
  // 公式の MCP の一覧に出ない欄（Created など）があるので、両方に出る欄の選択肢を比べる
  const differences = [...boardFields].filter(([name, options]) => reportedFields.has(name) && reportedFields.get(name) !== options).map(([name, options]) => ({ name, board: options, reported: reportedFields.get(name) }))
  if (!boardFields.has('cuj-size') || !reportedFields.has('cuj-size') || differences.length > 0) {
    throw new Error(`PECOT_RESULT の欄と使い捨てのボードの欄が違います: ${JSON.stringify({ differences, board: Object.fromEntries(boardFields) })}`)
  }
})

Then('操作の結果のビューが、ボードにある', async function (this: AssertWorld) {
  const target = sandboxOf(this)
  const number = valueAt(opsRun(this, 1).result, 'result.number')
  const views = arrayIn(await callGithub(this, 'projects_list', { method: 'list_project_views', owner: target.owner, owner_type: 'org', project_number: numberOf(this, 'project'), perPage: 50 }), 'views')
  if (views.every(view => valueAt(view, 'number') !== number)) {
    throw new Error(`使い捨てのボードに、PECOT_RESULT のビュー ${textOf(number)} がありません: ${JSON.stringify(views)}`)
  }
})

Then('ボードが、リポに紐づく', function (this: AssertWorld) {
  if (!isProjectLinked(opsRun(this, -1))) throw new Error(`PECOT_RESULT の result.status が linked でありません: ${textOf(operationValue(this, 'result.status'))}`)
})

Then('PR の本文の画像の参照が、アップロードされた画像の URL に変わる', function (this: AssertWorld) {
  const target = sandboxOf(this)
  const body = gh(['api', `repos/${target.repo}/pulls/${String(numberOf(this, 'pr'))}`, '--jq', '.body'])
  if (body.includes(`./${IMAGE}`) || !/!\[[^\]]*\]\(https:\/\/|<img [^>]*src="https:\/\//.test(body)) {
    throw new Error(`検証用の PR の本文の画像の参照が、画像の URL に変わっていません: ${body}`)
  }
})

/**
リポの設定が、操作の前から変わっていないことを確認する。操作の完了を待った後に実行する
*/
export function requireSettingsUnchanged(world: AssertWorld): void {
  opsRun(world, -1)
  requireSameSettings(stateOf(world).settings, readRepositorySettings(github, sandboxOf(world).repo))
}

// ボードの Issue のカードを読む。カードが無ければ undefined
async function boardItemOf(world: AssertWorld, number: number, names: readonly string[]): Promise<unknown> {
  const target = sandboxOf(world)
  const result = await callGithub(world, 'projects_list', { method: 'list_project_items', owner: target.owner, owner_type: 'org', project_number: target.projectNumber, field_names: names, query: target.titlePrefix.slice(5, -1), perPage: 50 })
  return arrayIn(valueAt(result, 'items'), 'items').find(entry => valueAt(entry, 'content.number') === number)
}

// 待っていた Issue の欄の値を、欄の名前ごとに読む
async function waitingFields(world: AssertWorld, names: readonly string[]): Promise<ReadonlyMap<string, string>> {
  const item = await boardItemOf(world, numberOf(world, 'waiting'), names)
  const fields = arrayIn(valueAt(item, 'fields'), 'fields')
  return new Map(names.map((name) => {
    const field = fields.find(entry => valueAt(entry, 'name') === name)
    return [name, textOf(valueAt(field, 'value.name') ?? '')]
  }))
}

/**
待っていた Issue の欄が、すべて expected の値になるまで待つ
*/
export async function requireWaitingFields(world: AssertWorld, expected: Readonly<Record<string, string>>, limit = 10 * MINUTE): Promise<void> {
  const deadline = Date.now() + limit
  let fields: ReadonlyMap<string, string> = new Map()
  while (Date.now() < deadline) {
    fields = await waitingFields(world, Object.keys(expected))
    if (Object.entries(expected).every(([name, value]) => fields.get(name) === value)) return
    await sleep(POLL)
  }
  throw new Error(`待っていた Issue #${String(numberOf(world, 'waiting'))} の欄が、${JSON.stringify(expected)} になりません: ${JSON.stringify(Object.fromEntries(fields))}`)
}

Then('待っていた Issue の Status が、Todo になる', { timeout: 15 * MINUTE }, async function (this: AssertWorld) {
  await requireWaitingFields(this, { Status: 'Todo' })
})

/**
待っていた Issue が、今 column の列にあることを確認する
*/
export async function requireWaitingColumn(world: AssertWorld, column: string): Promise<void> {
  const fields = await waitingFields(world, ['pecot-status'])
  const actual = fields.get('pecot-status') ?? ''
  if (actual !== column) throw new Error(`待っていた Issue #${String(numberOf(world, 'waiting'))} が、${column} の列にありません: ${actual}`)
}

Then('待っていた Issue は、Ready の列に残る', async function (this: AssertWorld) {
  await requireWaitingColumn(this, 'Ready')
})

Then('最初に Archived の列に移動したカードが、ボードから削除される', { timeout: 15 * MINUTE }, async function (this: AssertWorld) {
  const number = numberOf(this, 'archived')
  const deadline = Date.now() + 10 * MINUTE
  while (Date.now() < deadline) {
    if (await boardItemOf(this, number, ['pecot-status']) === undefined) return
    await sleep(POLL)
  }
  throw new Error(`最初に Archived の列に移動した Issue #${String(number)} のカードが、ボードに残っています`)
})

/**
ボードから削除されたカードの Issue が、リポにあることを確認する
*/
export function requireArchivedIssue(world: AssertWorld): void {
  const number = String(numberOf(world, 'archived'))
  const found = gh(['api', `repos/${sandboxOf(world).repo}/issues/${number}`, '--jq', '.number']).trim()
  if (found !== number) throw new Error(`Issue #${number} が、テスト環境のリポにありません: ${found}`)
}

Then('PR に、指摘の一覧のコメントが `{}` で投稿される', function (this: AssertWorld, login: string) {
  const comments = issueComments(this, numberOf(this, 'pr'))
  if (comments.every(comment => !(comment.login === login && isFindings(comment)))) {
    throw new Error(`検証用の PR に ${login} の ## Findings のコメントがありません: ${comments.map(comment => `${comment.login}: ${comment.body.slice(0, 40)}`).join(' / ') || 'なし'}`)
  }
})

Then('PR に、指摘の一覧のコメントが投稿される', { timeout: THEN_TIMEOUT }, async function (this: AssertWorld) {
  await requireConclusion(this, 'success')
  const comments = issueComments(this, numberOf(this, 'pr'))
  if (comments.every(comment => !(comment.isBot && isFindings(comment)))) {
    throw new Error(`検証用の PR に、bot の ## Findings のコメントがありません: ${comments.map(comment => `${comment.login}: ${comment.body.slice(0, 40)}`).join(' / ') || 'なし'}`)
  }
})

Then('誤りのある行に、`{}` のコメントが投稿される', { timeout: THEN_TIMEOUT }, async function (this: AssertWorld, login: string) {
  await requireConclusion(this, 'success')
  const comments = lineCommentsOf(this, numberOf(this, 'pr'))
  if (comments.every(comment => !(comment.login === login && comment.file === AVERAGE_FILE && comment.start <= AVERAGE_ERROR_LINE && AVERAGE_ERROR_LINE <= comment.end))) {
    throw new Error(`検証用の PR の ${AVERAGE_FILE} の ${String(AVERAGE_ERROR_LINE)} 行目に、${login} のコメントがありません: ${JSON.stringify(comments)}`)
  }
})

Then('PR に、レビューの停止を知らせるコメントが 1 つだけ投稿される', function (this: AssertWorld) {
  const stopped = issueComments(this, numberOf(this, 'pr')).filter(comment => isStopped(comment))
  if (stopped.length !== 1) throw new Error(`レビューの停止のコメントが ${String(stopped.length)} 個です: ${stopped.map(comment => comment.body).join('\n---\n')}`)
})

Then('PR に、指摘の一覧が無いことを知らせる bot のコメントが 1 件だけ投稿される', function (this: AssertWorld) {
  const comments = issueComments(this, numberOf(this, 'pr'))
  const found = comments.filter(comment => comment.isBot && isNotPosted(comment))
  if (found.length !== 1 || !found[0]?.body.startsWith('## Review incomplete')) {
    throw new Error(`指摘の一覧が無いことを知らせる bot のコメントは ${String(found.length)} 件です: ${comments.map(comment => `${comment.login}: ${comment.body}`).join('\n---\n') || 'なし'}`)
  }
})

const STOPPED_TEXTS = ['PECOT_REVIEW_MAX_TURNS', 'PECOT_REVIEW_TIMEOUT_MINUTES', '@pecotbot review']

Then('そのコメントに、上限を変更する変数の名前と、もう一度レビューさせる語句が含まれる', function (this: AssertWorld) {
  const body = issueComments(this, numberOf(this, 'pr')).find(comment => isStopped(comment))?.body ?? ''
  const missing = STOPPED_TEXTS.filter(text => !body.includes(text))
  if (missing.length > 0) throw new Error(`レビューの停止のコメントに、${missing.join(', ')} がありません: ${body}`)
})

Then('PR はレビューの対象になる', function (this: AssertWorld) {
  const output = readFileSync(path.join(workDirectory(this), CHECK_OUTPUT), 'utf8')
  if (!output.split('\n').includes('ok=true')) throw new Error(`Check the PR の step の出力の ok が true でありません: ${output}`)
})

/**
投稿したコメントに、eyes のリアクションが付いたことを確認する
*/
export function requireEyes(world: AssertWorld): void {
  const endpoint = `repos/${sandboxOf(world).repo}/issues/comments/${String(numberOf(world, 'comment'))}/reactions`
  const contents = ghJson(['api', endpoint, '--jq', '[.[].content]'])
  if (!Array.isArray(contents) || !contents.includes('eyes')) throw new Error(`コメントに eyes のリアクションがありません: ${JSON.stringify(contents)}`)
}
