// Scenario でマージする PR と、その PR が閉じる Issue を用意し、Issue の状態を確認する step
import { Given, Then, type World } from '@cucumber/cucumber'

import { createErrorReply, failureOf } from '../../support/github-errors.js'
import { issueNumbersIn } from '../../support/issue-numbers.js'
import { mergingPullRequest, pullRequestOf, setOpenIssues, setPullRequest } from '../../support/pull-request.js'
import { receivedRequests } from '../../support/received-requests.js'
import { REPOSITORY } from '../../support/repository-responses.js'

Given('ブランチ `{word}` から、既定のブランチでない `{word}` への PR #{int} がある', function (this: World, head: string, base: string, number: number) {
  setPullRequest(this, { number, head, base, body: '変更の説明です。\n' })
})

Given('ブランチ `{word}` から既定のブランチへの PR #{int} がある', function (this: World, head: string, number: number) {
  setPullRequest(this, { number, head, base: 'main', body: '変更の説明です。\n' })
})

Given('#{int} の本文に、`Closes #{int}` がある', function (this: World, number: number, issue: number) {
  pullRequestOf(this, number).body = `Closes #${String(issue)}\n`
})

Given('#{int} の本文に、`Closes #{int}` と `Closes #{int}` がある', function (this: World, number: number, first: number, second: number) {
  pullRequestOf(this, number).body = `Closes #${String(first)}\nCloses #${String(second)}\n`
})

Given(/^Issue (#[\d・と #]+) が開いている$/u, function (this: World, issues: string) {
  setOpenIssues(this, issueNumbersIn(issues))
})

Given('GitHub が、#{int} を閉じる要求に、状態コード {int} と「{}」のエラーを返す', function (this: World, number: number, status: number, message: string) {
  mergingPullRequest(this).rejectedClose = { number, reply: createErrorReply(this, failureOf(`${String(status)} ${message}`)) }
})

Then('#{int} と #{int} は開いたまま残る', function (this: World, first: number, second: number) {
  const rejected = mergingPullRequest(this).rejectedClose?.number
  const closed = [first, second].filter(number => number !== rejected && receivedRequests(this).some(({ request }) => request.type === 'rest' && request.method === 'PATCH' && request.path === `/repos/${REPOSITORY}/issues/${String(number)}`))
  if (closed.length > 0) throw new Error(`閉じた Issue があります: ${closed.map(number => `#${String(number)}`).join('・')}`)
})
