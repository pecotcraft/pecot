// Issue と PR を公式の MCP で読み取った結果の前提。作業の Issue は `#7`、前提の Issue は `#5`、その PR は `#11`
import { Given, type World } from '@cucumber/cucumber'

type Fields = Readonly<Record<string, unknown>>

const DEMO = 'acme/demo'
export const WORK = 7
export const PREREQUISITE = 5
const EPIC = 3
const TASK_BODY = '## Goal — 一覧画面から状態を確認できる\n\n利用者が一覧画面で各項目の状態を確認できる。\n'

interface IssueReads {
  /**
  作業の Issue のリポジトリ
  */
  repository: string
  readonly issues: Map<number, Fields>
  blockedBy: Fields | undefined
  pullRequest: Fields | undefined
  /**
  親 Epic の番号と sub-issue
  */
  epic: { readonly number: number, readonly subIssues: readonly Fields[] } | undefined
}

const READS = new WeakMap<World, IssueReads>()

export function issueReadsOf(world: World): IssueReads {
  const found = READS.get(world)
  if (found !== undefined) return found
  const created: IssueReads = { repository: DEMO, issues: new Map(), blockedBy: undefined, pullRequest: undefined, epic: undefined }
  READS.set(world, created)
  return created
}

function urlOf(repository: string, kind: 'issues' | 'pull', number: number): string {
  return `https://ghes.example.com/${repository}/${kind}/${String(number)}`
}

function setIssue(world: World, repository: string, number: number, extra: Fields = {}): void {
  issueReadsOf(world).issues.set(number, { number, title: `[Task] Issue ${String(number)}`, state: 'open', body: TASK_BODY, html_url: urlOf(repository, 'issues', number), ...extra })
}

// `#7` の blocked-by の読み取り
function setPrerequisites(world: World, repository: string, numbers: readonly number[]): void {
  const reads = issueReadsOf(world)
  reads.repository = repository
  reads.blockedBy = { issue: `${repository}/${String(WORK)}`, result: { issues: numbers.map(number => ({ number, state: 'open', html_url: urlOf(repository, 'issues', number) })) } }
}

function setPrerequisite(world: World, extra: Fields = {}): void {
  setIssue(world, DEMO, WORK)
  setIssue(world, DEMO, PREREQUISITE, extra)
  setPrerequisites(world, DEMO, [PREREQUISITE])
}

function subIssueTitles(epic: number, count: number): readonly string[] {
  return Array.from({ length: count }, (_, index) => `[Task] #${String(epic)}-${String(index + 1).padStart(2, '0')}: 一覧の項目 ${String(index + 1)}`)
}

// 親 Epic の読み取りと、その sub-issue。sub-issue の番号は 101 から順に付ける
function setEpic(world: World, number: number, titles: readonly string[]): void {
  setIssue(world, DEMO, number, { title: '[Epic] 一覧', has_children: titles.length > 0, sub_issues_summary: { total: titles.length, completed: 0, percent_completed: 0 } })
  issueReadsOf(world).epic = { number, subIssues: titles.map((title, index) => ({ id: 9001 + index, number: 101 + index, state: 'open', title, html_url: urlOf(DEMO, 'issues', 101 + index) })) }
}

function closedBy(state: 'MERGED' | 'OPEN'): Fields {
  return { closed_by_pull_requests: { references: [{ number: 11, state, url: urlOf(DEMO, 'pull', 11) }] } }
}

function branchOf(name: string): Fields {
  return { ref: name, sha: '0123456789abcdef0123456789abcdef01234567', repo: { full_name: DEMO } }
}

Given(/^`([\w/-]+)` に、前提の無い開いた Issue(?: `#7`)? がある$/u, function (this: World, repository: string) {
  setIssue(this, repository, WORK)
  setPrerequisites(this, repository, [])
})

Given('`acme\\/demo` に、閉じた Issue がある', function (this: World) {
  setIssue(this, DEMO, WORK, { state: 'closed' })
  setPrerequisites(this, DEMO, [])
})

Given('Issue の前提の Issue が、PR のマージで閉じている', function (this: World) {
  setPrerequisite(this, { state: 'closed', ...closedBy('MERGED') })
})

Given('Issue の前提の Issue が、PR のマージ無しで閉じている', function (this: World) {
  setPrerequisite(this, { state: 'closed' })
})

Given('Issue の前提の Issue が開いていて、PR が無い', function (this: World) {
  setPrerequisite(this)
})

Given('Issue の前提の Issue に、ブランチ `feat\\/5` から `main` への開いた PR がある', function (this: World) {
  setPrerequisite(this, closedBy('OPEN'))
  issueReadsOf(this).pullRequest = { number: 11, title: 'PR 11', state: 'open', draft: false, merged: false, html_url: urlOf(DEMO, 'pull', 11), head: branchOf('feat/5'), base: branchOf('main') }
})

Given('前提の Issue が開いていて、PR が無い', function (this: World) {
  setIssue(this, DEMO, PREREQUISITE)
})

Given('前提の Issue が、PR のマージで閉じている', function (this: World) {
  setIssue(this, DEMO, PREREQUISITE, { state: 'closed', ...closedBy('MERGED') })
})

Given(/^Epic `#(\d+)` に、`([^`]+)` の sub-issue がある$/u, function (this: World, epic: string, title: string) {
  setEpic(this, Number(epic), [title])
})

Given(/^Epic `#(\d+)` に、`([^`]+)` から `([^`]+)` までの (\d+) 件の sub-issue がある$/u, function (this: World, epic: string, first: string, last: string, count: string) {
  setEpic(this, Number(epic), [first, ...subIssueTitles(Number(epic), Number(count)).slice(1, -1), last])
})

Given(/^Epic に、(\d+) 件の sub-issue がある$/u, function (this: World, count: string) {
  setEpic(this, EPIC, subIssueTitles(EPIC, Number(count)))
})

Given('Issue の本文の「Waits for merge」の節に、前提の Issue が記載されている', function (this: World) {
  setIssue(this, DEMO, WORK, { body: `${TASK_BODY}\n## Waits for merge\n\n- ${DEMO}#${String(PREREQUISITE)} — 移行が要る\n` })
})
