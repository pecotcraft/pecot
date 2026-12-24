/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World を step で書き換える */
import { execFile, execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import os from 'node:os'
import path from 'node:path'

import { Evaluator, Lexer, Parser, data } from '@actions/expressions'
import type { FunctionDefinition } from '@actions/expressions/funcs/info'
import { truthy } from '@actions/expressions/result'
import { After, Given, Then, When, type World } from '@cucumber/cucumber'
import { parse } from 'yaml'
import { z } from 'zod'

const TEMPLATES = path.resolve(import.meta.dirname, '../../../../../actions/workflows')
const MANIFEST = path.resolve(import.meta.dirname, '../../../../../plugins/pecot-workflow/cli/templates/app/manifest.json')
// commit してある github-ops の action の本体。runner と同じに、node で起動する
const GITHUB_OPS_ACTION = path.resolve(import.meta.dirname, '../../../../../actions/github-ops/dist/index.mjs')
const GITHUB_OPS_USES = '/actions/github-ops@'
const INPUT = z.union([z.string(), z.number(), z.boolean()])
const INPUTS = z.record(z.string(), INPUT)
const STEP = z.looseObject({
  'id': z.string().optional(),
  'if': z.string().optional(),
  'uses': z.string().optional(),
  'continue-on-error': z.union([z.boolean(), z.string()]).optional(),
  'with': INPUTS.optional(),
})
const JOB = z.looseObject({ if: z.string().optional(), steps: z.array(STEP).optional() })
const APP_TOKEN_STEP = 'app-token'
const WORKFLOW = z.looseObject({
  on: z.record(z.string(), z.unknown()),
  jobs: z.record(z.string(), JOB),
})

type Workflow = z.infer<typeof WORKFLOW>

interface FakeResponse {
  readonly status: number
  readonly body: unknown
}

interface ActionOutcome {
  readonly stdout: string
  readonly result: unknown
}

interface ConditionState {
  workflow: Workflow | undefined
  variables: Record<string, string>
  secrets: Record<string, string>
  github: unknown
  // GitHub が、インストールのトークンの発行の要求にエラーを返す場面か
  tokenIssueFails: boolean
  // GET /repos/{owner}/{repo}/installation の要求のうち、500 を返す最初の回数
  installationFailures: number
  // GitHub のテストダブルが受けた要求の `<メソッド> <パス>`
  requests: string[]
  // GET /repos/{owner}/{repo}/installation の応答。無ければ、manifest と同じ権限のインストール
  installation: FakeResponse | undefined
  outcome: ActionOutcome | undefined
  cleanups: (() => void)[]
}

// World は scenario-runs の AssertWorld を共有するので、この step の状態は World ごとの WeakMap で持つ
const STATES = new WeakMap<World, ConditionState>()

function stateOf(world: World): ConditionState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: ConditionState = { workflow: undefined, variables: {}, secrets: {}, github: undefined, tokenIssueFails: false, installationFailures: 0, requests: [], installation: undefined, outcome: undefined, cleanups: [] }
  STATES.set(world, created)
  return created
}

function readTemplate(name: string): Workflow {
  const file = path.join(TEMPLATES, `${name}.yml`)
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- actions/workflows/ の下のファイルだけを読む
  const text = readFileSync(file, 'utf8')
  return WORKFLOW.parse(parse(text))
}

// 前の job が成功し、run は取り消されていない場面の状態の関数
function statusFunction(name: string, isTrue: boolean): FunctionDefinition {
  return { name, minArgs: 0, maxArgs: 0, call: () => new data.BooleanData(isTrue) }
}

const STATUS_LIST = [
  statusFunction('success', true),
  statusFunction('always', true),
  statusFunction('cancelled', false),
  statusFunction('failure', false),
]
const STATUS_FUNCTIONS = new Map(STATUS_LIST.map(definition => [definition.name, definition]))

const EVENT_INPUTS = z.record(z.string(), z.string())
const EVENT_BODY = z.looseObject({ inputs: EVENT_INPUTS.optional() })
const EVENT = z.looseObject({ repository: z.string().optional(), event: EVENT_BODY.optional() })

function contextOf(state: ConditionState, appToken: string): data.Dictionary {
  const event = EVENT.safeParse(state.github)
  const inputs = event.data?.event?.inputs ?? {}
  const steps = { [APP_TOKEN_STEP]: { outputs: { token: appToken } } }
  const text = JSON.stringify({ github: state.github, vars: state.variables, secrets: state.secrets, inputs, steps })
  const parsed: unknown = JSON.parse(text, data.reviver)
  if (!(parsed instanceof data.Dictionary)) throw new TypeError('式の文脈を辞書にできません')
  return parsed
}

