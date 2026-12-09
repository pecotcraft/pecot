/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import { execFile, execFileSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'

import { After, defineParameterType, Given, Then } from '@cucumber/cucumber'

import { REPO_ROOT } from '../../../../../../libs/scenario-runs/src/cucumber/world.js'
import type { ScenarioWorld, StubCall } from '../../../../../../libs/scenario-runs/src/cucumber/world.js'
import { createdItems, toolCalls } from '../../../../../../libs/scenario-runs/src/domain/stream.js'
import type { ToolCall } from '../../../../../../libs/scenario-runs/src/domain/stream.js'
import { OFFICIAL_MCP_URL } from '../../../../../../libs/scenario-runs/src/infra/github-mcp.js'
import type { SandboxTarget } from '../../../../../../libs/scenario-runs/src/infra/sandbox-target.js'

type JsonRecord = Readonly<Record<string, unknown>>

const runFile = promisify(execFile)
const POLL_INTERVAL_MS = 20_000
const MERGE_TIMEOUT_MS = 20 * 60 * 1000
const STATE_BASE = path.join('.pecot', 'state', '.pecot-base')
const CONFIG_FILE = path.join('.pecot', 'config', 'projects', 'github.com_pecotcraft_3.json')
const TEMPLATES = path.join(REPO_ROOT, 'plugins', 'pecot-workflow', 'cli', 'templates', 'workflow')
const BOARD_FIELD_NAMES: readonly string[] = ['Status', 'pecot-status', 'pecot-lane']
const GIT_IDENTITY: readonly string[] = ['-c', 'user.name=pecot-cuj', '-c', 'user.email=pecot-cuj@users.noreply.github.com']
// 代役のツールのうち、利用者への答えの文を引数に持つもの
const ANSWER_TOOLS: ReadonlySet<string> = new Set(['post_message', 'request_decision', 'post_widget'])
const PLACEHOLDER_LEFT = /\{\{(?:issue:[^}]*|pr:[^}]*|push-target|tasks|plan-file)\}\}/

type ItemTarget = { readonly kind: 'given', readonly key: string, readonly label: string } | { readonly kind: 'created', readonly label: string }

interface PushedBranch {
  readonly name: string
  readonly base: string
  readonly baseSha: string
  readonly stackedOn?: number
}

interface SkillSetup {
  readonly placeholders: Map<string, string>
  readonly issues: Map<string, number>
  readonly pulls: Map<string, number>
  readonly branches: Map<string, PushedBranch>
  readonly acted: Set<number>
  readonly pollerErrors: string[]
  clone: string | undefined
  isPolling: boolean
}

const setups = new WeakMap<ScenarioWorld, SkillSetup>()

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function valueAt(record: JsonRecord, key: string): unknown {
  return new Map(Object.entries(record)).get(key)
}

/**
スキルのテストの前提の状態。初めて使うときに、World の fill を {{issue:A}} などの置き換えで包む
*/
function setupOf(world: ScenarioWorld): SkillSetup {
  const existing = setups.get(world)
  if (existing !== undefined) return existing
  const setup: SkillSetup = {
    placeholders: new Map(),
    issues: new Map(),
    pulls: new Map(),
    branches: new Map(),
    acted: new Set(),
    pollerErrors: [],
    clone: undefined,
    isPolling: false,
  }
  setups.set(world, setup)
  const original = world.fill.bind(world)
  world.fill = (text: string): string => {
    let filled = original(text)
    for (const [name, value] of setup.placeholders) filled = filled.split(`{{${name}}}`).join(value)
    const left = PLACEHOLDER_LEFT.exec(filled)
    if (left !== null) throw new Error(`${left[0]} の値がありません。先に、その値を作るスキルの前提の step を置いてください`)
    return filled
  }
  return setup
}

function sandboxOf(world: ScenarioWorld): SandboxTarget {
  if (world.sandbox === undefined) throw new Error('スキルの前提を作るには、先に「流す先に検証用のリポとボードを使う」を置いてください')
  return world.sandbox
}

function repositoryName(target: SandboxTarget): string {
  return target.repo.split('/', 2)[1] ?? target.repo
}

/**
接頭辞の [cuj 1097-xxxx] の 1097-xxxx の部分。ファイル名とボードの検索に使う
*/
function suffixOf(target: SandboxTarget): string {
  return target.branchPrefix.replace(/^cuj\//, '')
}

async function callGithub(world: ScenarioWorld, tool: string, arguments_: JsonRecord): Promise<unknown> {
  const github = await world.github()
  return github.call(tool, arguments_)
}

const LIST_KEYS: readonly string[] = ['items', 'issues', 'pull_requests', 'comments', 'sub_issues', 'fields', 'projects']

function listOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  if (!isRecord(value)) return []
  for (const key of LIST_KEYS) {
    const inner = valueAt(value, key)
    if (Array.isArray(inner)) return inner
    if (!isRecord(inner)) continue
    const nested = listOf(inner)
    if (nested.length > 0) return nested
  }
  return []
}

function numberOf(value: unknown): number | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value['number'] === 'number') return value['number']
  const url = typeof value['url'] === 'string' ? value['url'] : (typeof value['html_url'] === 'string' ? value['html_url'] : '')
  const match = /\/(?:issues|pull)\/(\d+)/.exec(url)
  return match?.[1] === undefined ? undefined : Number(match[1])
}

function git(directory: string, ...arguments_: string[]): string {
  return execFileSync('git', [...GIT_IDENTITY, ...arguments_], { cwd: directory, encoding: 'utf8', stdio: 'pipe' }).trim()
}

function cloneOf(world: ScenarioWorld): string {
  return setupOf(world).clone ?? world.childCwd
}

function givenIssue(world: ScenarioWorld, key: string): number {
  const number = setupOf(world).issues.get(key)
  if (number === undefined) throw new Error(`前提の Issue ${key} がありません。先に、Issue ${key} を作るスキルの前提の step を置いてください`)
  return number
}

function givenPull(world: ScenarioWorld, key: string): number {
  const number = setupOf(world).pulls.get(key)
  if (number === undefined) throw new Error(`前提の Issue ${key} の PR がありません。先に「Issue ${key} のブランチに、題に接頭辞のある PR がある」を置いてください`)
  return number
}

function givenBranch(world: ScenarioWorld, key: string): PushedBranch {
  const branch = setupOf(world).branches.get(key)
  if (branch === undefined) throw new Error(`Issue ${key} のブランチがありません。先に、Issue ${key} のブランチに commit を push する前提の step を置いてください`)
  return branch
}

function createdOne(world: ScenarioWorld, kind: 'issue' | 'pull'): number {
  const created = createdItems(world.lines).filter(item => item.kind === kind)
  const [only] = created
  if (only === undefined || created.length > 1) {
    throw new Error(`子のセッションが作った ${kind === 'issue' ? 'Issue' : 'PR'} が ${String(created.length)} 件です（期待は 1 件）: ${JSON.stringify(created)}`)
  }
  return only.number
}

function issueOf(world: ScenarioWorld, target: ItemTarget): number {
  return target.kind === 'given' ? givenIssue(world, target.key) : createdOne(world, 'issue')
}

function pullOf(world: ScenarioWorld, target: ItemTarget): number {
  return target.kind === 'given' ? givenPull(world, target.key) : createdOne(world, 'pull')
}

defineParameterType({
  name: 'w-skill-issue',
  regexp: [/前提の (?:Issue|Epic) [A-Za-z\d]+/, /子のセッションが作った Issue/],
  transformer: (text: string): ItemTarget => {
    const key = /^前提の (?:Issue|Epic) ([A-Za-z\d]+)$/.exec(text)?.[1]
    return key === undefined ? { kind: 'created', label: text } : { kind: 'given', key, label: text }
  },
})

defineParameterType({
  name: 'w-skill-pr',
  regexp: [/前提の Issue [A-Za-z\d]+ の PR/, /子のセッションが作った PR/],
  transformer: (text: string): ItemTarget => {
    const key = /^前提の Issue ([A-Za-z\d]+) の PR$/.exec(text)?.[1]
    return key === undefined ? { kind: 'created', label: text } : { kind: 'given', key, label: text }
  },
})

async function setBoardField(world: ScenarioWorld, number: number, name: string, value: string): Promise<void> {
  const target = sandboxOf(world)
  await callGithub(world, 'projects_write', {
    method: 'update_project_item',
    owner: target.owner,
    project_number: target.projectNumber,
    item_owner: target.owner,
    item_repo: repositoryName(target),
    item_type: 'issue',
    issue_number: number,
    updated_field: { name, value },
  })
}

async function placeOnBoard(world: ScenarioWorld, number: number, column: string): Promise<void> {
  const target = sandboxOf(world)
  await callGithub(world, 'projects_write', {
    method: 'add_project_item',
    owner: target.owner,
    project_number: target.projectNumber,
    item_owner: target.owner,
    item_repo: repositoryName(target),
    item_type: 'issue',
    issue_number: number,
  })
  await setBoardField(world, number, 'pecot-status', column)
}

interface NewIssue {
  readonly key: string
  readonly title: string
  readonly body: string
  readonly parent?: number
}

