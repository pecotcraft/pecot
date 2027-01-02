// `_check` のツールの呼び出しと、結果の problems・stacked_on の確認
import assert from 'node:assert/strict'

import { After, Status, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { boardCards, boardFields, hasCards, removeCard } from './board-items.js'
import { callTools, stateOf, useFakeGit } from './common-tools-world.js'
import type { ToolCall } from './common-tools-world.js'
import { issueReadsOf, PREREQUISITE, WORK } from './issue-reads.js'

const PROBLEM = z.looseObject({ field: z.string(), code: z.string(), message: z.string(), candidates: z.array(z.string()).readonly().optional() }).readonly()
const PLAN_ROW = z.looseObject({ key: z.string(), approach: z.string(), stackOn: z.string().optional() }).readonly()
const STRUCTURED = z.looseObject({ problems: z.array(PROBLEM), stacked_on: z.string().optional(), plan: z.array(PLAN_ROW).optional(), warnings: z.array(z.string()).default([]) })

type Checked = z.infer<typeof STRUCTURED>
type Problem = z.infer<typeof PROBLEM>
type Fields = Readonly<Record<string, unknown>>

// 呼び出しが成功した結果。2 回以上呼び出したときは、どの回の結果も同じであることを確かめる
function checkedOf(world: World): Checked {
  const [result, ...rest] = stateOf(world).results
  assert.ok(result !== undefined, '結果が無い')
  for (const other of rest) assert.deepEqual(other, result)
  assert.notEqual(result.isError, true, `isError が true になった: ${JSON.stringify(result.content)}`)
  return STRUCTURED.parse(result.structuredContent)
}

export function problemsOf(world: World): readonly Problem[] {
  return checkedOf(world).problems
}

export function assertProblems(world: World, expected: readonly Partial<Problem>[]): void {
  const actual = problemsOf(world).map((problem, index) => {
    const keys = Object.keys(expected.at(index) ?? problem)
    return Object.fromEntries(Object.entries(problem).filter(([key]) => keys.includes(key)))
  })
  assert.deepEqual(actual, expected)
}

// Then の文が確認した問題。1 つの Scenario で 2 件以上の問題を、1 件ずつ確認するために使う
const CONFIRMED = new WeakMap<World, Set<number>>()

// problems に、expected の項目を持つ問題が 1 件だけあることを確認する。問題が余分にあれば、Scenario の終わりに失敗する
function assertProblem(world: World, expected: Partial<Problem>): Problem {
  const problems = problemsOf(world)
  const index = problems.findIndex(({ field, code }) => field === expected.field && code === expected.code)
  const problem = problems.at(index)
  assert.ok(index !== -1 && problem !== undefined, `${String(expected.field)} の ${String(expected.code)} が無い: ${JSON.stringify(problems)}`)
  const keys = Object.keys(expected)
  assert.deepEqual(Object.fromEntries(Object.entries(problem).filter(([key]) => keys.includes(key))), expected)
  CONFIRMED.set(world, (CONFIRMED.get(world) ?? new Set<number>()).add(index))
  return problem
}

After(function (this: World, { result }) {
  const confirmed = CONFIRMED.get(this)
  if (confirmed === undefined || result?.status !== Status.PASSED) return
  assert.deepEqual(problemsOf(this).filter((_, index) => !confirmed.has(index)), [], 'Then で確認していない問題がある')
})

// problems の 1 件の field・code・message の 1 行目を比べる
function assertFirstLine(world: World, field: string, code: string, line: string): void {
  assert.equal(assertProblem(world, { field, code }).message.split('\n', 1)[0], line)
}

// branch_check

/**
作業の Issue のブランチを確認する呼び出し。Given が用意した読み取りの結果を、すべて reads に指定する
*/
export function branchCall(world: World, changes: Fields = {}, readChanges: Fields = {}): ToolCall {
  const { repository, issues, blockedBy, pullRequests, branchPullRequests } = issueReadsOf(world)
  const [owner, name] = repository.split('/', 2)
  const prerequisites = [...issues].map(([number]) => number).filter(number => number !== WORK)
  const reads = {
    issues: Array.from(issues.values(), issue => ({ issue })),
    ...blockedBy !== undefined && { blocked_by: [blockedBy] },
    ...pullRequests.size > 0 && { pull_requests: Array.from(pullRequests, ([, read]) => read) },
    ...branchPullRequests.size > 0 && { branch_pull_requests: Array.from(branchPullRequests, ([branch, result]) => ({ repository: 'acme/demo', branch, result })) },
    ...hasCards(world) && { project_items: prerequisites.map(number => ({ issue: `${repository}/${String(number)}`, result: boardCards(world) })) },
    ...readChanges,
  }
  return { name: 'branch_check', arguments: { owner, repo: name, issue: WORK, branch: `feat/${String(WORK)}`, reads, ...changes } }
}

When(/^エージェントが、Issue のブランチを `([\w/-]+)` から作成できるかを確認する$/u, async function (this: World, base: string) {
  await callTools(this, [branchCall(this, { base })])
})

When(/^エージェントが、`(\w+\/\w+)` のクローンで、`([\w/-]+)` から Issue のブランチを作成できるかを確認する$/u, async function (this: World, slug: string, base: string) {
  useFakeGit(this, slug)
  await callTools(this, [branchCall(this, { base })])
})

When(/^エージェントが、(?:作成元|base )を決めずに、Issue のブランチを作成できるかを確認する$/u, async function (this: World) {
  await callTools(this, [branchCall(this)])
})

When(/^エージェントが、`#7` のブランチを `([\w/-]+)` の名前で作成できるかを確認する$/u, async function (this: World, branch: string) {
  await callTools(this, [branchCall(this, { branch, base: 'main' })])
})

When(/^エージェントが、作成元を決めずに、`#7` のブランチを `([\w/-]+)` の名前で作成できるかを確認する$/u, async function (this: World, branch: string) {
  await callTools(this, [branchCall(this, { branch })])
})

When(/^エージェントが、Issue とその前提のどちらも読み取らずに、Issue のブランチを `([\w/-]+)` から作成できるかを確認する$/u, async function (this: World, base: string) {
  await callTools(this, [branchCall(this, { base, reads: undefined })])
})

When(/^エージェントが、前提の Issue の PR を読み取らずに、Issue のブランチを `([\w/-]+)` から作成できるかを確認する$/u, async function (this: World, base: string) {
  issueReadsOf(this).pullRequests.clear()
  await callTools(this, [branchCall(this, { base })])
})

When(/^エージェントが、`([\w/-]+)` の PR を読み取らずに、Issue のブランチを `([\w/-]+)` から作成できるかを確認する$/u, async function (this: World, branch: string, base: string) {
  issueReadsOf(this).branchPullRequests.delete(branch)
  await callTools(this, [branchCall(this, { base })])
})

When(/^エージェントが、前提の Issue のカードを読み取らずに、Issue のブランチを `([\w/-]+)` から作成できるかを確認する$/u, async function (this: World, base: string) {
  removeCard(this, PREREQUISITE)
  await callTools(this, [branchCall(this, { base })])
})

Then(/^(?:問題が無いと判定される|問題が 1 件も返されない|誤りが無いと判定される|誤りが案内されない)$/u, function (this: World) {
  assertProblems(this, [])
})

Then('警告が 1 件も返されない', function (this: World) {
  assert.deepEqual(checkedOf(this).warnings, [])
})

Then('スタック先の前提の Issue が無いと判定される', function (this: World) {
  assert.ok(!('stacked_on' in checkedOf(this)))
})

Then(/^(?:`stacked_on` に|スタック先として)、前提の Issue が返される$/u, function (this: World) {
  assert.equal(checkedOf(this).stacked_on, `acme/demo/${String(PREREQUISITE)}`)
})

Then(/^(?:前提の Issue|`#(\d+)`) の PR のブランチ `([\w/-]+)` を、(?:作成元|base )に指定するように案内される$/u, function (this: World, prerequisite: string | null, branch: string) {
  const problem = assertProblem(this, { field: 'base', code: 'base-mismatch', candidates: [branch] })
  assert.ok(problem.message.startsWith(`the branch stacks on #${prerequisite ?? String(PREREQUISITE)}: base must be ${branch}, not `), problem.message)
})

Then(/^作成元に指定するブランチとして、`([\w/-]+)` が案内される$/u, function (this: World, branch: string) {
  assertProblem(this, { field: 'base', code: 'required', candidates: [branch] })
})

Then('作業を開始する前に、Issue を再び開くように案内される', function (this: World) {
  assertProblem(this, { field: 'issue', code: 'issue-closed', message: '#7 is closed: reopen it before starting work' })
})

Then('前提の Issue の作業が開始されていないため、作業を開始できないと判定される', function (this: World) {
  assertFirstLine(this, 'issue', 'prerequisite-open', '#7 is blocked by #5 (not in review: #5 (not started))')
})

Then('前提の Issue が PR のマージ無しで閉じたため、作業を開始できないと判定される', function (this: World) {
  assertFirstLine(this, 'issue', 'prerequisite-open', '#7 is blocked by #5 (closed without merge: #5)')
})

Then('前提の変更が `main` に含まれていないため、作業を開始できないと判定される', function (this: World) {
  assertFirstLine(this, 'issue', 'prerequisite-open', '#7 is blocked by #5 (not in main: #5 (merged into feat/4))')
})

Then(/^前提の変更があるブランチとして、`([\w/-]+)` が表示される$/u, function (this: World, branch: string) {
  const { message } = assertProblem(this, { field: 'issue', code: 'prerequisite-open' })
  assert.ok(message.includes(`- #5: merged into ${branch}, not in main`), message)
})

Then('作成元に指定するブランチが案内されない', function (this: World) {
  assert.deepEqual(problemsOf(this).flatMap(({ candidates }) => candidates ?? []), [])
})

Then('前提の Issue を閉じる案内が表示されない', function (this: World) {
  assert.ok(problemsOf(this).every(({ message }) => !/\bclose #5\b/u.test(message)), JSON.stringify(problemsOf(this)))
})

Then('前提の Issue の PR のマージを待つため、作業を開始できないと判定される', function (this: World) {
  assertFirstLine(this, 'issue', 'prerequisite-open', '#7 is blocked by #5 (waits for merge)')
})

Then('前提の Issue が保留されているため、作業を開始できないと判定される', function (this: World) {
  assertFirstLine(this, 'issue', 'prerequisite-open', '#7 is blocked by #5 (not in review: #5 (in Pending))')
})

Then(/^ブランチの名前を `([\w/-]+)` の形式にするように案内される$/u, function (this: World, example: string) {
  assertProblem(this, { field: 'branch', code: 'branch-name', message: `the branch name must end with /7 after a prefix, such as ${example}` })
})

Then('`acme\\/demo` のクローンを指定するように案内される', function (this: World) {
  const message = 'the repository of the work Issue (acme/demo) differs from the git remote of the directory (acme/other)\ncall branch_check with directory: <path of a clone of acme/demo>'
  assertProblems(this, [{ field: 'repo', code: 'repository-mismatch', message }])
})

Then('`acme\\/other` が、どのプロジェクトの設定にも登録されていないと案内される', function (this: World) {
  assertFirstLine(this, 'repo', 'not-in-project', 'acme/other is not in any project config')
})

Then(/^設定ファイルの一覧に、`([^`]+)` が表示される$/u, function (this: World, name: string) {
  assert.deepEqual(checkedOf(this).problems.map(problem => problem.message.split('\n').slice(1)), [[`available: ${name}`]])
})

Then('Issue の前提を、公式の MCP のツール `issue_dependency_read` で読み取るように案内される', function (this: World) {
  const message = 'read the blocked-by of acme/demo/7 with issue_dependency_read (method get_blocked_by) and add it to reads.blocked_by'
  assertProblem(this, { field: 'reads.blocked_by', code: 'read-required', message })
})

Then('Issue を、公式の MCP のツール `issue_read` で読み取るように案内される', function (this: World) {
  assertFirstLine(this, 'reads.issues', 'read-required', 'read acme/demo/7 with issue_read (method get): the judgment needs its title, body and pull requests')
})

Then('前提の Issue のカードを、公式の MCP のツール `projects_list` で読み取るように案内される', function (this: World) {
  const { message } = assertProblem(this, { field: 'reads.project_items', code: 'read-required' })
  assert.ok(message.startsWith('read the card of acme/demo/5 with projects_list (method list_project_items'), message)
})

Then('前提の Issue の PR を、公式の MCP のツール `pull_request_read` で読み取るように案内される', function (this: World) {
  const { message } = assertProblem(this, { field: 'base', code: 'read-required' })
  assert.ok(message.endsWith(' is not decided: pass the result of pull_request_read (method get) for acme/demo#11 in reads.pull_requests to decide it'), message)
})

Then(/^`([\w/-]+)` の PR を、公式の MCP のツール `list_pull_requests` で読み取るように案内される$/u, function (this: World, branch: string) {
  const { message } = assertProblem(this, { field: 'base', code: 'read-required' })
  assert.ok(message.includes(`list_pull_requests (head: "acme:${branch}", state: "all"`), message)
})

// issue_check

const EPIC_REPOSITORY = { parent_owner: 'acme', parent_repo: 'demo' }

function issueArguments(kind: 'epic' | 'task', status: string, changes: Fields = {}): Fields {
  return { kind, owner: 'acme', repo: 'demo', title: '[Task] 状態を表示する', body: '一覧に状態を表示する。', project_fields: [{ name: 'pecot-status', value: status }], ...changes }
}

async function checkIssues(world: World, issues: readonly Fields[], reads: Fields = {}): Promise<void> {
  await callTools(world, [{ name: 'issue_check', arguments: { method: 'create', issues, reads: { project_fields: boardFields(world), ...reads } } }])
}

async function checkTask(world: World, changes: Fields, reads: Fields = {}, status = 'Ready'): Promise<void> {
  await checkIssues(world, [issueArguments('task', status, changes)], reads)
}

function readIssues(world: World): Fields {
  const { issues, pullRequests } = issueReadsOf(world)
  return {
    issues: Array.from(issues.values(), issue => ({ issue })),
    ...pullRequests.size > 0 && { pull_requests: Array.from(pullRequests, ([, read]) => read) },
  }
}

interface SubIssueCheck {
  readonly title: string
  /**
  sub-issue の読み取り 1 回ごとの件数
  */
  readonly pages: readonly number[]
  readonly hasEpicRead?: boolean
}

async function checkSubIssue(world: World, { title, pages, hasEpicRead = true }: SubIssueCheck): Promise<void> {
  const { epic } = issueReadsOf(world)
  assert.ok(epic !== undefined, 'Epic の前提が無い')
  const ends = pages.map((_, index) => pages.slice(0, index + 1).reduce((sum, size) => sum + size, 0))
  const reads = {
    ...hasEpicRead && readIssues(world),
    sub_issues: ends.map((end, index) => ({ parent: `acme/demo/${String(epic.number)}`, result: { sub_issues: epic.subIssues.slice(end - (pages.at(index) ?? 0), end) } })),
  }
  await checkTask(world, { title, ...EPIC_REPOSITORY, parent_issue_number: epic.number }, reads)
}

const NEW_SUB_ISSUE = '[Task] #3-42: 状態を表示する'

// 一括の Issue。題を key にし、前提は題で指す
function batchIssue(title: string, prerequisites: readonly string[] = []): Fields {
  return issueArguments('task', prerequisites.length === 0 ? 'Ready' : 'Blocked', { key: title, title: `[Task] ${title}`, blocked_by: prerequisites.map(issue => ({ issue, wait: 'stack' })) })
}

function approachOf(world: World, title: string): Fields | undefined {
  const row = checkedOf(world).plan?.find(({ key }) => key === title)
  return row === undefined ? undefined : { approach: row.approach, ...row.stackOn !== undefined && { stackOn: row.stackOn } }
}

When(/^エージェントが、Epic の sub-issue `([^`]+)` に誤りが無いかを、起票の前に確認する$/u, async function (this: World, title: string) {
  await checkSubIssue(this, { title, pages: [issueReadsOf(this).epic?.subIssues.length ?? 0] })
})

When(/^エージェントが、(\d+) 件の sub-issue を 2 回に分けて読み取り、Epic の sub-issue `([^`]+)` に誤りが無いかを、起票の前に確認する$/u, async function (this: World, count: string, title: string) {
  await checkSubIssue(this, { title, pages: [30, Number(count) - 30] })
})

When(/^エージェントが、(\d+) 件の sub-issue だけを読み取って、Epic の新しい sub-issue に誤りが無いかを、起票の前に確認する$/u, async function (this: World, count: string) {
  await checkSubIssue(this, { title: NEW_SUB_ISSUE, pages: [Number(count)] })
})

When(/^エージェントが、親 Epic を読み取らずに (\d+) 件の sub-issue だけを読み取って、Epic の新しい sub-issue に誤りが無いかを、起票の前に確認する$/u, async function (this: World, count: string) {
  await checkSubIssue(this, { title: NEW_SUB_ISSUE, pages: [Number(count)], hasEpicRead: false })
})

When(/^エージェントが、(?:Ready の列を指定した )?Task `([^`]+)` に誤りが無いかを、起票の前に確認する$/u, async function (this: World, title: string) {
  await checkTask(this, { title })
})

When(/^エージェントが、前提の Issue がある Task を (Ready|Blocked) の列に配置できるかを、起票の前に確認する$/u, async function (this: World, column: string) {
  await checkTask(this, { blocked_by: [{ issue: `acme/demo/${String(PREREQUISITE)}` }] }, readIssues(this), column)
})

When(/^エージェントが、Epic を (\w+) の列に配置できるかを、起票の前に確認する$/u, async function (this: World, column: string) {
  await checkIssues(this, [issueArguments('epic', column, { title: '[Epic] 一覧' })])
})

// 起票先のリポジトリを changes で指定して、Epic を確認する
async function checkEpic(world: World, changes: Fields): Promise<void> {
  await checkIssues(world, [issueArguments('epic', 'Backlog', { title: '[Epic] 一覧', ...changes })])
}

When(/^エージェントが `(acme\/\w+)` のクローンで、リポジトリを指定せずに、Epic に誤りが無いかを、起票の前に確認する$/u, async function (this: World, slug: string) {
  useFakeGit(this, slug)
  await checkEpic(this, { owner: undefined, repo: undefined })
})

When(/^エージェントが、`(acme)\/(\w+)` に作成する Epic の誤りの有無を、起票の前に確認する$/u, async function (this: World, owner: string, repository: string) {
  await checkEpic(this, { owner, repo: repository })
})

When(/^エージェントが、「([^」]+)」、その前提の「([^」]+)」の順に起票する 2 件の Task に誤りが無いかを、起票の前に確認する$/u, async function (this: World, first: string, second: string) {
  await checkIssues(this, [batchIssue(first, [second]), batchIssue(second)])
})

When(/^エージェントが、「([^」]+)」と、それを前提にする「([^」]+)」の 2 件の Task の進め方を、起票の前に確認する$/u, async function (this: World, first: string, second: string) {
  await checkIssues(this, [batchIssue(first), batchIssue(second, [first])])
})

When(/^エージェントが、「([^」]+)」「([^」]+)」と、その 2 件を前提にする「([^」]+)」の 3 件の Task の進め方を、起票の前に確認する$/u, async function (this: World, first: string, second: string, last: string) {
  await checkIssues(this, [batchIssue(first), batchIssue(second), batchIssue(last, [first, second])])
})

When(/^エージェントが、「([^」]+)」という理由で前提の Issue のマージを待つ Task に誤りが無いかを、起票の前に確認する$/u, async function (this: World, reason: string) {
  await checkTask(this, { blocked_by: [{ issue: `acme/demo/${String(PREREQUISITE)}`, wait: 'merge', reason }] }, readIssues(this), 'Blocked')
})

Then(/^(?:タイトルを `([^`]+)` に修正|列を (\w+) に変更)するように案内される$/u, function (this: World, title: string | null, column: string | null) {
  assertProblems(this, [{ candidates: [title ?? column ?? ''] }])
})

Then(/^本文に、前提の Issue の番号と「([^」]+)」を記載するように案内される$/u, function (this: World, reason: string) {
  assertProblems(this, [{ candidates: [`- #${String(PREREQUISITE)}: ${reason}`] }])
})

Then(/^「([^」]+)」の前提の「([^」]+)」が、後に起票されると案内される$/u, function (this: World, title: string, prerequisite: string) {
  assertProblems(this, [{ field: 'blocked_by', code: 'blocked-by', message: `blocked_by in ${title} refers to ${prerequisite}, which comes later` }])
})

function repositoryProblem(world: World): Problem {
  const problem = problemsOf(world).find(({ field }) => field === 'repo')
  assert.ok(problem !== undefined, `起票先のリポジトリの問題が無い: ${JSON.stringify(problemsOf(world))}`)
  return problem
}

Then(/^Epic を作成するリポジトリとして、`(acme\/\w+)` が案内される$/u, function (this: World, repository: string) {
  assertProblems(this, [{ field: 'repo', code: 'required', candidates: [repository] }])
})

Then(/^Epic を作成するリポジトリとして、`(acme\/\w+)` が案内されない$/u, function (this: World, repository: string) {
  const { message, candidates } = repositoryProblem(this)
  assert.deepEqual({ candidates: candidates ?? [], isMentioned: message.includes(repository) }, { candidates: [], isMentioned: false })
})

Then('Epic を作成するリポジトリを指定するように案内される', function (this: World) {
  assertProblems(this, [{ field: 'repo', code: 'required', message: 'owner and repo are required' }])
})

Then('Epic の確認の結果が返されない', function (this: World) {
  const result = stateOf(this).results.at(-1)
  assert.equal(result?.isError, true, JSON.stringify(result))
  assert.deepEqual(Object.keys(result.structuredContent).filter(key => Object.hasOwn(STRUCTURED.shape, key)), [])
})

Then(/^「([^」]+)」に、単独で着手すると案内される$/u, function (this: World, title: string) {
  assert.deepEqual(approachOf(this, title), { approach: 'alone' })
})

Then(/^「([^」]+)」を、「([^」]+)」にスタックすると案内される$/u, function (this: World, title: string, prerequisite: string) {
  assert.deepEqual(approachOf(this, title), { approach: 'stack', stackOn: prerequisite })
})

Then(/^「([^」]+)」は、1 本の PR にスタックできないと案内される$/u, function (this: World, title: string) {
  assert.deepEqual(approachOf(this, title), { approach: 'join' })
})

Then('Epic の残りの sub-issue を読み取るように案内される', function (this: World) {
  assertProblems(this, [{ field: 'reads.sub_issues', code: 'read-required' }])
})

Then('親 Epic を読み取るように案内される', function (this: World) {
  assertProblems(this, [{ field: 'reads.issues', code: 'read-required' }])
})
