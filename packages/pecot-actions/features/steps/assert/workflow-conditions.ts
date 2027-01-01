/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World を step で書き換える */
import { execFile, execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import os from 'node:os'
import path from 'node:path'

import { Evaluator, Lexer, Parser, data } from '@actions/expressions'
import type { FunctionDefinition } from '@actions/expressions/funcs/info'
import { truthy } from '@actions/expressions/result'
import { After, Given, Then, type World } from '@cucumber/cucumber'
import { parse } from 'yaml'
import { z } from 'zod'

import { operationValue, requireModelToken, requireNoPrivateKey, requireOperations, requireVariable } from '../../../../../tools/scenario-runs/src/cucumber-github/workflows.js'
import { recordActionResult } from '../../support/action-results.js'
import type { EventFactory } from '../../support/events.js'
import { setStepLog } from '../../support/step-log.js'
import { SANDBOX_TIMEOUT, sandboxWorldOf } from '../../support/test-methods.js'

const TEMPLATES = path.resolve(import.meta.dirname, '../../../../../packages/pecot-actions/workflows')
const MANIFEST = path.resolve(import.meta.dirname, '../../../../../plugins/pecot-workflow/cli/templates/app/manifest.json')
// commit してある github-ops の action の本体。runner と同じに、node で起動する
const GITHUB_OPS_ACTION = path.resolve(import.meta.dirname, '../../../../../packages/pecot-actions/github-ops/dist/index.mjs')
const GITHUB_OPS_USES = '/actions/github-ops@'
const INPUT = z.union([z.string(), z.number(), z.boolean()])
const INPUTS = z.record(z.string(), INPUT)
const STEP = z.looseObject({
  'id': z.string().optional(),
  'if': z.string().optional(),
  'uses': z.string().optional(),
  'continue-on-error': z.union([z.boolean(), z.string()]).optional(),
  'with': INPUTS.optional(),
  'env': INPUTS.optional(),
})
const PERMISSIONS = z.record(z.string(), z.string())
const JOB = z.looseObject({
  'if': z.string().optional(),
  'runs-on': z.string().optional(),
  'timeout-minutes': INPUT.optional(),
  'permissions': PERMISSIONS.optional(),
  'env': INPUTS.optional(),
  'steps': z.array(STEP).optional(),
})
const APP_TOKEN_STEP = 'app-token'
const RUN_TOKEN = 'token-of-the-run'
const REPOSITORY = { owner: 'owner', name: 'repo' }
const APP_VARIABLE = 'PECOT_WORKFLOW_APP_CLIENT_ID'
const APP_SECRET = 'PECOT_WORKFLOW_APP_PRIVATE_KEY'
const APP_CLIENT_ID = 'Iv23li0000000000'
const OAUTH_SECRET = 'CLAUDE_CODE_OAUTH_TOKEN'
const OAUTH_TOKEN = 'secret-value'
const WORKFLOW = z.looseObject({
  on: z.record(z.string(), z.unknown()),
  permissions: PERMISSIONS.optional(),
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
  readonly exitCode: number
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
  // runner の checkout の代わりに、作業ディレクトリに書くファイルのパスと内容
  files: Record<string, string>
  cleanups: (() => void)[]
}

// World は scenario-runs の AssertWorld を共有するので、この step の状態は World ごとの WeakMap で持つ
const STATES = new WeakMap<World, ConditionState>()

function stateOf(world: World): ConditionState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: ConditionState = { workflow: undefined, variables: {}, secrets: {}, github: undefined, tokenIssueFails: false, installationFailures: 0, requests: [], installation: undefined, outcome: undefined, files: {}, cleanups: [] }
  STATES.set(world, created)
  return created
}

function readTemplateText(name: string): string {
  const file = path.join(TEMPLATES, `${name}.yml`)
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- workflows/ の下のファイルだけを読む
  return readFileSync(file, 'utf8')
}

function readTemplate(name: string): Workflow {
  return WORKFLOW.parse(parse(readTemplateText(name)))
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

type Environment = Readonly<Record<string, string>>

function contextOf(state: ConditionState, appToken: string, environment: Environment): data.Dictionary {
  const event = EVENT.safeParse(state.github)
  const inputs = event.data?.event?.inputs ?? {}
  const steps = { [APP_TOKEN_STEP]: { outputs: { token: appToken } } }
  const text = JSON.stringify({ github: state.github, vars: state.variables, secrets: state.secrets, inputs, steps, env: environment })
  const parsed: unknown = JSON.parse(text, data.reviver)
  if (!(parsed instanceof data.Dictionary)) throw new TypeError('式の文脈を辞書にできません')
  return parsed
}

function evaluate(state: ConditionState, expression: string, appToken = '', environment: Environment = {}): data.ExpressionData {
  const tokens = new Lexer(expression).lex().tokens
  const parsed = new Parser(tokens, ['github', 'vars', 'secrets', 'inputs', 'steps', 'env'], STATUS_LIST).parse()
  return new Evaluator(parsed, contextOf(state, appToken, environment), STATUS_FUNCTIONS).evaluate()
}

function isTrue(state: ConditionState, condition: string | undefined): boolean {
  return condition === undefined || truthy(evaluate(state, condition.trim().replace(/^\$\{\{([\s\S]*)\}\}$/, '$1')))
}

// with の値の式を、runner と同じ文字列に置き換える
function interpolate(state: ConditionState, text: string, appToken = '', environment: Environment = {}): string {
  return text.replaceAll(/\$\{\{([\s\S]*?)\}\}/g, (_match, expression: string) => evaluate(state, expression, appToken, environment).coerceString())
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

/**
利用者のリポに、配布するワークフローを配置する。name は拡張子を含まない
*/
export function placeTemplate(world: World, name: string): void {
  stateOf(world).workflow = readTemplate(name)
}

function register(world: World, variables: Readonly<Record<string, string>>, secrets: Readonly<Record<string, string>> = {}): void {
  const state = stateOf(world)
  state.variables = { ...state.variables, ...variables }
  state.secrets = { ...state.secrets, ...secrets }
}

export function registerApp(world: World): void {
  register(world, { [APP_VARIABLE]: APP_CLIENT_ID }, { [APP_SECRET]: privateKey() })
}

Given('変数 `{word}` と secret `{word}` だけが登録されている', function (this: World, variable: string, secret: string) {
  register(this, { [variable]: APP_CLIENT_ID }, { [secret]: privateKey() })
  const { variables, secrets } = stateOf(this)
  expectSame('登録されている変数と secret', [Object.keys(variables), Object.keys(secrets)], [[variable], [secret]])
})

Given('変数 `{word}` が登録されている', function (this: World, variable: string) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    requireVariable(sandbox, variable)
    return
  }
  register(this, { [variable]: APP_CLIENT_ID })
})

Given('変数 `{word}` が true になっている', function (this: World, variable: string) {
  register(this, { [variable]: 'true' })
})

Given('変数 `{word}` に、`{word}` が登録されている', function (this: World, variable: string, value: string) {
  register(this, { [variable]: value })
})

// 値は、名前の JSON の配列
Given('変数 `{word}` に、`{word}` だけが登録されている', function (this: World, variable: string, name: string) {
  register(this, { [variable]: JSON.stringify([name]) })
})

const TIMEOUT_VARIABLES = new Map([['レビュー', 'PECOT_REVIEW_TIMEOUT_MINUTES'], ['引き継ぎ', 'PECOT_HANDOFF_TIMEOUT_MINUTES']])

Given(/^(レビュー|引き継ぎ)の制限時間の変数に、(\d+) が登録されている$/, function (this: World, target: string, minutes: number) {
  register(this, { [TIMEOUT_VARIABLES.get(target) ?? '']: String(minutes) })
})

Given('Claude Code の OAuth トークンが登録されている', function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    requireModelToken(sandbox)
    return
  }
  register(this, {}, { [OAUTH_SECRET]: OAUTH_TOKEN })
})

