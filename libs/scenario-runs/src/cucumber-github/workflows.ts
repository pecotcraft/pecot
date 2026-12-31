/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは実行のディレクトリ・子の作業ディレクトリ・リポの中 */
import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'

import { After, BeforeStep, Given, Then, When } from '@cucumber/cucumber'
import { parse } from 'yaml'

import type { AssertWorld } from '../cucumber/assert/world.js'
import { unmetMergeConditions, unmetOpenConditions } from '../domain/merge-runs.js'
import type { CreatedItem } from '../domain/stream.js'
import { failedStepLogs, jobLog, jobsOfRun, withoutRunnerCommands } from '../infra/run-logs.js'
import { closeCreated } from '../infra/sandbox-snapshot.js'
import { requireSandboxGhCall } from '../infra/sandbox-target.js'
import type { SandboxTarget } from '../infra/sandbox-target.js'
import { retryOnServerErrorSync } from '../infra/server-error.js'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..')
const MINUTE = 60 * 1000
const POLL = 20 * 1000
const RUN_MINUTES = 45
const WORKFLOW_DIRECTORY = '.github/workflows'
const ONE_PIXEL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
// Markdown の画像の記法の先頭の文字。文の規則が文字列の感嘆符を止めるため、符号位置で書く
const IMAGE_MARK = String.fromCodePoint(0x21)

type Json = Readonly<Record<string, unknown>>

interface Cleanup {
  readonly name: string
  readonly run: () => Promise<void>
}

interface WorkflowRun {
  readonly id: number
  readonly displayTitle: string
  readonly event: string
  readonly status: string
  readonly conclusion: string
  readonly headBranch: string
  readonly createdAt: string
  readonly updatedAt: string
}

interface OpsRun {
  readonly run: WorkflowRun
  readonly result: Json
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
  readonly installed: Map<string, string>
  readonly cleanups: Cleanup[]
  readonly environment: Map<string, string | undefined>
  readonly numbers: Map<string, number>
  readonly runs: Map<string, readonly WorkflowRun[]>
  opsRuns: readonly OpsRun[]
  ref: string | undefined
  branch: string | undefined
  branchHead: string | undefined
}

const states = new WeakMap<AssertWorld, WorkflowState>()
const whenStartedAt = new WeakMap<AssertWorld, number>()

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
    installed: new Map(),
    cleanups: [],
    environment: new Map(),
    numbers: new Map(),
    runs: new Map(),
    opsRuns: [],
    ref: undefined,
    branch: undefined,
    branchHead: undefined,
  }
  states.set(world, state)
  return state
}

// 利用者のコマンドは process.env を受け継ぐ。値は CUJ_* の環境変数で渡し、After で元に戻す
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
    exportValue(world, 'CUJ_PECOT_ROOT', REPO_ROOT)
    exportValue(world, 'CUJ_REQUEST_ID', state.requestId)
    exportValue(world, 'CUJ_WORK', work)
  }
  return target
}

function remember(world: AssertWorld, key: string, variable: string, value: number): void {
  stateOf(world).numbers.set(key, value)
  exportValue(world, variable, String(value))
}

function numberOf(world: AssertWorld, key: string): number {
  const value = stateOf(world).numbers.get(key)
  if (value === undefined) throw new Error(`Scenario の前提の ${key} の番号がありません。前提を作る Given を置いてください`)
  return value
}

function gh(arguments_: readonly string[]): string {
  requireSandboxGhCall(arguments_)
  return retryOnServerErrorSync(() => execFileSync('gh', [...arguments_], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }))
}

function ghJson(arguments_: readonly string[]): unknown {
  const parsed: unknown = JSON.parse(gh(arguments_))
  return parsed
}

function git(arguments_: readonly string[]): string {
  return execFileSync('git', [...arguments_], { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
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

function requireCommandSucceeded(world: AssertWorld): void {
  if (world.commandExitCode !== 0) {
    throw new Error(`利用者のコマンドが終了コード ${String(world.commandExitCode)} で終わりました: ${world.commandOutput.slice(-2000)}`)
  }
}

function whenStarted(world: AssertWorld): number {
  const started = whenStartedAt.get(world)
  if (started === undefined) throw new Error('When の step が動いていません')
  return started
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
  const source = readFileSync(path.join(REPO_ROOT, 'actions', 'workflows', `${name}.yml`), 'utf8')
  const pinned = source.replaceAll(/(pecotcraft\/pecot\/actions\/[\w-]+)@pecot-actions\/v[\d.]+/g, (_match, action: string) => `${action}@${sha}`)
  // handoff は pecot の action を呼ばず、プラグインだけを作業ツリーから読む
  if (pinned === source && name !== 'pecot-handoff') throw new Error(`${name}.yml に、版の付いた pecot の action の行がありません`)
  if (name === 'pecot-review') return useWorkingTreeMarketplace(pinned, 'Review', sha)
  if (name === 'pecot-handoff') return useWorkingTreeMarketplace(pinned, 'Hand off', sha)
  return pinned
}

// GitHub の読み書き。書き込みはテスト環境のリポだけに、公式の GitHub MCP で行う（workflow のファイルは端末の gh）。書き先の外は、呼ぶ前に止める

async function callGithub(world: AssertWorld, name: string, arguments_: Json): Promise<unknown> {
  const client = await world.github()
  return client.call(name, arguments_)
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
  await callGithub(world, 'create_branch', { owner: target.owner, repo: repositoryName(target), branch: input.branch, from_branch: input.from })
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
  })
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
  const common = ['-f', `message=${change.message}`, '-f', `branch=${change.branch}`, ...(change.sha === undefined ? [] : ['-f', `sha=${change.sha}`])]
  if (change.content === undefined) {
    gh(['api', '-X', 'DELETE', endpoint, ...common])
    return
  }
  gh(['api', '-X', 'PUT', endpoint, '-f', `content=${Buffer.from(change.content, 'utf8').toString('base64')}`, ...common])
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
  })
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

async function installTemplate(world: AssertWorld, name: string, isOnMain: boolean, edit = (template: string): string => template): Promise<void> {
  const target = sandboxOf(world)
  const state = stateOf(world)
  const sha = pushedHead()
  const file = `${WORKFLOW_DIRECTORY}/${name}.yml`
  const content = edit(workingTreeTemplate(name, sha))
  const originalPath = path.join(world.childCwd, file)
  const original = existsSync(originalPath) ? readFileSync(originalPath, 'utf8') : undefined
  state.installed.set(name, content)
  world.attach(content, { mediaType: 'text/plain', fileName: `このブランチの ${name}.yml` })
  if (!isOnMain) {
    const branch = `${target.branchPrefix}/template-${name}`
    await branchWithFile(world, { branch, from: 'main', file, content, sha: original === undefined ? undefined : blobSha(original) })
    state.ref = branch
    exportValue(world, 'CUJ_REF', branch)
    return
  }
  state.cleanups.push({ name: `${name}.yml を戻す`, run: () => restoreTemplate(world, name, original) })
  writeMainWorkflow(target.repo, file, content, `cuj: ${file} を置く`)
  state.ref = 'main'
  exportValue(world, 'CUJ_REF', 'main')
}

