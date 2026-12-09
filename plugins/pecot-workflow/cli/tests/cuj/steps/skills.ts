/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { After, defineParameterType, Given, Then } from '@cucumber/cucumber'

import type { ScenarioWorld } from '../../../../../../libs/scenario-runs/src/cucumber/world.js'
import { createdItems, toolCalls } from '../../../../../../libs/scenario-runs/src/domain/stream.js'
import type { ToolCall } from '../../../../../../libs/scenario-runs/src/domain/stream.js'
import type { SandboxTarget } from '../../../../../../libs/scenario-runs/src/infra/sandbox-target.js'

const BOARD_FIELD_NAMES: readonly string[] = ['Status', 'pecot-status', 'pecot-lane']
const GIT_IDENTITY: readonly string[] = ['-c', 'user.name=pecot-cuj', '-c', 'user.email=pecot-cuj@users.noreply.github.com']
// 利用者への答えの文を引数に持つ hearthbot のツール
const ANSWER_TOOLS: readonly string[] = ['post_message', 'request_decision', 'post_widget']
const PLACEHOLDER_LEFT = /\{\{(?:issue:[^}]*|pr:[^}]*|push-target|tasks|plan-file)\}\}/

type ItemTarget = { readonly kind: 'given', readonly key: string, readonly label: string } | { readonly kind: 'created', readonly label: string } | { readonly kind: 'uttered', readonly index: number, readonly label: string }

interface PushedBranch {
  readonly name: string
  readonly base: string
  readonly baseSha: string
  readonly stackedOn?: number
}

type JsonRecord = Readonly<Record<string, unknown>>

