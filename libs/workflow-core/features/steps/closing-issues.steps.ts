import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import { createOutput } from '../../src/commands-shared/output.js'
import { finishOnGithub } from '../../src/commands-shared/session-finish-remote.js'
import { parseProjectConfig } from '../../src/domain/config.js'
import { extractClosingIssueNumbers } from '../../src/domain/pull-request.js'
import { clientOf, startGithub } from './github.js'
import { resultOf, runTool } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

const DEMO = { owner: 'acme', repository: 'demo' }
const HOST = 'github.com'
const CONFIG = parseProjectConfig({
  host: HOST,
  owner: 'acme',
  project: { number: 1, id: 'PVT_1', fields: { workflow: { id: 'PVTSSF_workflow', options: { ready: 'o3', blocked: 'ob' } } } },
  repositories: [{ owner: 'acme', name: 'demo', develop_branch: 'main' }],
})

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

When(literal('action が、マージの後の Issue の処理を実行する'), async function (this: CoreWorld) {
  const { body, head, base } = this.pullRequest
  // 閉じる Issue は開いていて、その Issue を待つ Issue は無い
  const issue = { number: 387, state: 'OPEN', subIssues: { totalCount: 0 }, blocking: { totalCount: 0, nodes: [] } }
  this.github.graphql = { status: 200, body: { data: { repository: { issue } } } }
  this.github.rest = () => ({ status: 200, body: { state: 'closed' } })
  await startGithub(this)
  const pr = { state: 'MERGED', body, head_ref: head, base_ref: base, is_draft: false, closing_issues: [], default_branch: 'main' }
  const record = { closedIssues: [], skippedIssues: [], readinessChanges: [], restack: [] }
  const log = (text: string): void => {
    this.log(text)
  }
  const io = { stdout: log, stderr: log }
  await runTool(this, async () => await finishOnGithub({ out: createOutput(false, io), isDryRun: false, record }, CONFIG, { client: clientOf(this), pr, location: DEMO, number: 21 }))
})

Then(literal('acme/demo の Issue #12 と Issue #13 だけが返る'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), [12, 13])
})

Then(literal('Issue が 1 件も返らない'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), [])
})

// 製品が GitHub に送信した、Issue を閉じる要求のパス
function closedPaths(world: CoreWorld): readonly string[] {
  resultOf(world)
  assert.ok(world.github.api, 'GitHub のテストダブルが起動していない')
  return world.github.api.requests.filter(({ method }) => method === 'PATCH').map(({ url }) => url)
}

Then(literal('Issue #387 だけが閉じる'), function (this: CoreWorld) {
  assert.deepEqual(closedPaths(this), ['/repos/acme/demo/issues/387'])
})

Then(literal('どの Issue も閉じない'), function (this: CoreWorld) {
  assert.deepEqual(closedPaths(this), [])
})