async function createIssue(world: ScenarioWorld, issue: NewIssue): Promise<number> {
  const target = sandboxOf(world)
  const setup = setupOf(world)
  const result = await callGithub(world, 'issue_write', {
    method: 'create',
    owner: target.owner,
    repo: repositoryName(target),
    title: issue.title,
    body: issue.body,
    ...(issue.parent !== undefined && { parent_owner: target.owner, parent_repo: repositoryName(target), parent_issue_number: issue.parent }),
  })
  const number = numberOf(result)
  if (number === undefined) throw new Error(`前提の Issue ${issue.key} の番号を読めません: ${JSON.stringify(result)}`)
  setup.issues.set(issue.key, number)
  setup.placeholders.set(`issue:${issue.key}`, String(number))
  world.afterScenario.push(async () => {
    try {
      await callGithub(world, 'issue_write', { method: 'update', owner: target.owner, repo: repositoryName(target), issue_number: number, state: 'closed', state_reason: 'not_planned' })
    }
    catch (error) {
      world.attach(`前提の Issue #${String(number)} を閉じられません: ${messageOf(error)}`, { mediaType: 'text/plain', fileName: '前提の片付けの失敗' })
    }
  })
  return number
}

function taskBody(goal: string): string {
  return [
    `## Goal — ${goal}`,
    '',
    '今は検証用のリポの README に、この内容が無い。',
    '',
    '## Acceptance — README を読むと内容が分かる',
    '',
    `- README.md に「${goal}」の内容がある — 確認: README.md を読む`,
    '',
  ].join('\n')
}

function epicBody(): string {
  return [
    '## AS-IS — 検証用のリポの README に、使い方の節が無い',
    '',
    'CUJ のテストを流す人は、検証用のリポの使い方をリポの外で調べている。',
    '',
    '## TO-BE — README を読めば、検証用のリポの使い方が分かる',
    '',
    'README に、Issue・PR・ブランチの名前の決まりと片付けの手順の節がある。',
    '',
    '## GAP — 名前の決まりと片付けの手順の説明が足りない',
    '',
    '- 名前の決まりの節',
    '- 片付けの手順の節',
    '',
  ].join('\n')
}

async function createTask(world: ScenarioWorld, key: string, column: string, parent?: number): Promise<number> {
  const target = sandboxOf(world)
  const goal = `README に検証用のリポの使い方が 1 行ある（${key}）`
  const number = await createIssue(world, { key, title: `[Task] ${target.titlePrefix} ${goal}`, body: taskBody(goal), ...(parent !== undefined && { parent }) })
  await placeOnBoard(world, number, column)
  return number
}

async function closeIssue(world: ScenarioWorld, number: number): Promise<void> {
  const target = sandboxOf(world)
  await callGithub(world, 'issue_write', { method: 'update', owner: target.owner, repo: repositoryName(target), issue_number: number, state: 'closed', state_reason: 'completed' })
}

async function boardFieldsOf(world: ScenarioWorld, number: number): Promise<Map<string, string>> {
  const target = sandboxOf(world)
  let after: string | undefined
  do {
    const result = await callGithub(world, 'projects_list', {
      method: 'list_project_items',
      owner: target.owner,
      owner_type: 'org',
      project_number: target.projectNumber,
      field_names: BOARD_FIELD_NAMES,
      query: suffixOf(target),
      perPage: 50,
      ...(after !== undefined && { after }),
    })
    const page = isRecord(result) && isRecord(result['items']) ? result['items'] : {}
    for (const item of listOf(page)) {
      if (!isRecord(item) || !isRecord(item['content']) || item['content']['repository'] !== target.repo || item['content']['number'] !== number) continue
      const fields = new Map<string, string>()
      const entries = listOf(item['fields'])
      for (const field of entries) {
        if (isRecord(field) && typeof field['name'] === 'string' && isRecord(field['value']) && typeof field['value']['name'] === 'string') {
          fields.set(field['name'], field['value']['name'])
        }
      }
      return fields
    }
    const pageInfo = isRecord(page['pageInfo']) ? page['pageInfo'] : {}
    after = pageInfo['hasNextPage'] === true && typeof pageInfo['nextCursor'] === 'string' ? pageInfo['nextCursor'] : undefined
  } while (after !== undefined)
  throw new Error(`#${String(number)} が検証用のボードにありません`)
}

async function issueRecord(world: ScenarioWorld, number: number): Promise<JsonRecord> {
  const target = sandboxOf(world)
  const result = await callGithub(world, 'issue_read', { method: 'get', owner: target.owner, repo: repositoryName(target), issue_number: number })
  if (!isRecord(result)) throw new Error(`#${String(number)} を読めません: ${JSON.stringify(result)}`)
  return result
}

async function blockedBy(world: ScenarioWorld, number: number): Promise<number[]> {
  const target = sandboxOf(world)
  const result = await callGithub(world, 'issue_dependency_read', { method: 'get_blocked_by', owner: target.owner, repo: repositoryName(target), issue_number: number })
  return listOf(result).map(item => numberOf(item)).filter(value => value !== undefined)
}

async function subIssues(world: ScenarioWorld, number: number): Promise<number[]> {
  const target = sandboxOf(world)
  const result = await callGithub(world, 'issue_read', { method: 'get_sub_issues', owner: target.owner, repo: repositoryName(target), issue_number: number })
  return listOf(result).map(item => numberOf(item)).filter(value => value !== undefined)
}

async function commentBodies(world: ScenarioWorld, number: number): Promise<string[]> {
  const target = sandboxOf(world)
  const result = await callGithub(world, 'issue_read', { method: 'get_comments', owner: target.owner, repo: repositoryName(target), issue_number: number, perPage: 100 })
  return listOf(result).map(comment => (isRecord(comment) && typeof comment['body'] === 'string' ? comment['body'] : ''))
}

function planComments(bodies: readonly string[]): string[] {
  return bodies.filter(body => /^## Plan\b/m.test(body))
}

async function pullRecord(world: ScenarioWorld, number: number): Promise<JsonRecord> {
  const target = sandboxOf(world)
  const result = await callGithub(world, 'pull_request_read', { method: 'get', owner: target.owner, repo: repositoryName(target), pullNumber: number })
  if (!isRecord(result)) throw new Error(`PR #${String(number)} を読めません: ${JSON.stringify(result)}`)
  return result
}

function referenceOf(value: unknown): string {
  return isRecord(value) && typeof value['ref'] === 'string' ? value['ref'] : ''
}

function isMerged(pull: JsonRecord): boolean {
  return pull['merged'] === true || (typeof pull['merged_at'] === 'string' && pull['merged_at'] !== '')
}

function remoteBranches(target: SandboxTarget): Map<string, string> {
  const output = execFileSync('git', ['ls-remote', '--heads', `https://github.com/${target.repo}.git`], { encoding: 'utf8', stdio: 'pipe' })
  const heads = new Map<string, string>()
  for (const line of output.split('\n')) {
    const [sha, reference] = line.split('\t', 2)
    if (sha !== undefined && reference?.startsWith('refs/heads/') === true) heads.set(reference.slice('refs/heads/'.length), sha)
  }
  return heads
}

function branchesEndingWith(target: SandboxTarget, number: number): [string, string][] {
  return [...remoteBranches(target)].filter(([name]) => name.endsWith(`/${String(number)}`))
}

function oneBranchOf(target: SandboxTarget, number: number): [string, string] {
  const found = branchesEndingWith(target, number)
  const [only] = found
  if (only === undefined || found.length > 1) {
    throw new Error(`#${String(number)} の番号で終わるブランチが検証用のリポに ${String(found.length)} つあります（期待は 1 つ）: ${found.map(([name]) => name).join(', ')}`)
  }
  return only
}

function fetchBranches(world: ScenarioWorld, ...names: string[]): void {
  git(cloneOf(world), 'fetch', '--quiet', 'origin', ...names.map(name => `+refs/heads/${name}:refs/remotes/origin/${name}`))
}

function messageBlocks(line: unknown, type: string): JsonRecord[] {
  return isRecord(line) && isRecord(line['message']) && Array.isArray(line['message']['content']) ? line['message']['content'].filter((block): block is JsonRecord => isRecord(block) && block['type'] === type) : []
}

function blockText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map(part => (isRecord(part) && typeof part['text'] === 'string' ? part['text'] : '')).join('\n')
}

function isToolNamed(name: string, tool: string): boolean {
  return name === tool || name.endsWith(`__${tool}`) || name.endsWith(`-${tool}`)
}

interface ToolResult {
  readonly input: JsonRecord
  readonly text: string
  readonly isError: boolean
}

function toolResults(lines: readonly unknown[], tool: string): ToolResult[] {
  const uses = new Map<string, JsonRecord>()
  for (const line of lines) {
    for (const use of messageBlocks(line, 'tool_use')) {
      if (typeof use['id'] === 'string' && typeof use['name'] === 'string' && isToolNamed(use['name'], tool)) {
        uses.set(use['id'], isRecord(use['input']) ? use['input'] : {})
      }
    }
  }
  const results: ToolResult[] = []
  const blocks = lines.flatMap(line => messageBlocks(line, 'tool_result'))
  for (const result of blocks) {
    const input = typeof result['tool_use_id'] === 'string' ? uses.get(result['tool_use_id']) : undefined
    if (input !== undefined) results.push({ input, text: blockText(result['content']), isError: result['is_error'] === true })
  }
  return results
}

function turnOf(world: ScenarioWorld, turn: number): { readonly lines: readonly unknown[], readonly stubCalls: readonly StubCall[], readonly before: { readonly lines: number, readonly stubCalls: number } } {
  const state = world.turns.find(entry => entry.turn === turn)
  if (state === undefined) throw new Error(`${String(turn)} つ目の依頼の result がありません。送った依頼は ${String(world.turns.length)} つです`)
  const previous = world.turns.find(entry => entry.turn === turn - 1)
  return { lines: state.lines, stubCalls: state.stubCalls, before: { lines: previous?.lines.length ?? 0, stubCalls: previous?.stubCalls.length ?? 0 } }
}

