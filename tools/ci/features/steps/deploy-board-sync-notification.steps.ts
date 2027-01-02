// テスト環境のリポの Issue に、本番の更新の結果を通知する
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'

import { Given, Then, When } from '@cucumber/cucumber'

import { cleanUpLater, github, limitedToken, requestGithub, sandboxSlug } from './sandbox-github.ts'
import type { CiWorld } from './world.ts'
import { linksIn, list, record, runScript, text } from './world.ts'

const ADMINISTERED = 'pecotcraft/pecot'
const TITLE = 'ボードを同期する Lambda の本番の更新に失敗しました'
const POLL_MS = 2000
const LIST_WAIT_MS = 60_000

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

// 閉じた Issue は、数秒の間、一覧に残るので、1 件ずつ読み直して除く
function openIssues(): readonly Record<string, unknown>[] {
  return list(requestGithub('issues?state=open&per_page=100'))
    .map(issue => record(issue))
    .filter(issue => issue['title'] === TITLE && record(requestGithub(`issues/${String(issue['number'])}`))['state'] === 'open')
}

function closeAll(): void {
  for (const issue of openIssues()) requestGithub(`issues/${String(issue['number'])}`, 'PATCH', { state: 'closed' })
}

function prepare(world: CiWorld): void {
  closeAll()
  cleanUpLater(world, closeAll)
  // CI の一時的なリポは、担当者にできる人の一覧が空なので、管理者が同じ pecotcraft/pecot の一覧を読む
  const [assignable] = list(github.request(`repos/${ADMINISTERED}/assignees?per_page=100`))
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

// 作成した Issue は、数秒遅れて一覧に表示される。本番の更新は数分の間隔があるので、表示を待ってから次の結果を通知する
async function notifyFirstFailure(world: CiWorld): Promise<number> {
  notify(world, 'failure', 1)
  const deadline = Date.now() + LIST_WAIT_MS
  while (Date.now() < deadline) {
    const [issue] = openIssues()
    if (issue !== undefined) return Number(issue['number'])
    await sleep(POLL_MS)
  }
  throw new Error(`作成した Issue が一覧に表示されない: ${sandboxSlug()}`)
}

Given('テスト環境のリポに、本番の更新の失敗を知らせる Issue が無い', function (this: CiWorld) {
  prepare(this)
})

Given('テスト環境のリポに、本番の更新の失敗を知らせる、開いている Issue がある', async function (this: CiWorld) {
  prepare(this)
  notificationOf(this).number = await notifyFirstFailure(this)
})

When('GitHub が、本番の更新の失敗の通知を 2 回実行する', async function (this: CiWorld) {
  await notifyFirstFailure(this)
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
  assert.deepEqual(list(posted).map(comment => linksIn(text(record(comment)['body']))), [[runUrl(2)]])
})

Then('テスト環境のリポで、その Issue が閉じる', function (this: CiWorld) {
  const { number } = notificationOf(this)
  const issue = requestGithub(`issues/${String(number)}`)
  assert.equal(record(issue)['state'], 'closed')
})
