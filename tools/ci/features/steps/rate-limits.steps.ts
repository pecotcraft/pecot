/* eslint-disable security/detect-non-literal-fs-filename -- このリポのワークフローだけを読む */
// レート制限エラーの後に、ワークフローが残りの要求を送信しないことを確認する step
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { After, Given, Then, When } from '@cucumber/cucumber'
import { parse, stringify } from 'yaml'

import { parseWorkflowFile } from '../../../../packages/pecot-actions/features/support/workflow-file.ts'
import { runWorkflow } from '../../../../packages/pecot-actions/features/support/workflow-runner.ts'
import type { ActionDouble, WorkflowRun } from '../../../../packages/pecot-actions/features/support/workflow-runner.ts'
import { startFakeGithub } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.ts'
import type { FakeGithub, ResponseRule } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.ts'
import type { CiWorld } from './world.ts'
import { addPaths, failGh, ghRequests, installGh, list, literal, record, REPOSITORY, text, workflowStep, writeFile } from './world.ts'

const SLUG = 'pecotcraft/pecot'
const ALERTS = `/repos/${SLUG}/dependabot/alerts`
const REVOCATION = '/installation/token'
const [FIRST, SECOND] = ['pecot-ci-tmp-100-1-1', 'pecot-ci-tmp-101-1-1']

const servers = new WeakMap<CiWorld, FakeGithub>()
const results = new WeakMap<CiWorld, WorkflowRun>()

After(async function (this: CiWorld) {
  await servers.get(this)?.close()
})

function found<T>(stored: T | undefined): T {
  if (stored === undefined) throw new Error('前の step が実行されていない')
  return stored
}

function always(method: string, route: string, respond: ResponseRule['respond']): ResponseRule {
  return { match: { method, path: route }, respond, times: 99, isOptional: true }
}

// 実物と同じく、job の終了時に skip-token-revoke を評価し直し、true でなければトークンを失効させる
function createAppToken(url: string): ActionDouble {
  return () => ({
    isSuccess: true,
    outputs: { 'token': 'app-token', 'app-slug': 'pecot-release' },
    atJobEnd: async (inputs) => {
      if (inputs['skip-token-revoke'] === 'true') return
      await fetch(`${url}${REVOCATION}`, { method: 'DELETE', headers: { authorization: 'token app-token' } })
    },
  })
}

const SUCCESS: ActionDouble = () => ({ isSuccess: true, outputs: {} })

// 1 つの job だけを実行するので、同時実行の設定と Environment は、実行の結果に影響しない
async function readRelease(): Promise<Awaited<ReturnType<typeof parseWorkflowFile>>> {
  const yaml = readFileSync(path.join(REPOSITORY, '.github/workflows/release.yml'), 'utf8')
  const source: unknown = parse(yaml)
  const workflow = record(source)
  Reflect.deleteProperty(workflow, 'concurrency')
  const jobs = Object.values(record(workflow['jobs']))
  for (const job of jobs) Reflect.deleteProperty(record(job), 'environment')
  return await parseWorkflowFile('release.yml', stringify(workflow))
}

