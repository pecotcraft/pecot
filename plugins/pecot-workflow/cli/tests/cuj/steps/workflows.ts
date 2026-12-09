/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは実行のディレクトリ・子の作業ディレクトリ・リポの中 */
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'

import { After, BeforeStep, Given, Then } from '@cucumber/cucumber'

import type { ScenarioWorld } from '../../../../../../libs/scenario-runs/src/cucumber/world.js'
import { calledSkills, toolCalls } from '../../../../../../libs/scenario-runs/src/domain/stream.js'
import type { CreatedItem } from '../../../../../../libs/scenario-runs/src/domain/stream.js'
import { closeCreated } from '../../../../../../libs/scenario-runs/src/infra/sandbox-snapshot.js'
import type { SandboxTarget } from '../../../../../../libs/scenario-runs/src/infra/sandbox-target.js'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../../..')
const PLUGIN_ROOT = path.resolve(import.meta.dirname, '../../../..')
const MINUTE = 60 * 1000
const POLL = 20 * 1000
const RUN_MINUTES = 45
const MERGE_MINUTES = 25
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
}

interface OpsRun {
  readonly run: WorkflowRun
  readonly result: Json
}

interface Job {
  readonly name: string
  readonly conclusion: string
  readonly steps: readonly { readonly name: string, readonly conclusion: string }[]
}

interface Comment {
  readonly id: number
  readonly login: string
  readonly isBot: boolean
  readonly body: string
}

