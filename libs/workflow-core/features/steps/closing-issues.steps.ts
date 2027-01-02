import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import { collectClosingIssueNumbers } from '../../src/commands-shared/session-finish-remote.js'
import { extractClosingIssueNumbers } from '../../src/domain/pull-request.js'
import { resultOf, runTool } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

const DEMO = { owner: 'acme', repository: 'demo' }
const HOST = 'github.com'

Given(literal('リポジトリ acme/demo の PR の本文が、次の内容になっている'), function (this: CoreWorld, body: string) {
  this.pullRequest = { ...this.pullRequest, body }
})

Given(/^リポジトリ acme\/demo の PR の本文が、「(.+)」になっている$/u, function (this: CoreWorld, body: string) {
  this.pullRequest = { ...this.pullRequest, body }
})

Given(literal('PR の本文の、コードと HTML コメントの中にだけ、Issue を閉じる語がある'), function (this: CoreWorld) {
  const body = ['```text', 'Closes #15', '```', '', 'インラインコードの `Closes #15` です。', '', '<!-- Closes #15 -->', ''].join('\n')
  this.pullRequest = { ...this.pullRequest, body }
})

Given(/^ブランチ (\S+) の PR が、開発ブランチにマージされている$/, function (this: CoreWorld, head: string) {
  this.pullRequest = { ...this.pullRequest, head, base: 'main' }
})

Given(literal('PR に、閉じる Issue の記載も、紐づけた Issue も無い'), function (this: CoreWorld) {
  // GitHub が PR に紐づけた Issue（closing_issues）は、When の step が空にしている
  this.pullRequest = { ...this.pullRequest, body: '変更の説明だけの本文です。\n' }
})

When(literal('ツールが、PR の本文から、PR がマージで閉じる Issue を読み取る'), async function (this: CoreWorld) {
  await runTool(this, () => extractClosingIssueNumbers(this.pullRequest.body, DEMO, HOST))
})

When(literal('action が、PR がマージで閉じる Issue を決定する'), async function (this: CoreWorld) {
  const { body, head, base } = this.pullRequest
  await runTool(this, () => collectClosingIssueNumbers({ state: 'MERGED', body, head_ref: head, base_ref: base, is_draft: false, closing_issues: [], default_branch: 'main' }, DEMO, HOST))
})

Then(literal('acme/demo の Issue #12 と Issue #13 だけが返る'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), [12, 13])
})

Then(literal('Issue が 1 件も返らない'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), [])
})

Then(literal('閉じる Issue が、Issue #387 の 1 件になる'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), new Set([387]))
})

Then(literal('閉じる Issue が 1 件も無い'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), new Set())
})
