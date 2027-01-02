/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の一時ディレクトリ */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { ADMINISTRATOR, deployMain, deploymentOf, describeRun, invokeProduction, merge, production, runDeployment, setRejecting } from './board-sync-deployment.ts'
import type { Revision, Trigger } from './board-sync-deployment.ts'
import type { CiWorld } from './world.ts'
import { ghRequests, linksIn, record, text, writeFile } from './world.ts'

const ISSUES = 'repos/pecotcraft/pecot/issues'
const OPEN_ISSUES = `${ISSUES}?state=open&per_page=100`
const ISSUE_TITLE = 'ボードを同期する Lambda の本番の更新に失敗しました'
const RUN_URL = 'https://github.com/pecotcraft/pecot/actions/runs/1'
const OPENED = 7

const productionBefore = new WeakMap<CiWorld, unknown>()
// 再実行する、過去の実行
const pastRuns = new WeakMap<CiWorld, Trigger>()

function ghDirectory(world: CiWorld): string {
  return world.subdirectory('gh')
}

function respondIssues(world: CiWorld, issues: readonly unknown[]): void {
  const created = { number: OPENED, html_url: `https://github.com/pecotcraft/pecot/issues/${String(OPENED)}` }
  writeFile(path.join(ghDirectory(world), 'api.json'), JSON.stringify({ [OPEN_ISSUES]: issues, [`${ISSUES}/${String(OPENED)}`]: { state: 'open' }, [`POST ${ISSUES}`]: created }))
}

// 送信した要求の本文。キーは `<メソッド> <route>`
function sentBodies(world: CiWorld): ReadonlyMap<string, Record<string, unknown>> {
  const file = path.join(ghDirectory(world), 'inputs.jsonl')
  const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(line => line !== '') : []
  return new Map(lines.map(line => record(JSON.parse(line))).map(({ method, route, body }) => [`${text(method)} ${text(route)}`, record(body)]))
}

function createdIssue(world: CiWorld): Record<string, unknown> {
  const issue = sentBodies(world).get(`POST ${ISSUES}`)
  assert.ok(issue !== undefined, describeRun(world))
  return issue
}

async function deployRevision(world: CiWorld, revision: Partial<Revision>): Promise<void> {
  const deployment = deploymentOf(world)
  deployment.main = { ...deployment.main, ...revision }
  respondIssues(world, [])
  await deployMain(world)
}

Given(/^本番の Lambda が、AWS SDK の ([\d.]+) を使用している$/, async function (this: CiWorld, sdk: string) {
  await deployRevision(this, { sdk })
  assert.deepEqual(invokeProduction(this).sdkVersions, [sdk])
})

Given(/^本番の Lambda の実行時間の上限が (\d+) 秒になっている$/, async function (this: CiWorld, seconds: number) {
  await deployRevision(this, { timeout: seconds })
  assert.equal(production(this)['timeout'], seconds)
})

Given('main の Lambda の応答が「accepted」になっている', async function (this: CiWorld) {
  await deployRevision(this, { response: 'queued' })
  deploymentOf(this).main = { ...deploymentOf(this).main, response: 'accepted' }
})

Given('前の更新が失敗し、本番の Lambda が、webhook に「queued」を返す', async function (this: CiWorld) {
  setRejecting(this, true)
  await merge(this, { response: 'accepted' })
  assert.equal(deploymentOf(this).last?.conclusion, 'failure')
  assert.equal(invokeProduction(this).response, 'queued')
  setRejecting(this, false)
})

Given('main と本番の Lambda の応答が「accepted」になっている', async function (this: CiWorld) {
  respondIssues(this, [])
  for (const response of ['queued', 'accepted'] satisfies Revision['response'][]) {
    await merge(this, { response })
    assert.equal(invokeProduction(this).response, response, describeRun(this))
  }
})

Given('応答が「queued」だったときに、本番を更新した実行がある', function (this: CiWorld) {
  const run = deploymentOf(this).triggers.find(({ revision }) => revision.response === 'queued')
  assert.ok(run !== undefined, '応答が「queued」だったときの実行が無い')
  pastRuns.set(this, run)
})

Given('AWS が、10000 秒の上限を拒否する', function (this: CiWorld) {
  deploymentOf(this)
})

Given('AWS が、本番の Lambda の更新を拒否する', function (this: CiWorld) {
  setRejecting(this, true)
})

Given('本番の更新の失敗を知らせる Issue が無い', async function (this: CiWorld) {
  await deployRevision(this, {})
  // ほかの Issue と、同じ題の、人が作成した Issue は、失敗を知らせる Issue ではない
  respondIssues(this, [
    { number: 1, title: 'ほかの Issue', user: { type: 'Bot' } },
    { number: 2, title: ISSUE_TITLE, user: { type: 'User' } },
  ])
})