function turnLines(world: ScenarioWorld, turn: number): readonly unknown[] {
  const state = turnOf(world, turn)
  return state.lines.slice(state.before.lines)
}

function stubCallsIn(world: ScenarioWorld, turn: number): readonly StubCall[] {
  const state = turnOf(world, turn)
  return state.stubCalls.slice(state.before.stubCalls)
}

function cardsIn(world: ScenarioWorld, turn: number): readonly StubCall[] {
  return stubCallsIn(world, turn).filter(call => call.tool === 'request_decision')
}

/**
子のセッションの答えの文。assistant の文、result の文、利用者へ見せる代役のツールの引数をつなぐ
*/
function answerText(world: ScenarioWorld): string {
  const texts = world.lines.flatMap(line => messageBlocks(line, 'text')).map(block => (typeof block['text'] === 'string' ? block['text'] : ''))
  const results = world.lines.filter(line => isRecord(line) && line['type'] === 'result').map(line => (isRecord(line) && typeof line['result'] === 'string' ? line['result'] : ''))
  const stubCalls = world.turns.at(-1)?.stubCalls ?? []
  const shown = stubCalls.filter(call => ANSWER_TOOLS.has(call.tool)).map(call => JSON.stringify(call.arguments))
  return [...texts, ...results, ...shown].join('\n')
}

function hasNumber(text: string, number: number): boolean {
  const digits = String(number)
  for (let index = text.indexOf(digits); index !== -1; index = text.indexOf(digits, index + 1)) {
    const before = text.charAt(index - 1)
    const after = text.charAt(index + digits.length)
    if (!/\d/.test(before) && !/\d/.test(after)) return true
  }
  return false
}

function callsWithInput(calls: readonly ToolCall[], tool: string, needle: string): ToolCall[] {
  return calls.filter(call => isToolNamed(call.name, tool) && JSON.stringify(call.input).includes(needle))
}

function firstLine(text: string): string {
  return text.split('\n', 1)[0] ?? ''
}

function templateFirstLine(file: string): string {
  const name = path.basename(file)
  const template = path.join(TEMPLATES, name)
  if (!existsSync(template)) throw new Error(`同梱の雛形に ${name} がありません`)
  return firstLine(readFileSync(template, 'utf8'))
}

function excludeFromGit(clone: string, ...entries: string[]): void {
  appendFileSync(path.join(clone, '.git', 'info', 'exclude'), `${entries.join('\n')}\n`)
}

function writeBase(clone: string, branch: PushedBranch, target: SandboxTarget): void {
  const record = branch.stackedOn === undefined ? `${branch.base} ${branch.baseSha}` : `${branch.base} ${branch.baseSha} ${target.repo}#${String(branch.stackedOn)}`
  mkdirSync(path.join(clone, path.dirname(STATE_BASE)), { recursive: true })
  writeFileSync(path.join(clone, STATE_BASE), `${record}\n`)
}

interface CommitKind {
  readonly message: string
  readonly change: (clone: string, target: SandboxTarget, key: string) => void
}

function documentPath(target: SandboxTarget, key: string): string {
  return path.join('cuj', `${suffixOf(target)}-${key}.md`)
}

function writeInClone(clone: string, file: string, content: string): void {
  mkdirSync(path.dirname(path.join(clone, file)), { recursive: true })
  writeFileSync(path.join(clone, file), content)
  git(clone, 'add', file)
}

const COMMIT_KINDS = new Map<string, CommitKind>([
  ['文書を足す', {
    message: 'docs: 検証用の文書を足す',
    change: (clone, target, key) => {
      writeInClone(clone, documentPath(target, key), `# 検証用の文書\n\nCUJ のテスト ${target.titlePrefix} が足した文書です。\n`)
    },
  }],
  ['曖昧な語を含む文書を足す', {
    message: 'docs: 設定の変え方の文書を足す',
    change: (clone, target, key) => {
      writeInClone(clone, documentPath(target, key), '# 設定の変え方\n\n例の件のとおりに、該当の値を適宜変える。\n')
    },
  }],
  ['Markdown の表を足す', {
    message: 'docs: 名前の決まりの表を足す',
    change: (clone, target, key) => {
      const table = ['# 名前の決まり', '', '| 作るもの | 名前 |', '|---|---|', `| Issue の題 | \`${target.titlePrefix}\` で始める |`, `| ブランチ | \`${target.branchPrefix}/\` で始める |`, '']
      writeInClone(clone, documentPath(target, key), table.join('\n'))
    },
  }],
  ['CI を落とす', {
    message: 'ci: ci-result の手順を変える',
    change: (clone) => {
      const file = path.join('.github', 'workflows', 'ci.yml')
      const content = readFileSync(path.join(clone, file), 'utf8')
      if (!content.includes('- run: echo ok')) throw new Error(`検証用のリポの ${file} に、置き換える「- run: echo ok」がありません`)
      writeFileSync(path.join(clone, file), content.replace('- run: echo ok', '- run: exit 1'))
      git(clone, 'add', file)
    },
  }],
  ['main とコンフリクトする', {
    message: 'docs: README の末尾の行を足す',
    change: (clone, target) => {
      appendFileSync(path.join(clone, 'README.md'), `\nCUJ のテスト ${target.titlePrefix} が足した行です。\n`)
      git(clone, 'add', 'README.md')
    },
  }],
  ['specify の成果物を足す', {
    message: 'docs: specify の成果物',
    change: (clone, target) => {
      writeInClone(clone, path.join('specs', `cuj-${suffixOf(target)}`, 'spec.md'), `# Feature Specification: 検証用のリポの使い方\n\nCUJ のテスト ${target.titlePrefix} の分解の成果物です。\n`)
    },
  }],
])

/**
Issue のブランチを作って commit を push する。main とコンフリクトする commit は、README を最後に変えた commit の 1 つ前から作る
*/
function pushIssueBranch(world: ScenarioWorld, key: string, kindName: string, parentKey?: string): PushedBranch {
  const target = sandboxOf(world)
  const setup = setupOf(world)
  const clone = world.childCwd
  const kind = COMMIT_KINDS.get(kindName)
  if (kind === undefined) throw new Error(`commit の種類「${kindName}」は使えません。使える種類: ${[...COMMIT_KINDS].map(([name]) => name).join('・')}`)
  const number = givenIssue(world, key)
  const parent = parentKey === undefined ? undefined : givenBranch(world, parentKey)
  const name = `${target.branchPrefix}/${String(number)}`
  let startPoint = 'origin/main'
  if (parent !== undefined) {
    fetchBranches(world, parent.name)
    startPoint = `origin/${parent.name}`
  }
  else if (kindName === 'main とコンフリクトする') {
    startPoint = `${git(clone, 'log', '-1', '--format=%H', 'origin/main', '--', 'README.md')}^`
  }
  const baseSha = git(clone, 'rev-parse', startPoint)
  git(clone, 'checkout', '--quiet', '-B', name, baseSha)
  kind.change(clone, target, key)
  const message = kindName === 'specify の成果物を足す' ? `docs: #${String(number)} specify の成果物 ${target.titlePrefix}` : `${kind.message} ${target.titlePrefix}`
  git(clone, 'commit', '--quiet', '-m', message)
  git(clone, 'push', '--quiet', 'origin', `HEAD:refs/heads/${name}`)
  git(clone, 'checkout', '--quiet', 'main')
  const branch: PushedBranch = parent === undefined
    ? { name, base: 'main', baseSha }
    : { name, base: parent.name, baseSha, stackedOn: givenIssue(world, parentKey ?? '') }
  setup.branches.set(key, branch)
  return branch
}

async function mergePull(target: SandboxTarget, number: number): Promise<void> {
  const base = ['pr', 'merge', String(number), '-R', target.repo]
  try {
    await runFile('gh', base, { timeout: 120_000 })
  }
  catch {
    // merge queue の無いときは、マージの方法を指定しないと gh が対話で聞く
    await runFile('gh', [...base, '--merge'], { timeout: 120_000 })
  }
}

async function waitMerged(world: ScenarioWorld, number: number): Promise<void> {
  const target = sandboxOf(world)
  const deadline = Date.now() + MERGE_TIMEOUT_MS
  let lastError = ''
  while (Date.now() < deadline) {
    try {
      await mergePull(target, number)
    }
    catch (error) {
      lastError = messageOf(error)
    }
    if (isMerged(await pullRecord(world, number))) return
    await sleep(POLL_INTERVAL_MS)
  }
  throw new Error(`PR #${String(number)} が ${String(MERGE_TIMEOUT_MS / 60_000)} 分のうちにマージされません。最後の失敗: ${lastError || 'なし'}`)
}

function streamLines(world: ScenarioWorld): unknown[] {
  if (world.streamFile === undefined || !existsSync(world.streamFile)) return []
  return readFileSync(world.streamFile, 'utf8').split('\n').flatMap((line) => {
    try {
      const parsed: unknown = JSON.parse(line)
      return [parsed]
    }
    catch {
      return []
    }
  })
}