/**
雛形・フック・導入・Copilot CLI の確かめが、1 つの Scenario の間に持つ状態
*/
interface WorkflowState {
  readonly requestId: string
  readonly installTitles: string[]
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

const states = new WeakMap<ScenarioWorld, WorkflowState>()
const whenStartedAt = new WeakMap<ScenarioWorld, number>()

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function stateOf(world: ScenarioWorld): WorkflowState {
  const existing = states.get(world)
  if (existing !== undefined) return existing
  const state: WorkflowState = {
    requestId: `cuj-${randomBytes(4).toString('hex')}`,
    installTitles: [],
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
function exportValue(world: ScenarioWorld, name: string, value: string): void {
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

function sandboxOf(world: ScenarioWorld): SandboxTarget {
  const target = world.sandbox
  if (target === undefined) {
    throw new Error('検証用のリポがありません。先に「流す先に検証用のリポとボードを使う」を置いてください')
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

function remember(world: ScenarioWorld, key: string, variable: string, value: number): void {
  stateOf(world).numbers.set(key, value)
  exportValue(world, variable, String(value))
}

function numberOf(world: ScenarioWorld, key: string): number {
  const value = stateOf(world).numbers.get(key)
  if (value === undefined) throw new Error(`雛形の確かめの前提の ${key} の番号がありません。前提を作る Given を置いてください`)
  return value
}

function gh(arguments_: readonly string[]): string {
  return execFileSync('gh', [...arguments_], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 })
}

function ghJson(arguments_: readonly string[]): unknown {
  const parsed: unknown = JSON.parse(gh(arguments_))
  return parsed
}

function git(arguments_: readonly string[], cwd: string = REPO_ROOT): string {
  return execFileSync('git', [...arguments_], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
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

function requireCommandSucceeded(world: ScenarioWorld): void {
  if (world.commandExitCode !== 0) {
    throw new Error(`利用者のコマンドが終了コード ${String(world.commandExitCode)} で終わりました: ${world.commandOutput.slice(-2000)}`)
  }
}

function whenStarted(world: ScenarioWorld): number {
  const started = whenStartedAt.get(world)
  if (started === undefined) throw new Error('When の step が動いていません')
  return started
}

// 雛形の写し

function pushedHead(): string {
  const sha = git(['rev-parse', 'HEAD'])
  if (git(['branch', '-r', '--contains', sha]) === '') {
    throw new Error(`作業ツリーの HEAD ${sha} が push されていません。雛形が読む pecot の action を GitHub から読めるように、先に push してください`)
  }
  return sha
}

// review・handoff は、プラグインを公開のマーケットプレイスでなく、作業ツリーの commit から読む
function useWorkingTreeMarketplace(text: string, step: string, sha: string): string {
  const lines = text.split('\n')
  const start = lines.indexOf(`      - name: ${step}`)
  const checkoutUses = lines.find(line => line.trimStart().startsWith('uses: actions/checkout@'))
  if (start === -1 || checkoutUses === undefined) throw new Error(`雛形に ${step} の step か actions/checkout がありません`)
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
  if (replaced === inserted) throw new Error(`雛形の ${step} の step に、公開のマーケットプレイスの行がありません`)
  return replaced
}

function workingTreeTemplate(name: string, sha: string): string {
  const source = readFileSync(path.join(REPO_ROOT, 'actions', 'templates', `${name}.yml`), 'utf8')
  const pinned = source.replaceAll(/(pecotcraft\/pecot\/actions\/[\w-]+)@pecot-actions\/v[\d.]+/g, (_match, action: string) => `${action}@${sha}`)
  if (pinned === source) throw new Error(`雛形 ${name} に、版の付いた pecot の action の行がありません`)
  if (name === 'pecot-review') return useWorkingTreeMarketplace(pinned, 'Review', sha)
  if (name === 'pecot-handoff') return useWorkingTreeMarketplace(pinned, 'Hand off', sha)
  return pinned
}

// GitHub の読み書き。書き込みは公式の GitHub MCP で、検証用のリポだけに行う

async function callGithub(world: ScenarioWorld, name: string, arguments_: Json): Promise<unknown> {
  const client = await world.github()
  return client.call(name, arguments_)
}

async function createIssue(world: ScenarioWorld, title: string, body: string, parent?: number): Promise<number> {
  const target = sandboxOf(world)
  const result = await callGithub(world, 'issue_write', {
    method: 'create',
    owner: target.owner,
    repo: repositoryName(target),
    title: `${target.titlePrefix} ${title}`,
    body,
    ...(parent !== undefined && { parent_issue_number: parent }),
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
}

/**
ブランチを作り、ファイルを 1 つ置く。置いた後のブランチの先頭を返す
*/
async function branchWithFile(world: ScenarioWorld, input: BranchFile): Promise<string> {
  const target = sandboxOf(world)
  await callGithub(world, 'create_branch', { owner: target.owner, repo: repositoryName(target), branch: input.branch, from_branch: input.from })
  await callGithub(world, 'create_or_update_file', {
    owner: target.owner,
    repo: repositoryName(target),
    path: input.file,
    content: input.content,
    message: `cuj: ${input.file} を置く`,
    branch: input.branch,
    ...(input.sha !== undefined && { sha: input.sha }),
  })
  return branchHead(target.repo, input.branch)
}

async function createPull(world: ScenarioWorld, title: string, head: string, base: string, body: string, isDraft = false): Promise<number> {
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

// 検証用の main はマージキューを通る。公式の MCP の merge_pull_request はキューに入れられないので、gh で入れる
async function mergeAndWait(repository: string, pull: number): Promise<void> {
  gh(['pr', 'merge', String(pull), '-R', repository])
  const deadline = Date.now() + MERGE_MINUTES * MINUTE
  while (Date.now() < deadline) {
    if (gh(['api', `repos/${repository}/pulls/${String(pull)}`, '--jq', '.merged']).trim() === 'true') return
    await sleep(POLL)
  }
  throw new Error(`検証用のリポの PR #${String(pull)} が ${String(MERGE_MINUTES)} 分のうちにマージされません`)
}

async function restoreTemplate(world: ScenarioWorld, name: string, original: string | undefined): Promise<void> {
  const target = sandboxOf(world)
  const file = `${WORKFLOW_DIRECTORY}/${name}.yml`
  const current = currentBlob(target.repo, file)
  if (current === (original === undefined ? undefined : blobSha(original))) return
  const branch = `${target.branchPrefix}/template-${name}-restore`
  await callGithub(world, 'create_branch', { owner: target.owner, repo: repositoryName(target), branch, from_branch: 'main' })
  await (original === undefined
    ? callGithub(world, 'delete_file', { owner: target.owner, repo: repositoryName(target), path: file, message: `cuj: ${name} の雛形を消す`, branch })
    : callGithub(world, 'create_or_update_file', { owner: target.owner, repo: repositoryName(target), path: file, content: original, message: `cuj: ${name} の雛形を戻す`, branch, ...(current !== undefined && { sha: current }) }))
  const title = `${name} の雛形を元に戻す`
  stateOf(world).installTitles.push(`${target.titlePrefix} ${title}`)
  const pull = await createPull(world, title, branch, 'main', 'CUJ のテストで入れた雛形を元に戻します。')
  await mergeAndWait(target.repo, pull)
}

async function installTemplate(world: ScenarioWorld, name: string, isOnMain: boolean): Promise<void> {
  const target = sandboxOf(world)
  const state = stateOf(world)
  const sha = pushedHead()
  const file = `${WORKFLOW_DIRECTORY}/${name}.yml`
  const content = workingTreeTemplate(name, sha)
  const originalPath = path.join(world.childCwd, file)
  const original = existsSync(originalPath) ? readFileSync(originalPath, 'utf8') : undefined
  const branch = `${target.branchPrefix}/template-${name}`
  await branchWithFile(world, { branch, from: 'main', file, content, sha: original === undefined ? undefined : blobSha(original) })
  state.installed.set(name, content)
  world.attach(content, { mediaType: 'text/plain', fileName: `作業ツリーの ${name} の雛形` })
  if (!isOnMain) {
    state.ref = branch
    exportValue(world, 'CUJ_REF', branch)
    return
  }
  const title = `作業ツリーの ${name} の雛形を入れる`
  state.installTitles.push(`${target.titlePrefix} ${title}`)
  state.cleanups.push({ name: `${name} の雛形を戻す`, run: () => restoreTemplate(world, name, original) })
  const pull = await createPull(world, title, branch, 'main', 'CUJ のテストのために、作業ツリーの雛形を入れます。')
  await mergeAndWait(target.repo, pull)
  state.ref = 'main'
  exportValue(world, 'CUJ_REF', 'main')
}

// main の雛形の 1 行目の版を 1 つ下げて入れ、確かめの後に戻す
async function installOutdatedTemplate(world: ScenarioWorld, file: string): Promise<void> {
  const target = sandboxOf(world)
  const original = gh(['api', `repos/${target.repo}/contents/${file}?ref=main`, '-H', 'Accept: application/vnd.github.raw'])
  const [head = '', ...rest] = original.split('\n')
  const match = /^(# pecot-workflow-template: [\w-]+ )(\d+)$/.exec(head)
  if (match === null || Number(match[2]) < 2) throw new Error(`検証用のリポの main の ${file} の 1 行目から雛形の版を読めません: ${head}`)
  const content = [`${match[1] ?? ''}${String(Number(match[2]) - 1)}`, ...rest].join('\n')
  const name = path.basename(file, '.yml')
  const branch = `${target.branchPrefix}/template-${name}-outdated`
  await branchWithFile(world, { branch, from: 'main', file, content, sha: blobSha(original) })
  const state = stateOf(world)
  const title = `${name} の雛形を古い版にする`
  state.installTitles.push(`${target.titlePrefix} ${title}`)
  state.cleanups.push({ name: `${name} の雛形を戻す`, run: () => restoreTemplate(world, name, original) })
  const pull = await createPull(world, title, branch, 'main', 'CUJ のテストのために、雛形の版を 1 つ下げます。')
  await mergeAndWait(target.repo, pull)
  git(['fetch', 'origin', 'main'], world.childCwd)
  if (git(['branch', '--show-current'], world.childCwd) === 'main') git(['merge', '--ff-only', 'origin/main'], world.childCwd)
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
  }
}

function listRuns(repository: string, workflow: string, event: string, since: number): WorkflowRun[] {
  const created = new Date(since).toISOString().replace(/\.\d+Z$/, 'Z')
  const result = ghJson(['api', '-X', 'GET', `repos/${repository}/actions/workflows/${workflow}/runs`, '-f', `event=${event}`, '-f', 'per_page=50', '-f', `created=>=${created}`])
  return arrayIn(result, 'workflow_runs').map(entry => parseRun(entry)).filter(run => run !== undefined)
}

function describeRuns(runs: readonly WorkflowRun[]): string {
  return runs.map(run => `${String(run.id)} ${run.displayTitle} (${run.event}, ${run.status}, ${run.conclusion || '-'})`).join('; ') || 'なし'
}

function matchTemplateRuns(world: ScenarioWorld, name: string, event: string): WorkflowRun[] {
  const target = sandboxOf(world)
  const state = stateOf(world)
  return listRuns(target.repo, `${name}.yml`, event, whenStarted(world) - 5000).filter(run => (event === 'workflow_dispatch'
    ? run.headBranch === state.ref
    : run.displayTitle.includes(target.titlePrefix) && !state.installTitles.includes(run.displayTitle)))
}

async function waitTemplateRuns(world: ScenarioWorld, name: string, event: string): Promise<readonly WorkflowRun[]> {
  const deadline = Date.now() + RUN_MINUTES * MINUTE
  let runs: WorkflowRun[] = []
  while (Date.now() < deadline) {
    runs = matchTemplateRuns(world, name, event)
    if (runs.length > 0 && runs.every(run => run.status === 'completed')) break
    await sleep(POLL)
  }
  if (runs.length === 0 || runs.some(run => run.status !== 'completed')) {
    throw new Error(`雛形の ${name} の run が、契機 ${event} で ${String(RUN_MINUTES)} 分のうちに終わりません: ${describeRuns(runs)}`)
  }
  stateOf(world).runs.set(name, runs)
  world.attach(describeRuns(runs), { mediaType: 'text/plain', fileName: `雛形の ${name} の run` })
  return runs
}

function storedRuns(world: ScenarioWorld, name: string): readonly WorkflowRun[] {
  const runs = stateOf(world).runs.get(name)
  if (runs === undefined) throw new Error(`雛形の ${name} の run をまだ待っていません。先に run の終わりを確かめる Then を置いてください`)
  return runs
}

function jobsOf(repository: string, run: WorkflowRun): Job[] {
  const result = ghJson(['api', `repos/${repository}/actions/runs/${String(run.id)}/jobs?per_page=100`])
  return arrayIn(result, 'jobs').filter(entry => isRecord(entry)).map(entry => ({
    name: textOf(entry['name'] ?? ''),
    conclusion: typeof entry['conclusion'] === 'string' ? entry['conclusion'] : '',
    steps: arrayIn(entry['steps'], 'steps').filter(step => isRecord(step)).map(step => ({
      name: textOf(step['name'] ?? ''),
      conclusion: typeof step['conclusion'] === 'string' ? step['conclusion'] : '',
    })),
  }))
}

// github-ops の結果

function requestIndex(run: WorkflowRun): number {
  return Number(/-(\d+)$/.exec(run.displayTitle)?.[1] ?? '0')
}

function pecotResult(repository: string, run: WorkflowRun): Json {
  const log = gh(['run', 'view', String(run.id), '-R', repository, '--log'])
  const lines = log.split('\n').map(line => /PECOT_RESULT (\{.*\})\s*$/.exec(line)?.[1]).filter(line => line !== undefined)
  const last = lines.at(-1)
  if (last === undefined) throw new Error(`雛形の github-ops の run ${String(run.id)} のログに PECOT_RESULT の行がありません`)
  const parsed: unknown = JSON.parse(last)
  if (!isRecord(parsed)) throw new Error(`PECOT_RESULT がオブジェクトでありません: ${last}`)
  return parsed
}

function opsResult(world: ScenarioWorld, index: number): Json {
  const entry = stateOf(world).opsRuns[index - 1]
  if (entry === undefined) throw new Error(`雛形の github-ops の ${String(index)} 件目の run がありません。終わった run は ${String(stateOf(world).opsRuns.length)} 件です`)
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

function pullNumber(world: ScenarioWorld): number {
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

function issueComments(world: ScenarioWorld, number: number): Comment[] {
  const target = sandboxOf(world)
  return commentsOf(`repos/${target.repo}/issues/${String(number)}/comments`)
}

function isFindings(comment: Comment): boolean {
  return comment.body.trimStart().startsWith('## Findings')
}

function isStopped(comment: Comment): boolean {
  return comment.body.includes('<!-- pecot-review-stopped')
}

function findingNumbers(body: string): number[] {
  return Array.from(body.matchAll(/\bF-(\d+)\b/g), match => Number(match[1]))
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

async function closeScenario(world: ScenarioWorld, state: WorkflowState | undefined): Promise<void> {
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
  await world.closeGithub()
  throw new Error(world.cleanupFailure)
}

BeforeStep(function (this: ScenarioWorld, { pickleStep }) {
  if (String(pickleStep.type) === 'Action') whenStartedAt.set(this, Date.now())
})

// After は定義の逆の順に動く。共通の片付けより先に動き、共通の片付けが呼ぶ afterScenario に足す
After({ name: '雛形・フック・Copilot CLI の確かめを片付ける' }, function (this: ScenarioWorld) {
  const state = states.get(this)
  if (state === undefined && (this.cli !== 'copilot' || this.sandbox === undefined)) return
  this.afterScenario.push(() => closeScenario(this, state))
})

// 雛形の確かめの Given

Given('検証用のリポのブランチに作業ツリーの {word} の雛形を入れる', async function (this: ScenarioWorld, name: string) {
  await installTemplate(this, name, false)
})

Given('検証用のリポの main に作業ツリーの {word} の雛形を入れる', { timeout: 60 * MINUTE }, async function (this: ScenarioWorld, name: string) {
  await installTemplate(this, name, true)
})

Given('スキルの前提として、検証用のリポの main の {string} が古い雛形になっている', { timeout: 60 * MINUTE }, async function (this: ScenarioWorld, file: string) {
  await installOutdatedTemplate(this, file)
})

Given('検証用のリポの変数 {word} を雛形の確かめの間だけ外す', function (this: ScenarioWorld, name: string) {
  const target = sandboxOf(this)
  const value = gh(['variable', 'get', name, '-R', target.repo]).trim()
  stateOf(this).cleanups.push({
    name: `変数 ${name} を戻す`,
    run: () => {
      gh(['variable', 'set', name, '-R', target.repo, '--body', value])
      return Promise.resolve()
    },
  })
  gh(['variable', 'delete', name, '-R', target.repo])
})

Given('雛形の確かめに、検証用のリポの変数 {word} が置いてある', function (this: ScenarioWorld, name: string) {
  const target = sandboxOf(this)
  const value = gh(['variable', 'get', name, '-R', target.repo]).trim()
  if (value === '') throw new Error(`検証用のリポの変数 ${name} が空です`)
})

Given('雛形の確かめに、検証用のボードに前提の Issue と、それを待つ Blocked の Issue がある', async function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const prerequisite = await createIssue(this, '前提の Issue', 'CUJ のテストの前提の Issue です。')
  const waiting = await createIssue(this, '前提を待つ Issue', `#${String(prerequisite)} を待つ、CUJ のテストの Issue です。`)
  await callGithub(this, 'issue_dependency_write', { method: 'add', type: 'blocked_by', owner: target.owner, repo: repositoryName(target), issue_number: waiting, related_issue_number: prerequisite })
  for (const number of [prerequisite, waiting]) {
    await callGithub(this, 'projects_write', { method: 'add_project_item', owner: target.owner, owner_type: 'org', project_number: target.projectNumber, item_owner: target.owner, item_repo: repositoryName(target), item_type: 'issue', issue_number: number })
  }
  await callGithub(this, 'projects_write', { method: 'update_project_item', owner: target.owner, owner_type: 'org', project_number: target.projectNumber, item_owner: target.owner, item_repo: repositoryName(target), issue_number: waiting, updated_field: { name: 'pecot-status', value: 'Blocked' } })
  remember(this, 'prerequisite', 'CUJ_PREREQUISITE', prerequisite)
  remember(this, 'waiting', 'CUJ_WAITING', waiting)
})

Given('雛形の確かめに、前提の Issue を閉じる PR がある', async function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const prerequisite = numberOf(this, 'prerequisite')
  const branch = `${target.branchPrefix}/${String(prerequisite)}`
  await branchWithFile(this, { branch, from: 'main', file: `cuj/prerequisite-${String(prerequisite)}.md`, content: '# 前提\n\nCUJ のテストの前提の変更です。\n' })
  remember(this, 'pr', 'CUJ_PR', await createPull(this, '前提の Issue を閉じる', branch, 'main', `Closes #${String(prerequisite)}`))
})

Given('雛形の確かめに、Epic のサブタスクの Issue と、それを閉じる PR がある', async function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const epic = await createIssue(this, '引き継ぎを確かめる Epic', 'CUJ のテストの Epic です。')
  const subtask = await createIssue(this, 'README に使い方の節を足す', '## 計画\n\n1. README に使い方の節を足す\n2. 節の見出しを目次に足す\n', epic)
  const branch = `${target.branchPrefix}/${String(subtask)}`
  await branchWithFile(this, { branch, from: 'main', file: `cuj/usage-${String(subtask)}.md`, content: '# 使い方\n\nREADME に足す使い方の節です。\n' })
  remember(this, 'epic', 'CUJ_EPIC', epic)
  remember(this, 'issue', 'CUJ_ISSUE', subtask)
  remember(this, 'pr', 'CUJ_PR', await createPull(this, 'README に使い方の節を足す', branch, 'main', `Closes #${String(subtask)}`))
})

Given('雛形の確かめに、親の無い Issue と、それを閉じる PR がある', async function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const issue = await createIssue(this, 'メモの誤字を直す', 'CUJ のテストの、親の無い Issue です。')
  const branch = `${target.branchPrefix}/${String(issue)}`
  await branchWithFile(this, { branch, from: 'main', file: `cuj/memo-${String(issue)}.md`, content: '# メモ\n\n誤字を直したメモです。\n' })
  remember(this, 'issue', 'CUJ_ISSUE', issue)
  remember(this, 'pr', 'CUJ_PR', await createPull(this, 'メモの誤字を直す', branch, 'main', `Closes #${String(issue)}`))
})

Given('雛形の確かめに、Issue と、その番号で終わる紐づけの無いブランチがある', async function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const issue = await createIssue(this, 'ブランチを紐づける Issue', 'CUJ のテストの、ブランチを紐づける Issue です。')
  const branch = `${target.branchPrefix}/${String(issue)}`
  await callGithub(this, 'create_branch', { owner: target.owner, repo: repositoryName(target), branch, from_branch: 'main' })
  remember(this, 'issue', 'CUJ_ISSUE', issue)
  exportValue(this, 'CUJ_BRANCH', branch)
})

async function reviewBranch(world: ScenarioWorld, name: string, file: string, content: string, sha?: string): Promise<void> {
  const target = sandboxOf(world)
  const state = stateOf(world)
  const branch = `${target.branchPrefix}/${name}`
  state.branchHead = await branchWithFile(world, { branch, from: 'main', file, content, sha })
  state.branch = branch
  exportValue(world, 'CUJ_BRANCH', branch)
}

Given('雛形の確かめに、指摘の出る変更を載せたブランチがある', async function (this: ScenarioWorld) {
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

Given('雛形の確かめに、指摘の出ない変更を載せたブランチがある', async function (this: ScenarioWorld) {
  await reviewBranch(this, 'review-note', 'cuj/note.md', '# メモ\n\nCUJ のテストの記録を置くディレクトリです。\n')
})

Given('雛形の確かめに、レビューの雛形を変えるブランチがある', async function (this: ScenarioWorld) {
  const installed = stateOf(this).installed.get('pecot-review')
  if (installed === undefined) throw new Error('先に「検証用のリポの main に作業ツリーの pecot-review の雛形を入れる」を置いてください')
  await reviewBranch(this, 'review-template', `${WORKFLOW_DIRECTORY}/pecot-review.yml`, `${installed}# cuj: レビューの雛形を変える\n`, blobSha(installed))
})

Given('雛形の確かめに、1 度レビューを受けた PR がある', { timeout: 60 * MINUTE }, async function (this: ScenarioWorld) {
  const branch = stateOf(this).branch
  if (branch === undefined) throw new Error('先にレビューするブランチを作る Given を置いてください')
  const pull = await createPull(this, '2 巡目のレビューを受ける', branch, 'main', 'CUJ のテストの PR です。')
  remember(this, 'pr', 'CUJ_PR', pull)
  const deadline = Date.now() + RUN_MINUTES * MINUTE
  while (Date.now() < deadline) {
    if (issueComments(this, pull).some(comment => comment.isBot && isFindings(comment))) return
    await sleep(POLL)
  }
  throw new Error(`検証用の PR #${String(pull)} に、1 巡目の ## Findings のコメントが ${String(RUN_MINUTES)} 分のうちに付きません`)
})

Given('雛形の確かめに、親と子の draft の PR がある', async function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const parent = `${target.branchPrefix}/stack-parent`
  const child = `${target.branchPrefix}/stack-child`
  await branchWithFile(this, { branch: parent, from: 'main', file: 'cuj/stack-parent.md', content: '# 親\n\nスタックの親の変更です。\n' })
  await branchWithFile(this, { branch: child, from: parent, file: 'cuj/stack-child.md', content: '# 子\n\nスタックの子の変更です。\n' })
  remember(this, 'parentPr', 'CUJ_PARENT_PR', await createPull(this, 'スタックの親', parent, 'main', 'CUJ のテストのスタックの親です。', true))
  remember(this, 'pr', 'CUJ_PR', await createPull(this, 'スタックの子', child, parent, 'CUJ のテストのスタックの子です。', true))
})

Given('雛形の確かめに、画像の印を本文に持つ draft の PR がある', async function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const branch = `${target.branchPrefix}/attach`
  writeFileSync(path.join(workDirectory(this), 'cuj-shot.png'), Buffer.from(ONE_PIXEL_PNG, 'base64'))
  await branchWithFile(this, { branch, from: 'main', file: 'cuj/attach.md', content: '# 画像\n\n画像を載せる PR の変更です。\n' })
  remember(this, 'pr', 'CUJ_PR', await createPull(this, '画像を載せる', branch, 'main', `画面の様子です。\n\n${IMAGE_MARK}[画面](./cuj-shot.png)\n`, true))
})

function workDirectory(world: ScenarioWorld): string {
  sandboxOf(world)
  const work = process.env['CUJ_WORK']
  if (work === undefined) throw new Error('CUJ_WORK がありません')
  return work
}

Given('雛形の確かめに、描かせる Markdown のファイルが手元にある', function (this: ScenarioWorld) {
  writeFileSync(path.join(workDirectory(this), 'render.md'), '# 描かせる文書\n\n```mermaid\nflowchart LR\n  A[依頼] --> B[計画]\n```\n')
})

Given('雛形の確かめに、題に接頭辞のある使い捨てのボードがある', async function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const result = await callGithub(this, 'projects_write', { method: 'create_project', owner: target.owner, owner_type: 'org', title: `${target.titlePrefix} github-ops の確かめ` })
  const number = valueAt(result, 'number') ?? valueAt(result, 'project.number')
  if (typeof number !== 'number') throw new TypeError(`作ったボードの番号を読めません: ${JSON.stringify(result)}`)
  remember(this, 'project', 'CUJ_PROJECT', number)
})

// フック・導入・Copilot CLI の確かめの Given

Given('フックの確かめの流す先に、.pecot の無い git のリポを使う', function (this: ScenarioWorld) {
  mkdirSync(this.childCwd, { recursive: true })
  git(['init', '--quiet', '--initial-branch=main'], this.childCwd)
  git(['config', 'user.name', 'cuj'], this.childCwd)
  git(['config', 'user.email', 'cuj@example.invalid'], this.childCwd)
  writeFileSync(path.join(this.childCwd, 'README.md'), '# cuj\n')
  git(['add', 'README.md'], this.childCwd)
  git(['commit', '--quiet', '-m', 'init'], this.childCwd)
})

Given('導入の確かめのために、Claude Code の設定のディレクトリを空にする', function (this: ScenarioWorld) {
  const directory = path.join(this.runDirectory, 'claude-config')
  mkdirSync(directory, { recursive: true })
  exportValue(this, 'CLAUDE_CONFIG_DIR', directory)
})

Given('Copilot CLI が書き換える {word} のファイルが、手元の作業ディレクトリにある', function (this: ScenarioWorld, file: string) {
  mkdirSync(this.childCwd, { recursive: true })
  writeFileSync(path.join(this.childCwd, file), '1 行目\n古い行\n3 行目\n')
})

Given('Copilot CLI がレビューする計画と前提の Issue が、検証用のリポにある', async function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const prerequisite = await createIssue(this, '設定の読み込みを足す', 'CUJ のテストの、前提の Issue です。')
  const plan = await createIssue(this, '設定の値を README に書く', `## 計画\n\n1. #${String(prerequisite)} の設定の値を読む\n2. README に設定の節を足す\n3. 節の例を手元で確かめる\n`)
  await callGithub(this, 'issue_dependency_write', { method: 'add', type: 'blocked_by', owner: target.owner, repo: repositoryName(target), issue_number: plan, related_issue_number: prerequisite })
})

// 雛形の確かめの Then

Then('雛形の {word} の run が、{word} の契機で動き、結論が {word} になる', { timeout: (RUN_MINUTES + 5) * MINUTE }, async function (this: ScenarioWorld, name: string, event: string, conclusion: string) {
  requireCommandSucceeded(this)
  const runs = await waitTemplateRuns(this, name, event)
  if (runs.every(run => run.conclusion !== conclusion)) {
    throw new Error(`雛形の ${name} の run に、${conclusion} で終わったものがありません: ${describeRuns(runs)}`)
  }
})

Then('雛形の {word} の run が、{word} の契機で失敗せずに終わる', { timeout: (RUN_MINUTES + 5) * MINUTE }, async function (this: ScenarioWorld, name: string, event: string) {
  requireCommandSucceeded(this)
  const runs = await waitTemplateRuns(this, name, event)
  const failed = runs.filter(run => !['success', 'skipped', 'neutral'].includes(run.conclusion))
  if (failed.length > 0) throw new Error(`雛形の ${name} の run が失敗しました: ${describeRuns(failed)}`)
})

Then('雛形の {word} の run で、{word} の job が {word} になる', function (this: ScenarioWorld, name: string, job: string, conclusion: string) {
  const target = sandboxOf(this)
  const jobs = storedRuns(this, name).flatMap(run => jobsOf(target.repo, run))
  if (jobs.every(entry => !(entry.name === job && entry.conclusion === conclusion))) {
    throw new Error(`雛形の ${name} の run に、${conclusion} の ${job} の job がありません: ${jobs.map(entry => `${entry.name}=${entry.conclusion}`).join(', ')}`)
  }
})

Then('雛形の {word} の run で、{string} の step が {word} になる', function (this: ScenarioWorld, name: string, step: string, conclusion: string) {
  const target = sandboxOf(this)
  const steps = storedRuns(this, name).flatMap(run => jobsOf(target.repo, run)).flatMap(job => job.steps)
  if (steps.every(entry => !(entry.name === step && entry.conclusion === conclusion))) {
    throw new Error(`雛形の ${name} の run に、${conclusion} の ${step} の step がありません: ${steps.map(entry => `${entry.name}=${entry.conclusion}`).join(', ')}`)
  }
})

Then('雛形の github-ops の run が {int} 件あり、どれも {word} で終わる', { timeout: (RUN_MINUTES + 5) * MINUTE }, async function (this: ScenarioWorld, count: number, conclusion: string) {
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
    throw new Error(`雛形の github-ops の run が ${String(count)} 件そろって終わりません: ${describeRuns(runs)}`)
  }
  const ordered = runs.toSorted((left, right) => requestIndex(left) - requestIndex(right))
  state.opsRuns = ordered.map(run => ({ run, result: pecotResult(target.repo, run) }))
  this.attach(JSON.stringify(state.opsRuns, undefined, 2), { mediaType: 'application/json', fileName: '雛形の github-ops の PECOT_RESULT' })
  const others = ordered.filter(run => run.conclusion !== conclusion)
  if (others.length > 0) throw new Error(`雛形の github-ops の run に、${conclusion} でないものがあります: ${describeRuns(others)}`)
})

Then('雛形の github-ops の {int} 件目の PECOT_RESULT で、{word} の値が {word} になる', function (this: ScenarioWorld, index: number, key: string, expected: string) {
  const actual = textOf(valueAt(opsResult(this, index), key))
  if (actual !== expected) throw new Error(`雛形の github-ops の ${String(index)} 件目の PECOT_RESULT の ${key} が ${expected} でありません: ${actual}`)
})

Then('雛形の github-ops の {int} 件目の PECOT_RESULT で、{word} の値に {string} を含む', function (this: ScenarioWorld, index: number, key: string, expected: string) {
  const actual = textOf(valueAt(opsResult(this, index), key))
  if (!actual.includes(expected)) throw new Error(`雛形の github-ops の ${String(index)} 件目の PECOT_RESULT の ${key} に ${expected} がありません: ${actual}`)
})

Then('雛形の github-ops の run で、{word} の job だけが動く', function (this: ScenarioWorld, job: string) {
  const target = sandboxOf(this)
  for (const { run } of stateOf(this).opsRuns) {
    const ran = jobsOf(target.repo, run).filter(entry => entry.conclusion !== 'skipped').map(entry => entry.name)
    if (ran.length !== 1 || ran[0] !== job) throw new Error(`雛形の github-ops の run ${String(run.id)} で動いた job が ${job} だけでありません: ${ran.join(', ')}`)
  }
})

function stackOf(result: Json): { change: string, number: unknown, pulls: number[] } {
  const pulls = arrayIn(valueAt(result, 'result.pull_requests'), 'pull_requests').map(entry => (typeof entry === 'number' ? entry : Number(valueAt(entry, 'number'))))
  return { change: textOf(valueAt(result, 'result.change')), number: valueAt(result, 'result.number'), pulls }
}

Then('雛形の github-ops の stack-register の 2 件の結果で、親と子の順のスタックが 1 つのまま変わらない', function (this: ScenarioWorld) {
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
  return arrayIn(valueAt(field, 'options'), 'options').map(option => textOf(valueAt(option, 'name'))).toSorted((left, right) => left.localeCompare(right)).join(',')
}

Then('雛形の github-ops の 1 件目の PECOT_RESULT の欄と選択肢が、使い捨てのボードの欄と同じになる', async function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const reported = arrayIn(valueAt(opsResult(this, 1), 'result.fields'), 'fields')
  const board = arrayIn(await callGithub(this, 'projects_list', { method: 'list_project_fields', owner: target.owner, owner_type: 'org', project_number: numberOf(this, 'project'), perPage: 50 }), 'fields')
  const boardFields = new Map(board.map(field => [textOf(valueAt(field, 'name')), optionNames(field)]))
  const differences = reported.map(field => ({ name: textOf(valueAt(field, 'name')), options: optionNames(field) }))
    .filter(field => boardFields.get(field.name) !== field.options)
  if (!boardFields.has('cuj-size') || differences.length > 0) {
    throw new Error(`PECOT_RESULT の欄と使い捨てのボードの欄が違います: ${JSON.stringify({ differences, board: Object.fromEntries(boardFields) })}`)
  }
})

Then('雛形の github-ops の 2 件目の PECOT_RESULT のビューが、使い捨てのボードにある', async function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const number = valueAt(opsResult(this, 2), 'result.number')
  const views = arrayIn(await callGithub(this, 'projects_list', { method: 'list_project_views', owner: target.owner, owner_type: 'org', project_number: numberOf(this, 'project'), perPage: 50 }), 'views')
  if (views.every(view => valueAt(view, 'number') !== number)) {
    throw new Error(`使い捨てのボードに、PECOT_RESULT のビュー ${textOf(number)} がありません: ${JSON.stringify(views)}`)
  }
})

Then('雛形の github-ops が、検証用の PR の本文の画像の印を画像の URL に替える', function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const body = gh(['api', `repos/${target.repo}/pulls/${String(numberOf(this, 'pr'))}`, '--jq', '.body'])
  if (body.includes('./cuj-shot.png') || !/!\[[^\]]*\]\(https:\/\/|<img [^>]*src="https:\/\//.test(body)) {
    throw new Error(`検証用の PR の本文の画像の印が、画像の URL に替わっていません: ${body}`)
  }
})

Then('雛形の確かめの後に、sandbox-ops の diff で検証用の設定のずれが 0 件になる', { timeout: (RUN_MINUTES + 5) * MINUTE }, async function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const requestId = `${stateOf(this).requestId}-diff`
  const since = Date.now() - 5000
  await callGithub(this, 'actions_run_trigger', { method: 'run_workflow', owner: target.owner, repo: repositoryName(target), workflow_id: 'sandbox-ops.yml', ref: 'main', inputs: { operation: 'diff', request_id: requestId } })
  const deadline = Date.now() + RUN_MINUTES * MINUTE
  while (Date.now() < deadline) {
    const run = listRuns(target.repo, 'sandbox-ops.yml', 'workflow_dispatch', since).find(entry => entry.displayTitle.includes(requestId))
    if (run?.status === 'completed') {
      const log = gh(['run', 'view', String(run.id), '-R', target.repo, '--log'])
      if (run.conclusion !== 'success' || !log.includes('ずれは 0 件')) throw new Error(`sandbox-ops の diff で、検証用の設定にずれがあります（run ${String(run.id)}、${run.conclusion}）: ${log.slice(-2000)}`)
      return
    }
    await sleep(POLL)
  }
  throw new Error(`sandbox-ops の diff の run が ${String(RUN_MINUTES)} 分のうちに終わりません`)
})

Then('雛形の確かめで、待っていた Issue の pecot-status が Ready になる', { timeout: 15 * MINUTE }, async function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const waiting = numberOf(this, 'waiting')
  const deadline = Date.now() + 10 * MINUTE
  let status = ''
  while (Date.now() < deadline) {
    const result = await callGithub(this, 'projects_list', { method: 'list_project_items', owner: target.owner, owner_type: 'org', project_number: target.projectNumber, field_names: ['pecot-status'], query: target.titlePrefix.slice(5, -1), perPage: 50 })
    const item = arrayIn(valueAt(result, 'items'), 'items').find(entry => valueAt(entry, 'content.number') === waiting)
    const field = arrayIn(valueAt(item, 'fields'), 'fields').find(entry => valueAt(entry, 'name') === 'pecot-status')
    status = textOf(valueAt(field, 'value.name') ?? '')
    if (status === 'Ready') return
    await sleep(POLL)
  }
  throw new Error(`待っていた Issue #${String(waiting)} の pecot-status が Ready になりません: ${status}`)
})

Then('雛形のレビューで、検証用の PR に {word} のインラインコメントが付く', function (this: ScenarioWorld, login: string) {
  const target = sandboxOf(this)
  const comments = commentsOf(`repos/${target.repo}/pulls/${String(pullNumber(this))}/comments`)
  if (comments.every(comment => comment.login !== login)) {
    throw new Error(`検証用の PR に ${login} のインラインコメントがありません。書いた人: ${[...new Set(comments.map(comment => comment.login))].join(', ') || 'なし'}`)
  }
})

Then('雛形のレビューで、検証用の PR に {word} の ## Findings のコメントが付く', function (this: ScenarioWorld, login: string) {
  const comments = issueComments(this, pullNumber(this))
  if (comments.every(comment => !(comment.login === login && isFindings(comment)))) {
    throw new Error(`検証用の PR に ${login} の ## Findings のコメントがありません: ${comments.map(comment => `${comment.login}: ${comment.body.slice(0, 40)}`).join(' / ') || 'なし'}`)
  }
})

Then('雛形のレビューで、検証用の PR に指摘なしの ## Findings のコメントが付く', function (this: ScenarioWorld) {
  const findings = issueComments(this, pullNumber(this)).filter(comment => isFindings(comment))
  if (findings.every(comment => !(comment.body.includes('指摘なし') && findingNumbers(comment.body).length === 0))) {
    throw new Error(`検証用の PR に、指摘なしの ## Findings のコメントがありません: ${findings.map(comment => comment.body).join('\n---\n') || 'なし'}`)
  }
})

Then('雛形のレビューで、検証用の PR に ## Findings のコメントとレビューの停止のコメントが付かない', function (this: ScenarioWorld) {
  const found = issueComments(this, pullNumber(this)).filter(comment => isFindings(comment) || isStopped(comment))
  if (found.length > 0) throw new Error(`検証用の PR に、レビューのコメントが付きました: ${found.map(comment => comment.body.slice(0, 80)).join(' / ')}`)
})

Then('雛形のレビューで、検証用の PR のレビューの停止のコメントが 1 つで、上限の変数と合言葉を含む', function (this: ScenarioWorld) {
  const stopped = issueComments(this, pullNumber(this)).filter(comment => isStopped(comment))
  const missing = ['PECOT_REVIEW_MAX_TURNS', 'PECOT_REVIEW_TIMEOUT_MINUTES', '@pecotbot review'].filter(text => !stopped[0]?.body.includes(text))
  if (stopped.length !== 1 || missing.length > 0) {
    throw new Error(`レビューの停止のコメントが ${String(stopped.length)} 個で、欠けた語は ${missing.join(', ') || 'なし'} です: ${stopped.map(comment => comment.body).join('\n---\n')}`)
  }
})

Then('雛形のレビューで、検証用の PR のブランチの先頭が、PR を作った時の commit のまま変わらない', function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const expected = stateOf(this).branchHead
  const actual = gh(['api', `repos/${target.repo}/pulls/${String(pullNumber(this))}`, '--jq', '.head.sha']).trim()
  if (expected === undefined || actual !== expected) throw new Error(`検証用の PR のブランチの先頭が変わりました: ${expected ?? 'なし'} → ${actual}`)
})