Given('本番の更新の失敗を知らせる、開いている Issue がある', async function (this: CiWorld) {
  await deployRevision(this, {})
  respondIssues(this, [{ number: OPENED, title: ISSUE_TITLE, user: { type: 'Bot' } }])
})

Given('作業中のブランチの Lambda のコードが、main と異なる', async function (this: CiWorld) {
  await deployRevision(this, { response: 'queued' })
  productionBefore.set(this, production(this))
})

When(/^管理者が、AWS SDK を ([\d.]+) に更新する PR を main にマージする$/, async function (this: CiWorld, sdk: string) {
  await merge(this, { sdk })
})

When('管理者が、応答を「accepted」に変更する PR を main にマージする', async function (this: CiWorld) {
  await merge(this, { response: 'accepted' })
})

When(/^管理者が、上限を (\d+) 秒に変更する PR を main にマージする$/, async function (this: CiWorld, seconds: number) {
  await merge(this, { timeout: seconds })
})

When(/^管理者が、応答を「accepted」に、上限を (\d+) 秒に変更する PR を main にマージする$/, async function (this: CiWorld, seconds: number) {
  await merge(this, { response: 'accepted', timeout: seconds })
})

for (const step of ['管理者が、ボードを同期する Lambda を変更する PR を main にマージする', '管理者が、AWS が受け付ける変更の PR を main にマージする']) {
  When(step, async function (this: CiWorld) {
    await merge(this, { response: 'accepted' })
  })
}

When('管理者が、main で本番の更新を開始する', async function (this: CiWorld) {
  await deployMain(this)
})

// GitHub の再実行は、元の実行と同じ commit で実行する
When('管理者が、その実行を再実行する', async function (this: CiWorld) {
  const run = pastRuns.get(this)
  assert.ok(run !== undefined, '再実行する実行が無い')
  await runDeployment(this, run)
})

When('開発者が、作業中のブランチで本番の更新を開始する', async function (this: CiWorld) {
  const revision: Revision = { ...deploymentOf(this).main, response: 'accepted' }
  await runDeployment(this, { eventName: 'workflow_dispatch', branch: 'feature', revision, changed: [] })
})

Then(/^本番の Lambda が、AWS SDK の ([\d.]+) を使用する$/, function (this: CiWorld, sdk: string) {
  assert.deepEqual(invokeProduction(this).sdkVersions, [sdk], describeRun(this))
})

// 「queued」は、Given では本番に反映してから確かめる
Given(/^本番の Lambda が、webhook に「(queued|accepted)」を返す$/, async function (this: CiWorld, response: string) {
  if (deploymentOf(this).triggers.length === 0) await deployRevision(this, { response: 'queued' })
  assert.deepEqual({ ...invokeProduction(this), sdkVersions: [] }, { statusCode: 202, response, sdkVersions: [] }, describeRun(this))
})

Then(/^本番の Lambda の実行時間の上限が (\d+) 秒になる$/, function (this: CiWorld, seconds: number) {
  assert.equal(production(this)['timeout'], seconds, describeRun(this))
})

Then('本番の更新の失敗を知らせる Issue が作成される', function (this: CiWorld) {
  assert.equal(createdIssue(this)['title'], ISSUE_TITLE)
})

Then('Issue の担当者が、リポジトリの管理者になる', function (this: CiWorld) {
  assert.deepEqual(createdIssue(this)['assignees'], [ADMINISTRATOR])
})

Then('Issue に、更新に失敗した実行へのリンクが表示される', function (this: CiWorld) {
  const body = text(createdIssue(this)['body'])
  assert.deepEqual(linksIn(body), [RUN_URL])
})

Then('開いている Issue に、新しい実行へのリンクのコメントが追加される', function (this: CiWorld) {
  const comment = sentBodies(this).get(`POST ${ISSUES}/${String(OPENED)}/comments`)
  assert.deepEqual(linksIn(text(comment?.['body'])), [RUN_URL], describeRun(this))
})

Then('失敗を知らせる Issue が 1 件のままになる', function (this: CiWorld) {
  assert.deepEqual(ghRequests(ghDirectory(this)).filter(request => request === `POST ${ISSUES}`), [])
})

Then('失敗を知らせる Issue が閉じる', function (this: CiWorld) {
  assert.equal(sentBodies(this).get(`PATCH ${ISSUES}/${String(OPENED)}`)?.['state'], 'closed', describeRun(this))
})

Then('本番の更新がスキップされる', function (this: CiWorld) {
  assert.deepEqual(deploymentOf(this).last?.jobs.map(job => job.result), ['skipped', 'skipped'])
})

Then('本番の Lambda の内容が変わらない', function (this: CiWorld) {
  assert.deepEqual(production(this), productionBefore.get(this))
})