function evaluate(state: ConditionState, expression: string, appToken = ''): data.ExpressionData {
  const tokens = new Lexer(expression).lex().tokens
  const parsed = new Parser(tokens, ['github', 'vars', 'secrets', 'inputs', 'steps'], STATUS_LIST).parse()
  return new Evaluator(parsed, contextOf(state, appToken), STATUS_FUNCTIONS).evaluate()
}

function isTrue(state: ConditionState, condition: string | undefined): boolean {
  return condition === undefined || truthy(evaluate(state, condition.trim().replace(/^\$\{\{([\s\S]*)\}\}$/, '$1')))
}

// with の値の式を、runner と同じ文字列に置き換える
function interpolate(state: ConditionState, text: string, appToken: string): string {
  return text.replaceAll(/\$\{\{([\s\S]*?)\}\}/g, (_match, expression: string) => evaluate(state, expression, appToken).coerceString())
}

function jobOf(state: ConditionState, job: string): Workflow['jobs'][string] {
  const workflow = state.workflow
  if (workflow === undefined) throw new Error('ワークフローをまだ読んでいません')
  const found = Object.entries(workflow.jobs).find(([name]) => name === job)?.[1]
  if (found === undefined) throw new Error(`ワークフローに ${job} の job がありません`)
  return found
}

function isJobRunning(state: ConditionState, job: string): boolean {
  return isTrue(state, jobOf(state, job).if)
}

// App のトークンを発行する step は、id が app-token の step
function appTokenStep(state: ConditionState, job: string): z.infer<typeof STEP> {
  const found = jobOf(state, job).steps?.find(step => step.id === APP_TOKEN_STEP)
  if (found === undefined) throw new Error(`${job} の job に、id が ${APP_TOKEN_STEP} の step がありません`)
  return found
}

Given('{word}.yml があり、変数 {word} だけが登録されている', function (this: World, name: string, variable: string) {
  const state = stateOf(this)
  state.workflow = readTemplate(name)
  state.variables = { [variable]: 'Iv23li0000000000' }
})

Given('{word}.yml があり、変数 {word} と、true の {word} がある', function (this: World, name: string, variable: string, flag: string) {
  const state = stateOf(this)
  state.workflow = readTemplate(name)
  state.variables = { [variable]: 'Iv23li0000000000', [flag]: 'true' }
})

Given('{word}.yml があり、board-sync の App の変数が設定されている', function (this: World, name: string) {
  const state = stateOf(this)
  state.workflow = readTemplate(name)
  state.variables = { PECOT_WORKFLOW_APP_CLIENT_ID: 'Iv23li0000000000' }
})

Given('{word}.yml がある', function (this: World, name: string) {
  stateOf(this).workflow = readTemplate(name)
})

Given('{word}.yml があり、変数 {word} に {word} を設定している', function (this: World, name: string, variable: string, value: string) {
  const state = stateOf(this)
  state.workflow = readTemplate(name)
  state.variables = { [variable]: value }
})

Given('{word}.yml があり、変数 {word} に次の JSON が登録されている', function (this: World, name: string, variable: string, value: string) {
  const state = stateOf(this)
  state.workflow = readTemplate(name)
  state.variables = { [variable]: value }
})

When(/^[^、]+、(\S+) の契機で run が起こる$/, function (this: World, event: string, github: string) {
  const state = stateOf(this)
  const triggers = Object.keys(state.workflow?.on ?? {})
  if (!triggers.includes(event)) throw new Error(`ワークフローの on に ${event} が無いので、run が起こりません`)
  state.github = JSON.parse(github)
})

Then('{word} の job の if が偽になり、{word} の job は動かない', function (this: World, job: string, again: string) {
  if (job !== again) throw new Error(`job の名前が食い違います: ${job} と ${again}`)
  if (isJobRunning(stateOf(this), job)) throw new Error(`${job} の job の if が真になり、job が動きます`)
})

Then('{word} の job の if が真になり、{word} の job が動く', function (this: World, job: string, again: string) {
  if (job !== again) throw new Error(`job の名前が食い違います: ${job} と ${again}`)
  if (!isJobRunning(stateOf(this), job)) throw new Error(`${job} の job の if が偽になり、job が動きません`)
})