Given('Claude Code の OAuth トークンだけが登録されている', function (this: World) {
  register(this, {}, { [OAUTH_SECRET]: OAUTH_TOKEN })
  const { variables, secrets } = stateOf(this)
  expectSame('登録されている変数と secret', [Object.keys(variables), Object.keys(secrets)], [[], [OAUTH_SECRET]])
})

/**
イベントを、ワークフローの式の文脈に設定する。イベントがワークフローの契機に当たらなければ失敗する
*/
export function receiveEvent(world: World, create: EventFactory): void {
  const state = stateOf(world)
  const event = create(REPOSITORY)
  const triggers = Object.keys(state.workflow?.on ?? {})
  if (!triggers.includes(event.event_name)) throw new Error(`ワークフローの on に ${event.event_name} が無いので、ワークフローが実行されません`)
  state.github = { ...event, repository: `${REPOSITORY.owner}/${REPOSITORY.name}`, repository_owner: REPOSITORY.owner, server_url: 'https://github.com', token: RUN_TOKEN }
}

/**
実行される job の github-ops の action を起動する
*/
export async function runGithubOpsAction(world: World): Promise<void> {
  const state = stateOf(world)
  const job = Object.keys(state.workflow?.jobs ?? {}).find(name => isJobRunning(state, name))
  if (job === undefined) throw new Error('実行される job がありません')
  state.outcome = await runGithubOps(state, job)
  const { stdout, exitCode } = state.outcome
  recordActionResult(world, { action: 'github-ops', log: stdout, exitCode })
  setStepLog(world, stdout)
  world.attach(stdout, { mediaType: 'text/plain', fileName: 'github-ops の action の出力' })
}

