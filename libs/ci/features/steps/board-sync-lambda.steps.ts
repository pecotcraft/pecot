import assert from 'node:assert/strict'
import { createHmac, generateKeyPairSync } from 'node:crypto'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { record, REPOSITORY, text } from './world.ts'

interface Response { readonly statusCode: number, readonly body: string }
type Handler = (event: unknown) => Promise<Response>
interface Call { readonly url: string, readonly status: number }

interface Lambda {
  dispatchStatus: number
  // 起動の要求に 500 を返すワークフロー
  failing: string
  // 署名に使う secret の App
  signer: string
  readonly calls: Call[]
  readonly logs: unknown[]
  response: Response | undefined
  error: string
}

// webhook の受信のパスと、イベントの名前
const ALERT = { rawPath: '/security-alerts', event: 'dependabot_alert' }
const PULL_REQUEST = { rawPath: '/dependabot-prs', event: 'pull_request' }
const SECRETS = new Map([['security-alerts', 'security-alerts-secret'], ['dependabot-prs', 'dependabot-prs-secret']])
const TOKEN = 'ghs_secret_token'
const WORKFLOWS = ['security-alerts.yml', 'dependabot-prs.yml', 'pecot-board-sync.yml', 'issue-surface-drift.yml']
const ENVIRONMENT = {
  GITHUB_REPOSITORY_ID: '4242',
  GITHUB_REPOSITORY: 'pecotcraft/pecot',
  DISPATCH_REF: 'main',
  PECOT_SECURITY_ALERTS_APP_CLIENT_ID: 'Iv1.security',
  PECOT_SECURITY_ALERTS_APP_INSTALLATION_ID: '777',
  PECOT_SECURITY_ALERTS_WORKFLOW_FILE: 'security-alerts.yml',
  PECOT_SCHEDULER_APP_CLIENT_ID: 'Iv1.scheduler',
  PECOT_SCHEDULER_APP_INSTALLATION_ID: '999',
  PECOT_DEPENDABOT_PRS_APP_CLIENT_ID: 'Iv1.dependabot',
  PECOT_DEPENDABOT_PRS_APP_INSTALLATION_ID: '888',
  PECOT_DEPENDABOT_PRS_WORKFLOW_FILE: 'dependabot-prs.yml',
  PECOT_BOARD_SYNC_WORKFLOW_FILE: 'pecot-board-sync.yml',
  PECOT_ISSUE_SURFACE_DRIFT_WORKFLOW_FILE: 'issue-surface-drift.yml',
}
const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})

const lambdas = new WeakMap<CiWorld, Lambda>()

function lambda(world: CiWorld): Lambda {
  const found = lambdas.get(world)
  if (found !== undefined) return found
  const created: Lambda = { dispatchStatus: 200, failing: '', signer: '', calls: [], logs: [], response: undefined, error: '' }
  lambdas.set(world, created)
  return created
}

// GitHub の API と SSM をテストダブルにした Lambda の handler
async function handler(state: Lambda): Promise<Handler> {
  const file = path.join(REPOSITORY, 'libs/ci/src/board-sync/handler.mjs')
  const loaded: unknown = await import(file)
  const create = record(loaded)['createHandler']
  if (typeof create !== 'function') throw new TypeError('createHandler が無い')
  const now = Date.parse('2026-11-09T00:00:00Z')
  const respond = (status: number, data: unknown) => ({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(data) })
  const dependencies = {
    fetch: (url: string) => {
      if (url.endsWith('/access_tokens')) return Promise.resolve(respond(201, { token: TOKEN, expires_at: new Date(now + 3_600_000).toISOString() }))
      const status = state.failing !== '' && url.includes(state.failing) ? 500 : state.dispatchStatus
      state.calls.push({ url, status })
      return Promise.resolve(respond(status, { workflow_run_id: 9001 }))
    },
    now: () => now,
    env: ENVIRONMENT,
    log: (entry: unknown) => {
      state.logs.push(entry)
    },
    loadSecrets: (_environment: unknown, app: string) => Promise.resolve({ privateKeyPem: privateKey, webhookSecret: SECRETS.get(app) }),
  }
  const created: unknown = Reflect.apply(create, undefined, [dependencies])
  if (typeof created !== 'function') throw new TypeError('handler が無い')
  return async (event) => {
    const response: unknown = await Reflect.apply(created, undefined, [event])
    const { statusCode, body } = record(response)
    return { statusCode: Number(statusCode), body: text(body) }
  }
}

