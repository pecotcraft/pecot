// session-finish が読み取る PR と、その PR が閉じる Issue を用意し、Issue の状態と結果のログを確認する step
import { Given, Then, type World } from '@cucumber/cucumber'

import { createErrorReply, failureOf } from '../../support/github-errors.js'
import { issueNumbersIn } from '../../support/issue-numbers.js'
import { addIssues, closedReasonOf, issueOf } from '../../support/issues.js'
import { addPullRequest, pullRequestOf, writeClosingKeywords } from '../../support/pull-request.js'
import { PULL_REQUEST, REPOSITORY_SETTINGS, TASK_BRANCH } from '../../support/repository-responses.js'
import { stepLogOf } from '../../support/step-log.js'

const OTHER_BRANCH = 'develop'
// 名前の末尾が番号でないブランチ。PR の Issue が、本文か Development の欄だけで決まる
const UNNUMBERED_BRANCH = 'feature/search'
const OTHER_REPOSITORY = 'other'

// Given

Given('リポジトリの既定のブランチが、`{word}` になっている', function (this: World, branch: string) {
  const { default_branch: actual } = REPOSITORY_SETTINGS
  if (actual !== branch) throw new Error(`テストダブルのリポジトリの既定のブランチが、${branch} でなく ${actual} です`)
})

Given('既定のブランチでないブランチへの PR がある', function (this: World) {
  addPullRequest(this, TASK_BRANCH, OTHER_BRANCH)
})

Given('ブランチの名前の末尾が `{word}` の、`{word}` への PR がある', function (this: World, end: string, base: string) {
  addPullRequest(this, `feature${end}`, base)
})

Given('ブランチの名前の末尾が `{word}` の PR がある', function (this: World, end: string) {
  addPullRequest(this, `feature${end}`, REPOSITORY_SETTINGS.default_branch)
})

Given('ブランチの名前が `{word}` の PR がある', function (this: World, name: string) {
  addPullRequest(this, name, REPOSITORY_SETTINGS.default_branch)
})

Given(/^本文に (#[\d・と #]+) を閉じるキーワードがある、(?:`(\S+)`|既定のブランチ) ?への PR がある$/u, function (this: World, issues: string, base: string | null) {
  writeClosingKeywords(addPullRequest(this, UNNUMBERED_BRANCH, base ?? REPOSITORY_SETTINGS.default_branch), issueNumbersIn(issues))
})

Given('本文に #{int} を閉じるキーワードがある PR が、マージされずに開いている', function (this: World, issue: number) {
  writeClosingKeywords(addPullRequest(this, UNNUMBERED_BRANCH, OTHER_BRANCH), [issue])
  addIssues(this, [issue], 'task')
})

Given(/^その PR の本文に、(#[\d と#]+) を閉じるキーワードがある$/u, function (this: World, issues: string) {
  writeClosingKeywords(pullRequestOf(this), issueNumbersIn(issues))
})

Given('その PR の本文に、Issue を閉じるキーワードは無い', function (this: World) {
  writeClosingKeywords(pullRequestOf(this), [])
})

Given('PR の Development の欄に、同じリポジトリの Issue #{int} と、別のリポジトリの Issue #{int} がある', function (this: World, same: number, other: number) {
  const pull = addPullRequest(this, UNNUMBERED_BRANCH, OTHER_BRANCH)
  pull.linked = [{ repository: 'demo', number: same }, { repository: OTHER_REPOSITORY, number: other }]
  addIssues(this, [same], 'task')
})

Given(/^(?:同じリポジトリの )?Issue (#[\d・と #]+) が開いている$/u, function (this: World, issues: string) {
  addIssues(this, issueNumbersIn(issues), 'task')
})

Given('#{int} は、開いている Epic になっている', function (this: World, number: number) {
  addIssues(this, [number], 'epic')
})

Given(/^(?:Issue )?#(\d+) は、(?:「対応しない」の理由で|すでに)閉じている$/u, function (this: World, number: string) {
  addIssues(this, [Number(number)], 'task', 'CLOSED')
})

Given('GitHub が、`session-finish` の #{int} の読み取りの後に、#{int} を閉じる', function (this: World, number: number, closed: number) {
  addIssues(this, [number], 'task')
  issueOf(this, closed).isClosedAfterRead = true
})

