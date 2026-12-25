// Issue と PR を公式の MCP で読み取った結果の前提。作業の Issue は `#7`、前提の Issue は `#5`、その PR は `#11`
import { Given, type World } from '@cucumber/cucumber'

import { stateOf } from './common-tools-world.js'

type Fields = Readonly<Record<string, unknown>>

const DEMO = 'acme/demo'
const TASK_BODY = '## Goal — 一覧画面から状態を確認できる\n\n利用者が一覧画面で各項目の状態を確認できる。\n'

function urlOf(repository: string, kind: 'issues' | 'pull', number: number): string {
  return `https://ghes.example.com/${repository}/${kind}/${String(number)}`
}

function setIssue(world: World, repository: string, number: number, extra: Fields = {}): void {
  const issue = { number, title: `[Task] Issue ${String(number)}`, state: 'open', body: TASK_BODY, html_url: urlOf(repository, 'issues', number), ...extra }
  stateOf(world).names.set(`<#${String(number)} の読み取りの結果>`, { issue })
  // content の text の形式は、Issue の object だけになる
  stateOf(world).names.set(`<#${String(number)} の読み取りの text の形式の結果>`, issue)
}

// `#7` の blocked-by の読み取り
function setPrerequisites(world: World, repository: string, numbers: readonly number[]): void {
  const issues = numbers.map(number => ({ number, state: 'open', html_url: urlOf(repository, 'issues', number) }))
  stateOf(world).names.set('<#7 の前提の読み取りの結果>', { issue: `${repository}/7`, result: { issues } })
}

function setPrerequisite(world: World, extra: Fields = {}): void {
  setIssue(world, DEMO, 7)
  setIssue(world, DEMO, 5, extra)
  setPrerequisites(world, DEMO, [5])
}

function closedBy(state: 'MERGED' | 'OPEN'): Fields {
  return { closed_by_pull_requests: { references: [{ number: 11, state, url: urlOf(DEMO, 'pull', 11) }] } }
}

function branchOf(name: string): Fields {
  return { ref: name, sha: '0123456789abcdef0123456789abcdef01234567', repo: { full_name: DEMO } }
}

Given(/^`([\w/-]+)` の `#7` が開いていて、前提の Issue が無い$/u, function (this: World, repository: string) {
  setIssue(this, repository, 7)
  setPrerequisites(this, repository, [])
})

Given('`acme\\/demo` の `#7` が閉じている', function (this: World) {
  setIssue(this, DEMO, 7, { state: 'closed' })
  setPrerequisites(this, DEMO, [])
})

Given('`acme\\/demo` の `#7` の前提の `#5` が、PR のマージで閉じている', function (this: World) {
  setPrerequisite(this, { state: 'closed', ...closedBy('MERGED') })
})

Given('`acme\\/demo` の `#7` の前提の `#5` が、PR のマージ無しで閉じている', function (this: World) {
  setPrerequisite(this, { state: 'closed' })
})

Given('`acme\\/demo` の `#7` の前提の `#5` が開いていて、PR が無い', function (this: World) {
  setPrerequisite(this)
})

Given('`acme\\/demo` の `#7` の前提の `#5` に、ブランチ `feat\\/5` から `main` への開いた PR `#11` がある', function (this: World) {
  setPrerequisite(this, closedBy('OPEN'))
  const pullRequest = { number: 11, title: 'PR 11', state: 'open', draft: false, merged: false, html_url: urlOf(DEMO, 'pull', 11), head: branchOf('feat/5'), base: branchOf('main') }
  stateOf(this).names.set('<PR #11 の読み取りの結果>', pullRequest)
})

Given('`acme\\/demo` の `#5` が開いていて、PR が無い', function (this: World) {
  setIssue(this, DEMO, 5)
})

Given(/^親 Epic の `acme\/demo#(\d+)` に、タイトルが `([^`]+)` の sub-issue がある$/u, function (this: World, epic: string, title: string) {
  const result = { sub_issues: [{ number: 9, state: 'open', title }] }
  stateOf(this).names.set(`<#${epic} の sub-issue の読み取りの結果>`, { parent: `${DEMO}/${epic}`, result })
})

Given('`#7` の本文の `## Waits for merge` の節に、`#5` が記載されている', function (this: World) {
  setIssue(this, DEMO, 7, { body: `${TASK_BODY}\n## Waits for merge\n\n- ${DEMO}#5 — 移行が要る\n` })
})