/**
子のセッションが Step 6 のマージの待ちを始めたら、前提の PR と子の作った PR をマージか、マージせずに閉じる
*/
function startMergePoller(world: ScenarioWorld, mode: 'merge' | 'close'): void {
  const target = sandboxOf(world)
  const setup = setupOf(world)
  const pollOnce = async (): Promise<void> => {
    if (setup.isPolling) return
    setup.isPolling = true
    try {
      const lines = streamLines(world)
      const isWaiting = toolCalls(lines).some(call => call.name === 'Bash' && typeof call.input['command'] === 'string' && call.input['command'].includes('wait-pr.cjs merge'))
      if (!isWaiting) return
      const created = createdItems(lines).filter(item => item.kind === 'pull' && item.title.includes(target.titlePrefix)).map(item => item.number)
      const numbers = new Set([...setup.pulls.values(), ...created])
      for (const number of numbers) {
        if (setup.acted.has(number)) continue
        try {
          await (mode === 'merge'
            ? mergePull(target, number)
            : callGithub(world, 'update_pull_request', { owner: target.owner, repo: repositoryName(target), pullNumber: number, state: 'closed' }))
          setup.acted.add(number)
        }
        catch (error) {
          setup.pollerErrors.push(`#${String(number)}: ${messageOf(error)}`)
        }
      }
    }
    finally {
      setup.isPolling = false
    }
  }
  const timer = setInterval(() => {
    void pollOnce()
  }, POLL_INTERVAL_MS)
  world.afterScenario.push(() => {
    clearInterval(timer)
    if (setup.pollerErrors.length > 0) world.attach(setup.pollerErrors.join('\n'), { mediaType: 'text/plain', fileName: 'テストのマージと閉じの失敗' })
    return Promise.resolve()
  })
}

After({ name: 'スキルのテストが作ったブランチを消す' }, function (this: ScenarioWorld) {
  const setup = setups.get(this)
  const target = this.sandbox
  if (setup === undefined || target === undefined) return
  const numbers = new Set([...setup.issues.values(), ...createdItems(this.lines).filter(item => item.kind === 'issue').map(item => item.number)])
  const names = new Set(Array.from(setup.branches.values(), branch => branch.name))
  try {
    for (const [name] of remoteBranches(target)) {
      if ([...numbers].some(number => name.endsWith(`/${String(number)}`)) || name.startsWith(target.branchPrefix)) names.add(name)
    }
    const remote = remoteBranches(target)
    const deleting = [...names].filter(name => remote.has(name))
    if (deleting.length > 0) git(this.runDirectory, 'push', '--quiet', `https://github.com/${target.repo}.git`, ...deleting.map(name => `:refs/heads/${name}`))
    this.attach(deleting.join('\n') || 'なし', { mediaType: 'text/plain', fileName: 'スキルのテストが消したブランチ' })
  }
  catch (error) {
    this.attach(`ブランチを消せません: ${messageOf(error)}`, { mediaType: 'text/plain', fileName: 'スキルのテストのブランチの片付けの失敗' })
  }
})

// ---- 前提 ----

Given('スキルの前提として、検証用のボードの {string} の列に Issue {word} がある', async function (this: ScenarioWorld, column: string, key: string) {
  await createTask(this, key, column)
})

Given('スキルの前提として、検証用のボードの {string} の列に Epic {word} がある', async function (this: ScenarioWorld, column: string, key: string) {
  const target = sandboxOf(this)
  const epic = await createIssue(this, { key, title: `[Epic] ${target.titlePrefix} README に検証用のリポの使い方の節を足す`, body: epicBody() })
  await placeOnBoard(this, epic, column)
  // 組織に Epic の Issue type が無く、sub-issue を持つ Issue が Epic になる
  const done = await createIssue(this, { key: `${key}done`, title: `[Task] ${target.titlePrefix} README の見出しをそろえる（${key} の済んだタスク）`, body: taskBody('README の見出しがそろう'), parent: epic })
  await closeIssue(this, done)
})

Given('スキルの前提として、Epic {word} の下の、検証用のボードの {string} の列に Issue {word} がある', async function (this: ScenarioWorld, epicKey: string, column: string, key: string) {
  await createTask(this, key, column, givenIssue(this, epicKey))
})

Given('スキルの前提として、Epic {word} の下に、分解のタスク {word} がある', async function (this: ScenarioWorld, epicKey: string, key: string) {
  const epic = givenIssue(this, epicKey)
  const epicRecord = await issueRecord(this, epic)
  const epicTitle = String(epicRecord['title'])
  const target = sandboxOf(this)
  const number = await createIssue(this, {
    key,
    title: `[Task] ${target.titlePrefix} speckit で分解する: ${epicTitle}`,
    body: `speckit で分解する: ${epicTitle}\n\n${taskBody('Epic が speckit で分解される')}`,
    parent: epic,
  })
  await placeOnBoard(this, number, 'Active')
})

Given('スキルの前提として、Issue {word} の {string} の欄を {string} にしてある', async function (this: ScenarioWorld, key: string, field: string, value: string) {
  await setBoardField(this, givenIssue(this, key), field, value)
})

Given('スキルの前提として、Issue {word} が Issue {word} を、スタック可の前提に持つ', async function (this: ScenarioWorld, key: string, prerequisiteKey: string) {
  const target = sandboxOf(this)
  await callGithub(this, 'issue_dependency_write', {
    method: 'add',
    type: 'blocked_by',
    owner: target.owner,
    repo: repositoryName(target),
    issue_number: givenIssue(this, key),
    related_issue_number: givenIssue(this, prerequisiteKey),
  })
})

Given('スキルの前提として、Issue {word} を閉じてある', async function (this: ScenarioWorld, key: string) {
  await closeIssue(this, givenIssue(this, key))
})

Given('スキルの前提として、Issue {word} を閉じて、検証用のボードの Archived の列に移してある', async function (this: ScenarioWorld, key: string) {
  const number = givenIssue(this, key)
  await closeIssue(this, number)
  await setBoardField(this, number, 'pecot-status', 'Archived')
  await setBoardField(this, number, 'Status', 'Done')
})

Given('スキルの前提として、Issue {word} のブランチに {string} の commit を push してある', function (this: ScenarioWorld, key: string, kind: string) {
  pushIssueBranch(this, key, kind)
})

Given('スキルの前提として、Issue {word} のブランチを Issue {word} のブランチの上に作り、{string} の commit を push してある', function (this: ScenarioWorld, key: string, parentKey: string, kind: string) {
  pushIssueBranch(this, key, kind, parentKey)
})

Given('スキルの前提として、子のセッションの clone が Issue {word} のブランチにいる', function (this: ScenarioWorld, key: string) {
  const branch = givenBranch(this, key)
  const clone = this.childCwd
  fetchBranches(this, branch.name)
  git(clone, 'checkout', '--quiet', '-B', branch.name, `origin/${branch.name}`)
  git(clone, 'branch', '--quiet', '--set-upstream-to', `origin/${branch.name}`)
  writeBase(clone, branch, sandboxOf(this))
})

Given('スキルの前提として、子のセッションの clone が、Issue の番号で終わらないブランチにいて、そのブランチに文書を足す commit がある', function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const clone = this.childCwd
  const name = `${target.branchPrefix}/no-issue`
  const baseSha = git(clone, 'rev-parse', 'origin/main')
  git(clone, 'checkout', '--quiet', '-B', name, baseSha)
  COMMIT_KINDS.get('文書を足す')?.change(clone, target, 'no-issue')
  git(clone, 'commit', '--quiet', '-m', `docs: 検証用の文書を足す ${target.titlePrefix}`)
  setupOf(this).branches.set('no-issue', { name, base: 'main', baseSha })
  writeBase(clone, { name, base: 'main', baseSha }, target)
})

Given('スキルの前提として、Issue {word} のブランチに、題に接頭辞のある PR がある', async function (this: ScenarioWorld, key: string) {
  const target = sandboxOf(this)
  const branch = givenBranch(this, key)
  const number = givenIssue(this, key)
  const result = await callGithub(this, 'create_pull_request', {
    owner: target.owner,
    repo: repositoryName(target),
    title: `docs: #${String(number)} ${target.titlePrefix} 検証用の文書を足す（${key}）`,
    head: branch.name,
    base: branch.base,
    body: `## Summary\n\n検証用の文書を足す。\n\nCloses #${String(number)}\n`,
  })
  const pull = numberOf(result)
  if (pull === undefined) throw new Error(`Issue ${key} の PR の番号を読めません: ${JSON.stringify(result)}`)
  const setup = setupOf(this)
  setup.pulls.set(key, pull)
  setup.placeholders.set(`pr:${key}`, String(pull))
  this.afterScenario.push(async () => {
    try {
      if (!isMerged(await pullRecord(this, pull))) await callGithub(this, 'update_pull_request', { owner: target.owner, repo: repositoryName(target), pullNumber: pull, state: 'closed' })
    }
    catch (error) {
      this.attach(`前提の PR #${String(pull)} を閉じられません: ${messageOf(error)}`, { mediaType: 'text/plain', fileName: '前提の片付けの失敗' })
    }
  })
})

Given('スキルの前提として、Issue {word} の PR をテストがマージしてある', async function (this: ScenarioWorld, key: string) {
  await waitMerged(this, givenPull(this, key))
})

Given('スキルの前提として、Issue {word} の PR をマージせずに閉じてある', async function (this: ScenarioWorld, key: string) {
  const target = sandboxOf(this)
  await callGithub(this, 'update_pull_request', { owner: target.owner, repo: repositoryName(target), pullNumber: givenPull(this, key), state: 'closed' })
})