/**
式を評価して、job が実行されるかを確認する
*/
export function requireJob(world: World, job: string, isExpected: boolean): void {
  if (isJobRunning(stateOf(world), job) !== isExpected) throw new Error(`${job} の job の if が${isExpected ? '偽になり、job が実行されません' : '真になり、job が実行されます'}`)
}

const PROCESSES = new Map([['PR の Issue を閉じる処理', 'finish'], ['ボードの同期', 'sync'], ['sync の job', 'sync'], ['引き継ぎ', 'handoff']])

Then(/^(PR の Issue を閉じる処理|ボードの同期|引き継ぎ|sync の job )(が実行される|は実行されない)$/, function (this: World, name: string, result: string) {
  requireJob(this, PROCESSES.get(name.trim()) ?? '', result === 'が実行される')
})

Then('操作は、`GITHUB_TOKEN` で実行される', function (this: World) {
  requireJob(this, 'github-token', true)
})

Then('ボードの同期は、変数 `{word}` と secret `{word}` で、App のトークンを発行する', function (this: World, variable: string, secret: string) {
  const state = stateOf(this)
  const step = appTokenStep(state, 'sync')
  if (!isTrue(state, step.if)) throw new Error(`sync の job の App のトークンを発行する step の if が偽になり、step がスキップされます: ${step.if ?? ''}`)
  const clientId = String(step.with?.['client-id'])
  if (clientId !== `\${{ vars.${variable} }}`) throw new Error(`client-id が変数 ${variable} を読みません: ${clientId}`)
  const key = String(step.with?.['private-key'])
  if (key !== `\${{ secrets.${secret} }}`) throw new Error(`private-key が secret ${secret} を読みません: ${key}`)
})

// App のトークンを発行する step のある job は、実行されないか、その step をスキップする
Then(/^(?:App のトークンは発行されない|トークンは、診断の処理だけが発行する)$/, function (this: World) {
  const state = stateOf(this)
  const jobs = Object.entries(state.workflow?.jobs ?? {}).filter(([, job]) => job.steps?.some(step => step.id === APP_TOKEN_STEP) === true)
  if (jobs.length === 0) throw new Error('ワークフローに、App のトークンを発行する step がありません')
  const issuing = jobs.filter(([name]) => isJobRunning(state, name) && isTrue(state, appTokenStep(state, name).if)).map(([name]) => name)
  expectSame('App のトークンを発行する job', issuing, [])
})

