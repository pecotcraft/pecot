import assert from 'node:assert/strict'
import { createHmac, generateKeyPairSync } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import path from 'node:path'
import process from 'node:process'
import { setImmediate } from 'node:timers/promises'

import { After, Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { record, REPOSITORY, text } from './world.ts'

interface LambdaResponse { readonly statusCode: number, readonly body: string }
type Handler = (event: unknown) => Promise<LambdaResponse>
interface Failure { readonly status: number, readonly message: string }
interface Call { readonly url: string, readonly status: number }

interface Ssm { readonly server: Server, requests: number }

interface Lambda {
  dispatchStatus: number
  // ワークフローごとの、起動の要求に返すエラー
  readonly failures: Map<string, Failure>
  // 署名に使う secret の App
  signer: string
  readonly calls: Call[]
  // GitHub が処理中の要求の件数と、その最大
  active: number
  peak: number
  readonly logs: unknown[]
  response: LambdaResponse | undefined
  error: string
  // 応答しない SSM。無ければ、秘密鍵の取得をテストダブルにする
  ssm: Ssm | undefined
}

// webhook の受信のパスと、イベントの名前
const ALERT = { rawPath: '/security-alerts', event: 'dependabot_alert' }
const PULL_REQUEST = { rawPath: '/dependabot-prs', event: 'pull_request' }
const SECRETS = new Map([['security-alerts', 'security-alerts-secret'], ['dependabot-prs', 'dependabot-prs-secret']])
const TOKEN = 'ghs_secret_token'
const TOKEN_PATH = '/access_tokens'
const RATE_LIMIT_MESSAGE = 'You have exceeded a secondary rate limit'
const WORKFLOWS = ['security-alerts.yml', 'dependabot-prs.yml', 'pecot-board-sync.yml', 'issue-surface-drift.yml']
// 取得を中止しない Lambda のテストを、早く失敗にする
const INVOCATION = { timeout: 30_000 }
const ENVIRONMENT = {
  GITHUB_REPOSITORY_ID: '4242',
  GITHUB_REPOSITORY: 'pecotcraft/pecot',
  DISPATCH_REF: 'main',
  PECOT_SECURITY_ALERTS_APP_CLIENT_ID: 'Iv1.security',
  PECOT_SECURITY_ALERTS_APP_INSTALLATION_ID: '777',
  PECOT_SECURITY_ALERTS_WORKFLOW_FILE: 'security-alerts.yml',
  PECOT_SECURITY_ALERTS_SSM_PRIVATE_KEY_NAME: '/pecot/security-alerts/app-private-key',
  PECOT_SECURITY_ALERTS_SSM_WEBHOOK_SECRET_NAME: '/pecot/security-alerts/webhook-secret',
  PECOT_SCHEDULER_APP_CLIENT_ID: 'Iv1.scheduler',
  PECOT_SCHEDULER_APP_INSTALLATION_ID: '999',
  PECOT_SCHEDULER_SSM_PRIVATE_KEY_NAME: '/pecot/scheduler/app-private-key',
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
  const created: Lambda = { dispatchStatus: 200, failures: new Map(), signer: '', calls: [], active: 0, peak: 0, logs: [], response: undefined, error: '', ssm: undefined }
  lambdas.set(world, created)
  return created
}

function workflowOf(url: string): string {
  return url.split('/').at(-2) ?? ''
}

// GitHub の API と SSM をテストダブルにした Lambda の handler。応答しない SSM には、AWS の SDK の実物で接続する
async function handler(state: Lambda): Promise<Handler> {
  const file = path.join(REPOSITORY, 'libs/repo/ci/src/board-sync/handler.mjs')
  const loaded: unknown = await import(file)
  const create = record(loaded)['createHandler']
  if (typeof create !== 'function') throw new TypeError('createHandler が無い')
  const now = Date.parse('2026-11-09T00:00:00Z')
  const respond = (url: string): Response => {
    if (url.endsWith(TOKEN_PATH)) {
      state.calls.push({ url, status: 201 })
      return Response.json({ token: TOKEN, expires_at: new Date(now + 3_600_000).toISOString() }, { status: 201 })
    }
    const failure = state.failures.get(workflowOf(url))
    const status = failure?.status ?? state.dispatchStatus
    state.calls.push({ url, status })
    return Response.json(failure === undefined ? { workflow_run_id: 9001 } : { message: failure.message }, { status })
  }
  const dependencies = {
    fetch: async (url: string) => {
      state.active += 1
      state.peak = Math.max(state.peak, state.active)
      const response = respond(url)
      await setImmediate()
      state.active -= 1
      return response
    },
    now: () => now,
    env: ENVIRONMENT,
    log: (entry: unknown) => {
      state.logs.push(entry)
    },
    ...(state.ssm === undefined && {
      loadSecrets: (_environment: unknown, app: string) => Promise.resolve({ privateKeyPem: privateKey, webhookSecret: SECRETS.get(app) }),
    }),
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

function sorted(names: readonly string[]): string[] {
  return names.toSorted((left, right) => left.localeCompare(right))
}

function started(world: CiWorld): string[] {
  return sorted(lambda(world).calls.filter(call => call.status === 200).map(call => workflowOf(call.url)))
}

// GitHub が起動の要求を受信したワークフロー
function received(world: CiWorld): string[] {
  return lambda(world).calls.filter(call => !call.url.endsWith(TOKEN_PATH)).map(call => workflowOf(call.url))
}

// 起動できなかったワークフローのログ
function unstarted(world: CiWorld): Record<string, unknown>[] {
  return lambda(world).logs.map(entry => record(entry)).filter(entry => entry['result'] !== 'dispatched')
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

Given('GitHub が、ワークフローの起動の要求を受け付ける', function (this: CiWorld) {
  lambda(this).dispatchStatus = 200
})

Given('GitHub が、`dependabot-prs.yml` の起動の要求にだけ、レート制限以外のエラーを返す', function (this: CiWorld) {
  lambda(this).failures.set('dependabot-prs.yml', { status: 500, message: 'Server Error' })
})

Given('GitHub が、`dependabot-prs.yml` の起動を「You have exceeded a secondary rate limit」のエラーで拒否する', function (this: CiWorld) {
  lambda(this).failures.set('dependabot-prs.yml', { status: 403, message: RATE_LIMIT_MESSAGE })
})

Given('SSM が、秘密鍵の取得の要求に、3 秒を超えても応答しない', async function (this: CiWorld) {
  const ssm: Ssm = { server: createServer(), requests: 0 }
  ssm.server.on('request', () => {
    ssm.requests += 1
  })
  ssm.server.listen(0, '127.0.0.1')
  await once(ssm.server, 'listening')
  const address = ssm.server.address()
  if (address === null || typeof address === 'string') throw new TypeError('SSM のポートが無い')
  lambda(this).ssm = ssm
  Object.assign(process.env, {
    AWS_ENDPOINT_URL_SSM: `http://127.0.0.1:${String(address.port)}`,
    AWS_REGION: 'ap-southeast-2',
    AWS_ACCESS_KEY_ID: 'test',
    AWS_SECRET_ACCESS_KEY: 'test',
  })
})

After(function (this: CiWorld) {
  const ssm = lambdas.get(this)?.ssm
  ssm?.server.close()
  ssm?.server.closeAllConnections()
})

Given('Dependabot の PR のイベントの署名が、ほかの App の secret で作成されている', function (this: CiWorld) {
  lambda(this).signer = 'security-alerts'
})

When('GitHub が、このリポジトリの脆弱性の alert のイベントを送信する', INVOCATION, async function (this: CiWorld) {
  await send(this, ALERT, { action: 'created', alert: { number: 12 }, repository: { id: 4242 } })
})

When('GitHub が、開発者の作成した PR のイベントを送信する', async function (this: CiWorld) {
  await send(this, PULL_REQUEST, pullRequest('developer'))
})

When('GitHub 以外の送信元が、そのイベントを Lambda に送信する', async function (this: CiWorld) {
  await send(this, PULL_REQUEST, pullRequest('dependabot[bot]'))
})

When('AWS が、スケジュールの時刻に Lambda を起動する', INVOCATION, async function (this: CiWorld) {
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

Then('秘密鍵の取得の失敗が、GitHub に返る', function (this: CiWorld) {
  const { response, ssm } = lambda(this)
  assert.deepEqual({ requests: ssm?.requests, response }, { requests: 1, response: { statusCode: 500, body: 'internal error' } })
})

Then('残りの 3 つのワークフローが起動される', function (this: CiWorld) {
  assert.deepEqual(started(this), sorted(WORKFLOWS.filter(workflow => workflow !== 'dependabot-prs.yml')))
})

Then('GitHub が、`security-alerts.yml` と `dependabot-prs.yml` の起動の要求を受信する', function (this: CiWorld) {
  assert.deepEqual(received(this).slice(0, 2), ['security-alerts.yml', 'dependabot-prs.yml'])
})

Then('GitHub が、`pecot-board-sync.yml` と `issue-surface-drift.yml` の起動の要求を受信する', function (this: CiWorld) {
  assert.deepEqual(received(this).slice(2), ['pecot-board-sync.yml', 'issue-surface-drift.yml'])
})

Then('GitHub が、各要求を、前の要求への応答の後に受信する', function (this: CiWorld) {
  assert.equal(lambda(this).peak, 1)
})

Then('GitHub が、`dependabot-prs.yml` の起動の要求の後に、ほかの要求を受信しない', function (this: CiWorld) {
  const { calls } = lambda(this)
  const rejected = calls.findIndex(call => workflowOf(call.url) === 'dependabot-prs.yml')
  assert.notEqual(rejected, -1)
  assert.deepEqual(calls.slice(rejected + 1), [])
})

Then('ログに、`dependabot-prs.yml`・`pecot-board-sync.yml`・`issue-surface-drift.yml` を起動できなかったことが出力される', function (this: CiWorld) {
  assert.deepEqual(unstarted(this).map(entry => entry['workflow']), ['dependabot-prs.yml', 'pecot-board-sync.yml', 'issue-surface-drift.yml'])
})

const UNSTARTED_FOR_SECRETS = [
  { step: 'ログに、`security-alerts.yml` と `dependabot-prs.yml` を起動できなかったことが出力される', workflows: WORKFLOWS.slice(0, 2), from: 0 },
  { step: 'ログに、`pecot-board-sync.yml` と `issue-surface-drift.yml` を起動できなかったことが出力される', workflows: WORKFLOWS.slice(2), from: 2 },
]
for (const { step, workflows, from } of UNSTARTED_FOR_SECRETS) {
  Then(step, function (this: CiWorld) {
    const logs = unstarted(this).slice(from, from + workflows.length).map(({ workflow, stage }) => ({ workflow, stage }))
    assert.deepEqual(
      { requests: lambda(this).ssm?.requests, logs },
      { requests: WORKFLOWS.length, logs: workflows.map(workflow => ({ workflow, stage: 'secrets' })) },
    )
  })
}

Then('ログに、3 つのワークフローを起動できなかった原因として、レート制限が出力される', function (this: CiWorld) {
  assert.deepEqual(unstarted(this).map(entry => entry['reason']), ['rate-limit', 'rate-limit', 'rate-limit'])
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