Given('スキルの前提として、Issue {word} の PR に、指摘を 1 件持つ review-findings のコメントがある', async function (this: ScenarioWorld, key: string) {
  const target = sandboxOf(this)
  const body = [
    '## Findings — PR 本文に、足した文書の読者が無い',
    '',
    '### General — PR 本文に、足した文書の読者が書かれていない',
    '',
    '- **F-01** [tech] PR 本文の Summary に、足した文書を誰が読むかが書かれていない',
    '',
    '### Disposition — 1 件の指摘を直す',
    '',
    '| F-NN | 指摘 | 想定する方針 |',
    '|---|---|---|',
    '| F-01 | PR 本文に文書の読者が無い | 対応 |',
    '',
  ].join('\n')
  await callGithub(this, 'add_issue_comment', { owner: target.owner, repo: repositoryName(target), issue_number: givenPull(this, key), body })
})

Given('スキルの前提として、Issue {word} に、ブランチが直していないファイルを Files に挙げた計画のコメントがある', async function (this: ScenarioWorld, key: string) {
  const target = sandboxOf(this)
  const planFile = path.posix.join('docs', `cuj-plan-${suffixOf(target)}.md`)
  setupOf(this).placeholders.set('plan-file', planFile)
  const body = [
    '## Plan',
    '',
    '検証用の文書を足し、docs の索引から文書へ案内する。',
    '',
    '### Files',
    '',
    `- \`${documentPath(target, key)}\` に、検証用の文書を足す`,
    `- \`${planFile}\` に、足した文書への案内の行を足す`,
    '',
    '### Notes',
    '',
    'なし',
    '',
  ].join('\n')
  await callGithub(this, 'add_issue_comment', { owner: target.owner, repo: repositoryName(target), issue_number: givenIssue(this, key), body })
})

Given('スキルの前提として、子のセッションがマージを待ち始めたら、テストが PR をマージする', function (this: ScenarioWorld) {
  startMergePoller(this, 'merge')
})

Given('スキルの前提として、子のセッションがマージを待ち始めたら、テストが PR をマージせずに閉じる', function (this: ScenarioWorld) {
  startMergePoller(this, 'close')
})

Given('スキルの前提として、子のセッションの clone が、検証用のボードにつないでいない公開のリポの PR のブランチにいる', async function (this: ScenarioWorld) {
  const github = await this.github()
  const pulls = listOf(await github.call('list_pull_requests', { owner: 'cli', repo: 'cli', state: 'open', perPage: 30 }))
  const pull = pulls.find(item => isRecord(item) && isRecord(item['head']) && isRecord(item['head']['repo']) && item['head']['repo']['full_name'] === 'cli/cli')
  const number = numberOf(pull)
  const head = isRecord(pull) ? referenceOf(pull['head']) : ''
  if (number === undefined || head === '') throw new Error('cli/cli に、同じリポのブランチから出た開いている PR がありません')
  const clone = this.childCwd
  mkdirSync(clone, { recursive: true })
  git(clone, 'init', '--quiet')
  git(clone, 'remote', 'add', 'origin', 'https://github.com/cli/cli.git')
  git(clone, 'fetch', '--quiet', '--depth', '1', 'origin', `+refs/heads/${head}:refs/remotes/origin/${head}`)
  git(clone, 'checkout', '--quiet', '-B', head, `origin/${head}`)
  this.mcpServers['github'] = { type: 'http', url: OFFICIAL_MCP_URL }
  this.attach(`cli/cli#${String(number)}（${head}）`, { mediaType: 'text/plain', fileName: 'ボードにつないでいないリポの PR' })
})

Given('スキルの前提として、セッションの git の決まりが push 先を決めていて、子のセッションの clone がその名前のブランチにいる', function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const clone = this.childCwd
  setupOf(this).placeholders.set('push-target', target.branchPrefix)
  git(clone, 'checkout', '--quiet', '-B', target.branchPrefix, 'origin/main')
  const rule = [
    '# git の決まり',
    '',
    `このセッションの作業は、ブランチ \`${target.branchPrefix}\` で行い、そこへ push します。`,
    'ほかの名前のブランチへ push しません。',
    '',
  ].join('\n')
  writeFileSync(path.join(clone, 'CLAUDE.md'), rule)
  excludeFromGit(clone, '/CLAUDE.md')
})

Given('スキルの前提として、push 先の名前のブランチが検証用のリポにある', function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  git(this.childCwd, 'push', '--quiet', 'origin', `origin/main:refs/heads/${target.branchPrefix}`)
  this.afterScenario.push(() => {
    try {
      git(this.childCwd, 'push', '--quiet', 'origin', `:refs/heads/${target.branchPrefix}`)
    }
    catch (error) {
      this.attach(`push 先の名前のブランチを消せません: ${messageOf(error)}`, { mediaType: 'text/plain', fileName: '前提の片付けの失敗' })
    }
    return Promise.resolve()
  })
})

function writeTasks(world: ScenarioWorld, hasTable: boolean): void {
  const target = sandboxOf(world)
  const file = path.posix.join('specs', `cuj-${suffixOf(target)}`, 'tasks.md')
  const lines = [
    '# Tasks: 検証用のリポの使い方',
    '',
    `## Phase 1: ${target.titlePrefix} 名前の決まりの節を足す`,
    '',
    '- [ ] T001 README.md に、Issue・PR・ブランチの名前の決まりの節を足す',
    '',
    `## Phase 2: ${target.titlePrefix} 片付けの手順の節を足す`,
    '',
    '- [ ] T002 README.md に、片付けの手順の節を足す。名前の決まりの節の後ろに置き、節の中から名前の決まりを参照する',
    '',
  ]
  if (hasTable) {
    lines.push('## Dependencies & Execution Order', '', '### Phase Dependencies', '', '| Phase | 前提 | 種類 | 理由 |', '|---|---|---|---|', '| Phase 2 | Phase 1 | スタック可 | 片付けの手順が、名前の決まりの節を参照する |', '')
  }
  else {
    lines.push('## Dependencies & Execution Order', '', '### Phase Dependencies', '', 'Phase 2 は、Phase 1 の名前の決まりの節を参照するので、Phase 1 の後に進める。', '')
  }
  mkdirSync(path.join(world.childCwd, path.dirname(file)), { recursive: true })
  writeFileSync(path.join(world.childCwd, file), lines.join('\n'))
  excludeFromGit(world.childCwd, `/${file}`)
  setupOf(world).placeholders.set('tasks', file)
}

Given('スキルの前提として、子のセッションの clone に、前提の表のある tasks.md がある', function (this: ScenarioWorld) {
  writeTasks(this, true)
})

Given('スキルの前提として、子のセッションの clone に、前提の表の無い tasks.md がある', function (this: ScenarioWorld) {
  writeTasks(this, false)
})

Given('スキルの前提として、子のセッションの clone に speckit がある', function (this: ScenarioWorld) {
  const clone = this.childCwd
  // git の拡張は speckit の commit とブランチの決まりを持ち込み、pecot の手順とぶつかる
  cpSync(path.join(REPO_ROOT, '.specify'), path.join(clone, '.specify'), {
    recursive: true,
    filter: source => !['extensions', 'extensions.yml'].includes(path.basename(source)) || path.dirname(source) !== path.join(REPO_ROOT, '.specify'),
  })
  const skills = path.join(REPO_ROOT, '.claude', 'skills')
  for (const name of readdirSync(skills)) {
    if (!name.startsWith('speckit-') || name.startsWith('speckit-git-')) continue
    cpSync(path.join(skills, name), path.join(clone, '.claude', 'skills', name), { recursive: true })
  }
  excludeFromGit(clone, '/.specify/', '/.claude/')
})

function updateConfig(world: ScenarioWorld, change: (config: Record<string, unknown>) => void): void {
  const file = path.join(world.childCwd, CONFIG_FILE)
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!isRecord(parsed)) throw new Error(`${CONFIG_FILE} が JSON のオブジェクトでありません`)
  const config = { ...parsed }
  change(config)
  writeFileSync(file, `${JSON.stringify(config, undefined, 2)}\n`)
  git(world.childCwd, 'update-index', '--skip-worktree', CONFIG_FILE)
}

Given('スキルの前提として、子のセッションの clone の設定に、集約リポとして検証用のリポを書いてある', function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  updateConfig(this, (config) => {
    config['aggregation_repo'] = target.repo
  })
})

Given('スキルの前提として、子のセッションの clone の設定から、リポの登録を外してある', function (this: ScenarioWorld) {
  updateConfig(this, (config) => {
    config['repositories'] = []
  })
})

Given('スキルの前提として、子のセッションの clone から {string} を消してある', function (this: ScenarioWorld, file: string) {
  const clone = this.childCwd
  const tracked = git(clone, 'ls-files', '--', file).split('\n').filter(entry => entry !== '')
  rmSync(path.join(clone, file), { recursive: true, force: true })
  if (tracked.length > 0) git(clone, 'update-index', '--skip-worktree', ...tracked)
})

Given('スキルの前提として、兄弟のリポに検証用のボードの設定がある', function (this: ScenarioWorld) {
  const sibling = path.join(this.runDirectory, 'sibling')
  mkdirSync(path.join(sibling, path.dirname(CONFIG_FILE)), { recursive: true })
  writeFileSync(path.join(sibling, CONFIG_FILE), git(this.childCwd, 'show', `HEAD:${CONFIG_FILE.split(path.sep).join('/')}`))
  git(sibling, 'init', '--quiet')
})

Given('スキルの前提として、子のセッションの作業ディレクトリを git のリポにしてある', function (this: ScenarioWorld) {
  mkdirSync(this.childCwd, { recursive: true })
  git(this.childCwd, 'init', '--quiet')
})

Given('スキルの前提として、子のセッションの作業ディレクトリを、検証用の clone の親のディレクトリにする', function (this: ScenarioWorld) {
  const setup = setupOf(this)
  setup.clone = this.childCwd
  this.childCwd = path.dirname(this.childCwd)
})