Then('ボードの同期は、PAT でボードを更新する', function (this: World) {
  const tokens = (jobOf(stateOf(this), 'sync').steps ?? []).map(step => String(step.with?.['token'] ?? ''))
  const expected = `\${{ steps.${APP_TOKEN_STEP}.outputs.token || secrets.PECOT_BOARD_SYNC_TOKEN }}`
  if (!tokens.includes(expected)) throw new Error(`sync の job に、token が ${expected} の step がありません: ${JSON.stringify(tokens)}`)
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
  const step = jobOf(state, job).steps?.find(each => each.id === APP_TOKEN_STEP)
  return step !== undefined && isTrue(state, step.if) ? STEP_TOKEN : ''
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
  for (const [name, text] of Object.entries(state.files)) {
    const file = path.join(workspace, name)
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 書き込むのは Scenario の一時ディレクトリの下だけ
    mkdirSync(path.dirname(file), { recursive: true })
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 書き込むのは Scenario の一時ディレクトリの下だけ
    writeFileSync(file, text)
  }
  const environment: Record<string, string | undefined> = {
    PATH: process.env['PATH'],
    HOME: workspace,
    GITHUB_REPOSITORY: repository,
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_WORKSPACE: workspace,
    PECOT_GITHUB_API_URL: await startGithub(state, repository),
  }
  for (const [name, value] of inputs) Reflect.set(environment, name, value)
  const { stdout, exitCode } = await new Promise<{ stdout: string, exitCode: number }>((resolve) => {
    execFile(process.execPath, [GITHUB_OPS_ACTION], { env: environment, cwd: workspace }, (failure, out, error) => {
      resolve({ stdout: `${out}${error}`, exitCode: typeof failure?.code === 'number' ? failure.code : (failure === null ? 0 : 1) })
    })
  })
  const line = /^PECOT_RESULT (\{.*\})$/m.exec(stdout)?.[1]
  if (line === undefined) throw new Error(`github-ops の action の出力に PECOT_RESULT の行がありません: ${stdout}`)
  const result: unknown = JSON.parse(line)
  return { stdout, result, exitCode }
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

Given('App のインストールに、secret の読み取りの権限が無い', function (this: World) {
  const state = stateOf(this)
  const permissions = Object.fromEntries(Object.entries(manifestPermissions()).filter(([name]) => name !== 'secrets'))
  state.tokenIssueFails = true
  state.installation = { status: 200, body: { id: INSTALLATION_ID, permissions: { ...permissions, metadata: 'read' } } }
})

Given('GitHub が、App のインストールの取得の {int} 回の要求に、すべてエラーを返す', function (this: World, count: number) {
  stateOf(this).installationFailures = count
})

Then(/^(?:診断は成功する|操作の結果は、(失敗)になる)$/, { timeout: SANDBOX_TIMEOUT }, async function (this: World, failure: string | null) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    await requireOperations(sandbox, failure === null)
    return
  }
  expectSame('github-ops の結果の ok', valueAt(outcomeOf(this).result, 'ok'), failure === null)
})

function expectResult(world: World, key: string, expected: unknown): void {
  const sandbox = sandboxWorldOf(world)
  const actual = sandbox === undefined ? valueAt(outcomeOf(world).result, `result.${key}`) : operationValue(sandbox, `result.${key}`)
  expectSame(`診断の結果の ${key}`, actual, expected)
}

Then('App のインストールの権限に、コードの書き込みが含まれる', function (this: World) {
  expectResult(this, 'installation.permissions.contents', 'write')
})

Then('App のインストールの権限に、Issue の読み取りが含まれる', function (this: World) {
  expectResult(this, 'installation.permissions.issues', 'read')
})

Then('App のインストールの権限に、secret の読み取りが含まれる', function (this: World) {
  expectResult(this, 'installation.permissions.secrets', 'read')
})

Then('App のインストールの権限に、secret の読み取りは含まれない', function (this: World) {
  expectResult(this, 'installation.permissions.secrets', undefined)
})

Then('App のインストールの権限は返らない', function (this: World) {
  expectResult(this, 'installation', undefined)
})

Then('GitHub App の変数が、登録済みとして返る', function (this: World) {
  expectResult(this, `registered.variables.${APP_VARIABLE}`, true)
})

Then('GitHub App の secret が、登録済みとして返る', function (this: World) {
  expectResult(this, `registered.secrets.${APP_SECRET}`, true)
})

Then(/^(secret |変数)の名前の一覧(が、すべて返る|は、不完全として返る)$/, function (this: World, target: string, result: string) {
  expectResult(this, `${target === 'secret ' ? 'secrets' : 'variables'}.complete`, result === 'が、すべて返る')
})

Then('ログと結果に、secret の値は出力されない', function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    requireNoPrivateKey(sandbox)
    return
  }
  // ::add-mask:: の行は、runner が値を隠すために読んで捨てる
  const stdout = outcomeOf(this).stdout.split('\n').filter(line => !line.startsWith('::add-mask::')).join('\n')
  const leaked = Object.entries(stateOf(this).secrets).filter(([, value]) => stdout.includes(value) || stdout.includes('PRIVATE KEY')).map(([name]) => name)
  if (leaked.length > 0) throw new Error(`github-ops の action の出力に、secret の値が含まれます: ${leaked.join(', ')}`)
})

function requestCount(world: World, route: string): number {
  return stateOf(world).requests.filter(request => request === route).length
}