// GitHub の webhook の要求にあたる、Function URL のイベントを送信する
async function send(world: CiWorld, { rawPath, event }: typeof ALERT, payload: unknown): Promise<void> {
  const state = lambda(world)
  const body = JSON.stringify(payload)
  const secret = SECRETS.get(state.signer === '' ? rawPath.slice(1) : state.signer) ?? ''
  const signature = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`
  const run = await handler(state)
  state.response = await run({
    rawPath,
    requestContext: { http: { method: 'POST' } },
    headers: { 'X-GitHub-Event': event, 'X-Hub-Signature-256': signature },
    body,
    isBase64Encoded: false,
  })
}

function pullRequest(login: string): unknown {
  return {
    action: 'opened',
    repository: { id: 4242 },
    pull_request: { user: { login }, head: { repo: { full_name: 'pecotcraft/pecot' } } },
  }
}

function started(world: CiWorld): string[] {
  const succeeded = lambda(world).calls.filter(call => call.status === 200)
  return succeeded.map(call => call.url.split('/').at(-2) ?? '').toSorted((left, right) => left.localeCompare(right))
}

const APPS = [
  { step: 'Lambda に、脆弱性の alert の webhook の secret が設定されている', app: 'security-alerts' },
  { step: 'Lambda に、Dependabot の PR の webhook の secret が設定されている', app: 'dependabot-prs' },
]
for (const { step, app } of APPS) {
  Given(step, function (this: CiWorld) {
    assert.ok(SECRETS.has(app))
    lambda(this)
  })
}

Given('GitHub が、ワークフローの起動の要求にエラーを返す', function (this: CiWorld) {
  lambda(this).dispatchStatus = 500
})

Given('GitHub が、`dependabot-prs.yml` の起動の要求にだけエラーを返す', function (this: CiWorld) {
  lambda(this).failing = 'dependabot-prs.yml'
})

Given('Dependabot の PR のイベントの署名が、ほかの App の secret で作成されている', function (this: CiWorld) {
  lambda(this).signer = 'security-alerts'
})

When('GitHub が、このリポジトリの脆弱性の alert のイベントを送信する', async function (this: CiWorld) {
  await send(this, ALERT, { action: 'created', alert: { number: 12 }, repository: { id: 4242 } })
})

When('GitHub が、開発者の作成した PR のイベントを送信する', async function (this: CiWorld) {
  await send(this, PULL_REQUEST, pullRequest('developer'))
})

When('GitHub 以外の送信元が、そのイベントを Lambda に送信する', async function (this: CiWorld) {
  await send(this, PULL_REQUEST, pullRequest('dependabot[bot]'))
})

When('AWS が、スケジュールの時刻に Lambda を起動する', async function (this: CiWorld) {
  const state = lambda(this)
  const run = await handler(state)
  try {
    state.response = await run({ source: 'pecot-scheduler' })
  }
  catch (error) {
    state.error = error instanceof Error ? error.message : String(error)
  }
})

Then('`security-alerts.yml` が起動される', function (this: CiWorld) {
  assert.deepEqual(started(this), ['security-alerts.yml'])
})

Then('ワークフローが起動されない', function (this: CiWorld) {
  assert.deepEqual(lambda(this).calls, [])
})

// Lambda が返す結果の意味と、状態コード・本文
const RESPONSES = [
  { step: 'ワークフローの起動の成功が、GitHub に返る', statusCode: 202, body: 'dispatched' },
  { step: '対象の PR でないことが、GitHub に返る', statusCode: 202, body: 'ignored-author' },
  { step: 'ワークフローの起動の失敗が、GitHub に返る', statusCode: 502, body: 'dispatch failed' },
  { step: '署名の誤りが、送信元に返る', statusCode: 401, body: 'invalid signature' },
]
for (const { step, statusCode, body } of RESPONSES) {
  Then(step, function (this: CiWorld) {
    assert.deepEqual(lambda(this).response, { statusCode, body })
  })
}

Then('残りの 3 つのワークフローが起動される', function (this: CiWorld) {
  assert.deepEqual(started(this), WORKFLOWS.filter(workflow => workflow !== 'dependabot-prs.yml').toSorted((left, right) => left.localeCompare(right)))
})

Then('Lambda の実行が失敗する', function (this: CiWorld) {
  assert.equal(lambda(this).error, 'dispatch failed')
})

Then('ログに、ワークフローの起動に失敗したことが出力される', function (this: CiWorld) {
  const { stage, status } = record(lambda(this).logs.at(-1))
  assert.deepEqual({ stage, status }, { stage: 'dispatch', status: 500 })
})

Then('ログに、token が出力されない', function (this: CiWorld) {
  assert.ok(!JSON.stringify(lambda(this).logs).includes(TOKEN))
})

Then('ログに、エラーメッセージが出力されない', function (this: CiWorld) {
  assert.ok(!JSON.stringify(lambda(this).logs).includes('dispatch failed'))
})