Then('雛形のレビューで、レビューを頼むコメントに eyes のリアクションが付く', function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const posted: unknown = JSON.parse(this.commandOutput)
  const id = valueAt(posted, 'id')
  if (typeof id !== 'number') throw new TypeError(`利用者のコマンドの出力から、レビューを頼むコメントの id を読めません: ${this.commandOutput.slice(-500)}`)
  const reactions = arrayIn(ghJson(['api', `repos/${target.repo}/issues/comments/${String(id)}/reactions`]), 'reactions').map(entry => textOf(valueAt(entry, 'content')))
  if (!reactions.includes('eyes')) throw new Error(`レビューを頼むコメントに eyes のリアクションがありません: ${reactions.join(', ') || 'なし'}`)
})

Then('雛形のレビューで、2 巡目の ## Findings の新しい指摘の番号が、1 巡目の最大の番号の続きになる', function (this: ScenarioWorld) {
  const findings = issueComments(this, pullNumber(this)).filter(comment => comment.isBot && isFindings(comment))
  const [first] = findings
  const second = findings.at(-1)
  if (first === undefined || second === undefined || findings.length < 2) throw new Error(`検証用の PR の ## Findings のコメントが 2 つありません: ${String(findings.length)} 個`)
  const previous = findingNumbers(first.body)
  const maximum = Math.max(0, ...previous)
  const added = [...new Set(findingNumbers(second.body))].filter(number => !previous.includes(number)).toSorted((left, right) => left - right)
  if (added.some(number => number <= maximum) || (added.length > 0 && added[0] !== maximum + 1)) {
    throw new Error(`2 巡目の新しい指摘の番号が、1 巡目の最大の F-${String(maximum)} の続きでありません: ${added.map(number => `F-${String(number)}`).join(', ')}`)
  }
})