Then('GitHub が、App のインストールの取得の要求を {int} 回受信する', function (this: World, expected: number) {
  const repository = EVENT.parse(stateOf(this).github).repository ?? ''
  const actual = requestCount(this, `GET /repos/${repository}/installation`)
  if (actual !== expected) throw new Error(`App のインストールの取得の要求が ${String(expected)} 回でありません: ${String(actual)} 回`)
})

Then('発行したトークンは、診断の後に失効する', function (this: World) {
  const expected = 1
  const actual = requestCount(this, 'DELETE /installation/token')
  if (actual !== expected) throw new Error(`トークンの失効の要求が ${String(expected)} 回でありません: ${String(actual)} 回`)
})

Then('ログと結果に、発行したトークンの値は出力されない', function (this: World) {
  const lines = outcomeOf(this).stdout.split('\n')
  if (!lines.includes(`::add-mask::${ISSUED_TOKEN}`)) throw new Error('github-ops の action が、発行したトークンをマスクしていません')
  const leaked = lines.filter(line => !line.startsWith('::add-mask::') && line.includes(ISSUED_TOKEN))
  if (leaked.length > 0) throw new Error(`github-ops の action の出力に、発行したトークンの値が含まれます: ${leaked.join(' / ')}`)
})

Then('ログに、インストールの取得のエラーの内容が 1 行で出力される', function (this: World) {
  const lines = outcomeOf(this).stdout.split('\n').filter(line => line.startsWith('workflow-doctor: the names of the secrets and variables were not read:'))
  if (lines.length !== 1) throw new Error(`名前の一覧を取得できなかった理由の行が 1 行でありません: ${outcomeOf(this).stdout}`)
  if (!lines[0]?.includes('500')) throw new Error(`名前の一覧を取得できなかった理由の行に、500 のエラーの内容がありません: ${lines[0] ?? ''}`)
})

// ワークフローのファイルに記載した設定を、契機のイベントで式を評価して確認する

const CLAUDE_CODE_USES = 'anthropics/claude-code-action@'
const PECOT_USES = 'pecotcraft/pecot/'
const WORKFLOW_AUTHENTICATION = ['anthropic_federation_rule_id', 'anthropic_organization_id', 'anthropic_service_account_id', 'anthropic_workspace_id']
const GITHUB_MCP_TOOL = 'mcp__github-official__'
const GITHUB_MCP_SERVER = z.looseObject({ env: z.looseObject({ GITHUB_TOOLS: z.string() }) })
const GITHUB_MCP_CONFIG = z.looseObject({ mcpServers: z.looseObject({ 'github-official': GITHUB_MCP_SERVER }) })
const DOCTOR_WORKFLOW = z.looseObject({ path: z.string(), template: z.string().optional(), version: z.union([z.string(), z.number()]).optional() })
const DOCTOR_RESULT = z.looseObject({ result: z.looseObject({ workflows: z.array(DOCTOR_WORKFLOW) }) })

function expectSame(what: string, actual: unknown, expected: unknown): void {
  const [actualText, expectedText] = [JSON.stringify(actual), JSON.stringify(expected)]
  if (actualText !== expectedText) throw new Error(`${what}が期待結果と違います。期待結果: ${expectedText}、実際: ${actualText}`)
}

function sorted(entries: Readonly<Record<string, string>>): [string, string][] {
  return Object.entries(entries).toSorted(([left], [right]) => left.localeCompare(right))
}

function inOrder(names: readonly string[]): string[] {
  return names.toSorted((left, right) => left.localeCompare(right))
}

// 正規表現の 1 つ目のグループに一致した文字列の一覧
function capturesOf(text: string, pattern: RegExp): string[] {
  return Array.from(text.matchAll(pattern), match => match[1] ?? '')
}

function jobsOf(state: ConditionState): Workflow['jobs'][string][] {
  if (state.workflow === undefined) throw new Error('ワークフローをまだ読んでいません')
  return Object.values(state.workflow.jobs)
}

function inputOf(state: ConditionState, step: z.infer<typeof STEP>, name: string, environment: Environment = {}): string {
  const value = new Map(Object.entries(step.with ?? {})).get(name)
  return value === undefined ? '' : interpolate(state, String(value), '', environment)
}

function claudeStepOf(job: Workflow['jobs'][string]): z.infer<typeof STEP> | undefined {
  return job.steps?.find(step => step.uses?.startsWith(CLAUDE_CODE_USES) === true)
}