Then('{word} の job の App のトークンを発行する step が実行される', function (this: World, job: string) {
  const state = stateOf(this)
  const step = appTokenStep(state, job)
  if (!isTrue(state, step.if)) throw new Error(`${job} の job の App のトークンを発行する step の if が偽になり、step がスキップされます: ${step.if ?? ''}`)
})

Then('{word} の job の app-token の step が、{word} と {word} を読む', function (this: World, job: string, variable: string, secret: string) {
  const step = appTokenStep(stateOf(this), job)
  const clientId = String(step.with?.['client-id'])
  if (clientId !== `\${{ vars.${variable} }}`) throw new Error(`client-id が変数 ${variable} を読みません: ${clientId}`)
  const privateKey = String(step.with?.['private-key'])
  if (privateKey !== `\${{ secrets.${secret} }}`) throw new Error(`private-key が secret ${secret} を読みません: ${privateKey}`)
})

Then('{word} の job の App のトークンを発行する step がスキップされる', function (this: World, job: string) {
  const state = stateOf(this)
  const step = appTokenStep(state, job)
  if (isTrue(state, step.if)) throw new Error(`${job} の job の App のトークンを発行する step の if が真になり、step が実行されます: ${step.if ?? ''}`)
})

Then('{word} の job は、App のトークンが無い場合に secret {word} でボードを同期する', function (this: World, job: string, secret: string) {
  const tokens = (jobOf(stateOf(this), job).steps ?? []).map(step => String(step.with?.['token'] ?? ''))
  const expected = `\${{ steps.${APP_TOKEN_STEP}.outputs.token || secrets.${secret} }}`
  if (!tokens.includes(expected)) throw new Error(`${job} の job に、token が ${expected} の step がありません: ${JSON.stringify(tokens)}`)
})

// github-ops の action を、ワークフローの式を評価した inputs で起動する確かめ

After(function (this: World) {
  const cleanups = STATES.get(this)?.cleanups ?? []
  for (const cleanup of cleanups) cleanup()
})

function privateKey(): string {
  return generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs1', format: 'pem' } }).privateKey
}

function manifestPermissions(): Record<string, string> {
  return z.looseObject({ default_permissions: z.record(z.string(), z.string()) }).parse(JSON.parse(readFileSync(MANIFEST, 'utf8'))).default_permissions
}

function namesBody(key: string, names: readonly string[]): FakeResponse {
  return { status: 200, body: { total_count: names.length, [key]: names.map(name => ({ name })) } }
}

const ISSUED_TOKEN = 'ghs_issuedInstallationToken'
const STEP_TOKEN = 'app-token'
const INSTALLATION_ID = 1
const NOT_FOUND: FakeResponse = { status: 404, body: { message: 'Not Found' } }
const SERVER_ERROR: FakeResponse = { status: 500, body: { message: 'Server Error' } }

function installedPermissions(): FakeResponse {
  return { status: 200, body: { id: INSTALLATION_ID, permissions: { ...manifestPermissions(), metadata: 'read' } } }
}

// secret と変数の名前は、インストールのトークンを付けた要求にだけ返す
function namesResponse(authorization: string, key: string, names: readonly string[]): FakeResponse {
  const isTokenSent = authorization.endsWith(` ${ISSUED_TOKEN}`) || authorization.endsWith(` ${STEP_TOKEN}`)
  return isTokenSent ? namesBody(key, names) : { status: 401, body: { message: 'Bad credentials' } }
}

function installationResponse(state: ConditionState): FakeResponse {
  const asked = state.requests.filter(request => request.endsWith('/installation')).length
  return asked <= state.installationFailures ? SERVER_ERROR : state.installation ?? installedPermissions()
}

function respond(state: ConditionState, repository: string, method: string, pathname: string, authorization: string): FakeResponse {
  const route = `${method} ${pathname}`
  if (route === `GET /repos/${repository}`) return { status: 200, body: { default_branch: 'main', owner: { type: 'User' } } }
  if (route === `GET /repos/${repository}/actions/secrets`) return namesResponse(authorization, 'secrets', Object.keys(state.secrets))
  if (route === `GET /repos/${repository}/actions/variables`) return namesResponse(authorization, 'variables', Object.keys(state.variables))
  if (route === `GET /repos/${repository}/installation`) return installationResponse(state)
  if (route === `POST /app/installations/${String(INSTALLATION_ID)}/access_tokens`) {
    return state.tokenIssueFails
      ? { status: 422, body: { message: 'The permissions requested are not granted to this installation.' } }
      : { status: 201, body: { token: ISSUED_TOKEN, expires_at: '2099-01-01T00:00:00Z' } }
  }
  if (route === 'DELETE /installation/token') return { status: 204, body: undefined }
  return NOT_FOUND
}