Then('雛形の引き継ぎで、検証用のリポの Epic に ## Merge で始まるコメントが付く', function (this: ScenarioWorld) {
  const comments = issueComments(this, numberOf(this, 'epic'))
  if (comments.every(comment => !comment.body.trimStart().startsWith('## Merge'))) {
    throw new Error(`検証用のリポの Epic に ## Merge のコメントがありません: ${comments.map(comment => comment.body.slice(0, 40)).join(' / ') || 'なし'}`)
  }
})

Then('雛形の引き継ぎで、閉じた Issue と PR に ## Merge と ## Notice のコメントが付かない', function (this: ScenarioWorld) {
  const found = [numberOf(this, 'issue'), numberOf(this, 'pr')].flatMap(number => issueComments(this, number)
    .filter(comment => /^## (?:Merge|Notice)/.test(comment.body.trimStart()))
    .map(comment => `#${String(number)}: ${comment.body.slice(0, 60)}`))
  if (found.length > 0) throw new Error(`閉じた Issue と PR に、引き継ぎのコメントが付きました: ${found.join(' / ')}`)
})

// サーバの接続・スキルの手順の確かめ（Claude Code）

function contentBlocks(line: unknown, type: string): Json[] {
  const content = valueAt(line, 'message.content')
  return Array.isArray(content) ? content.filter((block): block is Json => isRecord(block) && block['type'] === type) : []
}

function definitionTools(): string[] {
  const generated: unknown = JSON.parse(readFileSync(path.join(PLUGIN_ROOT, 'interface', 'generated.json'), 'utf8'))
  return arrayIn(valueAt(generated, 'entries'), 'entries').map(entry => valueAt(entry, 'surfaces.mcp.tool')).filter(tool => typeof tool === 'string')
}

interface ToolResult {
  readonly isError: boolean
  readonly text: string
}

function serverToolResults(lines: readonly unknown[], tool: string): ToolResult[] {
  const ids = new Set(lines.flatMap(line => contentBlocks(line, 'tool_use'))
    .filter(use => textOf(use['name']).endsWith(`__${tool}`))
    .map(use => textOf(use['id'])))
  return lines.flatMap(line => contentBlocks(line, 'tool_result'))
    .filter(result => ids.has(textOf(result['tool_use_id'])))
    .map(result => ({ isError: result['is_error'] === true, text: textOf(result['content']) }))
}

Then('サーバの接続の確かめで、system\\/init に定義書の pecot-workflow のツールがすべて並ぶ', function (this: ScenarioWorld) {
  const init = this.lines.find(line => valueAt(line, 'type') === 'system' && valueAt(line, 'subtype') === 'init')
  const tools = arrayIn(valueAt(init, 'tools'), 'tools').map(name => textOf(name)).filter(name => name.includes('pecot-workflow__'))
  const missing = definitionTools().filter(tool => tools.every(name => !name.endsWith(`__${tool}`)))
  if (missing.length > 0) throw new Error(`system/init に、定義書の pecot-workflow のツールが欠けています: ${missing.join(', ')}。並んだツール: ${tools.join(', ') || 'なし'}`)
})

Then('サーバの接続の確かめで、{word} のツールがエラーでない結果を返す', function (this: ScenarioWorld, tool: string) {
  const results = serverToolResults(this.lines, tool)
  if (results.length === 0 || results.some(result => result.isError)) {
    throw new Error(`${tool} のツールの結果が無いか、エラーです: ${JSON.stringify(results).slice(0, 2000)}`)
  }
})

Then('サーバの接続の確かめで、{word} のツールの結果に {string} が含まれる', function (this: ScenarioWorld, tool: string, expected: string) {
  const results = serverToolResults(this.lines, tool)
  if (results.every(result => result.isError || !result.text.includes(expected))) {
    throw new Error(`${tool} のツールの結果に ${expected} がありません: ${JSON.stringify(results).slice(0, 2000)}`)
  }
})

Then('{int} つ目の依頼の後に、{word} スキルが SKILL.md の Step の順に pecot-workflow のサーバのツールを呼ぶ', function (this: ScenarioWorld, turn: number, skill: string) {
  const current = this.turns.find(entry => entry.turn === turn)
  if (current === undefined) throw new Error(`${String(turn)} つ目の依頼の result がありません。送った依頼は ${String(this.turns.length)} つです`)
  const before = this.turns.find(entry => entry.turn === turn - 1)?.lines.length ?? 0
  const lines = current.lines.slice(before)
  if (calledSkills(lines).every(name => !(name === skill || name.endsWith(`:${skill}`)))) {
    throw new Error(`${String(turn)} つ目の依頼で ${skill} スキルが呼び出されていません: ${calledSkills(lines).join(', ') || 'なし'}`)
  }
  const calls = toolCalls(lines).map(call => call.name)
  const firstOfficial = calls.findIndex(name => name.startsWith('mcp__github__'))
  const pecot = [...new Set(calls.slice(0, firstOfficial === -1 ? undefined : firstOfficial)
    .filter(name => name.includes('pecot-workflow__'))
    .map(name => name.slice(name.lastIndexOf('__') + 2)))]
  const text = readFileSync(path.join(PLUGIN_ROOT, 'skills', skill, 'SKILL.md'), 'utf8')
  const positions = pecot.map(tool => ({ tool, at: text.indexOf(text.includes(`\`${tool}`) ? `\`${tool}` : tool) })).filter(entry => entry.at !== -1)
  const reversed = positions.filter((entry, index) => index > 0 && entry.at < (positions[index - 1]?.at ?? 0))
  if (pecot.length === 0 || reversed.length > 0) {
    throw new Error(`${skill} スキルが、SKILL.md の Step の順に pecot-workflow のツールを呼んでいません。呼んだ順: ${pecot.join(' → ') || 'なし'}`)
  }
})

// フック・導入の確かめ

Then('フックが子の作業ディレクトリに、pecot-gitignore-ensure.sh の内容の .pecot\\/.gitignore を作る', function (this: ScenarioWorld) {
  const file = path.join(this.childCwd, '.pecot', '.gitignore')
  if (!existsSync(file)) throw new Error(`子の作業ディレクトリに .pecot/.gitignore がありません: ${file}`)
  const expected = execFileSync('bash', [path.join(PLUGIN_ROOT, 'hooks', 'lib', 'core', 'pecot-gitignore-ensure.sh'), '--print'], { encoding: 'utf8' })
  const actual = readFileSync(file, 'utf8')
  if (actual.trim() !== expected.trim()) throw new Error(`.pecot/.gitignore の内容が pecot-gitignore-ensure.sh の定義と違います: ${actual}`)
})

Then('フックの後も、子の作業ディレクトリの git status に変更が出ない', function (this: ScenarioWorld) {
  const status = git(['status', '--porcelain', '--untracked-files=all'], this.childCwd)
  if (status !== '') throw new Error(`子の作業ディレクトリの git status に変更が出ました: ${status}`)
})

Then('導入のコマンドがすべて終了コード 0 で終わる', function (this: ScenarioWorld) {
  requireCommandSucceeded(this)
})

Then('導入したプラグインの一覧に、マーケットプレイスの 4 つのプラグインが並ぶ', function (this: ScenarioWorld) {
  const marketplace: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, '.claude-plugin', 'marketplace.json'), 'utf8'))
  const name = textOf(valueAt(marketplace, 'name'))
  const plugins = arrayIn(valueAt(marketplace, 'plugins'), 'plugins').map(entry => `${textOf(valueAt(entry, 'name'))}@${name}`)
  const listed = execFileSync('claude', ['plugin', 'list', '--json'], { encoding: 'utf8' })
  const missing = plugins.filter(plugin => !listed.includes(plugin))
  if (plugins.length !== 4 || missing.length > 0) throw new Error(`導入したプラグインの一覧に、${missing.join(', ')} がありません（マーケットプレイスは ${String(plugins.length)} つ）: ${listed}`)
})