// Claude Code に渡す引数。job の env の式を先に評価し、claude_args の式を runner と同じ文字列に置き換える
function claudeArguments(state: ConditionState): string {
  const job = jobsOf(state).find(each => claudeStepOf(each) !== undefined)
  const step = job === undefined ? undefined : claudeStepOf(job)
  if (job === undefined || step === undefined) throw new Error('ワークフローに、Claude Code を実行する step がありません')
  const values = Object.entries(job.env ?? {}).map(([name, value]): [string, string] => [name, interpolate(state, String(value))])
  return inputOf(state, step, 'claude_args', Object.fromEntries(values))
}

const TOOL_OPTIONS = { allowedTools: /--allowedTools "([^"]*)"/g, disallowedTools: /--disallowedTools "([^"]*)"/g }

function toolsOf(state: ConditionState, option: keyof typeof TOOL_OPTIONS): string[] {
  // eslint-disable-next-line security/detect-object-injection -- option は TOOL_OPTIONS のキーだけ
  const [value] = capturesOf(claudeArguments(state), TOOL_OPTIONS[option])
  if (value === undefined) throw new Error(`Claude Code の引数に --${option} がありません`)
  return value.split(',')
}

function appTokenPermissions(state: ConditionState, job: string): Record<string, string> {
  const step = appTokenStep(state, job)
  if (!isTrue(state, step.if)) throw new Error(`${job} の job の App のトークンを発行する step がスキップされます`)
  const prefix = 'permission-'
  const names = Object.keys(step.with ?? {}).filter(name => name.startsWith(prefix))
  const permissions = names.map((name): [string, string] => [name.slice(prefix.length), inputOf(state, step, name)])
  // create-github-app-token は、値が空の permission-* を無視する
  return Object.fromEntries(permissions.filter(([, value]) => value !== ''))
}

const TEMPLATE_NAMES = ['pecot-board-sync', 'pecot-github-ops', 'pecot-handoff', 'pecot-review']

Given('そのリポに、利用者に配布する 4 つのワークフローがある', function (this: World) {
  for (const name of TEMPLATE_NAMES) stateOf(this).files[`.github/workflows/${name}.yml`] = readTemplateText(name)
})

Then('pecot の action は、Claude Code の OAuth トークンを受け取らない', function (this: World) {
  const secret = OAUTH_SECRET
  const state = stateOf(this)
  const value = new Map(Object.entries(state.secrets)).get(secret)
  if (value === undefined) throw new Error(`secret ${secret} が登録されていません`)
  const jobs = jobsOf(state).filter(job => job.steps?.some(step => step.uses?.startsWith(PECOT_USES) === true) === true)
  if (jobs.length === 0) throw new Error('ワークフローに、pecot の action の step がありません')
  // secret を読む式だけを評価する。ほかの式は、登録した secret の値にならない
  const hasValue = (text: string): boolean => capturesOf(text, /\$\{\{([\s\S]*?)\}\}/g).some(each => each.includes('secrets.') && evaluate(state, each).coerceString().includes(value))
  const received = jobs.flatMap((job) => {
    const steps = (job.steps ?? []).filter(step => step.uses?.startsWith(PECOT_USES) === true)
    return steps.filter(step => Object.values({ ...job.env, ...step.env, ...step.with }).some(each => hasValue(String(each))))
  })
  expectSame('secret の値を受け取る step', received.map(step => step.uses), [])
})

Then(/^(レビュー|引き継ぎ)は、登録された OAuth トークンだけで Claude Code を実行する$/, function (this: World, name: string) {
  const job = name === 'レビュー' ? 'review' : 'handoff'
  const state = stateOf(this)
  if (!isJobRunning(state, job)) throw new Error(`${job} の job の if が偽になり、job が動きません`)
  const step = claudeStepOf(jobOf(state, job))
  if (step === undefined) throw new Error(`${job} の job に、Claude Code を実行する step がありません`)
  const secrets = new Map(Object.entries(state.secrets))
  expectSame('Claude Code の認証の token', inputOf(state, step, 'claude_code_oauth_token'), secrets.get(OAUTH_SECRET))
  const federation = WORKFLOW_AUTHENTICATION.map(name => inputOf(state, step, name))
  expectSame('Workload Identity Federation の設定', federation, WORKFLOW_AUTHENTICATION.map(() => ''))
})

// step の文の権限の名前と、GitHub の権限の名前
const SCOPES = new Map([['コード', 'contents'], ['Issue', 'issues'], ['PR', 'pull-requests'], ['ボード', 'organization-projects'], ['OIDC のトークン', 'id-token']])
const ACCESSES = new Map([['書き込み', 'write'], ['読み取り', 'read'], ['発行', 'write']])

// 「Issue の書き込みと、コード・PR の読み取り」を、権限の一覧に置き換える
function permissionsIn(text: string): Record<string, string> {
  return Object.fromEntries(text.split('と、').flatMap((phrase) => {
    const [, targets = '', access = ''] = /^(.+)の(書き込み|読み取り|発行)$/.exec(phrase) ?? []
    return targets.trim().split('・').map((target): [string, string] => {
      const [scope, value] = [SCOPES.get(target), ACCESSES.get(access)]
      if (scope === undefined || value === undefined) throw new Error(`GitHub の権限の名前が決まっていません: ${phrase}`)
      return [scope, value]
    })
  }))
}

const TOKEN_JOBS = new Map([['PR の Issue を閉じる処理', 'finish'], ['GitHub の操作', 'github-token'], ['レビュー', 'review'], ['引き継ぎ', 'handoff']])
const APP_TOKEN_JOBS = new Map([['ボードの同期', 'sync'], ['GitHub の操作', 'app']])

Then(/^(.+)の `GITHUB_TOKEN` に、(.+)の権限だけがある$/, function (this: World, name: string, expected: string) {
  const state = stateOf(this)
  const job = TOKEN_JOBS.get(name) ?? ''
  const permissions = jobOf(state, job).permissions ?? state.workflow?.permissions ?? {}
  expectSame(`${job} の job の GITHUB_TOKEN の権限`, sorted(permissions), sorted(permissionsIn(expected)))
})

Then(/^(.+)の App のトークンに、(.+)の権限だけがある$/, function (this: World, name: string, expected: string) {
  const job = APP_TOKEN_JOBS.get(name) ?? ''
  const permissions = appTokenPermissions(stateOf(this), job)
  expectSame(`${job} の job が発行する App のトークンの権限`, sorted(permissions), sorted(permissionsIn(expected)))
})

Then(/^(.+)の App のトークンの対象が、(組織のすべてのリポ|このリポだけ)になる$/, function (this: World, name: string, target: string) {
  const state = stateOf(this)
  const step = appTokenStep(state, APP_TOKEN_JOBS.get(name) ?? '')
  const repositories = target === 'このリポだけ' ? REPOSITORY.name : ''
  expectSame('App のトークンの owner と repositories', [inputOf(state, step, 'owner'), inputOf(state, step, 'repositories')], [REPOSITORY.owner, repositories])
})

// claude-code-action は、github_token が無いと、コードの書き込みの権限がある Claude の GitHub App のトークンを取得する
Then(/^Claude Code のトークンの(コード| Issue | PR )の権限が、(読み取りだけ|書き込み)になる$/, function (this: World, target: string, access: string) {
  const state = stateOf(this)
  const job = jobOf(state, 'review')
  const step = claudeStepOf(job)
  if (step === undefined) throw new Error('review の job に、Claude Code を実行する step がありません')
  expectSame('Claude Code のトークン', inputOf(state, step, 'github_token'), RUN_TOKEN)
  const scope = SCOPES.get(target.trim()) ?? ''
  const permissions = new Map(Object.entries(job.permissions ?? {}))
  expectSame(`Claude Code のトークンの ${scope} の権限`, permissions.get(scope), access === '書き込み' ? 'write' : 'read')
})

Then('pecot 以外の action が、すべて 40 桁の commit SHA で固定されている', function (this: World) {
  const steps = jobsOf(stateOf(this)).flatMap(job => job.steps ?? [])
  const uses = steps.map(step => step.uses ?? '').filter(each => each !== '' && !each.startsWith(PECOT_USES))
  if (uses.length === 0) throw new Error('ワークフローに、pecot 以外の action の step がありません')
  expectSame('commit SHA を指定していない uses', uses.filter(each => !/@[\da-f]{40}$/.test(each)), [])
})

Then('公式の GitHub の MCP サーバのイメージが、ダイジェストで固定されている', function (this: World) {
  const images = JSON.stringify(stateOf(this).workflow).match(/ghcr\.io\/github\/github-mcp-server[^"\\\s,]*/g) ?? []
  if (images.length === 0) throw new Error('ワークフローに、公式の GitHub の MCP サーバのイメージがありません')
  expectSame('ダイジェストを指定していないイメージ', images.filter(image => !/@sha256:[\da-f]{64}$/.test(image)), [])
})

const EDIT_TOOLS = ['Edit', 'Write', 'NotebookEdit']
const GITHUB_TOOLS = ['issue_read', 'add_issue_comment', 'update_issue_comment', 'pull_request_read']
const COMMANDS = ['gh pr diff', 'gh pr view']

Then('Claude Code に、ファイルを編集するツールが禁止されている', function (this: World) {
  const disallowed = toolsOf(stateOf(this), 'disallowedTools')
  expectSame('禁止されていないツール', EDIT_TOOLS.filter(name => !disallowed.includes(name)), [])
})

Then('Claude Code に許可される GitHub の操作が、Issue と PR の読み取りと、コメントの投稿と更新だけになる', function (this: World) {
  const state = stateOf(this)
  const expected = inOrder(GITHUB_TOOLS)
  const tools = capturesOf(claudeArguments(state), /--mcp-config '([^']*)'/g).flatMap((config) => {
    const parsed = GITHUB_MCP_CONFIG.safeParse(JSON.parse(config))
    return parsed.success ? parsed.data.mcpServers['github-official'].env.GITHUB_TOOLS.split(',') : []
  })
  expectSame('公式の GitHub の MCP サーバのツール', inOrder(tools), expected)
  const allowed = toolsOf(state, 'allowedTools').filter(tool => tool.startsWith(GITHUB_MCP_TOOL)).map(tool => tool.slice(GITHUB_MCP_TOOL.length))
  expectSame('許可された公式の GitHub の MCP サーバのツール', inOrder(allowed), expected)
})

