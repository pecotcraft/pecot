/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
// ドキュメントサイトのワークフローの処理を、テスト環境のリポの GitHub Actions と保管用のブランチで確認する step
import assert from 'node:assert/strict'
import { readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'
import { stringify } from 'yaml'

import { addFile, branchHead, cleanUpLater, cloneSandbox, createBranch, deleteBranchLater, fileContent, requestGithub, requireTemporaryRepository, sandboxBranch, waitForPushRun } from './sandbox-github.ts'
import type { CiWorld } from './world.ts'
import { literal, record, REPOSITORY, text, workflowJob, workflowStep } from './world.ts'

const STORE = 'pages-store'
const BUILD = '.github/workflows/pages-build.yml'
const PUBLISH = '.github/workflows/pages-publish.yml'
const PREVIEWS = 'libs/repo/ci/src/pages_site/previews.py'
const CONTEXT = 'pages / preview'
// ワークフローの実行の完了を待つ
const TIMEOUT = { timeout: 900_000 }

// 開発版の定義書の tar を artifact に保存する、main の push で起動するワークフロー
function buildWorkflow(): string {
  const upload = workflowStep('pages-build.yml', 'build', 'Upload side')['uses']
  return stringify({
    name: 'pages-build',
    on: { push: { branches: ['main'] } },
    permissions: {},
    jobs: {
      build: {
        'runs-on': 'ubuntu-latest',
        'steps': [
          { run: 'mkdir site side\necho \'<html><body><a href="/pecot/dev/">x</a></body></html>\' > site/index.html\nprintf %s "$GITHUB_SHA" > site/commit.txt\ntar -C site -cf side/site.tar .\n' },
          { uses: upload, with: { name: 'pages-side-dev', path: 'side/' } },
        ],
      },
    },
  })
}

// pages-publish.yml の deploy の job から、プレビューの表示の step だけを実行するワークフロー
function publishWorkflow(branch: string, previews: unknown): string {
  const status = workflowStep('pages-publish.yml', 'deploy', 'Set preview statuses')
  return stringify({
    name: 'pages-publish',
    on: { push: { branches: [branch] } },
    permissions: {},
    jobs: {
      deploy: {
        'runs-on': 'ubuntu-latest',
        'permissions': workflowJob('pages-publish.yml', 'deploy')['permissions'],
        'steps': [
          { uses: workflowStep('pages-publish.yml', 'deploy', 'Checkout')['uses'] },
          { env: { ...record(status['env']), PREVIEWS: JSON.stringify(previews) }, run: status['run'] },
        ],
      },
    },
  })
}

function previewStatuses(world: CiWorld): readonly Record<string, unknown>[] {
  const { statuses } = record(requestGithub(`commits/${world.value('HEAD')}/status?per_page=100`))
  assert.ok(Array.isArray(statuses))
  return statuses.map(status => record(status)).filter(status => status['context'] === CONTEXT)
}

Given(literal('GitHub に、`pages / preview` の無い、開いている PR がある'), function (this: CiWorld) {
  const branch = sandboxBranch('preview')
  createBranch(this, branch)
  this.values.set('HEAD', addFile(branch, 'preview.txt', 'preview\n'))
  // draft にして、自動レビューのワークフローを起動しない
  const pull = record(requestGithub('pulls', 'POST', { title: 'test: preview', head: branch, base: 'main', draft: true }))
  const number = String(pull['number'])
  this.values.set('PR', number)
  cleanUpLater(this, () => {
    requestGithub(`pulls/${number}`, 'PATCH', { state: 'closed' })
  })
  assert.deepEqual({ state: pull['state'], statuses: previewStatuses(this) }, { state: 'open', statuses: [] })
})

Given('GitHub に、ドキュメントサイトの保管用のブランチが無い', function () {
  assert.equal(branchHead(STORE), undefined)
})

Given('main の実行が、開発版のドキュメントサイトを作成している', TIMEOUT, async function (this: CiWorld) {
  requireTemporaryRepository()
  const commit = addFile('main', BUILD, buildWorkflow())
  this.values.set('HEAD', commit)
  this.values.set('RUN_ID', String(await waitForPushRun(commit, BUILD)))
  const clone = path.join(this.directory, 'sandbox')
  cloneSandbox(clone)
  symlinkSync(path.join(REPOSITORY, 'libs'), path.join(clone, 'libs'))
  deleteBranchLater(this, STORE)
})

When('GitHub が、その PR のプレビューの公開を開始する', TIMEOUT, async function (this: CiWorld) {
  const previews = { [this.value('PR')]: this.value('HEAD') }
  const branch = sandboxBranch('publish')
  createBranch(this, branch)
  addFile(branch, PREVIEWS, readFileSync(path.join(REPOSITORY, PREVIEWS), 'utf8'))
  await waitForPushRun(addFile(branch, PUBLISH, publishWorkflow(branch, previews)), PUBLISH)
})

Then(literal('その PR に、成功の `pages / preview` が表示される'), function (this: CiWorld) {
  assert.deepEqual(previewStatuses(this).map(status => status['state']), ['success'])
})

Then(literal('`pages / preview` のリンク先が、その PR のプレビューになる'), function (this: CiWorld) {
  assert.deepEqual(previewStatuses(this).map(status => status['target_url']), [`https://pecotcraft.github.io/pecot/pr/${this.value('PR')}/`])
})

Then('GitHub に、保管用のブランチが作成される', function (this: CiWorld) {
  assert.equal(this.last.status, 0, this.last.stdout + this.last.stderr)
  assert.notEqual(branchHead(STORE), undefined)
})

Then('GitHub の保管用のブランチの開発版が、main の実行で作成された開発版と一致する', function (this: CiWorld) {
  const stored = text(fileContent(STORE, '.pecot-store.json'))
  const development = record(record(JSON.parse(stored))['dev'])
  assert.deepEqual(
    { sha: development['sha'], run: String(development['run_id']), content: fileContent(STORE, 'dev/commit.txt') },
    { sha: this.value('HEAD'), run: this.value('RUN_ID'), content: this.value('HEAD') },
  )
})