// GitHub のテストダブル。リポの持ち主・secret と変数の名前・App のインストール・インストールのトークンの発行と失効だけを返す
async function startGithub(state: ConditionState, repository: string): Promise<string> {
  const server: Server = createServer((request, response) => {
    const method = request.method ?? 'GET'
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
    state.requests.push(`${method} ${pathname}`)
    const found = respond(state, repository, method, pathname, request.headers.authorization ?? '')
    response.writeHead(found.status, { 'content-type': 'application/json' })
    response.end(found.body === undefined ? undefined : JSON.stringify(found.body))
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  state.cleanups.push(() => {
    server.close()
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('GitHub のテストダブルのポートを読めません')
  return `http://127.0.0.1:${String(address.port)}`
}

// App のトークンを発行する step の出力。step がスキップされる場合は空
function appTokenOf(state: ConditionState, job: string): string {
  return isTrue(state, appTokenStep(state, job).if) ? STEP_TOKEN : ''
}

async function runGithubOps(state: ConditionState, job: string): Promise<ActionOutcome> {
  const step = jobOf(state, job).steps?.find(each => each.uses?.includes(GITHUB_OPS_USES) === true)
  if (step === undefined) throw new Error(`${job} の job に、github-ops の action の step がありません`)
  const repository = EVENT.parse(state.github).repository ?? ''
  const token = appTokenOf(state, job)
  const inputs = new Map(Object.entries(step.with ?? {}).map(([name, value]) => [`INPUT_${name.toUpperCase()}`, interpolate(state, String(value), token)]))
  const workspace = mkdtempSync(path.join(os.tmpdir(), 'github-ops-run-'))
  // runner の checkout の代わり。action は git のリポの中で動く
  execFileSync('git', ['-C', workspace, 'init', '-q', '-b', 'main'], { stdio: 'ignore' })
  state.cleanups.push(() => {
    rmSync(workspace, { recursive: true, force: true })
  })
  const environment: Record<string, string | undefined> = {
    PATH: process.env['PATH'],
    HOME: workspace,
    GITHUB_REPOSITORY: repository,
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_WORKSPACE: workspace,
    PECOT_GITHUB_API_URL: await startGithub(state, repository),
  }
  for (const [name, value] of inputs) Reflect.set(environment, name, value)
  const stdout = await new Promise<string>((resolve) => {
    execFile(process.execPath, [GITHUB_OPS_ACTION], { env: environment, cwd: workspace }, (_error, out, error) => {
      resolve(`${out}${error}`)
    })
  })
  const line = /^PECOT_RESULT (\{.*\})$/m.exec(stdout)?.[1]
  if (line === undefined) throw new Error(`github-ops の action の出力に PECOT_RESULT の行がありません: ${stdout}`)
  const result: unknown = JSON.parse(line)
  return { stdout, result }
}

function outcomeOf(world: World): ActionOutcome {
  const outcome = stateOf(world).outcome
  if (outcome === undefined) throw new Error('github-ops の action をまだ起動していません')
  return outcome
}

const RECORD = z.record(z.string(), z.unknown())

function valueAt(value: unknown, key: string): unknown {
  let current = value
  for (const part of key.split('.')) {
    const fields = RECORD.safeParse(current)
    current = fields.success ? new Map(Object.entries(fields.data)).get(part) : undefined
  }
  return current
}

Given('{word}.yml があり、次の変数と secret だけが登録されている', function (this: World, name: string, registered: string) {
  const state = stateOf(this)
  const names = z.object({ variables: z.array(z.string()), secrets: z.array(z.string()) }).parse(JSON.parse(registered))
  state.workflow = readTemplate(name)
  state.variables = Object.fromEntries(names.variables.map(variable => [variable, 'Iv23li0000000000']))
  state.secrets = Object.fromEntries(names.secrets.map(secret => [secret, secret.endsWith('_PRIVATE_KEY') ? privateKey() : 'secret-value']))
})

Given('App のインストールに {word} の権限が無く、GitHub がトークンの発行の要求にエラーを返す', function (this: World, permission: string) {
  const state = stateOf(this)
  const permissions = Object.fromEntries(Object.entries(manifestPermissions()).filter(([name]) => name !== permission))
  state.tokenIssueFails = true
  state.installation = { status: 200, body: { id: INSTALLATION_ID, permissions: { ...permissions, metadata: 'read' } } }
})

Given('GitHub が App のインストールの取得の要求にだけ、{int} 回とも 500 のエラーを返す', function (this: World, count: number) {
  stateOf(this).installationFailures = count
})

Then('{word} の job の github-ops の action が、PECOT_RESULT の ok が {word} の行を出力する', async function (this: World, job: string, expected: string) {
  const state = stateOf(this)
  state.outcome = await runGithubOps(state, job)
  this.attach(state.outcome.stdout, { mediaType: 'text/plain', fileName: 'github-ops の action の出力' })
  const actual = String(valueAt(state.outcome.result, 'ok'))
  if (actual !== expected) throw new Error(`PECOT_RESULT の ok が ${expected} でありません: ${state.outcome.stdout}`)
})

Then('PECOT_RESULT の {word} の値が {word} になる', function (this: World, key: string, expected: string) {
  const actual = String(valueAt(outcomeOf(this).result, key))
  if (actual !== expected) throw new Error(`PECOT_RESULT の ${key} が ${expected} でありません: ${actual}`)
})

Then('PECOT_RESULT の {word} に {word} が無い', function (this: World, key: string, name: string) {
  const actual = valueAt(outcomeOf(this).result, `${key}.${name}`)
  if (actual !== undefined) throw new Error(`PECOT_RESULT の ${key} に ${name} があります: ${JSON.stringify(actual)}`)
})

Then('github-ops の action の出力に、secret の値が含まれない', function (this: World) {
  // ::add-mask:: の行は、runner が値を隠すために読んで捨てる
  const stdout = outcomeOf(this).stdout.split('\n').filter(line => !line.startsWith('::add-mask::')).join('\n')
  const leaked = Object.entries(stateOf(this).secrets).filter(([, value]) => stdout.includes(value) || stdout.includes('PRIVATE KEY')).map(([name]) => name)
  if (leaked.length > 0) throw new Error(`github-ops の action の出力に、secret の値が含まれます: ${leaked.join(', ')}`)
})

function requestCount(world: World, route: string): number {
  return stateOf(world).requests.filter(request => request === route).length
}

Then('GitHub が、App のインストールの取得の要求を {int} 回受ける', function (this: World, expected: number) {
  const repository = EVENT.parse(stateOf(this).github).repository ?? ''
  const actual = requestCount(this, `GET /repos/${repository}/installation`)
  if (actual !== expected) throw new Error(`App のインストールの取得の要求が ${String(expected)} 回でありません: ${String(actual)} 回`)
})

Then('GitHub が、トークンの失効の要求を {int} 回受ける', function (this: World, expected: number) {
  const actual = requestCount(this, 'DELETE /installation/token')
  if (actual !== expected) throw new Error(`トークンの失効の要求が ${String(expected)} 回でありません: ${String(actual)} 回`)
})

Then('github-ops の action の出力に、発行したトークンの値が含まれない', function (this: World) {
  const lines = outcomeOf(this).stdout.split('\n')
  if (!lines.includes(`::add-mask::${ISSUED_TOKEN}`)) throw new Error('github-ops の action が、発行したトークンをマスクしていません')
  const leaked = lines.filter(line => !line.startsWith('::add-mask::') && line.includes(ISSUED_TOKEN))
  if (leaked.length > 0) throw new Error(`github-ops の action の出力に、発行したトークンの値が含まれます: ${leaked.join(' / ')}`)
})

Then('github-ops の action の出力に、インストールの取得のエラーの内容が 1 行で出力される', function (this: World) {
  const lines = outcomeOf(this).stdout.split('\n').filter(line => line.startsWith('workflow-doctor: the names of the secrets and variables were not read:'))
  if (lines.length !== 1) throw new Error(`名前の一覧を取得できなかった理由の行が 1 行でありません: ${outcomeOf(this).stdout}`)
  if (!lines[0]?.includes('500')) throw new Error(`名前の一覧を取得できなかった理由の行に、500 のエラーの内容がありません: ${lines[0] ?? ''}`)
})
