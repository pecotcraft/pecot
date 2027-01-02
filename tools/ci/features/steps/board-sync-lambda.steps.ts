import assert from 'node:assert/strict'
import { createHmac, generateKeyPairSync, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'

import { After, Before, Given, Then, When } from '@cucumber/cucumber'

import { AwsQueue, QueueDouble, scheduledMessage } from './board-sync-queue.ts'
import type { BoardSyncQueue } from './board-sync-queue.ts'
import type { CiWorld } from './world.ts'
import { record, REPOSITORY, text } from './world.ts'

interface LambdaResponse { readonly statusCode: number, readonly body: string }
type Handler = (event: unknown) => Promise<LambdaResponse>
interface Failure { readonly status: number, readonly message: string, readonly headers?: Readonly<Record<string, string>> }
interface Call {
  readonly url: string
  readonly status: number
  readonly requestedAt: number
  respondedAt: number | undefined
}

interface Ssm { readonly server: Server, requests: number }

interface Lambda {
  readonly queue: BoardSyncQueue
  // キューのメッセージの配信。すべてのメッセージの処理が完了すると終わる
  delivery: Promise<void> | undefined
  // GitHub が起動の要求に応答しない間の、応答の合図
  hold: PromiseWithResolvers<undefined> | undefined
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
  responses: LambdaResponse[]
  readonly errors: string[]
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
// GitHub が webhook の応答を待つ時間の上限
const RESPONSE_LIMIT_MS = 10_000
// 実物の SQS で、次の要求が届くまで待つ時間の上限
const DEADLINE_MS = 30_000
// 応答の前に次の要求が届かないことを確かめる時間
const OBSERVATION_MS = 5000
const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})

const lambdas = new WeakMap<CiWorld, Lambda>()

function createLambda(world: CiWorld, queue: BoardSyncQueue): Lambda {
  const created: Lambda = { queue, delivery: undefined, hold: undefined, dispatchStatus: 200, failures: new Map(), signer: '', calls: [], active: 0, peak: 0, logs: [], responses: [], errors: [], ssm: undefined }
  lambdas.set(world, created)
  return created
}

function lambda(world: CiWorld): Lambda {
  return lambdas.get(world) ?? createLambda(world, new QueueDouble())
}

Before({ tags: '@aws', name: 'テスト用の AWS のアカウントに SQS のキューを作成する' }, async function (this: CiWorld, { pickle }) {
  if (!pickle.uri.endsWith('/ci-function-board-sync.feature')) return
  createLambda(this, await AwsQueue.create())
})

After({ name: 'SQS のキューの配信を終了する' }, async function (this: CiWorld) {
  const state = lambdas.get(this)
  if (state === undefined) return
  state.hold?.resolve(undefined)
  await state.queue.close()
  await state.delivery
})

function workflowOf(url: string): string {
  return url.split('/').at(-2) ?? ''
}

// 要求に応答するまでの間を処理中として数え、要求と応答の時刻を記録する
async function respond(state: Lambda, url: string): Promise<Response> {
  const isToken = url.endsWith(TOKEN_PATH)
  const failure = isToken ? undefined : state.failures.get(workflowOf(url))
  const status = isToken ? 201 : failure?.status ?? state.dispatchStatus
  const call: Call = { url, status, requestedAt: state.queue.now(), respondedAt: undefined }
  state.calls.push(call)
  state.active += 1
  state.peak = Math.max(state.peak, state.active)
  await delay(1)
  if (!isToken) await state.hold?.promise
  state.active -= 1
  call.respondedAt = state.queue.now()
  if (isToken) return Response.json({ token: TOKEN, expires_at: new Date(state.queue.now() + 3_600_000).toISOString() }, { status })
  return Response.json(failure === undefined ? { workflow_run_id: 9001 } : { message: failure.message }, { status, headers: failure?.headers ?? {} })
}