// run と job

function parseRun(entry: unknown): WorkflowRun | undefined {
  if (!isRecord(entry) || typeof entry['id'] !== 'number') return undefined
  return {
    id: entry['id'],
    displayTitle: textOf(entry['display_title'] ?? ''),
    event: textOf(entry['event'] ?? ''),
    status: textOf(entry['status'] ?? ''),
    conclusion: typeof entry['conclusion'] === 'string' ? entry['conclusion'] : '',
    headBranch: textOf(entry['head_branch'] ?? ''),
    createdAt: textOf(entry['created_at'] ?? ''),
    updatedAt: textOf(entry['updated_at'] ?? ''),
  }
}

function listRuns(repository: string, workflow: string, event: string, since: number): WorkflowRun[] {
  const created = new Date(since).toISOString().replace(/\.\d+Z$/, 'Z')
  const result = ghJson(['api', '-X', 'GET', `repos/${repository}/actions/workflows/${workflow}/runs`, '-f', `event=${event}`, '-f', 'per_page=50', '-f', `created=>=${created}`])
  return arrayIn(result, 'workflow_runs').map(entry => parseRun(entry)).filter(run => run !== undefined)
}

function describeRuns(runs: readonly WorkflowRun[]): string {
  return runs.map(run => `${String(run.id)} ${run.displayTitle} (${run.event}, ${run.status}, ${run.conclusion || '-'}) 作成 ${run.createdAt} 更新 ${run.updatedAt}`).join('; ') || 'なし'
}

// gh pr merge は merge queue に入れて戻るので、PR を作ったときの run を除くよう、GitHub の merged_at より後の run を選ぶ
function mergedAt(world: AssertWorld): number | 'pending' | undefined {
  if (world.commands.every(command => !command.includes('gh pr merge'))) return undefined
  const target = sandboxOf(world)
  const merged = gh(['api', `repos/${target.repo}/pulls/${String(numberOf(world, 'pr'))}`, '--jq', '.merged_at // ""']).trim()
  return merged === '' ? 'pending' : Date.parse(merged)
}

function matchTemplateRuns(world: AssertWorld, name: string, event: string): WorkflowRun[] {
  const target = sandboxOf(world)
  const state = stateOf(world)
  const merged = event === 'workflow_dispatch' ? undefined : mergedAt(world)
  return merged === 'pending'
    ? []
    : listRuns(target.repo, `${name}.yml`, event, merged ?? whenStarted(world) - 5000).filter(run => (event === 'workflow_dispatch'
        ? run.headBranch === state.ref
        : run.displayTitle.includes(target.titlePrefix)))
}

async function waitTemplateRuns(world: AssertWorld, name: string, event: string): Promise<readonly WorkflowRun[]> {
  const deadline = Date.now() + RUN_MINUTES * MINUTE
  let runs: WorkflowRun[] = []
  while (Date.now() < deadline) {
    runs = matchTemplateRuns(world, name, event)
    if (runs.length > 0 && runs.every(run => run.status === 'completed')) break
    await sleep(POLL)
  }
  if (runs.length === 0 || runs.some(run => run.status !== 'completed')) {
    throw new Error(`${name}.yml の実行が、契機 ${event} で ${String(RUN_MINUTES)} 分のうちに終わりません: ${describeRuns(runs)}`)
  }
  stateOf(world).runs.set(name, runs)
  world.attach(describeRuns(runs), { mediaType: 'text/plain', fileName: `${name}.yml の実行` })
  return runs
}