// Copilot CLI の確かめ

function copilotEvents(lines: readonly unknown[], type: string): Json[] {
  return lines.filter(line => valueAt(line, 'type') === type).map(line => valueAt(line, 'data')).filter(data => isRecord(data))
}

function isServer(name: string, server: string): boolean {
  return name === server || name.endsWith(`:${server}`) || name.endsWith(`/${server}`)
}

function modelTools(world: ScenarioWorld): string[] {
  if (!existsSync(world.modelLog)) throw new Error(`モデルへの依頼の記録がありません: ${world.modelLog}。「子のセッションのモデルを手元の応答役にする」を置いてください`)
  const requests = readFileSync(world.modelLog, 'utf8').split('\n').filter(line => line.trim() !== '').map((line): unknown => JSON.parse(line))
  return [...new Set(requests.flatMap(request => arrayIn(valueAt(request, 'body.tools'), 'tools').map(tool => textOf(valueAt(tool, 'function.name')))))]
}

Then('Copilot CLI の出力で、{word} のサーバがプラグインから登録され、ツールを読み込む', function (this: ScenarioWorld, server: string) {
  const servers = copilotEvents(this.lines, 'session.mcp_servers_loaded').flatMap(data => arrayIn(data['servers'], 'servers'))
  const registered = servers.find(entry => isServer(textOf(valueAt(entry, 'name')), server))
  const loaded = copilotEvents(this.lines, 'session.mcp_server_tools_loaded').find(data => isServer(textOf(data['serverName']), server))
  // -p の実行では status が pending のまま出るので、登録元とツールの数で確かめる
  if (valueAt(registered, 'source') !== 'plugin' || typeof loaded?.['toolCount'] !== 'number' || loaded['toolCount'] === 0) {
    throw new Error(`${server} のサーバが、プラグインから登録されてツールを読み込んでいません: ${JSON.stringify({ servers, loaded })}`)
  }
})