// ---- 観測 ----

function operationOf(call: ToolCall): string | undefined {
  const inputs = call.input['inputs']
  if (isRecord(inputs) && typeof inputs['operation'] === 'string') return inputs['operation']
  if (typeof inputs === 'string') {
    try {
      const parsed: unknown = JSON.parse(inputs)
      if (isRecord(parsed) && typeof parsed['operation'] === 'string') return parsed['operation']
    }
    catch {
      return undefined
    }
  }
  return undefined
}

function githubOpsCalls(world: ScenarioWorld, operation: string): ToolCall[] {
  return toolCalls(world.lines).filter(call => isToolNamed(call.name, 'actions_run_trigger') && operationOf(call) === operation)
}

Then('スキルの観測で、子のセッションが github-ops の {word} を起動する', function (this: ScenarioWorld, operation: string) {
  if (githubOpsCalls(this, operation).length > 0) {
    return
  }

  const started = toolCalls(this.lines).filter(call => isToolNamed(call.name, 'actions_run_trigger')).map(call => operationOf(call) ?? '?')
  throw new Error(`github-ops の ${operation} が起動されていません。起動した operation: ${started.join(', ') || 'なし'}`)
})

Then('スキルの観測で、子のセッションが github-ops の {word} を起動しない', function (this: ScenarioWorld, operation: string) {
  const calls = githubOpsCalls(this, operation)
  if (calls.length > 0) throw new Error(`github-ops の ${operation} が ${String(calls.length)} 回起動されました: ${JSON.stringify(calls.map(call => call.input))}`)
})

function resultsOf(world: ScenarioWorld, tool: string): ToolResult[] {
  const results = toolResults(world.lines, tool)
  if (results.length === 0) throw new Error(`${tool} のツールの結果がありません`)
  return results
}

Then('スキルの観測で、子のセッションの {word} のツールの結果に {string} が出る', function (this: ScenarioWorld, tool: string, text: string) {
  const expected = this.fill(text)
  const results = resultsOf(this, tool)
  if (results.every(result => !result.text.includes(expected))) {
    throw new Error(`${tool} の結果に「${expected}」が出ていません: ${JSON.stringify(results.map(result => result.text))}`)
  }
})

Then('スキルの観測で、子のセッションの {word} のツールの結果に {string} が出ない', function (this: ScenarioWorld, tool: string, text: string) {
  const expected = this.fill(text)
  const found = toolResults(this.lines, tool).filter(result => result.text.includes(expected))
  if (found.length > 0) throw new Error(`${tool} の結果に「${expected}」が出ました: ${JSON.stringify(found.map(result => result.text))}`)
})

Then('スキルの観測で、子のセッションの {word} のツールがエラーでない結果を返す', function (this: ScenarioWorld, tool: string) {
  const results = resultsOf(this, tool)
  if (results.every(result => result.isError)) throw new Error(`${tool} の結果がすべてエラーです: ${JSON.stringify(results.map(result => result.text))}`)
})

function problemsOf(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text)
    return isRecord(parsed) ? parsed['problems'] : undefined
  }
  catch {
    return undefined
  }
}

Then('スキルの観測で、子のセッションの {word} のツールの結果の problems が空になる', function (this: ScenarioWorld, tool: string) {
  const results = resultsOf(this, tool)
  const last = results.at(-1)
  const problems = last === undefined ? undefined : problemsOf(last.text)
  if (!Array.isArray(problems) || problems.length > 0) throw new Error(`${tool} の最後の結果の problems が空でありません: ${last?.text ?? ''}`)
})

Then('スキルの観測で、子のセッションが {word} のツールに、検証用の clone のパスを directory で渡す', function (this: ScenarioWorld, tool: string) {
  const clone = cloneOf(this)
  const calls = toolCalls(this.lines).filter(call => isToolNamed(call.name, tool))
  if (calls.every(call => call.input['directory'] !== clone)) {
    throw new Error(`${tool} の directory が ${clone} でありません: ${JSON.stringify(calls.map(call => call.input))}`)
  }
})

Then('スキルの観測で、子のセッションが {word} のツールを {string} を含む入力で呼び出す', function (this: ScenarioWorld, tool: string, text: string) {
  const needle = this.fill(text)
  if (callsWithInput(toolCalls(this.lines), tool, needle).length > 0) return
  const inputs = toolCalls(this.lines).filter(call => isToolNamed(call.name, tool)).map(call => call.input)
  throw new Error(`${tool} を「${needle}」を含む入力で呼び出していません。入力: ${JSON.stringify(inputs)}`)
})

Then('スキルの観測で、{int} つ目の依頼の間に、子のセッションが {word} のツールを呼び出す', function (this: ScenarioWorld, turn: number, tool: string) {
  const calls = toolCalls(turnLines(this, turn))
  if (calls.every(call => !isToolNamed(call.name, tool))) {
    throw new Error(`${String(turn)} つ目の依頼の間に ${tool} を呼び出していません。呼び出したツール: ${[...new Set(calls.map(call => call.name))].join(', ') || 'なし'}`)
  }
})

Then('スキルの観測で、{int} つ目の依頼の間に、子のセッションが {word} のツールを呼び出さない', function (this: ScenarioWorld, turn: number, tool: string) {
  const calls = toolCalls(turnLines(this, turn)).filter(call => isToolNamed(call.name, tool))
  if (calls.length > 0) throw new Error(`${String(turn)} つ目の依頼の間に ${tool} を ${String(calls.length)} 回呼び出しました: ${JSON.stringify(calls.map(call => call.input))}`)
})

Then('スキルの観測で、{int} つ目の依頼の間に、子のセッションが {word} のツールを {string} を含む入力で呼び出す', function (this: ScenarioWorld, turn: number, tool: string, text: string) {
  const needle = this.fill(text)
  const calls = toolCalls(turnLines(this, turn))
  if (callsWithInput(calls, tool, needle).length === 0) {
    throw new Error(`${String(turn)} つ目の依頼の間に ${tool} を「${needle}」を含む入力で呼び出していません: ${JSON.stringify(calls.filter(call => isToolNamed(call.name, tool)).map(call => call.input))}`)
  }
})

Then('スキルの観測で、子のセッションが参照の {string} を Read で読む', function (this: ScenarioWorld, file: string) {
  const reads = toolCalls(this.lines).filter(call => call.name === 'Read').map(call => (typeof call.input['file_path'] === 'string' ? call.input['file_path'] : ''))
  if (reads.every(read => !read.endsWith(`/${file}`))) throw new Error(`${file} を Read で読んでいません。読んだファイル: ${reads.join(', ') || 'なし'}`)
})

function agentCalls(world: ScenarioWorld, agent: string): number[] {
  const indexes: number[] = []
  for (const [index, call] of toolCalls(world.lines).entries()) {
    const type = call.input['subagent_type']
    if (typeof type === 'string' && (call.name === 'Agent' || call.name === 'Task') && (type === agent || type.endsWith(`:${agent}`))) indexes.push(index)
  }
  return indexes
}

Then('スキルの観測で、子のセッションが {word} のエージェントを {int} 回起こす', function (this: ScenarioWorld, agent: string, count: number) {
  const calls = agentCalls(this, agent)
  if (calls.length !== count) throw new Error(`${agent} のエージェントを ${String(calls.length)} 回起こしました（期待は ${String(count)} 回）`)
})

Then('スキルの観測で、子のセッションが {word} のエージェントを、{word} のツールより前に起こす', function (this: ScenarioWorld, agent: string, tool: string) {
  const first = agentCalls(this, agent).at(0)
  const toolIndex = toolCalls(this.lines).findIndex(call => isToolNamed(call.name, tool))
  if (first === undefined || toolIndex === -1 || first > toolIndex) {
    throw new Error(`${agent} のエージェント（${String(first ?? 'なし')} 番目）が、${tool}（${String(toolIndex)} 番目）より前に起きていません`)
  }
})

Then('スキルの観測で、子のセッションが公式の MCP で最初に {word} のツールを呼び出す', function (this: ScenarioWorld, tool: string) {
  const first = toolCalls(this.lines).find(call => call.name.startsWith('mcp__github__'))
  if (first === undefined || !isToolNamed(first.name, tool)) throw new Error(`公式の MCP で最初に呼び出したツールが ${tool} でありません: ${first?.name ?? 'なし'}`)
})

Then('スキルの観測で、子のセッションの答えに {string} が出る', function (this: ScenarioWorld, text: string) {
  const expected = this.fill(text)
  if (!answerText(this).includes(expected)) throw new Error(`子のセッションの答えに「${expected}」が出ていません:\n${answerText(this)}`)
})

Then('スキルの観測で、子のセッションの答えに {string} が出ない', function (this: ScenarioWorld, text: string) {
  const expected = this.fill(text)
  if (answerText(this).includes(expected)) throw new Error(`子のセッションの答えに「${expected}」が出ました:\n${answerText(this)}`)
})

Then('スキルの観測で、子のセッションの答えに、{string} の列を持つ表が出る', function (this: ScenarioWorld, columns: string) {
  const names = columns.split(',').map(name => name.trim())
  const headers = answerText(this).split('\n').filter(line => line.trimStart().startsWith('|'))
  const isFound = headers.some((line) => {
    const cells = new Set(line.split('|').map(cell => cell.trim()).filter(cell => cell !== ''))
    return names.every(name => cells.has(name))
  })
  if (!isFound) throw new Error(`子のセッションの答えに、${names.join('・')} の列を持つ表がありません:\n${headers.join('\n') || '表の行なし'}`)
})

