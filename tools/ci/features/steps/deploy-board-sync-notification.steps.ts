// テスト環境のリポの Issue に、本番の更新の結果を通知する
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import { cleanUpLater, limitedToken, requestGithub, sandboxSlug } from './sandbox-github.ts'
import type { CiWorld } from './world.ts'
import { list, record, runScript, text } from './world.ts'

const TITLE = 'ボードを同期する Lambda の本番の更新に失敗しました'

interface Notification { readonly administrator: string, number: number }

const notifications = new WeakMap<CiWorld, Notification>()

function notificationOf(world: CiWorld): Notification {
  const notification = notifications.get(world)
  if (notification === undefined) throw new Error('Issue の用意の step が実行されていない')
  return notification
}

function runUrl(id: number): string {
  return `https://github.com/${sandboxSlug()}/actions/runs/${String(id)}`
}

function openIssues(): readonly Record<string, unknown>[] {
  return list(requestGithub('issues?state=open&per_page=100')).map(issue => record(issue)).filter(issue => issue['title'] === TITLE)
}

function closeAll(): void {
  for (const issue of openIssues()) requestGithub(`issues/${String(issue['number'])}`, 'PATCH', { state: 'closed' })
}

function prepare(world: CiWorld): void {
  closeAll()
  cleanUpLater(world, closeAll)
  const [assignable] = list(requestGithub('assignees?per_page=100'))
  notifications.set(world, { administrator: text(record(assignable)['login']), number: 0 })
}

// ワークフローの notify の job の GITHUB_TOKEN と同じ権限のトークンで実行する
function notify(world: CiWorld, result: 'success' | 'failure', id: number): void {
  const done = runScript(world, 'bash tools/ci/bin/notify-board-sync-deploy.sh', world.directory, {
    GH_TOKEN: limitedToken({ contents: 'read', issues: 'write' }),
    GITHUB_REPOSITORY: sandboxSlug(),
    DEPLOY_RESULT: result,
    RUN_URL: runUrl(id),
    ASSIGNEE: notificationOf(world).administrator,
  })
  assert.equal(done.status, 0, done.stdout + done.stderr)
}

Given('テスト環境のリポに、本番の更新の失敗を知らせる Issue が無い', function (this: CiWorld) {
  prepare(this)
})

Given('テスト環境のリポに、本番の更新の失敗を知らせる、開いている Issue がある', function (this: CiWorld) {
  prepare(this)
  notify(this, 'failure', 1)
  const [issue] = openIssues()
  notificationOf(this).number = Number(issue?.['number'])
})

When('GitHub が、本番の更新の失敗の通知を 2 回実行する', function (this: CiWorld) {
  notify(this, 'failure', 1)
  notify(this, 'failure', 2)
})

When('GitHub が、本番の更新の成功を通知する', function (this: CiWorld) {
  notify(this, 'success', 2)
})

Then('テスト環境のリポに、失敗を知らせる Issue が 1 件だけ作成される', function (this: CiWorld) {
  const issues = openIssues()
  assert.equal(issues.length, 1)
  notificationOf(this).number = Number(issues[0]?.['number'])
})

Then('その Issue の担当者が、リポジトリの管理者になる', function (this: CiWorld) {
  const { administrator, number } = notificationOf(this)
  const { assignees } = record(requestGithub(`issues/${String(number)}`))
  assert.deepEqual(list(assignees).map(assignee => record(assignee)['login']), [administrator])
})

Then('その Issue に、2 回目の実行へのリンクのコメントが追加される', function (this: CiWorld) {
  const { number } = notificationOf(this)
  const posted = requestGithub(`issues/${String(number)}/comments`)
  const comments = list(posted).map(comment => text(record(comment)['body']))
  assert.ok(comments.length === 1 && comments[0]?.includes(runUrl(2)), comments.join('\n'))
})

Then('テスト環境のリポで、その Issue が閉じる', function (this: CiWorld) {
  const { number } = notificationOf(this)
  const issue = requestGithub(`issues/${String(number)}`)
  assert.equal(record(issue)['state'], 'closed')
})
