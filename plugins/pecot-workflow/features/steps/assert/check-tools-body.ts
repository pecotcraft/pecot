/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World を step で書き換える */
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは雛形と一時のリポだけ */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { After, Given, Then, When, type World } from '@cucumber/cucumber'
import { parse } from 'yaml'
import { z } from 'zod'

import type { ToolDefinition } from '../../../cli/src/commands/registry.js'
import { ISSUE_CHECK_TOOLS } from '../../../cli/src/commands/issue-check.js'
import { ISSUE_COMMENT_CHECK_TOOLS } from '../../../cli/src/commands/issue-comment-check.js'
import { PR_TOOLS } from '../../../cli/src/commands/pr.js'
import { createMcpServer } from '../../../cli/src/mcp/server.js'

const TEMPLATES = path.resolve(import.meta.dirname, '../../../cli/templates')
const OWNER = 'acme'
const REPO = 'demo'
const HEAD = 'feat/demo/12'
const CONFIG_NAME = 'github.com_acme_board_acme.json'
const CONFIG = {
  host: 'github.com',
  owner: OWNER,
  project: { number: 1, id: 'PVT_1', board_url: 'https://github.com/users/acme/projects/1', fields: { workflow: { id: 'PVTSSF_workflow', options: { backlog: 'o1', pending: 'o2', ready: 'o3', active: 'o4', in_review: 'o5', archived: 'o6', blocked: 'o7' } } } },
  repositories: [{ owner: OWNER, name: REPO, develop_branch: 'main' }],
}
const TASK_READ = { issue: { number: 12, html_url: `https://github.com/${OWNER}/${REPO}/issues/12`, issue_type: 'Task' } }

const ARGUMENTS = z.record(z.string(), z.unknown())
const PROBLEMS = z.array(z.looseObject({ field: z.string(), code: z.string(), message: z.string() }))
const CONTENT = z.array(z.looseObject({ type: z.string(), text: z.string().optional() }))
const STRUCTURED = z.looseObject({ problems: PROBLEMS.optional() })
const RESULT = z.looseObject({ isError: z.boolean().optional(), content: CONTENT, structuredContent: STRUCTURED.optional() })

type Problem = z.infer<typeof PROBLEMS>[number]

interface CheckState {
  // 雛形の写しの frontmatter の値のある鍵。Issue なら issues の 1 件、ほかは最上位の引数になる
  arguments: Record<string, unknown>
  body: string
  reads: Record<string, unknown> | undefined
  isError: boolean
  text: string
  problems: readonly Problem[]
  directory: string | undefined
}

// World は scenario-runs の AssertWorld を共有するので、この step の状態は World ごとの WeakMap で持つ
const STATES = new WeakMap<World, CheckState>()

function stateOf(world: World): CheckState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: CheckState = { arguments: {}, body: '', reads: undefined, isError: false, text: '', problems: [], directory: undefined }
  STATES.set(world, created)
  return created
}

// 空の文字列・null・空の配列は、エージェントが記入しない鍵として引数に入れない
function hasValue(value: unknown): boolean {
  return value !== '' && value !== null && value !== undefined && !(Array.isArray(value) && value.length === 0)
}

function copiedTemplate(uri: string, filled: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const name = uri.replace('pecot-template://', '')
  const text = readFileSync(path.join(TEMPLATES, `${name}.md`), 'utf8')
  const [, frontmatter = ''] = text.split('---\n', 3)
  const keys = ARGUMENTS.parse(parse(frontmatter))
  return Object.fromEntries(Object.entries({ ...keys, ...filled }).filter(([, value]) => hasValue(value)))
}

function git(directory: string, arguments_: readonly string[]): void {
  execFileSync('git', ['-C', directory, '-c', 'user.name=pecot', '-c', 'user.email=pecot@example.com', ...arguments_], { stdio: 'ignore' })
}

// pecot の設定と、head のブランチを持つ一時のリポ
function openRepository(): string {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'check-tools-body-'))
  git(directory, ['init', '-q', '-b', 'main'])
  git(directory, ['remote', 'add', 'origin', `https://github.com/${OWNER}/${REPO}.git`])
  git(directory, ['commit', '-q', '--allow-empty', '-m', 'init'])
  git(directory, ['checkout', '-q', '-b', HEAD])
  mkdirSync(path.join(directory, '.pecot/config/projects'), { recursive: true })
  writeFileSync(path.join(directory, '.pecot/config/projects', CONFIG_NAME), `${JSON.stringify(CONFIG)}\n`)
  writeFileSync(path.join(directory, '.pecot/config/projects/.active'), `${CONFIG_NAME}\n`)
  return directory
}