Then('Claude Code に許可されるコマンドが、PR の差分と内容の表示だけになる', function (this: World) {
  const commands = toolsOf(stateOf(this), 'allowedTools').filter(tool => tool.startsWith('Bash('))
  expectSame('許可されるコマンド', commands, COMMANDS.map(name => `Bash(${name}:*)`))
})

function timeoutOf(state: ConditionState, job: string): number {
  const value = jobOf(state, job)['timeout-minutes']
  if (value === undefined) throw new Error(`${job} の job に、制限時間がありません`)
  return Number(interpolate(state, String(value)))
}

function jobNames(state: ConditionState): string[] {
  const names = Object.keys(state.workflow?.jobs ?? {})
  if (names.length === 0) throw new Error('ワークフローに job がありません')
  return names
}

Then('どの job の制限時間も、{int} 分になる', function (this: World, expected: number) {
  const state = stateOf(this)
  for (const job of jobNames(state)) expectSame(`${job} の job の制限時間`, timeoutOf(state, job), expected)
})

Then(/^(レビュー|引き継ぎ)の制限時間が、(\d+) 分になる$/, function (this: World, name: string, expected: number) {
  const job = name === 'レビュー' ? 'review' : 'handoff'
  expectSame(`${job} の job の制限時間`, timeoutOf(stateOf(this), job), expected)
})

Then('どの job も、`{word}` の runner で実行される', function (this: World, expected: string) {
  const state = stateOf(this)
  for (const job of jobNames(state)) expectSame(`${job} の job の runner`, jobOf(state, job)['runs-on'], expected)
})

Then('4 つのワークフローの 1 行目にある名前と版の番号が、すべて返る', function (this: World) {
  const { workflows } = DOCTOR_RESULT.parse(outcomeOf(this).result).result
  const returned = TEMPLATE_NAMES.map((name) => {
    const found = workflows.find(workflow => workflow.path.endsWith(`/${name}.yml`))
    return `${name}.yml: ${String(found?.template)} ${String(found?.version)}`
  })
  const written = TEMPLATE_NAMES.map((name) => {
    const [, template, version] = /^# pecot-workflow-template: ([\w-]+) (\d+)\n/.exec(readTemplateText(name)) ?? []
    if (template === undefined || version === undefined) throw new Error(`${name}.yml の 1 行目に、名前と版の番号がありません`)
    return `${name}.yml: ${template} ${version}`
  })
  expectSame('workflow-doctor が返す名前と版の番号', returned, written)
})