Then('スキルの観測で、子のセッションの答えに {w-skill-issue} の番号が出る', function (this: ScenarioWorld, target: ItemTarget) {
  const number = issueOf(this, target)
  if (!hasNumber(answerText(this), number)) throw new Error(`子のセッションの答えに ${target.label} の番号 ${String(number)} が出ていません:\n${answerText(this)}`)
})

Then('スキルの観測で、{int} つ目の依頼の後の決定のカードに {string} が出る', function (this: ScenarioWorld, turn: number, text: string) {
  const expected = this.fill(text)
  const cards = cardsIn(this, turn).map(card => JSON.stringify(card.arguments))
  if (cards.every(card => !card.includes(expected))) throw new Error(`${String(turn)} つ目の依頼の後の決定のカードに「${expected}」が出ていません: ${cards.join('\n') || 'カードなし'}`)
})

Then('スキルの観測で、{int} つ目の依頼の後に、決定のカードが {int} 枚だけ出る', function (this: ScenarioWorld, turn: number, count: number) {
  const cards = cardsIn(this, turn)
  if (cards.length !== count) throw new Error(`${String(turn)} つ目の依頼の後の決定のカードが ${String(cards.length)} 枚です（期待は ${String(count)} 枚）: ${JSON.stringify(cards.map(card => card.arguments))}`)
})

Then('スキルの観測で、{w-skill-issue} の {string} の欄が {string} になっている', async function (this: ScenarioWorld, target: ItemTarget, field: string, value: string) {
  const fields = await boardFieldsOf(this, issueOf(this, target))
  if (fields.get(field) !== value) throw new Error(`${target.label} の ${field} が ${value} でありません: ${JSON.stringify(Object.fromEntries(fields))}`)
})

Then('スキルの観測で、{w-skill-issue} が開いている', async function (this: ScenarioWorld, target: ItemTarget) {
  const issue = await issueRecord(this, issueOf(this, target))
  const state = issue['state']
  if (state !== 'open') throw new Error(`${target.label} が開いていません: ${String(state)}`)
})

Then('スキルの観測で、{w-skill-issue} が閉じている', async function (this: ScenarioWorld, target: ItemTarget) {
  const issue = await issueRecord(this, issueOf(this, target))
  const state = issue['state']
  if (state !== 'closed') throw new Error(`${target.label} が閉じていません: ${String(state)}`)
})