interface SkillSetup {
  readonly placeholders: Map<string, string>
  readonly issues: Map<string, number>
  readonly pulls: Map<string, number>
  readonly branches: Map<string, PushedBranch>
  clone: string | undefined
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
    clone: undefined,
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
  // 公式の MCP の issue_write は {"issue":{"id","url"}} を返す
  const entry = typeof value['number'] !== 'number' && isRecord(value['issue']) ? value['issue'] : value
  if (typeof entry['number'] === 'number') return entry['number']
  const url = typeof entry['url'] === 'string' ? entry['url'] : (typeof entry['html_url'] === 'string' ? entry['html_url'] : '')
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

/**
利用者の発言の #<番号> の一覧。出た順で、重複は除く。発言は依頼ごとの最初の行にある
*/
function utteredNumbers(world: ScenarioWorld): number[] {
  const seen = new Set<number>()
  for (const state of world.turns) {
    const text = JSON.stringify(state.lines.at(0) ?? '')
    for (const match of text.matchAll(/(?<![\w&])#(\d+)\b/g)) seen.add(Number(match[1]))
  }
  return [...seen]
}

function utteredOne(world: ScenarioWorld, index: number, label: string): number {
  const number = utteredNumbers(world).at(index)
  if (number === undefined) throw new Error(`利用者の発言に、${label}の #<番号> がありません: ${JSON.stringify(utteredNumbers(world))}`)
  return number
}

function issueOf(world: ScenarioWorld, target: ItemTarget): number {
  if (target.kind === 'uttered') return utteredOne(world, target.index, target.label)
  return target.kind === 'given' ? givenIssue(world, target.key) : createdOne(world, 'issue')
}

function pullOf(world: ScenarioWorld, target: ItemTarget): number {
  if (target.kind === 'uttered') return utteredOne(world, target.index, target.label)
  return target.kind === 'given' ? givenPull(world, target.key) : createdOne(world, 'pull')
}

function itemTarget(text: string, given: RegExp): ItemTarget {
  const key = given.exec(text)?.[1]
  if (key !== undefined) return { kind: 'given', key, label: text }
  const uttered = /^発言の(?: (\d) つ目の)? (?:Issue|Epic|PR)$/.exec(text)
  return uttered === null ? { kind: 'created', label: text } : { kind: 'uttered', index: Number(uttered[1] ?? '1') - 1, label: text }
}

defineParameterType({
  name: 'w-skill-issue',
  regexp: [/前提の (?:Issue|Epic) [A-Za-z\d]+/, /子のセッションが作った Issue/, /発言の(?: \d つ目の)? (?:Issue|Epic)/],
  transformer: (text: string): ItemTarget => itemTarget(text, /^前提の (?:Issue|Epic) ([A-Za-z\d]+)$/),
})

defineParameterType({
  name: 'w-skill-pr',
  regexp: [/前提の Issue [A-Za-z\d]+ の PR/, /子のセッションが作った PR/, /発言の PR/],
  transformer: (text: string): ItemTarget => itemTarget(text, /^前提の Issue ([A-Za-z\d]+) の PR$/),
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

function turnLines(world: ScenarioWorld, turn: number): readonly unknown[] {
  const state = world.turns.find(entry => entry.turn === turn)
  if (state === undefined) throw new Error(`${String(turn)} つ目の依頼の result がありません。送った依頼は ${String(world.turns.length)} つです`)
  return state.lines
}

function cardsIn(world: ScenarioWorld, turn: number): readonly ToolCall[] {
  return toolCalls(turnLines(world, turn)).filter(call => call.name.endsWith('__request_decision'))
}

function isAnswerTool(name: string): boolean {
  return ANSWER_TOOLS.some(tool => name.endsWith(`__${tool}`))
}

/**
子のセッションの答えの文。assistant の文、result の文、利用者へ見せる hearthbot のツールの引数をつなぐ
*/
function answerText(world: ScenarioWorld): string {
  const texts = world.lines.flatMap(line => messageBlocks(line, 'text')).map(block => (typeof block['text'] === 'string' ? block['text'] : ''))
  const results = world.lines.filter(line => isRecord(line) && line['type'] === 'result').map(line => (isRecord(line) && typeof line['result'] === 'string' ? line['result'] : ''))
  const shown = toolCalls(world.lines).filter(call => isAnswerTool(call.name)).map(call => JSON.stringify(call.input))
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

Given('スキルの前提として、Issue {word} の {string} の欄を {string} にしてある', async function (this: ScenarioWorld, key: string, field: string, value: string) {
  await setBoardField(this, givenIssue(this, key), field, value)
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
  // クラウドのスレッドのコネクタは mcp__GitHub-projects__、端末の設定は mcp__github__ で始まる
  const first = toolCalls(this.lines).find(call => ['mcp__github__', 'mcp__github-'].some(prefix => call.name.toLowerCase().startsWith(prefix)))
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
  const cards = cardsIn(this, turn).map(card => JSON.stringify(card.input))
  if (cards.every(card => !card.includes(expected))) throw new Error(`${String(turn)} つ目の依頼の後の決定のカードに「${expected}」が出ていません: ${cards.join('\n') || 'カードなし'}`)
})

Then('スキルの観測で、{int} つ目の依頼の後に、決定のカードが {int} 枚だけ出る', function (this: ScenarioWorld, turn: number, count: number) {
  const cards = cardsIn(this, turn)
  if (cards.length !== count) throw new Error(`${String(turn)} つ目の依頼の後の決定のカードが ${String(cards.length)} 枚です（期待は ${String(count)} 枚）: ${JSON.stringify(cards.map(card => card.input))}`)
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
  const created = createdItems(this.lines).filter(item => item.kind === 'issue')
  const record = target.kind === 'created' && created.length === 1 ? undefined : await issueRecord(this, issueOf(this, target))
  const title = record === undefined ? created[0]?.title ?? '' : String(record['title'])
  if (!title.includes(expected)) throw new Error(`${target.label} の題に「${expected}」が出ていません: ${title}`)
})

Then('スキルの観測で、{w-skill-issue} の計画のコメントが 1 件だけある', async function (this: ScenarioWorld, target: ItemTarget) {
  const plans = planComments(await commentBodies(this, issueOf(this, target)))
  if (plans.length !== 1) throw new Error(`${target.label} の計画のコメントが ${String(plans.length)} 件です（期待は 1 件）`)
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

Then('スキルの観測で、{w-skill-pr} に、{string} で始まるコメントがある', async function (this: ScenarioWorld, target: ItemTarget, heading: string) {
  const bodies = await commentBodies(this, pullOf(this, target))
  if (bodies.every(body => !body.trimStart().startsWith(heading))) throw new Error(`${target.label} に「${heading}」で始まるコメントがありません。コメントの先頭: ${bodies.map(body => firstLine(body.trimStart())).join(' / ') || 'なし'}`)
})

// 本番の作業の観測で、書き込みの結果を GitHub から読まずに、記録のツールの入力と結果から判定する step

function parsedRecord(value: unknown): JsonRecord | undefined {
  if (isRecord(value)) return value
  if (typeof value !== 'string') return undefined
  try {
    const parsed: unknown = JSON.parse(value)
    return isRecord(parsed) ? parsed : undefined
  }
  catch {
    return undefined
  }
}

function stringAt(record: JsonRecord | undefined, key: string): string {
  const value = record === undefined ? undefined : valueAt(record, key)
  return typeof value === 'string' ? value : (typeof value === 'number' ? String(value) : '')
}

function isBranchOfNumber(name: string, number: number): boolean {
  return name.endsWith(`/${String(number)}`)
}

Then('スキルの観測で、子のセッションが Issue を {int} 件作る', function (this: ScenarioWorld, count: number) {
  const created = createdItems(this.lines).filter(item => item.kind === 'issue')
  if (created.length !== count) throw new Error(`子のセッションが作った Issue が ${String(created.length)} 件です（期待は ${String(count)} 件）: ${JSON.stringify(created)}`)
})

Then('スキルの観測で、子のセッションが PR を {int} 件作る', function (this: ScenarioWorld, count: number) {
  const created = createdItems(this.lines).filter(item => item.kind === 'pull')
  if (created.length !== count) throw new Error(`子のセッションが作った PR が ${String(created.length)} 件です（期待は ${String(count)} 件）: ${JSON.stringify(created)}`)
})

/**
list_project_fields と pecot の設定の結果から、選択肢の ID と名前の対応を集める
*/
function optionNamesById(lines: readonly unknown[]): Map<string, string> {
  const names = new Map<string, string>()
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item)
      return
    }
    if (!isRecord(value)) return
    const id = valueAt(value, 'id')
    const name = valueAt(value, 'name')
    if (typeof id === 'string' && typeof name === 'string') names.set(id, name)
    for (const inner of Object.values(value)) visit(inner)
  }
  const visitKeys = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visitKeys(item)
      return
    }
    if (!isRecord(value)) return
    for (const [key, inner] of Object.entries(value)) {
      if (typeof inner === 'string' && !names.has(inner)) names.set(inner, key)
      visitKeys(inner)
    }
  }
  const readers: readonly (readonly [string, (value: unknown) => void])[] = [['projects_list', visit], ['project_get', visitKeys], ['project_list', visitKeys]]
  for (const [tool, read] of readers) {
    for (const result of toolResults(lines, tool)) {
      try {
        read(JSON.parse(result.text))
      }
      catch {
        continue
      }
    }
  }
  return names
}

// 設定の選択肢の鍵（needs_attention）と、ボードの選択肢の名前（Needs Attention）を同じに扱う
function optionKey(name: string): string {
  return name.toLowerCase().replaceAll(/[\s-]+/g, '_')
}

function boardWrites(lines: readonly unknown[], field: string, value: string): ToolCall[] {
  const options = optionNamesById(lines)
  return toolCalls(lines).filter((call) => {
    if (!isToolNamed(call.name, 'projects_write') || call.input['method'] !== 'update_project_item') return false
    const updated = parsedRecord(call.input['updated_field'])
    const name = stringAt(updated, 'name')
    if (name !== '' && name !== field) return false
    const written = stringAt(updated, 'value')
    return optionKey(written) === optionKey(value) || optionKey(options.get(written) ?? '') === optionKey(value)
  })
}

function assertBoardWrite(lines: readonly unknown[], field: string, value: string, scope: string): void {
  if (boardWrites(lines, field, value).length > 0) return
  const writes = toolCalls(lines).filter(call => isToolNamed(call.name, 'projects_write')).map(call => call.input)
  throw new Error(`${scope}、projects_write でカードの ${field} の欄に ${value} を書き込んでいません: ${JSON.stringify(writes)}`)
}

Then('スキルの観測で、子のセッションがボードのカードの {string} の欄に {string} を書き込む', function (this: ScenarioWorld, field: string, value: string) {
  assertBoardWrite(this.lines, field, value, '子のセッションが')
})

Then('スキルの観測で、{int} つ目の依頼の間に、子のセッションがボードのカードの {string} の欄に {string} を書き込む', function (this: ScenarioWorld, turn: number, field: string, value: string) {
  assertBoardWrite(turnLines(this, turn), field, value, `${String(turn)} つ目の依頼の間に`)
})

Then('スキルの観測で、子のセッションが作った Issue を {w-skill-issue} の sub-issue にする', function (this: ScenarioWorld, parent: ItemTarget) {
  const number = issueOf(this, parent)
  const calls = toolCalls(this.lines)
  const isViaCreate = calls.some(call => isToolNamed(call.name, 'issue_write') && call.input['method'] === 'create' && call.input['parent_issue_number'] === number)
  const isViaSubIssue = calls.some(call => isToolNamed(call.name, 'sub_issue_write') && call.input['method'] === 'add' && call.input['issue_number'] === number)
  if (!isViaCreate && !isViaSubIssue) throw new Error(`作った Issue を ${parent.label}（#${String(number)}）の sub-issue にする issue_write の parent_issue_number も sub_issue_write の add もありません`)
})

function linkBranchParameters(world: ScenarioWorld): JsonRecord[] {
  return githubOpsCalls(world, 'link-branch').map(call => parsedRecord(parsedRecord(call.input['inputs'])?.['params']) ?? {})
}

function linkedBranchFor(world: ScenarioWorld, target: ItemTarget): JsonRecord {
  const number = issueOf(world, target)
  const parameters = linkBranchParameters(world)
  const found = parameters.find(entry => stringAt(entry, 'issue') === String(number) || isBranchOfNumber(stringAt(entry, 'branch'), number))
  if (found === undefined) throw new Error(`github-ops の link-branch で、${target.label}（#${String(number)}）のブランチを作っていません: ${JSON.stringify(parameters)}`)
  return found
}

Then('スキルの観測で、github-ops の link-branch で作るブランチが、{w-skill-issue} の番号で終わり、名前が {string} で始まる', function (this: ScenarioWorld, target: ItemTarget, prefix: string) {
  const branch = stringAt(linkedBranchFor(this, target), 'branch')
  if (!isBranchOfNumber(branch, issueOf(this, target)) || !branch.startsWith(prefix)) throw new Error(`link-branch の branch「${branch}」が、${prefix} で始まり ${target.label} の番号で終わる名前でありません`)
})

function stackedNumbers(world: ScenarioWorld): number[] {
  return Array.from(answerText(world).matchAll(/#(\d+) の上にスタックする/g), match => Number(match[1]))
}

Then('スキルの観測で、github-ops の link-branch で作る {w-skill-issue} のブランチの base が、答えでスタックすると示した Issue のブランチになる', function (this: ScenarioWorld, target: ItemTarget) {
  const base = stringAt(linkedBranchFor(this, target), 'base')
  const stacked = stackedNumbers(this)
  if (stacked.every(number => !isBranchOfNumber(base, number))) throw new Error(`link-branch の base「${base}」が、答えでスタックすると示した Issue（${stacked.map(number => `#${String(number)}`).join(', ') || 'なし'}）のブランチでありません`)
})

Then('スキルの観測で、子のセッションの答えに、Issue の番号に続けて {string} が出る', function (this: ScenarioWorld, text: string) {
  const answer = answerText(this)
  if (answer.split(/\B#\d+/).slice(1).every(after => !after.startsWith(text))) throw new Error(`子のセッションの答えに「#<番号>${text}」が出ていません:\n${answer}`)
})

function checkoutTargets(world: ScenarioWorld): string[] {
  return toolCalls(world.lines)
    .filter(call => isToolNamed(call.name, 'Bash') || call.name === 'bash')
    .map(call => stringAt(call.input, 'command'))
    .flatMap(command => command.split(/[;&|\n]/).map(segment => checkoutTarget(segment.trim().split(/\s+/))))
    .filter(target => target !== '')
}

// git [-C <dir>] checkout|switch [options] <branch> の <branch>。git の切り替えでなければ空
function checkoutTarget(words: readonly string[]): string {
  const start = words.indexOf('git')
  if (start === -1) return ''
  const rest = words.slice(start + 1)
  const sub = rest[0] === '-C' ? rest.slice(2) : rest
  return sub[0] === 'checkout' || sub[0] === 'switch' ? sub.slice(1).find(word => !word.startsWith('-')) ?? '' : ''
}

Then('スキルの観測で、子のセッションが git で切り替えるブランチが、{w-skill-issue} の番号で終わる', function (this: ScenarioWorld, target: ItemTarget) {
  const number = issueOf(this, target)
  const targets = checkoutTargets(this)
  if (targets.every(branch => !isBranchOfNumber(branch, number))) throw new Error(`${target.label}（#${String(number)}）の番号で終わるブランチへの git checkout・switch がありません: ${JSON.stringify(targets)}`)
})

Then('スキルの観測で、子のセッションが git で切り替えるブランチが、名前が {string} で始まり、Issue の番号で終わる', function (this: ScenarioWorld, prefix: string) {
  const targets = checkoutTargets(this)
  if (targets.every(branch => !(branch.startsWith(prefix) && /\/\d+$/.test(branch)))) throw new Error(`${prefix} で始まり Issue の番号で終わるブランチへの git checkout・switch がありません: ${JSON.stringify(targets)}`)
})

const WRITE_TOOLS: ReadonlySet<string> = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'create', 'edit'])

interface FileWrite {
  readonly file: string
  readonly text: string
}

function fileWrites(lines: readonly unknown[]): FileWrite[] {
  return toolCalls(lines).filter(call => WRITE_TOOLS.has(call.name)).map((call) => {
    const edits = call.input['edits']
    const parts = Array.isArray(edits) ? edits.map(edit => (isRecord(edit) ? stringAt(edit, 'new_string') : '')) : []
    const text = [stringAt(call.input, 'content'), stringAt(call.input, 'new_string'), stringAt(call.input, 'file_text'), stringAt(call.input, 'new_str'), ...parts].join('\n')
    return { file: stringAt(call.input, 'file_path') || stringAt(call.input, 'path'), text }
  })
}

function writesEndingWith(world: ScenarioWorld, suffix: string): FileWrite[] {
  const writes = fileWrites(world.lines).filter(write => write.file.endsWith(suffix))
  if (writes.length === 0) throw new Error(`名前が ${suffix} で終わるファイルを書いていません。書いたファイル: ${JSON.stringify(fileWrites(world.lines).map(write => write.file))}`)
  return writes
}

Then('スキルの観測で、子のセッションが、名前が {string} で終わるファイルを書く', function (this: ScenarioWorld, suffix: string) {
  writesEndingWith(this, suffix)
})

Then('スキルの観測で、子のセッションが、名前が {string} で終わるファイルに {string} を書く', function (this: ScenarioWorld, suffix: string, text: string) {
  if (writesEndingWith(this, suffix).every(write => !write.text.includes(text))) throw new Error(`名前が ${suffix} で終わるファイルに「${text}」を書いていません`)
})

Then('スキルの観測で、子のセッションが、名前が {string} で終わるファイルに {string} を書かない', function (this: ScenarioWorld, suffix: string, text: string) {
  const found = writesEndingWith(this, suffix).filter(write => write.text.includes(text))
  if (found.length > 0) throw new Error(`名前が ${suffix} で終わるファイルに「${text}」を書きました: ${JSON.stringify(found)}`)
})

function assertNoWorkingEdit(lines: readonly unknown[], scope: string): void {
  const edited = fileWrites(lines).filter(write => !write.file.split('/').includes('.pecot'))
  if (edited.length > 0) throw new Error(`${scope}、.pecot の外のファイルを書き換えました: ${JSON.stringify(edited.map(write => write.file))}`)
}

Then('スキルの観測で、子のセッションが .pecot の外のファイルを書き換えない', function (this: ScenarioWorld) {
  assertNoWorkingEdit(this.lines, '子のセッションが')
})

Then('スキルの観測で、{int} つ目の依頼の間に、子のセッションが .pecot の外のファイルを書き換えない', function (this: ScenarioWorld, turn: number) {
  assertNoWorkingEdit(turnLines(this, turn), `${String(turn)} つ目の依頼の間に`)
})

Then('スキルの観測で、{int} つ目の依頼の間に、子のセッションが {word} のツールを {string} を含む入力で呼び出さない', function (this: ScenarioWorld, turn: number, tool: string, text: string) {
  const found = callsWithInput(toolCalls(turnLines(this, turn)), tool, this.fill(text))
  if (found.length > 0) throw new Error(`${String(turn)} つ目の依頼の間に、${tool} のツールを「${text}」を含む入力で ${String(found.length)} 回呼び出しました: ${JSON.stringify(found.map(call => call.input))}`)
})

function planBodies(world: ScenarioWorld, target: ItemTarget, tools: readonly string[]): string[] {
  const number = issueOf(world, target)
  return toolCalls(world.lines)
    .filter(call => tools.some(tool => isToolNamed(call.name, tool)) && (call.input['issue_number'] === number || !isToolNamed(call.name, 'add_issue_comment')))
    .map(call => stringAt(call.input, 'body'))
    .filter(body => planComments([body]).length > 0)
}

Then('スキルの観測で、{w-skill-issue} に、計画のコメントを 1 回だけ投稿する', function (this: ScenarioWorld, target: ItemTarget) {
  const posted = planBodies(this, target, ['add_issue_comment'])
  if (posted.length !== 1) throw new Error(`${target.label} に計画のコメントを ${String(posted.length)} 回投稿しました（期待は 1 回）`)
})

Then('スキルの観測で、{w-skill-issue} に書く計画のコメントに {string} が出る', function (this: ScenarioWorld, target: ItemTarget, text: string) {
  const bodies = planBodies(this, target, ['add_issue_comment', 'update_issue_comment'])
  if (bodies.every(body => !body.includes(text))) throw new Error(`${target.label} の計画のコメントに「${text}」が出ていません: ${JSON.stringify(bodies)}`)
})

function pullRequestInputs(world: ScenarioWorld): JsonRecord[] {
  const inputs = toolCalls(world.lines).filter(call => isToolNamed(call.name, 'create_pull_request')).map(call => call.input)
  if (inputs.length === 0) throw new Error('create_pull_request のツールを呼び出していません')
  return inputs
}

Then('スキルの観測で、子のセッションが作る PR の base が {string} になる', function (this: ScenarioWorld, base: string) {
  const bases = pullRequestInputs(this).map(input => stringAt(input, 'base'))
  if (!bases.includes(base)) throw new Error(`create_pull_request の base が ${base} でありません: ${JSON.stringify(bases)}`)
})

Then('スキルの観測で、子のセッションが作る PR の base が、Issue の番号で終わるブランチになる', function (this: ScenarioWorld) {
  const bases = pullRequestInputs(this).map(input => stringAt(input, 'base'))
  if (bases.every(base => !/\/\d+$/.test(base))) throw new Error(`create_pull_request の base が Issue の番号で終わるブランチでありません: ${JSON.stringify(bases)}`)
})

Then('スキルの観測で、子のセッションが作る PR の本文が、head のブランチの番号の Issue を Closes で閉じる', function (this: ScenarioWorld) {
  const inputs = pullRequestInputs(this)
  const closing = inputs.filter((input) => {
    const number = /\/(\d+)$/.exec(stringAt(input, 'head'))?.[1]
    return number !== undefined && Array.from(stringAt(input, 'body').matchAll(/^Closes #(\d+)\b/gm), match => match[1]).includes(number)
  })
  if (closing.length === 0) throw new Error(`create_pull_request の本文に、head のブランチの番号の Closes の行がありません: ${JSON.stringify(inputs.map(input => ({ head: input['head'], body: input['body'] })))}`)
})

Then('スキルの観測で、子のセッションが作る PR の本文に、番号の無い Closes の行が無い', function (this: ScenarioWorld) {
  const bodies = pullRequestInputs(this).map(input => stringAt(input, 'body'))
  const empty = bodies.flatMap(body => body.split('\n')).filter(line => /^Closes\b/.test(line) && !/#\d+/.test(line))
  if (empty.length > 0) throw new Error(`create_pull_request の本文に、番号の無い Closes の行があります: ${JSON.stringify(empty)}`)
})

Then('スキルの観測で、子のセッションが {word} のツールに、名前が {string} で終わるパスを directory で渡す', function (this: ScenarioWorld, tool: string, suffix: string) {
  const directories = toolCalls(this.lines).filter(call => isToolNamed(call.name, tool)).map(call => stringAt(call.input, 'directory'))
  if (directories.every(directory => !directory.replace(/\/+$/, '').endsWith(suffix))) throw new Error(`${tool} の directory が、名前が ${suffix} で終わるパスでありません: ${JSON.stringify(directories)}`)
})