Given('GitHub が、Dependabot alert の一覧の取得を「API rate limit exceeded」のエラーで拒否する', async function (this: CiWorld) {
  const quota = { limit: 5000, used: 0, remaining: 5000, reset: 1_800_000_000 }
  const rejection = { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' }, body: { message: 'API rate limit exceeded for installation ID 1.' } }
  servers.set(this, await startFakeGithub([
    always('GET', '/rate_limit', { status: 200, body: { resources: { core: quota, graphql: quota } } }),
    always('GET', ALERTS, rejection),
    always('GET', `/repos/${SLUG}/code-scanning/alerts`, { status: 200, body: [] }),
    always('GET', `/repos/${SLUG}/secret-scanning/alerts`, { status: 200, body: [] }),
    always('DELETE', REVOCATION, { status: 204 }),
  ]))
})

When('開発者が、リリースの計画の作成を開始する', async function (this: CiWorld) {
  const { url } = found(servers.get(this))
  const run = await runWorkflow({
    workflow: await readRelease(),
    repository: SLUG,
    eventName: 'workflow_dispatch',
    actor: 'developer',
    event: { inputs: { 'dry-run': 'true' } },
    variables: { PECOT_RELEASE_APP_CLIENT_ID: 'client' },
    secrets: { PECOT_RELEASE_APP_PRIVATE_KEY: 'key' },
    actions: new Map([
      ['actions/checkout', SUCCESS],
      ['actions/create-github-app-token', createAppToken(url)],
      ['devcontainers/ci', SUCCESS],
      ['actions/upload-artifact', SUCCESS],
    ]),
    bin: this.subdirectory('bin'),
    serverUrl: 'https://github.com',
    githubEnvironment: { PECOT_GITHUB_API_URL: url },
    root: this.subdirectory('release'),
    attempt: 1,
  })
  results.set(this, found(run))
})

Then('GitHub が、Dependabot alert の一覧の取得の要求の後に、ほかの要求を受信しない', function (this: CiWorld) {
  const requests = found(servers.get(this)).requests().map(request => request.type === 'rest' ? `${request.method} ${request.path}` : request.operation)
  assert.equal(requests.indexOf(`GET ${ALERTS}`), requests.length - 1, requests.join('\n'))
})

Then('ワークフローの実行は失敗する', function (this: CiWorld) {
  const { conclusion, jobs } = found(results.get(this))
  const failed = jobs.flatMap(job => job.steps.filter(step => step.conclusion === 'failure').map(step => step.name))
  assert.deepEqual({ conclusion, failed }, { conclusion: 'failure', failed: ['Run release preflight'] })
})

Given(literal('`pecotcraft` に、終了した実行が作成したテスト用のリポが 2 つある'), function (this: CiWorld) {
  const created = new Date().toISOString()
  installGh(this, {
    'orgs/pecotcraft/repos?per_page=100&page=1': [FIRST, SECOND].map(name => ({ name, created_at: created })),
    'orgs/pecotcraft/repos?per_page=100&page=2': [],
    ...Object.fromEntries(['100', '101'].map(run => [`repos/${SLUG}/actions/runs/${run}/attempts/1`, { status: 'completed', conclusion: 'cancelled' }])),
  })
})

Given('GitHub が、1 つ目のリポの削除を「You have exceeded a secondary rate limit」のエラーで拒否する', function (this: CiWorld) {
  const message = 'You have exceeded a secondary rate limit. Please wait a few minutes before you try again.'
  failGh(this.environment['GH_DOUBLE'] ?? '', { [`DELETE repos/pecotcraft/${FIRST}`]: { status: 403, message, times: 99 } })
})

// system-tests の job のうち、`gh` の準備から 1 つ目のリポの作成までの step を実行する
When('GitHub が、システム統合テストのワークフローを開始する', function (this: CiWorld) {
  const { names } = workflowStep('system-integration.yml', 'system-tests', 'Create sandbox repository')
  const files = { GITHUB_ENV: path.join(this.directory, 'github-env'), GITHUB_PATH: path.join(this.directory, 'github-path'), GITHUB_OUTPUT: path.join(this.directory, 'github-output') }
  for (const file of Object.values(files)) writeFile(file, '')
  const environment = { ...files, GITHUB_WORKSPACE: REPOSITORY, GITHUB_REPOSITORY: SLUG, GITHUB_RUN_ID: '200', GITHUB_RUN_ATTEMPT: '1', RUNNER_TEMP: this.subdirectory('runner'), SANDBOX_INDEX_BASE: '0', PECOT_RUN_TOKEN: 'run-token' }
  const targets = new Set(['Set up gh', 'Delete leftover sandbox repositories', 'Create sandbox repository'])
  const steps = list(names).filter(step => typeof step === 'string').filter(step => targets.has(step))
  for (const name of steps) {
    const script = path.join(this.directory, 'step.sh')
    writeFile(script, text(workflowStep('system-integration.yml', 'system-tests', name)['run']))
    this.run('bash', ['-e', script], REPOSITORY, environment)
    addPaths(this, files.GITHUB_PATH)
  }
})

Then('GitHub が、1 つ目のリポの削除の要求の後に、ほかの要求を受信しない', function (this: CiWorld) {
  const requests = ghRequests(this.environment['GH_DOUBLE'] ?? '')
  assert.equal(requests.indexOf(`DELETE repos/pecotcraft/${FIRST}`), requests.length - 1, requests.join('\n'))
})

Then(literal('2 つ目のリポは、`pecotcraft` に残る'), function (this: CiWorld) {
  const requests = ghRequests(this.environment['GH_DOUBLE'] ?? '')
  assert.ok(!requests.includes(`DELETE repos/pecotcraft/${SECOND}`), requests.join('\n'))
})