async function callTool(world: World, tools: readonly ToolDefinition[], name: string, arguments_: Readonly<Record<string, unknown>>): Promise<void> {
  const state = stateOf(world)
  state.directory = openRepository()
  const previous = process.cwd()
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const server = createMcpServer(tools)
  const client = new Client({ name: 'check-tools-body', version: '0.0.0' })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  try {
    process.chdir(state.directory)
    const result = RESULT.parse(await client.callTool({ name, arguments: { ...arguments_ } }))
    state.isError = result.isError === true
    state.text = result.content.map(block => block.text ?? '').join('\n')
    state.problems = result.structuredContent?.problems ?? []
    world.attach(JSON.stringify({ arguments: arguments_, result }, undefined, 2), { mediaType: 'application/json', fileName: 'tools-call' })
  }
  finally {
    process.chdir(previous)
    await client.close()
    await server.close()
  }
}

After(function (this: World) {
  const directory = STATES.get(this)?.directory
  if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
})

function describeProblems(problems: readonly Problem[]): string {
  return problems.length === 0 ? '(なし)' : problems.map(problem => `${problem.field} ${problem.code}: ${problem.message}`).join('\n')
}

// --- Given ---

Given('エージェントが pecot-template:\\/\\/issue\\/task の雛形を写し、frontmatter の鍵を記入した', function (this: World) {
  stateOf(this).arguments = copiedTemplate('pecot-template://issue/task', { owner: OWNER, repo: REPO })
})

Given('写しの本文を見出しの無い 2 行の文にし、題を {string} にした', function (this: World, title: string) {
  const state = stateOf(this)
  state.arguments = { ...state.arguments, title }
  state.body = '一覧の画面に状態の列を出す。\n\n利用者が各項目の状態を一覧で読めるようにする。\n'
})

Given('末尾に定型の HTML コメントの無い本文と、本文の 1 行目と違う題 {string} を持つ Task の Issue の引数がある', function (this: World, title: string) {
  const state = stateOf(this)
  state.arguments = { kind: 'task', owner: OWNER, repo: REPO, title }
  state.body = '状態の列を足す\n\n一覧の画面に状態の列を出す。\n'
})

Given('題が {string} で [Task] で始まらない Task の Issue の引数がある', function (this: World, title: string) {
  const state = stateOf(this)
  state.arguments = { kind: 'task', owner: OWNER, repo: REPO, title }
  state.body = '一覧の画面に状態の列を出す。\n'
})

Given('issues の 1 件目に template {string} を含む issue_check の引数がある', function (this: World, template: string) {
  const state = stateOf(this)
  state.arguments = { template, kind: 'task', owner: OWNER, repo: REPO, title: '[Task] 一覧に状態の列を出す' }
  state.body = '一覧の画面に状態の列を出す。\n'
})

Given('エージェントが pecot-template:\\/\\/comment\\/plan の雛形を写し、frontmatter の鍵を記入した', function (this: World) {
  stateOf(this).arguments = copiedTemplate('pecot-template://comment/plan', { owner: OWNER, repo: REPO, issue_number: 12 })
})

Given('写しの本文に、## Plan と ### Context の見出しと、<details> の折りたたみがある', function (this: World) {
  stateOf(this).body = [
    '## Plan',
    '',
    'CSV を書き出せるようにする。',
    '',
    '### Context',
    '',
    'JSON しか書き出せない。',
    '',
    '<details>',
    '<summary>調べたこと</summary>',
    '',
    '書き手は 1 つだけある。',
    '',
    '</details>',
    '',
  ].join('\n')
})

Given('計画のコメントの本文がある', function (this: World) {
  stateOf(this).body = '## Story\n\n利用者は、一覧を表計算ソフトで開きたい。\n'
})

Given('エージェントが pecot-template:\\/\\/pr\\/create の雛形を写し、frontmatter の鍵を記入した', function (this: World) {
  stateOf(this).arguments = copiedTemplate('pecot-template://pr/create', { owner: OWNER, repo: REPO, title: 'feat(demo): #12 見本の変更', head: HEAD, base: 'main' })
})

Given('写しの本文が見出しと画像の無い 1 行の文で、末尾に {string} がある', function (this: World, closes: string) {
  stateOf(this).body = `一覧の画面に状態の列を出します。\n\n${closes}\n`
})

Given('末尾に {string} のある PR の本文がある', function (this: World, closes: string) {
  stateOf(this).body = `一覧の画面に状態の列を出します。\n\n${closes}\n`
})

