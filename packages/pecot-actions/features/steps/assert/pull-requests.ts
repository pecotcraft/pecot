// Scenario でマージする PR と、その PR が閉じる Issue を用意し、Issue の状態を確認する step
import { Given, Then, type World } from '@cucumber/cucumber'

import { pullRequestFactsOf } from '../../support/events.js'
import { createErrorReply, failureOf } from '../../support/github-errors.js'
import { issueNumbersIn } from '../../support/issue-numbers.js'
import { mergingPullRequest, setOpenIssues, setPullRequest } from '../../support/pull-request.js'
import { receivedRequests } from '../../support/received-requests.js'
import { PULL_REQUEST, REPOSITORY, TASK_BRANCH } from '../../support/repository-responses.js'

const DESCRIPTION = '変更の説明です。\n'

function addPullRequest(world: World, head: string, base: string): void {
  setPullRequest(world, { number: PULL_REQUEST, head, base, body: DESCRIPTION })
  Object.assign(pullRequestFactsOf(world), { branch: head, base })
}

Given('既定のブランチでないブランチへの PR がある', function (this: World) {
  addPullRequest(this, TASK_BRANCH, 'develop')
})

Given('既定のブランチへの、#{int} を閉じる PR がある', function (this: World, issue: number) {
  addPullRequest(this, `feature/${String(issue)}`, 'main')
})

Given(/^その PR の本文に、(#[\d と#]+) を閉じるキーワードがある$/u, function (this: World, issues: string) {
  mergingPullRequest(this).body = issueNumbersIn(issues).map(issue => `Closes #${String(issue)}\n`).join('')
})

Given(/^Issue (#[\d・と #]+) が開いている$/u, function (this: World, issues: string) {
  setOpenIssues(this, issueNumbersIn(issues))
})

Given('GitHub が、#{int} を閉じる要求を「{}」のエラーで拒否する', function (this: World, number: number, message: string) {
  mergingPullRequest(this).rejectedClose = { number, reply: createErrorReply(this, failureOf(`403 ${message}`)) }
})

Then('#{int} と #{int} は開いたまま残る', function (this: World, first: number, second: number) {
  const rejected = mergingPullRequest(this).rejectedClose?.number
  const closed = [first, second].filter(number => number !== rejected && receivedRequests(this).some(({ request }) => request.type === 'rest' && request.method === 'PATCH' && request.path === `/repos/${REPOSITORY}/issues/${String(number)}`))
  if (closed.length > 0) throw new Error(`閉じた Issue があります: ${closed.map(number => `#${String(number)}`).join('・')}`)
})
