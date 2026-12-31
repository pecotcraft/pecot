// Issue と PR を公式の MCP で読み取った結果の前提。作業の Issue は `#7`、前提の Issue は `#5`、その PR は `#11`
import { Given, type World } from '@cucumber/cucumber'

import { placeCard } from './board-items.js'

type Fields = Readonly<Record<string, unknown>>

const DEMO = 'acme/demo'
export const WORK = 7
export const PREREQUISITE = 5
const TASK_BODY = '## Goal — 一覧画面から状態を確認できる\n\n利用者が一覧画面で各項目の状態を確認できる。\n'

interface IssueReads {
  /**
  作業の Issue のリポジトリ
  */
  repository: string
  readonly issues: Map<number, Fields>
  blockedBy: Fields | undefined
  readonly pullRequests: Map<number, Fields>
  /**
  head のブランチの名前ごとの、list_pull_requests の結果
  */
  readonly branchPullRequests: Map<string, readonly Fields[]>
  /**
  Epic の sub-issue の読み取り
  */
  subIssues: { readonly epic: number, readonly read: Fields } | undefined
}

const READS = new WeakMap<World, IssueReads>()

export function issueReadsOf(world: World): IssueReads {
  const found = READS.get(world)
  if (found !== undefined) return found
  const created: IssueReads = { repository: DEMO, issues: new Map(), blockedBy: undefined, pullRequests: new Map(), branchPullRequests: new Map(), subIssues: undefined }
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

// 前提の Issue を閉じる PR の番号。`#5` の PR は `#11`、`#6` の PR は `#12` になる
function pullRequestOf(prerequisite: number): number {
  return prerequisite + 6
}

function closedBy(prerequisite: number, state: 'MERGED' | 'OPEN'): Fields {
  const number = pullRequestOf(prerequisite)
  return { closed_by_pull_requests: { references: [{ number, state, url: urlOf(DEMO, 'pull', number) }] } }
}

function branchOf(name: string): Fields {
  return { ref: name, sha: '0123456789abcdef0123456789abcdef01234567', repo: { full_name: DEMO } }
}

// 前提の Issue の PR を、base へマージした状態にする
function mergePullRequest(world: World, state: 'closed' | 'open', base: string): void {
  const number = pullRequestOf(PREREQUISITE)
  setPrerequisite(world, { state, ...closedBy(PREREQUISITE, 'MERGED') })
  issueReadsOf(world).pullRequests.set(number, { number, title: `PR ${String(number)}`, state: 'closed', draft: false, merged: true, merged_at: '2026-01-02T00:00:00Z', html_url: urlOf(DEMO, 'pull', number), head: branchOf(`feat/${String(PREREQUISITE)}`), base: branchOf(base) })
}

// 前提の Issue に開いた PR を追加し、カードを In Review の列に配置する
function openPullRequest(world: World, prerequisite: number, head: string, base: string): void {
  const number = pullRequestOf(prerequisite)
  setIssue(world, DEMO, prerequisite, closedBy(prerequisite, 'OPEN'))
  issueReadsOf(world).pullRequests.set(number, { number, title: `PR ${String(number)}`, state: 'open', draft: false, merged: false, html_url: urlOf(DEMO, 'pull', number), head: branchOf(head), base: branchOf(base) })
  placeCard(world, prerequisite, 'In Review')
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
  mergePullRequest(this, 'closed', 'main')
})

Given(/^Issue の前提の Issue が(閉じて|開いて)いて、その PR が `([\w/-]+)` へマージされている$/u, function (this: World, state: string, base: string) {
  mergePullRequest(this, state === '閉じて' ? 'closed' : 'open', base)
})

Given('`feat\\/4` が、`main` へマージされていない', function (this: World) {
  issueReadsOf(this).branchPullRequests.set('feat/4', [])
})

Given('Issue の前提の Issue が、PR のマージ無しで閉じている', function (this: World) {
  setPrerequisite(this, { state: 'closed' })
})

Given('Issue の前提の Issue が開いていて、PR が無い', function (this: World) {
  setPrerequisite(this)
})

Given('Issue の前提の Issue に、ブランチ `feat\\/5` から `main` への開いた PR がある', function (this: World) {
  setPrerequisite(this)
  openPullRequest(this, PREREQUISITE, 'feat/5', 'main')
})

Given('Issue の前提の Issue が、`#5` と `#6` の 2 件ある', function (this: World) {
  setIssue(this, DEMO, WORK)
  setPrerequisites(this, DEMO, [PREREQUISITE, 6])
})

Given(/^`#(\d+)` に、ブランチ `([\w/-]+)` から `([\w/-]+)` への開いた PR がある$/u, function (this: World, prerequisite: string, head: string, base: string) {
  openPullRequest(this, Number(prerequisite), head, base)
})

Given(/^前提の Issue が、ボードの (\w+) の列にある$/u, function (this: World, column: string) {
  placeCard(this, PREREQUISITE, column)
})

Given('前提の Issue が開いていて、PR が無い', function (this: World) {
  setIssue(this, DEMO, PREREQUISITE)
})

Given(/^Epic `#(\d+)` に、`([^`]+)` の sub-issue がある$/u, function (this: World, epic: string, title: string) {
  const result = { sub_issues: [{ number: 9, state: 'open', title }] }
  issueReadsOf(this).subIssues = { epic: Number(epic), read: { parent: `${DEMO}/${epic}`, result } }
})

Given('Issue の本文の「Waits for merge」の節に、前提の Issue が記載されている', function (this: World) {
  setIssue(this, DEMO, WORK, { body: `${TASK_BODY}\n## Waits for merge\n\n- ${DEMO}#${String(PREREQUISITE)} — 移行が要る\n` })
})
