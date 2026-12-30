// Scenario でマージする PR と、その PR が閉じる Issue を用意する step
import { Given, type World } from '@cucumber/cucumber'

import { issueNumbersIn } from '../../support/issue-numbers.js'
import { pullRequestOf, setOpenIssues, setPullRequest } from '../../support/pull-request.js'

Given('ブランチ `{word}` から、既定のブランチでない `{word}` への PR #{int} がある', function (this: World, head: string, base: string, number: number) {
  setPullRequest(this, { number, head, base, body: '変更の説明です。\n' })
})

Given('ブランチ `{word}` から既定のブランチへの PR #{int} がある', function (this: World, head: string, number: number) {
  setPullRequest(this, { number, head, base: 'main', body: '変更の説明です。\n' })
})

Given('#{int} の本文に、`Closes #{int}` と `Closes #{int}` がある', function (this: World, number: number, first: number, second: number) {
  pullRequestOf(this, number).body = `Closes #${String(first)}\nCloses #${String(second)}\n`
})

Given(/^Issue (#[\d・と #]+) が開いている$/u, function (this: World, issues: string) {
  setOpenIssues(this, issueNumbersIn(issues))
})