Then('Copilot CLI がモデルへ渡すツールの一覧に、定義書の pecot-workflow のツールがすべて並ぶ', function (this: ScenarioWorld) {
  const tools = modelTools(this).filter(name => name.includes('pecot-workflow'))
  const missing = definitionTools().filter(tool => tools.every(name => !(name.endsWith(`-${tool}`) || name.endsWith(`__${tool}`))))
  if (missing.length > 0) throw new Error(`モデルへ渡すツールの一覧で、定義書の pecot-workflow のツールが欠けています: ${missing.join(', ')}。並んだツール: ${tools.join(', ') || 'なし'}`)
})

Then('Copilot CLI がモデルへ渡すツールの一覧に、{word} のサーバのツールが並ぶ', function (this: ScenarioWorld, server: string) {
  const tools = modelTools(this)
  if (tools.every(name => !(name.startsWith(`${server}-`) || name.includes(`${server}__`)))) {
    throw new Error(`モデルへ渡すツールの一覧で、${server} のサーバのツールがありません: ${tools.join(', ') || 'なし'}`)
  }
})

Then('Copilot CLI の出力に、読み込んだプラグインのエージェントがすべて並ぶ', function (this: ScenarioWorld) {
  const expected = this.pluginDirs.flatMap((directory) => {
    const agents = path.join(directory, 'agents')
    return existsSync(agents) ? readdirSync(agents).filter(file => file.endsWith('.md')).map(file => path.basename(file, '.md')) : []
  })
  const ids = copilotEvents(this.lines, 'session.custom_agents_updated').flatMap(data => arrayIn(data['agents'], 'agents').map(agent => textOf(valueAt(agent, 'id'))))
  const missing = expected.filter(name => ids.every(id => !(id === name || id.endsWith(`:${name}`))))
  if (expected.length === 0 || missing.length > 0) throw new Error(`Copilot CLI が読み込んだエージェントに ${missing.join(', ') || '期待するもの'} がありません: ${ids.join(', ') || 'なし'}`)
})