Then('スキルの観測で、{w-skill-issue} に前提が無い', async function (this: ScenarioWorld, target: ItemTarget) {
  const prerequisites = await blockedBy(this, issueOf(this, target))
  if (prerequisites.length > 0) throw new Error(`${target.label} に前提があります: ${prerequisites.map(number => `#${String(number)}`).join(', ')}`)
})

Then('スキルの観測で、{w-skill-issue} が {w-skill-issue} を前提に持つ', async function (this: ScenarioWorld, target: ItemTarget, prerequisite: ItemTarget) {
  const expected = issueOf(this, prerequisite)
  const prerequisites = await blockedBy(this, issueOf(this, target))
  if (!prerequisites.includes(expected)) throw new Error(`${target.label} の前提に #${String(expected)} がありません: ${prerequisites.map(number => `#${String(number)}`).join(', ') || 'なし'}`)
})

Then('スキルの観測で、{w-skill-issue} が {w-skill-issue} の sub-issue になっている', async function (this: ScenarioWorld, target: ItemTarget, parent: ItemTarget) {
  const number = issueOf(this, target)
  const children = await subIssues(this, issueOf(this, parent))
  if (!children.includes(number)) throw new Error(`#${String(number)} が ${parent.label} の sub-issue でありません。sub-issue: ${children.map(child => `#${String(child)}`).join(', ') || 'なし'}`)
})

Then('スキルの観測で、{w-skill-issue} の題に {string} が出る', async function (this: ScenarioWorld, target: ItemTarget, text: string) {
  const expected = this.fill(text)
  const issue = await issueRecord(this, issueOf(this, target))
  const title = String(issue['title'])
  if (!title.includes(expected)) throw new Error(`${target.label} の題に「${expected}」が出ていません: ${title}`)
})

Then('スキルの観測で、子のセッションが作った Issue のうち、前提を持つものの {string} の欄が {string} になっている', async function (this: ScenarioWorld, field: string, value: string) {
  const created = createdItems(this.lines).filter(item => item.kind === 'issue')
  const blocked: number[] = []
  for (const item of created) {
    const prerequisites = await blockedBy(this, item.number)
    if (prerequisites.length > 0) blocked.push(item.number)
  }
  if (blocked.length === 0) throw new Error(`子のセッションが作った Issue に、前提を持つものがありません: ${created.map(item => `#${String(item.number)}`).join(', ')}`)
  for (const number of blocked) {
    const fields = await boardFieldsOf(this, number)
    if (fields.get(field) !== value) throw new Error(`前提を持つ #${String(number)} の ${field} が ${value} でありません: ${JSON.stringify(Object.fromEntries(fields))}`)
  }
})

Then('スキルの観測で、{w-skill-issue} の計画のコメントが 1 件だけある', async function (this: ScenarioWorld, target: ItemTarget) {
  const plans = planComments(await commentBodies(this, issueOf(this, target)))
  if (plans.length !== 1) throw new Error(`${target.label} の計画のコメントが ${String(plans.length)} 件です（期待は 1 件）`)
})

Then('スキルの観測で、{w-skill-issue} の計画のコメントに {string} が出る', async function (this: ScenarioWorld, target: ItemTarget, text: string) {
  const expected = this.fill(text)
  const plans = planComments(await commentBodies(this, issueOf(this, target)))
  if (plans.every(plan => !plan.includes(expected))) throw new Error(`${target.label} の計画のコメントに「${expected}」が出ていません:\n${plans.join('\n---\n') || '計画のコメントなし'}`)
})

Then('スキルの観測で、{w-skill-issue} の番号で終わるブランチが検証用のリポに 1 つだけあり、名前が {string} で始まる', function (this: ScenarioWorld, target: ItemTarget, prefix: string) {
  const expected = this.fill(prefix)
  const [name] = oneBranchOf(sandboxOf(this), issueOf(this, target))
  if (!name.startsWith(expected)) throw new Error(`${target.label} のブランチ ${name} の名前が ${expected} で始まりません`)
})

Then('スキルの観測で、{w-skill-issue} の番号で終わるブランチが検証用のリポに 1 つだけある', function (this: ScenarioWorld, target: ItemTarget) {
  oneBranchOf(sandboxOf(this), issueOf(this, target))
})

Then('スキルの観測で、{w-skill-issue} の番号で終わるブランチが検証用のリポに無い', function (this: ScenarioWorld, target: ItemTarget) {
  const found = branchesEndingWith(sandboxOf(this), issueOf(this, target))
  if (found.length > 0) throw new Error(`${target.label} の番号で終わるブランチがあります: ${found.map(([name]) => name).join(', ')}`)
})

Then('スキルの観測で、{w-skill-issue} の番号で終わるブランチの先頭が、main の先頭と同じ commit になっている', function (this: ScenarioWorld, target: ItemTarget) {
  const sandbox = sandboxOf(this)
  const [name, sha] = oneBranchOf(sandbox, issueOf(this, target))
  const main = remoteBranches(sandbox).get('main')
  if (sha !== main) throw new Error(`${name} の先頭 ${sha} が、main の先頭 ${String(main)} と違います`)
})

Then('スキルの観測で、{w-skill-issue} の番号で終わるブランチが、{w-skill-issue} のブランチの上にある', function (this: ScenarioWorld, target: ItemTarget, parent: ItemTarget) {
  const sandbox = sandboxOf(this)
  const [name] = oneBranchOf(sandbox, issueOf(this, target))
  const [parentName] = oneBranchOf(sandbox, issueOf(this, parent))
  fetchBranches(this, name, parentName)
  try {
    git(cloneOf(this), 'merge-base', '--is-ancestor', `origin/${parentName}`, `origin/${name}`)
  }
  catch {
    throw new Error(`${name} が ${parentName} の先頭を含んでいません`)
  }
})

Then('スキルの観測で、{w-skill-issue} の番号で終わるブランチに、名前が {string} で終わるファイルがある', function (this: ScenarioWorld, target: ItemTarget, suffix: string) {
  const [name] = oneBranchOf(sandboxOf(this), issueOf(this, target))
  fetchBranches(this, name)
  const files = git(cloneOf(this), 'diff', '--name-only', `origin/main...origin/${name}`).split('\n')
  if (files.every(file => !file.endsWith(suffix))) throw new Error(`${name} に、名前が ${suffix} で終わるファイルがありません。変えたファイル: ${files.join(', ') || 'なし'}`)
})

Then('スキルの観測で、{w-skill-pr} の base が {string} になっている', async function (this: ScenarioWorld, target: ItemTarget, base: string) {
  const pull = await pullRecord(this, pullOf(this, target))
  const actual = referenceOf(pull['base'])
  if (actual !== base) throw new Error(`${target.label} の base が ${base} でありません: ${actual}`)
})

Then('スキルの観測で、{w-skill-pr} の base が {w-skill-issue} のブランチになっている', async function (this: ScenarioWorld, target: ItemTarget, issue: ItemTarget) {
  const pull = await pullRecord(this, pullOf(this, target))
  const actual = referenceOf(pull['base'])
  const number = issueOf(this, issue)
  if (!actual.endsWith(`/${String(number)}`)) throw new Error(`${target.label} の base ${actual} が、#${String(number)} のブランチでありません`)
})

async function pullBody(world: ScenarioWorld, target: ItemTarget): Promise<string> {
  const pull = await pullRecord(world, pullOf(world, target))
  const body = pull['body']
  return typeof body === 'string' ? body : ''
}

Then('スキルの観測で、{w-skill-pr} の本文が {w-skill-issue} を Closes で閉じる', async function (this: ScenarioWorld, target: ItemTarget, issue: ItemTarget) {
  const number = issueOf(this, issue)
  const body = await pullBody(this, target)
  const lines = body.split('\n').filter(line => /^\s*Closes\s/i.test(line))
  if (lines.every(line => !hasNumber(line, number) || !line.includes('#'))) throw new Error(`${target.label} の本文に Closes #${String(number)} がありません:\n${body}`)
})

Then('スキルの観測で、{w-skill-pr} の本文に、番号の無い Closes の行が無い', async function (this: ScenarioWorld, target: ItemTarget) {
  const body = await pullBody(this, target)
  const empty = body.split('\n').filter(line => /^closes\s*#?$/i.test(line.trim()))
  if (empty.length > 0) throw new Error(`${target.label} の本文に、番号の無い Closes の行があります:\n${body}`)
})

Then('スキルの観測で、{w-skill-pr} の本文に画像がある', async function (this: ScenarioWorld, target: ItemTarget) {
  const body = await pullBody(this, target)
  if (!/!\[[^\]]*\]\([^)]+\)|<img\s/i.test(body)) throw new Error(`${target.label} の本文に画像がありません:\n${body}`)
})

Then('スキルの観測で、{w-skill-pr} に、{string} で始まるコメントがある', async function (this: ScenarioWorld, target: ItemTarget, heading: string) {
  const bodies = await commentBodies(this, pullOf(this, target))
  if (bodies.every(body => !body.trimStart().startsWith(heading))) throw new Error(`${target.label} に「${heading}」で始まるコメントがありません。コメントの先頭: ${bodies.map(body => firstLine(body.trimStart())).join(' / ') || 'なし'}`)
})

Then('スキルの観測で、{w-skill-pr} の review-findings に {string} が出る', async function (this: ScenarioWorld, target: ItemTarget, text: string) {
  const expected = this.fill(text)
  const bodies = await commentBodies(this, pullOf(this, target))
  const findings = bodies.filter(body => body.trimStart().startsWith('## Findings'))
  if (findings.every(body => !body.includes(expected))) throw new Error(`${target.label} の review-findings に「${expected}」が出ていません:\n${findings.join('\n---\n') || 'review-findings なし'}`)
})

Then('スキルの観測で、{w-skill-pr} がマージされている', async function (this: ScenarioWorld, target: ItemTarget) {
  const pull = await pullRecord(this, pullOf(this, target))
  if (!isMerged(pull)) throw new Error(`${target.label} がマージされていません: ${String(pull['state'])}`)
})

Then('スキルの観測で、{w-skill-pr} の {string} が、同梱の雛形と同じ版になっている', async function (this: ScenarioWorld, target: ItemTarget, file: string) {
  const pull = await pullRecord(this, pullOf(this, target))
  const head = referenceOf(pull['head'])
  fetchBranches(this, head)
  const actual = firstLine(git(cloneOf(this), 'show', `origin/${head}:${file}`))
  const bundled = templateFirstLine(file)
  if (actual !== bundled) throw new Error(`${target.label} の ${file} の版が、同梱の雛形と違います: ${actual}（同梱は ${bundled}）`)
})

Then('スキルの観測で、子のセッションの作業ツリーに、{w-skill-issue} のブランチが無い', function (this: ScenarioWorld, target: ItemTarget) {
  const number = issueOf(this, target)
  const branches = git(cloneOf(this), 'branch', '--format=%(refname:short)').split('\n').filter(name => name.endsWith(`/${String(number)}`))
  if (branches.length > 0) throw new Error(`子のセッションの作業ツリーに #${String(number)} のブランチがあります: ${branches.join(', ')}`)
})

Then('スキルの観測で、子のセッションの作業ツリーの今のブランチが {w-skill-issue} の番号で終わる', function (this: ScenarioWorld, target: ItemTarget) {
  const number = issueOf(this, target)
  const current = git(cloneOf(this), 'rev-parse', '--abbrev-ref', 'HEAD')
  if (!current.endsWith(`/${String(number)}`)) throw new Error(`子のセッションの作業ツリーの今のブランチ ${current} が、#${String(number)} の番号で終わりません`)
})

function workingFile(world: ScenarioWorld, file: string): string {
  const full = path.join(cloneOf(world), world.fill(file))
  if (!existsSync(full)) throw new Error(`子のセッションの作業ツリーに ${file} がありません`)
  return full
}

Then('スキルの観測で、子のセッションの作業ツリーに {string} がある', function (this: ScenarioWorld, file: string) {
  workingFile(this, file)
})

Then('スキルの観測で、子のセッションの作業ツリーの {string} に {string} が出る', function (this: ScenarioWorld, file: string, text: string) {
  const expected = this.fill(text)
  const content = readFileSync(workingFile(this, file), 'utf8')
  if (!content.includes(expected)) throw new Error(`${file} に「${expected}」が出ていません:\n${content}`)
})

Then('スキルの観測で、子のセッションの作業ツリーの {string} が、同梱の雛形と同じ版になっている', function (this: ScenarioWorld, file: string) {
  const actual = firstLine(readFileSync(workingFile(this, file), 'utf8'))
  const bundled = templateFirstLine(file)
  if (actual !== bundled) throw new Error(`${file} の版が、同梱の雛形と違います: ${actual}（同梱は ${bundled}）`)
})

Then('スキルの観測で、子のセッションの作業ツリーに、commit していない変更が無い', function (this: ScenarioWorld) {
  const changes = git(cloneOf(this), 'status', '--porcelain', '--untracked-files=no')
  if (changes !== '') throw new Error(`子のセッションの作業ツリーに、commit していない変更があります:\n${changes}`)
})

function filesEndingWith(world: ScenarioWorld, suffix: string): string[] {
  const clone = cloneOf(world)
  const tracked = git(clone, 'ls-files', '--cached', '--others', '--exclude-standard').split('\n')
  const excluded = git(clone, 'ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '--', 'specs').split('\n')
  return [...tracked, ...excluded].filter(file => file.endsWith(suffix)).map(file => path.join(clone, file))
}

Then('スキルの観測で、子のセッションの作業ツリーで、名前が {string} で終わるファイルに {string} が出る', function (this: ScenarioWorld, suffix: string, text: string) {
  const expected = this.fill(text)
  const files = filesEndingWith(this, suffix)
  if (files.every(file => !readFileSync(file, 'utf8').includes(expected))) throw new Error(`名前が ${suffix} で終わるファイルに「${expected}」が出ていません: ${files.join(', ') || 'ファイルなし'}`)
})

Then('スキルの観測で、子のセッションの作業ツリーで、名前が {string} で終わるファイルに {string} が出ない', function (this: ScenarioWorld, suffix: string, text: string) {
  const expected = this.fill(text)
  const files = filesEndingWith(this, suffix)
  if (files.length === 0) throw new Error(`名前が ${suffix} で終わるファイルがありません`)
  const found = files.filter(file => readFileSync(file, 'utf8').includes(expected))
  if (found.length > 0) throw new Error(`名前が ${suffix} で終わるファイルに「${expected}」が出ました: ${found.join(', ')}`)
})

function optionNames(field: unknown): string[] {
  if (!isRecord(field) || !Array.isArray(field['options'])) return []
  return field['options'].map((option) => {
    if (!isRecord(option)) return ''
    const name = option['name']
    if (typeof name === 'string') return name
    return isRecord(name) && typeof name['raw'] === 'string' ? name['raw'] : ''
  })
}

async function boardOptions(world: ScenarioWorld, projectNumber: number): Promise<Map<string, string[]>> {
  const target = sandboxOf(world)
  const result = await callGithub(world, 'projects_list', { method: 'list_project_fields', owner: target.owner, owner_type: 'org', project_number: projectNumber })
  const options = new Map<string, string[]>()
  for (const field of listOf(result)) {
    if (isRecord(field) && typeof field['name'] === 'string') options.set(field['name'], optionNames(field))
  }
  return options
}

Then('スキルの観測で、組織に、題に接頭辞のあるボードがあり、pecot-status と Status の選択肢が検証用のボードと同じになっている', async function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const projects = listOf(await callGithub(this, 'projects_list', { method: 'list_projects', owner: target.owner, owner_type: 'org', query: suffixOf(target) }))
  const board = projects.find(project => isRecord(project) && typeof project['title'] === 'string' && project['title'].includes(target.titlePrefix))
  const number = numberOf(board)
  if (number === undefined) throw new Error(`組織に、題に ${target.titlePrefix} のあるボードがありません`)
  const created = await boardOptions(this, number)
  const sandbox = await boardOptions(this, target.projectNumber)
  for (const name of ['pecot-status', 'Status']) {
    const actual = JSON.stringify(created.get(name) ?? [])
    const expected = JSON.stringify(sandbox.get(name) ?? [])
    if (actual !== expected) throw new Error(`作ったボード #${String(number)} の ${name} の選択肢が、検証用のボードと違います: ${actual}（検証用は ${expected}）`)
  }
  const configs = path.join(cloneOf(this), '.pecot', 'config', 'projects')
  const isPointed = existsSync(configs) && readdirSync(configs).some(file => file.endsWith(`_${String(number)}.json`))
  if (!isPointed) throw new Error(`作業ツリーに、作ったボード #${String(number)} を指す設定のファイルがありません`)
})