Given('番号が {int} の別の PR が、開いている', function (this: World, number: number) {
  addIssues(this, [number], 'pull-request')
})

Given('リポジトリに、番号が {int} の Issue と PR は無い', function (this: World, number: number) {
  addIssues(this, [number], 'none')
})

Given('GitHub が、障害のため PR の内容を返さない', function (this: World) {
  pullRequestOf(this).readError = createErrorReply(this, 'bad-gateway')
})

Given('GitHub が、障害のため #{int} の内容を返さない', function (this: World, number: number) {
  issueOf(this, number).readError = createErrorReply(this, 'bad-gateway')
})

Given('GitHub が、#{int} を閉じる要求を「{}」のエラーで拒否する', function (this: World, number: number, message: string) {
  issueOf(this, number).closeError = createErrorReply(this, failureOf(`403 ${message}`))
})

// Then

function requireClosed(world: World, numbers: readonly number[]): void {
  const open = numbers.filter(number => closedReasonOf(world, number) === undefined)
  if (open.length > 0) throw new Error(`開いたまま残っている Issue があります: ${open.map(number => `#${String(number)}`).join('・')} / ${stepLogOf(world)}`)
}

function requireUnchanged(world: World, numbers: readonly number[]): void {
  const closed = numbers.filter(number => closedReasonOf(world, number) !== undefined)
  if (closed.length > 0) throw new Error(`session-finish が閉じた Issue か PR があります: ${closed.map(number => `#${String(number)}`).join('・')} / ${stepLogOf(world)}`)
}

Then(/^(?:同じリポジトリの )?#(\d+) が閉じる$/u, function (this: World, number: string) {
  requireClosed(this, [Number(number)])
})

Then(/^(#[\d と#]+)が、?「完了」の理由で閉じる$/u, function (this: World, issues: string) {
  const numbers = issueNumbersIn(issues)
  requireClosed(this, numbers)
  const others = numbers.filter(number => closedReasonOf(this, number) !== 'completed')
  if (others.length > 0) throw new Error(`「完了」の理由で閉じていない Issue があります: ${others.map(number => `#${String(number)}`).join('・')}`)
})

Then(/^(?:Issue |Epic |同じリポジトリの )?(#[\d と#]+) は、?開いたまま残る$/u, function (this: World, issues: string) {
  requireUnchanged(this, issueNumbersIn(issues))
})

Then('番号が {int} の PR は、開いたまま残る', function (this: World, number: number) {
  requireUnchanged(this, [number])
})

Then('#{int} の閉じた理由は、「対応しない」のまま残る', function (this: World, number: number) {
  requireUnchanged(this, [number])
})

function requireLogged(world: World, what: string, isExpected: (line: string) => boolean): void {
  const log = stepLogOf(world)
  if (log.split('\n').every(line => !isExpected(line))) throw new Error(`ログに、${what}が出力されていません: ${log}`)
}

Then('PR がマージされていないことが、ログに出力される', function (this: World) {
  requireLogged(this, 'PR がマージされていないこと', line => line.startsWith(`error: PR #${String(PULL_REQUEST)} is not merged yet`))
})

Then('ログに、Issue #{int} は存在しないと出力される', function (this: World, number: number) {
  requireLogged(this, 'Issue が存在しないこと', line => line.includes(`Issue #${String(number)} (not found)`))
})

Then('ログに、#{int} を閉じたことが出力される', function (this: World, number: number) {
  requireLogged(this, 'Issue を閉じたこと', line => line === `closed: Issue #${String(number)}`)
})

Then('ログに、#{int} を Epic のため閉じなかったことが出力される', function (this: World, number: number) {
  requireLogged(this, 'Epic のため閉じなかったこと', line => line.includes(`Issue #${String(number)} (Epic)`))
})

Then('ログに、#{int} がすでに閉じていることが出力される', function (this: World, number: number) {
  requireLogged(this, 'すでに閉じていること', line => line.includes(`Issue #${String(number)} (already closed)`))
})

Then('ログに、#{int} を閉じられなかったことと、「{}」が出力される', function (this: World, number: number, message: string) {
  requireLogged(this, '閉じられなかったことと理由', line => line.includes(`closing Issue #${String(number)} failed`) && line.includes(message))
})