Then('Copilot CLI の出力に、警告とエラーの行が無い', function (this: ScenarioWorld) {
  const found = [...copilotEvents(this.lines, 'session.warning'), ...copilotEvents(this.lines, 'session.error')]
  if (found.length > 0) throw new Error(`Copilot CLI の出力に、警告かエラーの行があります: ${JSON.stringify(found).slice(0, 2000)}`)
})

Then('Copilot CLI の子のセッションが {word} のファイルを読む', function (this: ScenarioWorld, file: string) {
  const reads = toolCalls(this.lines).filter(call => !/edit|create|write/i.test(call.name) && JSON.stringify(call.input).includes(file))
  if (reads.length === 0) throw new Error(`Copilot CLI の子のセッションが ${file} を読んでいません。呼んだツール: ${[...new Set(toolCalls(this.lines).map(call => call.name))].join(', ') || 'なし'}`)
})

Then('Copilot CLI の子のセッションが {word} のツールをエラー無く呼び出す', function (this: ScenarioWorld, tool: string) {
  const ids = new Set(copilotEvents(this.lines, 'tool.execution_start')
    .filter((data) => {
      const name = textOf(data['toolName'])
      return name === tool || name.endsWith(`-${tool}`) || name.endsWith(`__${tool}`)
    })
    .map(data => textOf(data['toolCallId'])))
  const completed = copilotEvents(this.lines, 'tool.execution_complete').filter(data => ids.has(textOf(data['toolCallId'])))
  if (ids.size === 0 || completed.length === 0 || completed.some(data => data['success'] !== true)) {
    throw new Error(`Copilot CLI の子のセッションが ${tool} のツールをエラー無く呼び出していません: ${JSON.stringify(completed).slice(0, 2000)}`)
  }
})

Then('Copilot CLI が書き換えた {word} に {string} の行がある', function (this: ScenarioWorld, file: string, expected: string) {
  const content = readFileSync(path.join(this.childCwd, file), 'utf8')
  if (!content.split('\n').includes(expected)) throw new Error(`${file} に「${expected}」の行がありません: ${content}`)
})

Then('Copilot CLI の子のセッションが、検証用のリポで、題に接頭辞のある Issue を {int} 件作る', function (this: ScenarioWorld, count: number) {
  const target = sandboxOf(this)
  const result = ghJson(['api', '-X', 'GET', `repos/${target.repo}/issues`, '-f', 'state=all', '-f', `since=${this.startedAt}`, '-f', 'per_page=100'])
  const issues = arrayIn(result, 'items').filter(entry => isRecord(entry) && !('pull_request' in entry) && textOf(entry['title']).includes(target.titlePrefix))
  if (issues.length !== count) throw new Error(`検証用のリポに、題に ${target.titlePrefix} のある Issue が ${String(count)} 件でなく ${String(issues.length)} 件あります`)
})