Given('Closes # の行の無い PR の本文と、head のブランチの Issue が Task である読み取りの結果がある', function (this: World) {
  const state = stateOf(this)
  state.arguments = { owner: OWNER, repo: REPO, title: 'feat(demo): #12 見本の変更', head: HEAD, base: 'main' }
  state.body = '一覧の画面に状態の列を出します。\n'
  state.reads = { issue: TASK_READ }
})

// --- When ---

function methodOf(documentString: string): Record<string, unknown> {
  return ARGUMENTS.parse(JSON.parse(documentString))
}

When(/^エージェントが、(?:写しの frontmatter の値のある鍵と本文を引数にして、|その引数で )issue_check を呼ぶ$/u, async function (this: World, documentString: string) {
  const state = stateOf(this)
  await callTool(this, ISSUE_CHECK_TOOLS, 'issue_check', { ...methodOf(documentString), issues: [{ ...state.arguments, body: state.body }] })
})

When('エージェントが、写しの frontmatter の値のある鍵と本文を引数にして、issue_comment_check を呼ぶ', async function (this: World, documentString: string) {
  const state = stateOf(this)
  await callTool(this, ISSUE_COMMENT_CHECK_TOOLS, 'issue_comment_check', { ...methodOf(documentString), ...state.arguments, body: state.body })
})

When(/^エージェントが、(?:写しの frontmatter の値のある鍵と本文を引数にして、|その本文で )pr_check を呼ぶ$/u, async function (this: World, documentString: string) {
  const state = stateOf(this)
  const reads = state.reads ?? { issue: TASK_READ }
  await callTool(this, PR_TOOLS, 'pr_check', { ...methodOf(documentString), ...state.arguments, body: state.body, reads })
})

When('エージェントが、次の引数と本文で issue_comment_check を呼ぶ', async function (this: World, documentString: string) {
  await callTool(this, ISSUE_COMMENT_CHECK_TOOLS, 'issue_comment_check', { ...methodOf(documentString), body: stateOf(this).body })
})

When('エージェントが、次の引数と本文で pr_check を呼ぶ', async function (this: World, documentString: string) {
  await callTool(this, PR_TOOLS, 'pr_check', { ...methodOf(documentString), body: stateOf(this).body, reads: { issue: TASK_READ } })
})

// --- Then ---

function requireResult(state: Readonly<CheckState>): void {
  if (state.isError) throw new Error(`isError が true になった:\n${state.text}`)
}

Then('結果の problems に、field が {word} の項目が無い', function (this: World, field: string) {
  const state = stateOf(this)
  requireResult(state)
  const found = state.problems.filter(problem => problem.field === field)
  if (found.length > 0) throw new Error(`field が ${field} の項目がある:\n${describeProblems(found)}`)
})

Then('結果の problems に、code が {word} の項目が無い', function (this: World, code: string) {
  const state = stateOf(this)
  requireResult(state)
  const found = state.problems.filter(problem => problem.code === code)
  if (found.length > 0) throw new Error(`code が ${code} の項目がある:\n${describeProblems(found)}`)
})

Then('結果の problems に、code が {word} の項目がある', function (this: World, code: string) {
  const state = stateOf(this)
  requireResult(state)
  if (state.problems.every(problem => problem.code !== code)) throw new Error(`code が ${code} の項目が無い。problems:\n${describeProblems(state.problems)}`)
})

Then('結果の isError が false で、problems が空になる', function (this: World) {
  const state = stateOf(this)
  requireResult(state)
  if (state.problems.length > 0) throw new Error(`problems が空でない:\n${describeProblems(state.problems)}`)
})

Then('結果の isError が true で、content に {string} が知らない引数だという入力の誤りが返る', function (this: World, key: string) {
  const state = stateOf(this)
  if (!state.isError) throw new Error(`isError が true にならなかった。problems:\n${describeProblems(state.problems)}`)
  if (!state.text.includes(`'${key}'`)) throw new Error(`content に '${key}' が知らない引数だという文が無い:\n${state.text}`)
})

Then('結果の isError が true で、content に {string} の {string} が知らない引数だという入力の誤りが返る', function (this: World, at: string, key: string) {
  const state = stateOf(this)
  if (!state.isError) throw new Error(`isError が true にならなかった。problems:\n${describeProblems(state.problems)}`)
  if (!state.text.includes(at) || !state.text.includes(`"${key}"`)) throw new Error(`content に ${at} の "${key}" が知らない引数だという文が無い:\n${state.text}`)
})
