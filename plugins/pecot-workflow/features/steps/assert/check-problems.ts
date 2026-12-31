// `_check` のツールの呼び出しと、結果の problems・stacked_on の確認
import assert from 'node:assert/strict'

import { Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { boardFields } from './board-items.js'
import { callTools, stateOf } from './common-tools-world.js'
import type { ToolCall } from './common-tools-world.js'
import { issueReadsOf, PREREQUISITE, WORK } from './issue-reads.js'

const PROBLEM = z.looseObject({ field: z.string(), code: z.string(), message: z.string(), candidates: z.array(z.string()).readonly().optional() }).readonly()
const PLAN_ROW = z.looseObject({ key: z.string(), approach: z.string(), stackOn: z.string().optional() }).readonly()
const STRUCTURED = z.looseObject({ problems: z.array(PROBLEM), stacked_on: z.string().optional(), plan: z.array(PLAN_ROW).optional() })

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

// 1 件だけの problems の field・code・message の 1 行目を比べる
function assertFirstLine(world: World, field: string, code: string, line: string): void {
  assertProblems(world, [{ field, code }])
  assert.equal(checkedOf(world).problems[0]?.message.split('\n', 1)[0], line)
}

// branch_check

/**
作業の Issue のブランチを確認する呼び出し。Given が用意した読み取りの結果を、すべて reads に指定する
*/
export function branchCall(world: World, changes: Fields = {}, readChanges: Fields = {}): ToolCall {
  const { repository, issues, blockedBy, pullRequest } = issueReadsOf(world)
  const [owner, name] = repository.split('/', 2)
  const reads = {
    issues: Array.from(issues.values(), issue => ({ issue })),
    ...blockedBy !== undefined && { blocked_by: [blockedBy] },
    ...pullRequest !== undefined && { pull_requests: [pullRequest] },
    ...readChanges,
  }
  return { name: 'branch_check', arguments: { owner, repo: name, issue: WORK, branch: `feat/${String(WORK)}`, reads, ...changes } }
}

When(/^エージェントが、Issue のブランチを `([\w/-]+)` から作成できるかを確認する$/u, async function (this: World, base: string) {
  await callTools(this, [branchCall(this, { base })])
})

When('エージェントが、base を決めずに、Issue のブランチを作成できるかを確認する', async function (this: World) {
  await callTools(this, [branchCall(this)])
})

When(/^エージェントが、`#7` のブランチを `([\w/-]+)` の名前で作成できるかを確認する$/u, async function (this: World, branch: string) {
  await callTools(this, [branchCall(this, { branch, base: 'main' })])
})

When(/^エージェントが、base を決めずに、Issue のブランチを `([\w/-]+)` の名前で作成できるかを確認する$/u, async function (this: World, branch: string) {
  await callTools(this, [branchCall(this, { branch })])
})

When(/^エージェントが、`reads` を省略して、Issue のブランチを `([\w/-]+)` から作成できるかを確認する$/u, async function (this: World, base: string) {
  await callTools(this, [branchCall(this, { base, reads: undefined })])
})

When(/^エージェントが、前提の Issue の PR を読み取らずに、Issue のブランチを `([\w/-]+)` から作成できるかを確認する$/u, async function (this: World, base: string) {
  issueReadsOf(this).pullRequest = undefined
  await callTools(this, [branchCall(this, { base })])
})

Then(/^(?:問題が無いと判定される|誤りが無いと判定される|誤りが案内されない)$/u, function (this: World) {
  assertProblems(this, [])
})

Then('スタックする前提の Issue が無いと判定される', function (this: World) {
  assert.ok(!('stacked_on' in checkedOf(this)))
})

Then(/^(?:`stacked_on` に、前提の Issue が返される|前提の Issue の上にスタックすると判定される)$/u, function (this: World) {
  assert.equal(checkedOf(this).stacked_on, `acme/demo/${String(PREREQUISITE)}`)
})

Then(/^前提の Issue の PR のブランチ `([\w/-]+)` を、base に指定するように案内される$/u, function (this: World, branch: string) {
  assertProblems(this, [{ field: 'base', code: 'base-mismatch', candidates: [branch], message: `the branch stacks on #5: base must be ${branch}, not main` }])
})

Then(/^base に指定するブランチとして、`([\w/-]+)` が案内される$/u, function (this: World, branch: string) {
  assertProblems(this, [{ field: 'base', code: 'required', candidates: [branch] }])
})

Then('作業を開始する前に、Issue を再び開くように案内される', function (this: World) {
  assertProblems(this, [{ field: 'issue', code: 'issue-closed', message: '#7 is closed: reopen it before starting work' }])
})

Then('前提の Issue の作業が開始されていないため、作業を開始できないと判定される', function (this: World) {
  assertFirstLine(this, 'issue', 'prerequisite-open', '#7 is blocked by #5 (not in review: #5 (not started))')
})

Then('前提の Issue が PR のマージ無しで閉じたため、作業を開始できないと判定される', function (this: World) {
  assertFirstLine(this, 'issue', 'prerequisite-open', '#7 is blocked by #5 (closed without merge: #5)')
})

Then('前提の Issue の PR のマージを待つため、作業を開始できないと判定される', function (this: World) {
  assertFirstLine(this, 'issue', 'prerequisite-open', '#7 is blocked by #5 (waits for merge)')
})

Then(/^ブランチの名前を `([\w/-]+)` の形式にするように案内される$/u, function (this: World, example: string) {
  assertProblems(this, [{ field: 'branch', code: 'branch-name', message: `the branch name must end with /7 after a prefix, such as ${example}` }])
})

Then('`directory` に、`acme\\/demo` のクローンを指定するように案内される', function (this: World) {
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
  assertProblems(this, [{ field: 'reads.blocked_by', code: 'read-required', message }])
})

Then('前提の Issue の PR を、公式の MCP のツール `pull_request_read` で読み取るように案内される', function (this: World) {
  const message = 'whether the branch can stack on its prerequisites is not decided: pass the result of pull_request_read (method get) for acme/demo#11 in reads.pull_requests to decide it'
  assertProblems(this, [{ field: 'base', code: 'read-required', message }])
})

Then('ブランチの名前の形式の問題と、base の指定が無い問題の 2 件が返される', function (this: World) {
  assertProblems(this, [{ code: 'branch-name' }, { code: 'required' }])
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
  return { issues: Array.from(issueReadsOf(world).issues.values(), issue => ({ issue })) }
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