function storedRuns(world: AssertWorld, name: string): readonly WorkflowRun[] {
  const runs = stateOf(world).runs.get(name)
  if (runs === undefined) throw new Error(`${name}.yml の実行をまだ待っていません。先に実行の終わりを確かめる Then を置いてください`)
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

function requestIndex(run: WorkflowRun): number {
  return Number(/-(\d+)$/.exec(run.displayTitle)?.[1] ?? '0')
}

function pecotResult(repository: string, run: WorkflowRun): Json {
  // 開始しなかった job（skipped と、開始の前の cancelled）には step とログが無い
  const jobs = jobsOfRun(gh, repository, run.id).filter(job => job.steps.length > 0)
  const log = jobs.map(job => jobLog(gh, repository, job.id)).join('\n')
  const lines = log.split('\n').map(line => /PECOT_RESULT (\{.*\})\s*$/.exec(line)?.[1]).filter(line => line !== undefined)
  const last = lines.at(-1)
  if (last === undefined) throw new Error(`pecot-github-ops.yml の実行 ${String(run.id)} のログに PECOT_RESULT の行がありません`)
  const parsed: unknown = JSON.parse(last)
  if (!isRecord(parsed)) throw new Error(`PECOT_RESULT がオブジェクトでありません: ${last}`)
  return parsed
}

function opsResult(world: AssertWorld, index: number): Json {
  const entry = stateOf(world).opsRuns[index - 1]
  if (entry === undefined) throw new Error(`pecot-github-ops.yml の ${String(index)} 件目の実行がありません。終わった実行は ${String(stateOf(world).opsRuns.length)} 件です`)
  return entry.result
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

function pullNumber(world: AssertWorld): number {
  const stored = stateOf(world).numbers.get('pr')
  if (stored !== undefined) return stored
  const target = sandboxOf(world)
  for (const match of world.commandOutput.matchAll(/github\.com\/([\w.-]+\/[\w.-]+)\/pulls?\/(\d+)/g)) {
    if (match[1] === target.repo && match[2] !== undefined) return Number(match[2])
  }
  throw new Error(`利用者のコマンドの出力に、検証用の PR の URL がありません: ${world.commandOutput.slice(-1000)}`)
}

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

BeforeStep(function (this: AssertWorld, { pickleStep }) {
  if (String(pickleStep.type) === 'Action') whenStartedAt.set(this, Date.now())
})

// After は定義の逆の順に動く。共通の片付けより先に動き、共通の片付けが呼ぶ afterScenario に足す
After({ name: 'ワークフロー・フックの確かめを片付ける' }, function (this: AssertWorld) {
  const state = states.get(this)
  if (state === undefined) return
  this.afterScenario.push(() => closeScenario(this, state))
})

// pecot-actions のワークフローの確かめの Given

Given('テスト環境のリポの新しいブランチに、このブランチの {word}.yml をコミットする', async function (this: AssertWorld, name: string) {
  await installTemplate(this, name, false)
})

// 組織の変数はリポの単位では外せず、空の値のリポの変数も GitHub が断る。変数の無いリポの代わりに、ワークフローが読む変数の名前を、値の無い名前に変える
Given('テスト環境のリポの新しいブランチに、変数 {word} を値の無い名前に変えた {word}.yml をコミットする', async function (this: AssertWorld, variable: string, name: string) {
  const unset = `${variable}_UNSET`
  if (variableValue(sandboxOf(this).repo, unset) !== '') throw new Error(`テスト環境のリポの変数 ${unset} に値があります`)
  await installTemplate(this, name, false, (template) => {
    if (!template.includes(`vars.${variable}`)) throw new Error(`${name}.yml が変数 ${variable} を読んでいません`)
    return template.split(`vars.${variable}`).join(`vars.${unset}`)
  })
})

Given('テスト環境のリポの main に、このブランチの {word}.yml をコミットする', { timeout: 60 * MINUTE }, async function (this: AssertWorld, name: string) {
  await installTemplate(this, name, true)
})

// 同じ名前の変数は、GitHub と同じくリポの値を組織の値より先に使う
function variableValue(repository: string, name: string): string {
  for (const kind of ['variables', 'organization-variables']) {
    const found = gh(['api', '--paginate', `repos/${repository}/actions/${kind}?per_page=30`, '--jq', `.variables[] | select(.name == "${name}") | .value`]).trim()
    if (found !== '') return found
  }
  return ''
}

Given('テスト環境のリポに変数 {word} がある', function (this: AssertWorld, name: string) {
  const value = variableValue(sandboxOf(this).repo, name)
  if (value === '') throw new Error(`テスト環境のリポの変数 ${name} が空です`)
})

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
  remember(world, 'prerequisite', 'CUJ_PREREQUISITE', prerequisite)
  remember(world, 'waiting', 'CUJ_WAITING', waiting)
}

function waitingText(prerequisite: number): string {
  return `#${String(prerequisite)} を待つ、シナリオのテストの Issue です。`
}

Given('テスト環境のボードに前提の Issue と、それを待つ Blocked の Issue がある', async function (this: AssertWorld) {
  await createWaitingIssues(this, waitingText)
})

// 本文に `## Waits for merge` の節がある Issue は、前提の PR が開いている間は Ready に移動しない
Given('テスト環境のボードに前提の Issue と、前提の PR のマージを待つ Blocked の Issue がある', async function (this: AssertWorld) {
  await createWaitingIssues(this, prerequisite => `${waitingText(prerequisite)}\n\n## Waits for merge\n\n- #${String(prerequisite)}: シナリオのテストで、前提の PR のマージを待つため`)
})

async function createClosingPull(world: AssertWorld): Promise<number> {
  const target = sandboxOf(world)
  const prerequisite = numberOf(world, 'prerequisite')
  const branch = `${target.branchPrefix}/${String(prerequisite)}`
  await branchWithFile(world, { branch, from: 'main', file: `cuj/prerequisite-${String(prerequisite)}.md`, content: '# 前提\n\nシナリオの前提の変更です。\n' })
  const pull = await createPull(world, '前提の Issue を閉じる', branch, 'main', `Closes #${String(prerequisite)}`)
  remember(world, 'pr', 'CUJ_PR', pull)
  return pull
}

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
    const found = ghJson(['api', `repos/${target.repo}/pulls/${String(wait.pull)}`])
    const mergedAt = valueAt(found, 'merged_at')
    const createdAt = Date.parse(textOf(valueAt(found, 'created_at')))
    const runs = wait.events.flatMap(event => listRuns(target.repo, `${name}.yml`, event, createdAt)).filter(run => run.displayTitle.includes(target.titlePrefix))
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
// 完了の前に手動で起動すると、同じ concurrency の group に後から加わる実行が、手動の実行を取り消す
async function waitMergeRuns(world: AssertWorld, name: string, pull: number, deadline: number): Promise<void> {
  await waitPullRuns(world, name, { pull, events: ['pull_request', 'issues'], startedBy: '作成とマージ', deadline, unmet: unmetMergeConditions })
}

Given('前提の Issue を閉じる PR がある', async function (this: AssertWorld) {
  await createClosingPull(this)
})

Given('PR の作成で開始した {word}.yml の実行が完了している', { timeout: 60 * MINUTE }, async function (this: AssertWorld, name: string) {
  await waitPullRuns(this, name, { pull: numberOf(this, 'pr'), events: ['pull_request'], startedBy: '作成', deadline: Date.now() + RUN_MINUTES * MINUTE, unmet: unmetOpenConditions })
})

Given('待っていた Issue が Blocked の列に残っている', async function (this: AssertWorld) {
  const fields = await waitingFields(this, ['pecot-status'])
  const status = fields.get('pecot-status') ?? ''
  if (status !== 'Blocked') throw new Error(`待っていた Issue #${String(numberOf(this, 'waiting'))} が、PR のマージの前に Blocked の列にありません: ${status}`)
})

Given('前提の Issue を閉じる PR がマージされ、待っていた Issue が Ready の列に移動している', { timeout: 60 * MINUTE }, async function (this: AssertWorld) {
  const target = sandboxOf(this)
  const pull = await createClosingPull(this)
  const deadline = Date.now() + RUN_MINUTES * MINUTE
  gh(['pr', 'merge', String(pull), '-R', target.repo])
  await waitMergeRuns(this, 'pecot-board-sync', pull, deadline)
  await waitForWaitingFields(this, { 'pecot-status': 'Ready' }, Math.max(deadline - Date.now(), MINUTE))
})

Given('待っていた Issue の Status を {string} にしてある', async function (this: AssertWorld, status: string) {
  const target = sandboxOf(this)
  await callGithub(this, 'projects_write', { method: 'update_project_item', owner: target.owner, owner_type: 'org', project_number: target.projectNumber, item_owner: target.owner, item_repo: repositoryName(target), issue_number: numberOf(this, 'waiting'), updated_field: { name: 'Status', value: status } })
})

Given('テスト環境のボードの Archived の列に、Issue のカードが {int} 件ある', { timeout: 15 * MINUTE }, async function (this: AssertWorld, count: number) {
  const target = sandboxOf(this)
  const item = { owner: target.owner, owner_type: 'org', project_number: target.projectNumber, item_owner: target.owner, item_repo: repositoryName(target) }
  for (let index = 0; index < count; index += 1) {
    const number = await createIssue(this, `Archived のカード ${String(index + 1)}`, 'シナリオのテストで、Archived の列に置く Issue です。')
    await callGithub(this, 'projects_write', { ...item, method: 'add_project_item', item_type: 'issue', issue_number: number })
    await callGithub(this, 'projects_write', { ...item, method: 'update_project_item', issue_number: number, updated_field: { name: 'pecot-status', value: 'Archived' } })
    if (index === 0) remember(this, 'archived', 'CUJ_ARCHIVED', number)
  }
})

Given('テスト環境のリポにモデルの資格情報があり、main に pecot のプロジェクトの設定がある', function (this: AssertWorld) {
  const target = sandboxOf(this)
  const secrets = ghJson(['api', `repos/${target.repo}/actions/organization-secrets`, '--jq', '[.secrets[].name]'])
  if (!Array.isArray(secrets) || !secrets.includes('CLAUDE_CODE_OAUTH_TOKEN')) throw new Error(`テスト環境のリポから CLAUDE_CODE_OAUTH_TOKEN が読めません: ${JSON.stringify(secrets)}`)
  const configs = ghJson(['api', `repos/${target.repo}/contents/.pecot/config/projects?ref=main`, '--jq', '[.[].name]'])
  if (!Array.isArray(configs) || configs.every(name => typeof name !== 'string' || !name.endsWith('.json'))) throw new Error(`テスト環境のリポの main に pecot のプロジェクトの設定がありません: ${JSON.stringify(configs)}`)
})

Given('親の Epic の無い Issue と、それを閉じる PR がある', async function (this: AssertWorld) {
  const target = sandboxOf(this)
  const issue = await createIssue(this, '引き継ぎの Issue', 'シナリオのテストで、PR のマージで閉じる Issue です。親の Epic はありません。')
  const branch = `${target.branchPrefix}/${String(issue)}`
  await branchWithFile(this, { branch, from: 'main', file: `cuj/handoff-${String(issue)}.md`, content: '# 引き継ぎ\n\nシナリオの変更です。\n' })
  remember(this, 'pr', 'CUJ_PR', await createPull(this, '引き継ぎの Issue を閉じる', branch, 'main', `Closes #${String(issue)}`))
})

Given('Issue と、その番号で終わる紐づけの無いブランチがある', async function (this: AssertWorld) {
  const target = sandboxOf(this)
  const issue = await createIssue(this, 'ブランチを紐づける Issue', 'シナリオのテストの、ブランチを紐づける Issue です。')
  const branch = `${target.branchPrefix}/${String(issue)}`
  await callGithub(this, 'create_branch', { owner: target.owner, repo: repositoryName(target), branch, from_branch: 'main' })
  remember(this, 'issue', 'CUJ_ISSUE', issue)
  exportValue(this, 'CUJ_BRANCH', branch)
})

Given('紐づくブランチの無い Issue がある', async function (this: AssertWorld) {
  const target = sandboxOf(this)
  const issue = await createIssue(this, 'ブランチを作成する Issue', 'シナリオのテストの、ブランチを作成する Issue です。')
  remember(this, 'issue', 'CUJ_ISSUE', issue)
  exportValue(this, 'CUJ_BRANCH', `${target.branchPrefix}/${String(issue)}`)
})

async function reviewBranch(world: AssertWorld, name: string, file: string, content: string, sha?: string): Promise<void> {
  const target = sandboxOf(world)
  const state = stateOf(world)
  const branch = `${target.branchPrefix}/${name}`
  state.branchHead = await branchWithFile(world, { branch, from: 'main', file, content, sha })
  state.branch = branch
  exportValue(world, 'CUJ_BRANCH', branch)
}

Given('指摘の出る変更を載せたブランチがある', async function (this: AssertWorld) {
  const content = [
    '// 配列の平均を返す',
    'export function average(values) {',
    '  let total = 0',
    '  for (let index = 0; index <= values.length; index++) total += values[index]',
    '  return total / values.length',
    '}',
    '',
  ].join('\n')
  await reviewBranch(this, 'review-average', 'cuj/average.js', content)
})

Given('pecot-review.yml を変えるブランチがある', async function (this: AssertWorld) {
  const installed = stateOf(this).installed.get('pecot-review')
  if (installed === undefined) throw new Error('先に「テスト環境のリポの main に、このブランチの pecot-review.yml をコミットする」の Given を書いてください')
  await reviewBranch(this, 'review-template', `${WORKFLOW_DIRECTORY}/pecot-review.yml`, `${installed}# cuj: pecot-review.yml を変える\n`, blobSha(installed))
})

// pecot-review.yml の job の step の run を、runner と同じ環境変数で実行できるスクリプトにする
function writeStepScript(world: AssertWorld, step: string, file: string, environment: Readonly<Record<string, string>>): void {
  const workflow: unknown = parse(readFileSync(path.join(REPO_ROOT, 'actions', 'workflows', 'pecot-review.yml'), 'utf8'))
  const found = arrayIn(valueAt(workflow, 'jobs.review.steps'), 'steps').find(entry => valueAt(entry, 'name') === step)
  const run = valueAt(found, 'run')
  if (typeof run !== 'string') throw new TypeError(`pecot-review.yml に、run のある ${step} の step がありません`)
  const exports = Object.entries(environment).map(([name, value]) => `export ${name}='${value.replaceAll('\'', String.raw`'\''`)}'\n`)
  writeFileSync(path.join(workDirectory(world), file), `${exports.join('')}${run}`)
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

Given('レビューの対象の PR と、その PR に投稿された `@pecotbot review` のコメントがある', async function (this: AssertWorld) {
  const target = sandboxOf(this)
  const branch = `${target.branchPrefix}/review-request`
  await branchWithFile(this, { branch, from: 'main', file: 'cuj/review-request.md', content: '# 依頼\n\nレビューを依頼する変更です。\n', message: 'cuj: レビューの対象のファイルを追加する [skip ci]' })
  const pull = await createPull(this, 'レビューを依頼する', branch, 'main', 'シナリオのテストの、レビューの対象の PR です。')
  const { id } = await commentOnPull(this, pull, '@pecotbot review')
  const createdAt = gh(['api', `repos/${target.repo}/issues/comments/${String(id)}`, '--jq', '.created_at']).trim()
  remember(this, 'pr', 'CUJ_PR', pull)
  remember(this, 'comment', 'CUJ_COMMENT', id)
  const common = { GITHUB_REPOSITORY: target.repo, GITHUB_OUTPUT: path.join(workDirectory(this), 'check-the-pr.output') }
  writeStepScript(this, 'Check the PR', 'check-the-pr.sh', { ...common, PR: String(pull), COMMENTER: personWithWrite(target.repo), COMMENT_AT: createdAt })
  writeStepScript(this, 'Acknowledge the request', 'acknowledge-the-request.sh', { ...common, COMMENT_ID: String(id) })
})

Given('レビューを起動せずに開いた PR があり、bot が投稿した指摘の一覧のコメントがある', async function (this: AssertWorld) {
  const target = sandboxOf(this)
  const branch = `${target.branchPrefix}/review-push`
  // 先頭の commit に [skip ci] があると、GitHub は PR を開いたときの run を作成しない
  await branchWithFile(this, { branch, from: 'main', file: 'cuj/review-first.md', content: '# 最初の変更\n\nレビュー済みの変更です。\n', message: 'cuj: 最初の変更を追加する [skip ci]' })
  const pull = await createPull(this, 'レビュー済みの PR に push する', branch, 'main', 'シナリオのテストの、指摘の一覧がある PR です。')
  remember(this, 'pr', 'CUJ_PR', pull)
  exportValue(this, 'CUJ_BRANCH', branch)
  const comment = await commentOnPull(this, pull, '## Findings\n\n指摘はありません。')
  if (!comment.isBot) throw new TypeError(`指摘の一覧のコメントを投稿したのが bot でなく ${comment.login} です。GH_TOKEN に GitHub App のトークンを設定してください`)
})

Given('テスト環境のリポに、レビューを起動せずに開いた PR がある', async function (this: AssertWorld) {
  const target = sandboxOf(this)
  const branch = `${target.branchPrefix}/review-not-posted`
  await branchWithFile(this, { branch, from: 'main', file: 'cuj/review-not-posted.md', content: '# 変更\n\nレビューの結果の無い変更です。\n', message: 'cuj: レビューの結果の無い変更を追加する [skip ci]' })
  remember(this, 'pr', 'CUJ_PR', await createPull(this, '指摘の一覧の無い PR', branch, 'main', 'シナリオのテストの、指摘の一覧の無い PR です。'))
})

// レビューが成功したときに pecot-review.yml が渡す入力で、build した action を実行する
function runReviewFinish(world: AssertWorld, since: string): void {
  const token = process.env['GH_TOKEN'] ?? gh(['auth', 'token']).trim()
  const inputs = { 'token': token, 'pr': String(numberOf(world, 'pr')), 'job-status': 'success', 'review-outcome': 'success', 'review-conclusion': 'success', 'review-has-token': 'true', since }
  const variables = Object.fromEntries(Object.entries(inputs).map(([name, value]) => [`INPUT_${name.toUpperCase()}`, value]))
  const run = { GITHUB_REPOSITORY: sandboxOf(world).repo, GITHUB_SERVER_URL: 'https://github.com', GITHUB_RUN_ID: stateOf(world).requestId, GITHUB_RUN_ATTEMPT: '1' }
  execFileSync(process.execPath, [path.join(REPO_ROOT, 'actions', 'review-finish', 'dist', 'index.mjs')], { env: { ...process.env, ...run, ...variables }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

When('指摘の一覧を投稿せずに自動レビューが成功した後に、review-finish の action が 2 回実行される', function (this: AssertWorld) {
  const since = new Date().toISOString()
  runReviewFinish(this, since)
  runReviewFinish(this, since)
})

Given('親と子の draft の PR がある', async function (this: AssertWorld) {
  const target = sandboxOf(this)
  const parent = `${target.branchPrefix}/stack-parent`
  const child = `${target.branchPrefix}/stack-child`
  await branchWithFile(this, { branch: parent, from: 'main', file: 'cuj/stack-parent.md', content: '# 親\n\nスタックの親の変更です。\n' })
  await branchWithFile(this, { branch: child, from: parent, file: 'cuj/stack-child.md', content: '# 子\n\nスタックの子の変更です。\n' })
  remember(this, 'parentPr', 'CUJ_PARENT_PR', await createPull(this, 'スタックの親', parent, 'main', 'シナリオのテストのスタックの親です。', true))
  remember(this, 'pr', 'CUJ_PR', await createPull(this, 'スタックの子', child, parent, 'シナリオのテストのスタックの子です。', true))
})

async function createPullWithImageReference(this: AssertWorld): Promise<void> {
  const target = sandboxOf(this)
  const branch = `${target.branchPrefix}/attach`
  writeFileSync(path.join(workDirectory(this), 'cuj-shot.png'), Buffer.from(ONE_PIXEL_PNG, 'base64'))
  await branchWithFile(this, { branch, from: 'main', file: 'cuj/attach.md', content: '# 画像\n\n画像を載せる PR の変更です。\n' })
  remember(this, 'pr', 'CUJ_PR', await createPull(this, '画像を載せる', branch, 'main', `画面の様子です。\n\n${IMAGE_MARK}[画面](./cuj-shot.png)\n`, true))
}

Given('画像の印を本文に持つ draft の PR がある', createPullWithImageReference)
Given('下書きの PR の本文に、手元の画像 `cuj-shot.png` への参照がある', createPullWithImageReference)

function workDirectory(world: AssertWorld): string {
  sandboxOf(world)
  const work = process.env['CUJ_WORK']
  if (work === undefined) throw new Error('CUJ_WORK がありません')
  return work
}

function writeMarkdownFile(this: AssertWorld): void {
  writeFileSync(path.join(workDirectory(this), 'render.md'), '# 描かせる文書\n\n```mermaid\nflowchart LR\n  A[依頼] --> B[計画]\n```\n')
}

Given('描かせる Markdown のファイルが手元にある', writeMarkdownFile)
Given('手元に、見出しと Mermaid の図がある Markdown のファイル `render.md` がある', writeMarkdownFile)

Given('題に接頭辞のある使い捨てのボードがある', async function (this: AssertWorld) {
  const target = sandboxOf(this)
  const result = await callGithub(this, 'projects_write', { method: 'create_project', owner: target.owner, owner_type: 'org', title: `${target.titlePrefix} github-ops の確かめ` })
  const number = valueAt(result, 'number') ?? valueAt(result, 'project.number')
  if (typeof number !== 'number') throw new TypeError(`作ったボードの番号を読めません: ${JSON.stringify(result)}`)
  remember(this, 'project', 'CUJ_PROJECT', number)
})

// pecot-actions のワークフローの確かめの Then

Then('{word}.yml の実行が、{word} の契機で動き、結論が {word} になる', { timeout: (RUN_MINUTES + 5) * MINUTE }, async function (this: AssertWorld, name: string, event: string, conclusion: string) {
  requireCommandSucceeded(this)
  const runs = await waitTemplateRuns(this, name, event)
  if (runs.every(run => run.conclusion !== conclusion)) {
    throw new Error(`${name}.yml の実行に、${conclusion} で終わったものがありません: ${describeRuns(runs)}${attachFailedSteps(this, runs)}`)
  }
})

Then('{word}.yml の実行が、{word} の契機で失敗せずに終わる', { timeout: (RUN_MINUTES + 5) * MINUTE }, async function (this: AssertWorld, name: string, event: string) {
  requireCommandSucceeded(this)
  const runs = await waitTemplateRuns(this, name, event)
  const failed = runs.filter(run => !['success', 'skipped', 'neutral'].includes(run.conclusion))
  if (failed.length > 0) throw new Error(`${name}.yml の実行が失敗しました: ${describeRuns(failed)}${attachFailedSteps(this, failed)}`)
})

Then('{word}.yml の実行で、{word} の job が {word} になる', function (this: AssertWorld, name: string, job: string, conclusion: string) {
  const target = sandboxOf(this)
  const runs = storedRuns(this, name)
  const jobs = runs.flatMap(run => jobsOfRun(gh, target.repo, run.id))
  if (jobs.every(entry => !(entry.name === job && entry.conclusion === conclusion))) {
    throw new Error(`${name}.yml の実行に、${conclusion} の ${job} の job がありません: ${jobs.map(entry => `${entry.name}=${entry.conclusion}`).join(', ')}${attachFailedSteps(this, runs)}`)
  }
})

Then('{word}.yml の実行で、{string} の step が {word} になる', function (this: AssertWorld, name: string, step: string, conclusion: string) {
  const target = sandboxOf(this)
  const runs = storedRuns(this, name)
  const steps = runs.flatMap(run => jobsOfRun(gh, target.repo, run.id)).flatMap(job => job.steps)
  if (steps.every(entry => !(entry.name === step && entry.conclusion === conclusion))) {
    throw new Error(`${name}.yml の実行に、${conclusion} の ${step} の step がありません: ${steps.map(entry => `${entry.name}=${entry.conclusion}`).join(', ')}${attachFailedSteps(this, runs)}`)
  }
})

Then('pecot-github-ops.yml の実行が {int} 件あり、どれも {word} で終わる', { timeout: (RUN_MINUTES + 5) * MINUTE }, async function (this: AssertWorld, count: number, conclusion: string) {
  requireCommandSucceeded(this)
  const target = sandboxOf(this)
  const state = stateOf(this)
  const deadline = Date.now() + RUN_MINUTES * MINUTE
  let runs: WorkflowRun[] = []
  while (Date.now() < deadline) {
    runs = listRuns(target.repo, 'pecot-github-ops.yml', 'workflow_dispatch', whenStarted(this) - 5000).filter(run => run.displayTitle.includes(state.requestId))
    if (runs.length >= count && runs.every(run => run.status === 'completed')) break
    await sleep(POLL)
  }
  if (runs.length !== count || runs.some(run => run.status !== 'completed')) {
    throw new Error(`pecot-github-ops.yml の実行が ${String(count)} 件そろって終わりません: ${describeRuns(runs)}`)
  }
  const ordered = runs.toSorted((left, right) => requestIndex(left) - requestIndex(right))
  const others = ordered.filter(run => run.conclusion !== conclusion)
  if (others.length > 0) throw new Error(`pecot-github-ops.yml の実行に、${conclusion} でないものがあります: ${describeRuns(others)}${attachFailedSteps(this, others)}`)
  state.opsRuns = ordered.map(run => ({ run, result: pecotResult(target.repo, run) }))
  this.attach(JSON.stringify(state.opsRuns, undefined, 2), { mediaType: 'application/json', fileName: 'pecot-github-ops.yml の PECOT_RESULT' })
})

Then('pecot-github-ops.yml の {int} 件目の実行の PECOT_RESULT で、{word} の値が {word} になる', function (this: AssertWorld, index: number, key: string, expected: string) {
  const actual = textOf(valueAt(opsResult(this, index), key))
  if (actual !== expected) throw new Error(`pecot-github-ops.yml の ${String(index)} 件目の実行の PECOT_RESULT の ${key} が ${expected} でありません: ${actual}`)
})

Then('pecot-github-ops.yml の {int} 件目の実行の PECOT_RESULT で、{word} の値に {string} を含む', function (this: AssertWorld, index: number, key: string, expected: string) {
  const actual = textOf(valueAt(opsResult(this, index), key))
  if (!actual.includes(expected)) throw new Error(`pecot-github-ops.yml の ${String(index)} 件目の実行の PECOT_RESULT の ${key} に ${expected} がありません: ${actual}`)
})

Then('渡した名前のブランチが、テスト環境のリポの Issue に紐づく', function (this: AssertWorld) {
  const target = sandboxOf(this)
  const issue = numberOf(this, 'issue')
  const branch = `${target.branchPrefix}/${String(issue)}`
  const linked = gh(['issue', 'develop', '--list', String(issue), '-R', target.repo])
  if (linked.split('\n').every(line => line.split('\t', 1)[0] !== branch)) throw new Error(`Issue #${String(issue)} に紐づくブランチの中に ${branch} がありません: ${linked}`)
})

Then('pecot-github-ops.yml の {int} 件目の実行の PECOT_RESULT の設定が、テスト環境のリポの設定と同じになる', function (this: AssertWorld, index: number) {
  const settings = ghJson(['api', `repos/${sandboxOf(this).repo}`])
  const result = valueAt(opsResult(this, index), 'result')
  const names = ['default_branch', 'delete_branch_on_merge']
  const different = names.filter(name => valueAt(result, name) === undefined || valueAt(result, name) !== valueAt(settings, name))
  if (different.length > 0) throw new Error(`PECOT_RESULT の ${different.join('・')} が、テスト環境のリポの設定と違います: ${JSON.stringify(result)}`)
})

Then('pecot-github-ops.yml の {int} 件目の実行のログに、秘密鍵の値が出力されない', function (this: AssertWorld, index: number) {
  const run = stateOf(this).opsRuns[index - 1]?.run
  if (run === undefined) throw new Error(`pecot-github-ops.yml の ${String(index)} 件目の実行がありません`)
  const log = gh(['run', 'view', String(run.id), '-R', sandboxOf(this).repo, '--log'])
  if (log.includes('PRIVATE KEY')) throw new Error(`pecot-github-ops.yml の実行 ${String(run.id)} のログに、秘密鍵の値が出力されています`)
})

Then('pecot-github-ops.yml の {int} 件目の実行の Annotations に、{string} の警告が表示されない', function (this: AssertWorld, index: number, text: string) {
  const target = sandboxOf(this)
  const run = stateOf(this).opsRuns[index - 1]?.run
  if (run === undefined) throw new Error(`pecot-github-ops.yml の ${String(index)} 件目の実行がありません`)
  const jobs = arrayIn(ghJson(['api', `repos/${target.repo}/actions/runs/${String(run.id)}/jobs?per_page=100`]), 'jobs').filter(entry => isRecord(entry))
  const annotations = jobs.flatMap((job) => {
    const found = ghJson(['api', `repos/${target.repo}/check-runs/${textOf(job['id'] ?? '')}/annotations?per_page=100`])
    return Array.isArray(found) ? found.filter(entry => isRecord(entry)) : []
  })
  this.attach(JSON.stringify(annotations, undefined, 2), { mediaType: 'application/json', fileName: 'pecot-github-ops.yml の実行の Annotations' })
  const warnings = annotations.filter(entry => entry['annotation_level'] === 'warning' && textOf(entry['message'] ?? '').includes(text))
  if (warnings.length > 0) throw new Error(`pecot-github-ops.yml の実行 ${String(run.id)} の Annotations に、${text} の警告があります: ${warnings.map(entry => textOf(entry['message'] ?? '')).join(' / ')}`)
})

Then('pecot-github-ops.yml の実行で、{word} の job だけが動く', function (this: AssertWorld, job: string) {
  const target = sandboxOf(this)
  for (const { run } of stateOf(this).opsRuns) {
    const ran = jobsOfRun(gh, target.repo, run.id).filter(entry => entry.conclusion !== 'skipped').map(entry => entry.name)
    if (ran.length !== 1 || ran[0] !== job) throw new Error(`pecot-github-ops.yml の実行 ${String(run.id)} で動いた job が ${job} だけでありません: ${ran.join(', ')}`)
  }
})

function stackOf(result: Json): { change: string, number: unknown, pulls: number[] } {
  const pulls = arrayIn(valueAt(result, 'result.pull_requests'), 'pull_requests').map(entry => (typeof entry === 'number' ? entry : Number(valueAt(entry, 'number'))))
  return { change: textOf(valueAt(result, 'result.change')), number: valueAt(result, 'result.number'), pulls }
}

Then('pecot-github-ops.yml の stack-register の 2 件の結果で、親と子の順のスタックが 1 つのまま変わらない', function (this: AssertWorld) {
  const first = stackOf(opsResult(this, 1))
  const second = stackOf(opsResult(this, 2))
  const parent = numberOf(this, 'parentPr')
  const child = numberOf(this, 'pr')
  const problems = [
    ...(['created', 'added'].includes(first.change) ? [] : [`1 件目の change が created・added でない: ${first.change}`]),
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

Then('pecot-github-ops.yml の 1 件目の実行の PECOT_RESULT の欄と選択肢が、使い捨てのボードの欄と同じになる', async function (this: AssertWorld) {
  const target = sandboxOf(this)
  const reported = arrayIn(valueAt(opsResult(this, 1), 'result.fields'), 'fields')
  const board = arrayIn(await callGithub(this, 'projects_list', { method: 'list_project_fields', owner: target.owner, owner_type: 'org', project_number: numberOf(this, 'project'), perPage: 50 }), 'fields')
  const boardFields = new Map(board.map(field => [textOf(valueAt(field, 'name')), optionNames(field)]))
  const reportedFields = new Map(reported.map(field => [textOf(valueAt(field, 'name')), optionNames(field)]))
  // 公式の MCP の一覧に出ない欄（Created など）があるので、両方に出る欄の選択肢を比べる
  const differences = [...boardFields].filter(([name, options]) => reportedFields.has(name) && reportedFields.get(name) !== options).map(([name, options]) => ({ name, board: options, reported: reportedFields.get(name) }))
  if (!boardFields.has('cuj-size') || !reportedFields.has('cuj-size') || differences.length > 0) {
    throw new Error(`PECOT_RESULT の欄と使い捨てのボードの欄が違います: ${JSON.stringify({ differences, board: Object.fromEntries(boardFields) })}`)
  }
})

Then('pecot-github-ops.yml の 2 件目の実行の PECOT_RESULT のビューが、使い捨てのボードにある', async function (this: AssertWorld) {
  const target = sandboxOf(this)
  const number = valueAt(opsResult(this, 2), 'result.number')
  const views = arrayIn(await callGithub(this, 'projects_list', { method: 'list_project_views', owner: target.owner, owner_type: 'org', project_number: numberOf(this, 'project'), perPage: 50 }), 'views')
  if (views.every(view => valueAt(view, 'number') !== number)) {
    throw new Error(`使い捨てのボードに、PECOT_RESULT のビュー ${textOf(number)} がありません: ${JSON.stringify(views)}`)
  }
})

function requireImageUrlInBody(this: AssertWorld): void {
  const target = sandboxOf(this)
  const body = gh(['api', `repos/${target.repo}/pulls/${String(numberOf(this, 'pr'))}`, '--jq', '.body'])
  if (body.includes('./cuj-shot.png') || !/!\[[^\]]*\]\(https:\/\/|<img [^>]*src="https:\/\//.test(body)) {
    throw new Error(`検証用の PR の本文の画像の印が、画像の URL に替わっていません: ${body}`)
  }
}

Then('pecot-github-ops.yml が、検証用の PR の本文の画像の印を画像の URL に替える', requireImageUrlInBody)
Then('PR の本文の画像の参照が、アップロードされた画像の URL に変わる', requireImageUrlInBody)

Then('Scenario の後に、sandbox-diff でテスト環境のリポの設定のずれが 0 件になる', function (this: AssertWorld) {
  const target = sandboxOf(this)
  const environment = { ...process.env, PECOT_SANDBOX_REPOSITORY: target.repo, PECOT_SANDBOX_PROJECT_NUMBER: String(target.projectNumber) }
  const result = spawnSync(path.join(REPO_ROOT, 'plugins/pecot-workflow/cli/bin/sandbox-diff.sh'), [], { cwd: REPO_ROOT, env: environment, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 })
  if (result.status !== 0) {
    throw new Error(`sandbox-diff で、テスト環境のリポの設定にずれがあります（終了コード ${String(result.status)}）: ${`${result.stdout}\n${result.stderr}`.slice(-2000)}`)
  }
})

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

// 待っていた Issue の欄が、すべて expected の値になるまで待つ
async function waitForWaitingFields(world: AssertWorld, expected: Readonly<Record<string, string>>, limit = 10 * MINUTE): Promise<void> {
  const deadline = Date.now() + limit
  let fields: ReadonlyMap<string, string> = new Map()
  while (Date.now() < deadline) {
    fields = await waitingFields(world, Object.keys(expected))
    if (Object.entries(expected).every(([name, value]) => fields.get(name) === value)) return
    await sleep(POLL)
  }
  throw new Error(`待っていた Issue #${String(numberOf(world, 'waiting'))} の欄が、${JSON.stringify(expected)} になりません: ${JSON.stringify(Object.fromEntries(fields))}`)
}

Then('待っていた Issue の pecot-status が Ready のまま、Status が Todo になる', { timeout: 15 * MINUTE }, async function (this: AssertWorld) {
  await waitForWaitingFields(this, { 'pecot-status': 'Ready', 'Status': 'Todo' })
})

Then('最初に Archived の列に置いたカードが、ボードから無くなる', { timeout: 15 * MINUTE }, async function (this: AssertWorld) {
  const number = numberOf(this, 'archived')
  const deadline = Date.now() + 10 * MINUTE
  while (Date.now() < deadline) {
    if (await boardItemOf(this, number, ['pecot-status']) === undefined) return
    await sleep(POLL)
  }
  throw new Error(`最初に Archived の列に置いた Issue #${String(number)} のカードが、ボードに残っています`)
})

Then('そのカードの Issue は、テスト環境のリポに残る', function (this: AssertWorld) {
  const target = sandboxOf(this)
  const number = numberOf(this, 'archived')
  const found = gh(['api', `repos/${target.repo}/issues/${String(number)}`, '--jq', '.number']).trim()
  if (found !== String(number)) throw new Error(`Issue #${String(number)} が、テスト環境のリポにありません: ${found}`)
})

Then('待っていた Issue の pecot-status が Ready になる', { timeout: 15 * MINUTE }, async function (this: AssertWorld) {
  const deadline = Date.now() + 10 * MINUTE
  let status = ''
  while (Date.now() < deadline) {
    const fields = await waitingFields(this, ['pecot-status'])
    status = fields.get('pecot-status') ?? ''
    if (status === 'Ready') return
    await sleep(POLL)
  }
  throw new Error(`待っていた Issue #${String(numberOf(this, 'waiting'))} の pecot-status が Ready になりません: ${status}`)
})

Then('待っていた Issue の pecot-status が Blocked のまま、Status が Needs Attention になる', { timeout: 15 * MINUTE }, async function (this: AssertWorld) {
  const deadline = Date.now() + 10 * MINUTE
  let fields: ReadonlyMap<string, string> = new Map()
  while (Date.now() < deadline) {
    fields = await waitingFields(this, ['pecot-status', 'Status'])
    if (fields.get('Status') === 'Needs Attention') break
    await sleep(POLL)
  }
  if (fields.get('pecot-status') !== 'Blocked' || fields.get('Status') !== 'Needs Attention') {
    throw new Error(`待っていた Issue #${String(numberOf(this, 'waiting'))} の欄が、Blocked と Needs Attention になりません: ${JSON.stringify(Object.fromEntries(fields))}`)
  }
})

Then('pecot-review.yml のレビューで、検証用の PR に {word} の ## Findings のコメントが付く', function (this: AssertWorld, login: string) {
  const comments = issueComments(this, pullNumber(this))
  if (comments.every(comment => !(comment.login === login && isFindings(comment)))) {
    throw new Error(`検証用の PR に ${login} の ## Findings のコメントがありません: ${comments.map(comment => `${comment.login}: ${comment.body.slice(0, 40)}`).join(' / ') || 'なし'}`)
  }
})

Then('pecot-review.yml のレビューで、検証用の PR に ## Findings のコメントとレビューの停止のコメントが付かない', function (this: AssertWorld) {
  const found = issueComments(this, pullNumber(this)).filter(comment => isFindings(comment) || isStopped(comment) || isNotPosted(comment))
  if (found.length > 0) throw new Error(`検証用の PR に、レビューのコメントが付きました: ${found.map(comment => comment.body.slice(0, 80)).join(' / ')}`)
})

Then('pecot-review.yml のレビューで、検証用の PR のレビューの停止のコメントが 1 つで、上限の変数と合言葉を含む', function (this: AssertWorld) {
  const stopped = issueComments(this, pullNumber(this)).filter(comment => isStopped(comment))
  const missing = ['PECOT_REVIEW_MAX_TURNS', 'PECOT_REVIEW_TIMEOUT_MINUTES', '@pecotbot review'].filter(text => !stopped[0]?.body.includes(text))
  if (stopped.length !== 1 || missing.length > 0) {
    throw new Error(`レビューの停止のコメントが ${String(stopped.length)} 個で、欠けた語は ${missing.join(', ') || 'なし'} です: ${stopped.map(comment => comment.body).join('\n---\n')}`)
  }
})

Then('検証用の PR に、指摘の一覧が無いことを知らせる bot のコメントが 1 件だけ投稿される', function (this: AssertWorld) {
  const comments = issueComments(this, pullNumber(this))
  const found = comments.filter(comment => comment.isBot && isNotPosted(comment))
  if (found.length !== 1 || !found[0]?.body.startsWith('## Review incomplete')) {
    throw new Error(`指摘の一覧が無いことを知らせる bot のコメントは ${String(found.length)} 件です: ${comments.map(comment => `${comment.login}: ${comment.body}`).join('\n---\n') || 'なし'}`)
  }
})

Then('pecot-review.yml の PR の確認の結果が、レビューする判定になる', function (this: AssertWorld) {
  requireCommandSucceeded(this)
  const output = readFileSync(path.join(workDirectory(this), 'check-the-pr.output'), 'utf8')
  if (!output.split('\n').includes('ok=true')) throw new Error(`Check the PR の step の出力の ok が true でありません: ${output}`)
})

Then('テスト環境のリポのコメントに、eyes のリアクションが付く', function (this: AssertWorld) {
  const endpoint = `repos/${sandboxOf(this).repo}/issues/comments/${String(numberOf(this, 'comment'))}/reactions`
  const contents = ghJson(['api', endpoint, '--jq', '[.[].content]'])
  if (!Array.isArray(contents) || !contents.includes('eyes')) throw new Error(`コメントに eyes のリアクションがありません: ${JSON.stringify(contents)}`)
})