// GitHub の API と SSM をテストダブルにした Lambda の handler。呼び出すたびに、別の実行環境を作成する。
// 応答しない SSM には、AWS の SDK の実物で接続する
async function handler(state: Lambda): Promise<Handler> {
  const file = path.join(REPOSITORY, 'tools/ci/src/board-sync/handler.mjs')
  const loaded: unknown = await import(file)
  const create = record(loaded)['createHandler']
  if (typeof create !== 'function') throw new TypeError('createHandler が無い')
  const dependencies = {
    fetch: (url: string) => respond(state, url),
    now: state.queue.now,
    sleep: state.queue.sleep,
    sqs: state.queue.sdk,
    env: { ...ENVIRONMENT, PECOT_BOARD_SYNC_QUEUE_URL: state.queue.url },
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

// キューのメッセージの配信を始める。Lambda の実行の失敗は記録し、キューにも伝える
async function startDelivery(state: Lambda): Promise<void> {
  const run = await handler(state)
  state.delivery = state.queue.deliver(async (event) => {
    try {
      await run(event)
    }
    catch (error) {
      state.errors.push(error instanceof Error ? error.message : String(error))
      throw error
    }
  })
}

async function waitUntil(isMet: () => boolean): Promise<void> {
  const deadline = Date.now() + DEADLINE_MS
  while (!isMet() && Date.now() < deadline) await delay(10)
  assert.ok(isMet(), `${String(DEADLINE_MS)} ミリ秒の間に、要求が届かなかった`)
}

// GitHub の webhook の要求にあたる、Function URL のイベントを送信する
async function post(state: Lambda, { rawPath, event }: typeof ALERT, payload: unknown): Promise<void> {
  const body = JSON.stringify(payload)
  const secret = SECRETS.get(state.signer === '' ? rawPath.slice(1) : state.signer) ?? ''
  const signature = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`
  const run = await handler(state)
  const response = await run({
    rawPath,
    requestContext: { http: { method: 'POST' } },
    headers: { 'X-GitHub-Event': event, 'X-GitHub-Delivery': randomUUID(), 'X-Hub-Signature-256': signature },
    body,
    isBase64Encoded: false,
  })
  state.responses.push(response)
}

const ALERT_PAYLOAD = { action: 'created', alert: { number: 12 }, repository: { id: 4242 } }

// イベントを送信し、キューのすべてのメッセージの処理の完了を待つ
async function send(world: CiWorld, target: typeof ALERT, payload: unknown): Promise<void> {
  const state = lambda(world)
  await post(state, target, payload)
  await startDelivery(state)
  await state.delivery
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
  return lambda(world).logs.map(entry => record(entry)).filter(entry => ['dispatch-error', 'skipped'].includes(String(entry['result'])))
}

function dispatches(world: CiWorld, workflow?: string): Call[] {
  return lambda(world).calls.filter(call => !call.url.endsWith(TOKEN_PATH) && (workflow === undefined || workflowOf(call.url) === workflow))
}

// GitHub が起動の要求に応答しない状態で 1 件目のイベントを送信し、GitHub がその要求を受信するまで待つ
async function holdFirst(world: CiWorld, sendFirst: (state: Lambda) => Promise<void>): Promise<void> {
  const state = lambda(world)
  state.hold = Promise.withResolvers<undefined>()
  await Promise.race([sendFirst(state), delay(RESPONSE_LIMIT_MS)])
  await startDelivery(state)
  await waitUntil(() => dispatches(world).length === 1)
  state.responses = []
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

Given('GitHub が、`security-alerts.yml` の起動の要求に、状態コード 500 のエラーを返す', function (this: CiWorld) {
  lambda(this).failures.set('security-alerts.yml', { status: 500, message: 'Server Error' })
})

Given(/^GitHub が、`security-alerts\.yml` の起動を、(\d+) 秒の待機を指定したレート制限のエラーで拒否する$/, function (this: CiWorld, seconds: number) {
  lambda(this).failures.set('security-alerts.yml', { status: 403, message: RATE_LIMIT_MESSAGE, headers: { 'retry-after': String(seconds) } })
})

Given('GitHub が、`security-alerts.yml` の起動を、待機の時間を指定しないレート制限のエラーで拒否する', function (this: CiWorld) {
  lambda(this).failures.set('security-alerts.yml', { status: 403, message: RATE_LIMIT_MESSAGE })
})

Given('AWS が、スケジュールの時刻に Lambda を起動した', async function (this: CiWorld) {
  await holdFirst(this, state => state.queue.schedule(scheduledMessage()))
})

for (const step of ['GitHub が、1 件目のイベントの起動の要求に応答していない', 'GitHub が、ワークフローの起動の要求に応答していない']) {
  Given(step, async function (this: CiWorld) {
    await holdFirst(this, state => post(state, ALERT, ALERT_PAYLOAD))
  })
}

Given('AWS が、イベントの保存の要求にエラーを返す', function (this: CiWorld) {
  const { queue } = lambda(this)
  assert.ok(queue instanceof QueueDouble)
  queue.isFailing = true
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
  await send(this, ALERT, ALERT_PAYLOAD)
})

// 前のイベントの起動の要求に GitHub が応答していない間は、そのイベントの配信が続いている
When('GitHub が、脆弱性の alert のイベントを送信する', async function (this: CiWorld) {
  const state = lambda(this)
  await (state.hold === undefined ? send(this, ALERT, ALERT_PAYLOAD) : Promise.race([post(state, ALERT, ALERT_PAYLOAD), delay(RESPONSE_LIMIT_MS)]))
})

When('GitHub が、2 件目の脆弱性の alert のイベントを送信する', async function (this: CiWorld) {
  await post(lambda(this), ALERT, ALERT_PAYLOAD)
})

When('GitHub が、脆弱性の alert のイベントを同時に 3 件送信する', async function (this: CiWorld) {
  const state = lambda(this)
  await Promise.all(Array.from({ length: 3 }, () => post(state, ALERT, ALERT_PAYLOAD)))
  await startDelivery(state)
  await state.delivery
})

When('GitHub が、スケジュールの実行の間に、脆弱性の alert のイベントを送信する', async function (this: CiWorld) {
  const state = lambda(this)
  await post(state, ALERT, ALERT_PAYLOAD)
  await delay(50)
  state.hold?.resolve(undefined)
  await state.delivery
})

When('GitHub が、脆弱性の alert のイベントと、Dependabot の PR のイベントを続けて送信する', async function (this: CiWorld) {
  const state = lambda(this)
  await post(state, ALERT, ALERT_PAYLOAD)
  await post(state, PULL_REQUEST, pullRequest('dependabot[bot]'))
  await startDelivery(state)
  await waitUntil(() => dispatches(this, 'dependabot-prs.yml').length > 0)
})

When('GitHub が、開発者の作成した PR のイベントを送信する', async function (this: CiWorld) {
  await send(this, PULL_REQUEST, pullRequest('developer'))
})

When('GitHub 以外の送信元が、そのイベントを Lambda に送信する', async function (this: CiWorld) {
  await send(this, PULL_REQUEST, pullRequest('dependabot[bot]'))
})

When('AWS が、スケジュールの時刻に Lambda を起動する', INVOCATION, async function (this: CiWorld) {
  const state = lambda(this)
  await state.queue.schedule(scheduledMessage())
  await startDelivery(state)
  await state.delivery
})

Then('`security-alerts.yml` が起動される', function (this: CiWorld) {
  assert.deepEqual(started(this), ['security-alerts.yml'])
})

Then('ワークフローが起動されない', function (this: CiWorld) {
  assert.deepEqual(lambda(this).calls, [])
})

// Lambda が返す結果の意味と、状態コード・本文
const RESPONSES = [
  { step: 'イベントの受信の成功が、GitHub に返る', statusCode: 202, body: 'queued' },
  { step: '対象の PR でないことが、GitHub に返る', statusCode: 202, body: 'ignored-author' },
  { step: 'イベントの受信の失敗が、GitHub に返る', statusCode: 502, body: 'enqueue failed' },
  { step: '署名の誤りが、送信元に返る', statusCode: 401, body: 'invalid signature' },
]
for (const { step, statusCode, body } of RESPONSES) {
  Then(step, function (this: CiWorld) {
    assert.deepEqual(lambda(this).responses, [{ statusCode, body }])
  })
}

Then('秘密鍵の取得の失敗が、GitHub に返る', function (this: CiWorld) {
  const { responses, ssm } = lambda(this)
  assert.deepEqual({ requests: ssm?.requests, responses }, { requests: 1, responses: [{ statusCode: 500, body: 'internal error' }] })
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

Then('`security-alerts.yml` が 3 回起動される', function (this: CiWorld) {
  assert.deepEqual(started(this), ['security-alerts.yml', 'security-alerts.yml', 'security-alerts.yml'])
})

Then('GitHub が、5 件の起動の要求を受信する', function (this: CiWorld) {
  assert.deepEqual(sorted(received(this)), sorted([...WORKFLOWS, 'security-alerts.yml']))
})

Then('GitHub が、1 件目の要求に応答するまで、2 件目の起動の要求を受信しない', async function (this: CiWorld) {
  await delay(OBSERVATION_MS)
  assert.equal(dispatches(this).length, 1)
})

Then('GitHub が、1 件目の要求への応答の後に、2 件目の起動の要求を受信する', async function (this: CiWorld) {
  lambda(this).hold?.resolve(undefined)
  await waitUntil(() => dispatches(this).length === 2)
  const [first, second] = dispatches(this)
  assert.ok(Number(second?.requestedAt) >= Number(first?.respondedAt))
})

Then(/^GitHub が、(\d+) 秒が経過するまで、`dependabot-prs\.yml` の起動の要求を受信しない$/, function (this: CiWorld, seconds: number) {
  const [rejected] = dispatches(this, 'security-alerts.yml')
  const [next] = dispatches(this, 'dependabot-prs.yml')
  const waited = (Number(next?.requestedAt) - Number(rejected?.respondedAt)) / 1000
  assert.ok(waited >= seconds, `${String(waited)} 秒の後に受信した`)
})

Then(/^\d+ 秒の経過の後に、`dependabot-prs\.yml` が起動される$/, function (this: CiWorld) {
  assert.deepEqual(started(this), ['dependabot-prs.yml'])
})

Then('GitHub が、`security-alerts.yml` の起動の要求を 1 回だけ受信する', function (this: CiWorld) {
  assert.equal(dispatches(this, 'security-alerts.yml').length, 1)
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

Then('ログに、`security-alerts.yml` を起動できなかったことが出力される', function (this: CiWorld) {
  assert.deepEqual(unstarted(this).map(entry => entry['workflow']), ['security-alerts.yml'])
})

Then('ログに、`security-alerts.yml` を起動できなかった原因として、状態コード 500 が出力される', function (this: CiWorld) {
  assert.deepEqual(unstarted(this).map(entry => entry['status']), [500])
})

Then('Lambda の実行が失敗する', function (this: CiWorld) {
  assert.deepEqual(lambda(this).errors, ['dispatch failed'])
})

Then('ログに、ワークフローの起動に失敗したことが出力される', function (this: CiWorld) {
  assert.deepEqual(unstarted(this).map(({ stage, status }) => ({ stage, status })), [{ stage: 'dispatch', status: 500 }])
})

Then('ログに、token が出力されない', function (this: CiWorld) {
  assert.ok(!JSON.stringify(lambda(this).logs).includes(TOKEN))
})

Then('ログに、エラーメッセージが出力されない', function (this: CiWorld) {
  assert.ok(!JSON.stringify(lambda(this).logs).includes('dispatch failed'))
})
