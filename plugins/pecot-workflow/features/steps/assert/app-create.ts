/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World と SDK の型は mutable */
/* eslint-disable import-x/no-named-as-default-member -- libsodium の関数は、ready の後に default の値に入る */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { mock } from 'node:test'
import { fileURLToPath } from 'node:url'

import { After, Before, Given, Then, When, type World } from '@cucumber/cucumber'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import type { ElicitResult } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import sodium from 'libsodium-wrappers'
import { z } from 'zod'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { installFakeExecutable, readFakeCalls } from '../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { startFakeGithub } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, ResponseRule } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { TOOLS } from '../../../cli/src/commands/registry.js'
import { standardOutputSchema } from '../../../cli/src/mcp/result.js'
import { createMcpServer } from '../../../cli/src/mcp/server.js'
import { deleteRepositoryKeys, readRepositoryKeys, startGithubRelay, temporaryRepository } from './github-relay.js'
import type { GithubRelay } from './github-relay.js'

const CLIENT_ID_NAME = 'PECOT_WORKFLOW_APP_CLIENT_ID'
const PRIVATE_KEY_NAME = 'PECOT_WORKFLOW_APP_PRIVATE_KEY'
// Claude Code の中でテストを実行すると、サーバはこの変数のディレクトリに移動する。渡さずに、cwd を対象のリポにする
const SESSION_DIRECTORY_NAMES: ReadonlySet<string> = new Set(['CLAUDE_PLUGIN_ROOT', 'CLAUDE_PROJECT_DIR'])
// 本番の App の名前が CI の失敗のログに出ないよう、実物の GitHub に登録する Scenario では別の名前にする
const TEST_APP = 'pecot-workflow-ci-test'
const KEY_NAMES = { variable: CLIENT_ID_NAME, secret: PRIVATE_KEY_NAME }
const CODE = 'temporary-code'
const CLIENT_ID = 'Iv23liClientId'
const PRIVATE_KEY = '-----BEGIN RSA PRIVATE KEY-----\nMIIEtestkey\n-----END RSA PRIVATE KEY-----\n'
const NOT_FOUND = { message: 'Not Found' }
const FORBIDDEN = { message: 'Resource not accessible by integration' }
const ALL_SCOPES = 'admin:org, repo, workflow'
const TEN_MINUTES = 10 * 60 * 1000
// 時間を進めても、クライアントの要求の期限（既定 60 秒）を過ぎないようにする
const REQUEST_TIMEOUT = 24 * 60 * 60 * 1000
const BUILT_SERVER = fileURLToPath(new URL('../../../cli/dist/main.js', import.meta.url))
const REPOSITORY = /`([\w.-]+\/[\w.-]+)`/gu

const ARGUMENTS = z.record(z.string(), z.unknown())
const MANIFEST = z.looseObject({ name: z.string(), redirect_url: z.string() })
const PROBLEMS = z.array(z.looseObject({ code: z.string(), message: z.string() }))
const NAMES = z.array(z.string())
const REGISTERED = z.array(z.looseObject({ target: z.string(), repositories: NAMES, variables: NAMES, secrets: NAMES }))
const APP = z.looseObject({ html_url: z.string() })
const STRUCTURED = z.looseObject({ kind: z.string().optional(), app: APP.optional(), install_url: z.string().optional(), problems: PROBLEMS.optional(), registered: REGISTERED.optional() })
const RESULT = z.looseObject({ isError: z.boolean().optional(), structuredContent: STRUCTURED })

type Result = z.infer<typeof RESULT>

interface AppCreateState {
  rules: ResponseRule[]
  // rules より先に当てる応答
  overrides: ResponseRule[]
  declares: boolean
  manifests: z.infer<typeof MANIFEST>[]
  pages: URL[]
  elicitations: number
  results: Result[]
  keyPair: { readonly publicKey: Uint8Array, readonly privateKey: Uint8Array } | undefined
  github: FakeGithub | undefined
  // 実物の GitHub に要求を転送する Scenario だけで使う
  relay: GithubRelay | undefined
  isBuiltServer: boolean
  bin: string
  restore: (() => void) | undefined
}

// World は scenario-runs の AssertWorld を共有するので、この step の状態は World ごとの WeakMap で持つ
const STATES = new WeakMap<World, AppCreateState>()

function stateOf(world: World): AppCreateState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: AppCreateState = { rules: [], overrides: [], declares: false, manifests: [], pages: [], elicitations: 0, results: [], keyPair: undefined, github: undefined, relay: undefined, isBuiltServer: false, bin: '', restore: undefined }
  STATES.set(world, created)
  return created
}

function rule(method: string, path_: string, status: number, body: unknown, headers?: Readonly<Record<string, string>>): ResponseRule {
  return { match: { method, path: path_ }, respond: { status, body, ...headers !== undefined && { headers } }, times: 10 }
}

function membership(role: string, scopes: string): ResponseRule {
  return rule('GET', '/user/memberships/orgs/acme', 200, { role, state: 'active', organization: { login: 'acme' } }, { 'x-oauth-scopes': scopes })
}

function organizationPlan(plan: string): ResponseRule {
  return rule('GET', '/orgs/acme', 200, { login: 'acme', plan: { name: plan } })
}

function organizationOwner(): readonly ResponseRule[] {
  return [membership('admin', ALL_SCOPES), organizationPlan('team'), ...registration('/orgs/acme')]
}

function organizationVariable(status: number): ResponseRule {
  return rule('GET', `/orgs/acme/actions/variables/${CLIENT_ID_NAME}`, status, status === 200 ? { name: CLIENT_ID_NAME, value: 'Iv23old', visibility: 'selected' } : NOT_FOUND)
}

function organizationSecret(status: number): ResponseRule {
  return rule('GET', `/orgs/acme/actions/secrets/${PRIVATE_KEY_NAME}`, status, status === 200 ? { name: PRIVATE_KEY_NAME, visibility: 'selected' } : NOT_FOUND)
}

function organizationWithoutKeys(): readonly ResponseRule[] {
  return [organizationVariable(404), organizationSecret(404)]
}

function idOf(fullName: string): number {
  return Buffer.from(fullName).reduce((sum, byte) => sum + byte, 0)
}

// secret と variable の登録を受ける。公開鍵は setUpFakes が返す
function registration(scope: string): readonly ResponseRule[] {
  return [
    rule('PUT', `${scope}/actions/secrets/${PRIVATE_KEY_NAME}`, 201, {}),
    rule('POST', `${scope}/actions/variables`, 201, {}),
  ]
}

function repository(fullName: string, visibility = 'private', isAdmin = true): ResponseRule {
  return rule('GET', `/repos/${fullName}`, 200, { id: idOf(fullName), full_name: fullName, visibility, private: visibility === 'private', permissions: { admin: isAdmin } })
}

function repositoryKeys(fullName: string, registered: { readonly variable?: boolean, readonly secret?: boolean } = {}): readonly ResponseRule[] {
  return [
    rule('GET', `/repos/${fullName}/actions/variables/${CLIENT_ID_NAME}`, registered.variable === true ? 200 : 404, registered.variable === true ? { name: CLIENT_ID_NAME, value: 'Iv23old' } : NOT_FOUND),
    rule('GET', `/repos/${fullName}/actions/secrets/${PRIVATE_KEY_NAME}`, registered.secret === true ? 200 : 404, registered.secret === true ? { name: PRIVATE_KEY_NAME } : NOT_FOUND),
  ]
}

function repositoryWithoutKeys(fullName: string, visibility = 'private'): readonly ResponseRule[] {
  return [...registration(`/repos/${fullName}`), repository(fullName, visibility), ...repositoryKeys(fullName)]
}

function convertedApp(owner: string): Readonly<Record<string, unknown>> {
  const slug = `pecot-workflow-${owner}`
  return { id: 7, slug, html_url: `https://github.com/apps/${slug}`, client_id: CLIENT_ID, client_secret: 'client-secret', pem: PRIVATE_KEY, owner: { login: owner } }
}

function conversion(owner: string): ResponseRule {
  return rule('POST', `/app-manifests/${CODE}/conversions`, 201, convertedApp(owner))
}

function repositoriesIn(text: string): readonly string[] {
  return Array.from(text.matchAll(REPOSITORY), match => match[1] ?? '')
}

function decodeAttribute(value: string): string {
  return value.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&#39;', '\'').replaceAll('&amp;', '&')
}

// 提示された URL を開き、GitHub の作成画面へ送るフォームの manifest を読む
async function openPage(url: string): Promise<{ readonly action: URL, readonly manifest: z.infer<typeof MANIFEST> }> {
  const response = await fetch(url)
  const html = await response.text()
  const action = /<form[^>]*\saction="([^"]*)"/u.exec(html)?.[1]
  const manifest = /<input[^>]*\sname="manifest"[^>]*\svalue="([^"]*)"/u.exec(html)?.[1]
  if (action === undefined || manifest === undefined) throw new Error(`作成画面へ送るフォームを読めません: ${html}`)
  return { action: new URL(decodeAttribute(action)), manifest: MANIFEST.parse(JSON.parse(decodeAttribute(manifest))) }
}

type User = (state: AppCreateState, url: string) => Promise<ElicitResult>

async function visit(state: AppCreateState, url: string): Promise<{ readonly redirect: URL, readonly sentState: string }> {
  const { action, manifest } = await openPage(url)
  state.pages.push(action)
  state.manifests.push(manifest)
  return { redirect: new URL(manifest.redirect_url), sentState: action.searchParams.get('state') ?? '' }
}

async function redirectBack(target: URL, sentState: string): Promise<void> {
  target.searchParams.set('code', CODE)
  target.searchParams.set('state', sentState)
  const response = await fetch(target)
  await response.text()
}

// 作成画面で App を作成した後の、GitHub のリダイレクトを送る
const createsApp: User = async (state, url) => {
  const { redirect, sentState } = await visit(state, url)
  await redirectBack(redirect, sentState)
  return { action: 'accept' }
}

const forgesState: User = async (state, url) => {
  const { redirect, sentState } = await visit(state, url)
  await redirectBack(redirect, `${sentState}-forged`)
  return { action: 'accept' }
}

const declines: User = async () => {
  await Promise.resolve()
  return { action: 'decline' }
}

async function setUpFakes(state: AppCreateState): Promise<void> {
  await sodium.ready
  state.keyPair = sodium.crypto_box_keypair()
  const key = sodium.to_base64(state.keyPair.publicKey, sodium.base64_variants.ORIGINAL)
  const publicKeys = ['/orgs/acme', '/repos/acme/a', '/repos/acme/b', '/repos/kohei/x'].map(scope => rule('GET', `${scope}/actions/secrets/public-key`, 200, { key_id: 'key-1', key }))
  state.github = await startFakeGithub([...state.overrides, ...state.rules, ...publicKeys])
  state.bin = mkdtempSync(path.join(tmpdir(), 'pecot-app-create-bin-'))
  installFakeExecutable(state.bin, 'gh', 'if [ "$1" = auth ] && [ "$2" = token ]; then echo gho_faketoken; exit 0; fi\ncat > /dev/null\nexit 0\n')
  if (state.isBuiltServer) installFakeExecutable(state.bin, 'git', `case "$*" in *--show-toplevel*) printf '%s\\n' '${state.bin}' ;; *) exit 128 ;; esac\n`)
  useApi(state, state.github.url, `${state.bin}${path.delimiter}${process.env['PATH'] ?? ''}`)
}

function useApi(state: AppCreateState, url: string, searchPath = process.env['PATH']): void {
  const saved = { path: process.env['PATH'], api: process.env['PECOT_GITHUB_API_URL'] }
  process.env['PATH'] = searchPath
  process.env['PECOT_GITHUB_API_URL'] = url
  state.restore = () => {
    process.env['PATH'] = saved.path
    if (saved.api === undefined) Reflect.deleteProperty(process.env, 'PECOT_GITHUB_API_URL')
    else process.env['PECOT_GITHUB_API_URL'] = saved.api
  }
}

// システムテストとシステム統合テストは build したサーバの子プロセスに、ほかは同じプロセスのサーバにつなぐ。戻り値は接続を閉じる関数
async function connectServer(state: AppCreateState, client: Client): Promise<() => Promise<void>> {
  if (state.isBuiltServer) {
    const inherited = Object.fromEntries(Object.entries(process.env).flatMap(([name, value]) => value === undefined || SESSION_DIRECTORY_NAMES.has(name) ? [] : [[name, value]]))
    const environment = { ...inherited, NODE_USE_ENV_PROXY: '1', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' }
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [BUILT_SERVER], env: environment, cwd: state.bin === '' ? process.cwd() : state.bin, stderr: 'inherit' }))
    return async () => {
      await client.close()
    }
  }
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const handle = serveStdio(() => createMcpServer(TOOLS), { transport: serverTransport })
  await client.connect(clientTransport)
  return async () => {
    await client.close()
    await handle.close()
  }
}

async function checkOutputSchema(client: Client, structured: unknown): Promise<void> {
  const { tools } = await client.listTools()
  const schema = tools.find(tool => tool.name === 'app_create')?.outputSchema
  if (schema === undefined) throw new Error('app_create の outputSchema がありません')
  const checked = await standardOutputSchema(schema)['~standard'].validate(structured)
  if (checked.issues !== undefined) throw new Error(`結果が outputSchema に適合しない: ${JSON.stringify(checked.issues)}`)
}

// Claude Code と同じく 2026-07-28 の版でつなぎ、URL の elicitation は user が受ける
async function callAppCreate(world: World, input: string, user: User = createsApp): Promise<void> {
  const state = stateOf(world)
  if (state.github === undefined && state.relay === undefined) await setUpFakes(state)
  const client = new Client({ name: 'test-client', version: '0.0.0' }, { capabilities: state.declares ? { elicitation: { url: {} } } : {}, versionNegotiation: { mode: { pin: '2026-07-28' } } })
  if (state.declares) {
    client.setRequestHandler('elicitation/create', async (request) => {
      state.elicitations += 1
      const { params } = request
      if (params.mode !== 'url') throw new Error(`URL モードでない elicitation です: ${JSON.stringify(params)}`)
      return await user(state, params.url)
    })
  }
  const disconnect = await connectServer(state, client)
  try {
    const text = input.replaceAll('$PECOT_SANDBOX_REPOSITORY', () => process.env['PECOT_SANDBOX_REPOSITORY'] ?? '')
    const raw = await client.callTool({ name: 'app_create', arguments: ARGUMENTS.parse(JSON.parse(text)) }, { timeout: REQUEST_TIMEOUT })
    world.attach(JSON.stringify(raw, undefined, 2), { mediaType: 'application/json', fileName: 'app_create の結果' })
    state.results.push(RESULT.parse(raw))
    await checkOutputSchema(client, raw.structuredContent)
  }
  finally {
    await disconnect()
  }
}

// 作成画面を開いた後に、URL の提示から 10 分までタイマーを進める。先に進めると、作成画面のサーバが停止する
async function callAppCreateUntilTimeout(world: World, input: string): Promise<void> {
  const opened = Promise.withResolvers<undefined>()
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const call = callAppCreate(world, input, async (state, url) => {
      await visit(state, url)
      opened.resolve(undefined)
      return { action: 'accept' }
    })
    await Promise.race([opened.promise, call])
    for (let elapsed = 0; elapsed < TEN_MINUTES; elapsed += 5000) {
      mock.timers.tick(5000)
      await new Promise<void>((resolve) => {
        setImmediate(resolve)
      })
    }
    await call
  }
  finally {
    mock.timers.reset()
  }
}

function resultOf(world: World): Result {
  const [result] = stateOf(world).results
  if (result === undefined) throw new Error('app_create の結果がありません')
  return result
}

interface Registration {
  readonly kind: string
  readonly scope: string
  readonly name: string
  readonly body: Readonly<Record<string, unknown>>
}

const BODY = z.record(z.string(), z.unknown())
const SECRET_PATH = /^(.+)\/actions\/secrets\/([A-Z_]+)$/u
const VARIABLE_PATH = /^(.+)\/actions\/variables$/u

// GitHub のテストダブルが受けた、secret と variable の登録の要求
function registrations(world: World): readonly Registration[] {
  return (stateOf(world).github?.requests() ?? []).flatMap((request): readonly Registration[] => {
    if (request.type !== 'rest') return []
    const secretPath = request.method === 'PUT' ? SECRET_PATH.exec(request.path) ?? undefined : undefined
    if (secretPath !== undefined) return [{ kind: 'secret', scope: secretPath[1] ?? '', name: secretPath[2] ?? '', body: BODY.parse(request.body) }]
    const variable = request.method === 'POST' ? VARIABLE_PATH.exec(request.path) ?? undefined : undefined
    if (variable === undefined) return []
    const body = BODY.parse(request.body)
    return [{ kind: 'variable', scope: variable[1] ?? '', name: String(body['name']), body }]
  })
}

Given(/^利用者の gh のログインが組織 acme の owner で、組織 acme とリポ (`[^`]+`) に `PECOT_WORKFLOW_APP_\*` が登録されていない$/u, function (this: World, repositories: string) {
  const state = stateOf(this)
  state.rules.push(...organizationOwner(), ...organizationWithoutKeys(), ...repositoriesIn(repositories).flatMap(fullName => repositoryWithoutKeys(fullName)), conversion('acme'))
})

Before({ tags: '@system or @system-integration', name: 'app_create を build したサーバで呼び出す' }, function (this: World) {
  stateOf(this).isBuiltServer = true
})

Given('利用者の Claude Code が URL の elicitation を宣言している', function (this: World) {
  stateOf(this).declares = true
})

Given('組織 acme が有料のプランで、利用者の gh のログインが acme の owner になっている', function (this: World) {
  stateOf(this).rules.push(...organizationOwner(), conversion('acme'))
})

Given(/^組織 acme とリポ (.+) に `PECOT_WORKFLOW_APP_\*` が登録されていない$/u, function (this: World, repositories: string) {
  stateOf(this).rules.push(...organizationWithoutKeys(), ...repositoriesIn(repositories).flatMap(fullName => repositoryWithoutKeys(fullName)))
})

Given(/^利用者の gh のログインがリポ `kohei\/x` の admin で、`kohei\/x` に `PECOT_WORKFLOW_APP_\*` が登録されていない$/u, function (this: World) {
  stateOf(this).rules.push(...repositoryWithoutKeys('kohei/x'), conversion('kohei'))
})

Given('組織 acme に variable `PECOT_WORKFLOW_APP_CLIENT_ID` が登録されている', function (this: World) {
  stateOf(this).rules.push(...organizationOwner(), organizationVariable(200))
})

When('エージェントが次の入力で `app_create` を呼び出し、利用者が提示された URL を開く', async function (this: World, input: string) {
  await callAppCreate(this, input)
})

When('エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App を作成する', async function (this: World, input: string) {
  stateOf(this).declares = true
  await callAppCreate(this, input)
})

When(/^エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面で App `([^`]+)` を作成する$/u, async function (this: World, name: string, input: string) {
  const state = stateOf(this)
  state.declares = true
  await callAppCreate(this, input)
  if (state.manifests[0]?.name !== name) throw new Error(`作成画面の App の名前が ${name} でない: ${JSON.stringify(state.manifests)}`)
})

// URL を提示したかを数えるため、利用者の Claude Code は URL の elicitation を宣言している
When('エージェントが次の入力で `app_create` を呼び出す', async function (this: World, input: string) {
  stateOf(this).declares = true
  await callAppCreate(this, input)
})

Then(/^GitHub の作成画面に送信される manifest の `name` が `([^`]+)` になる$/u, function (this: World, name: string) {
  const names = stateOf(this).manifests.map(manifest => manifest.name)
  if (names.length !== 1 || names[0] !== name) throw new Error(`manifest の name が ${name} でない: ${JSON.stringify(names)}`)
})

Then(/^組織 acme の Actions に、(secret|variable) `([^`]+)` が 1 つ登録される$/u, function (this: World, kind: string, name: string) {
  const found = registrations(this).filter(each => each.kind === kind && each.scope === '/orgs/acme')
  if (found.length !== 1 || found[0]?.name !== name) throw new Error(`組織 acme の ${kind} ${name} が 1 つでない: ${JSON.stringify(registrations(this))}`)
})

Then(/^組織の鍵の公開先が (.+) になる$/u, function (this: World, repositories: string) {
  checkSharedWith(this, repositoriesIn(repositories))
})

Then('結果の `structuredContent` の `registered` が 1 件になる', function (this: World) {
  const registered = resultOf(this).structuredContent.registered ?? []
  if (registered.length !== 1) throw new Error(`registered が 1 件でない: ${JSON.stringify(registered)}`)
})

Then(/^その `variables` が `(\[[^`]+\])`、`secrets` が `(\[[^`]+\])` になる$/u, function (this: World, variables: string, secrets: string) {
  const [entry] = resultOf(this).structuredContent.registered ?? []
  if (JSON.stringify(entry?.variables) !== JSON.stringify(JSON.parse(variables)) || JSON.stringify(entry?.secrets) !== JSON.stringify(JSON.parse(secrets))) {
    throw new Error(`registered の名前が違う: ${JSON.stringify(entry)}`)
  }
})

Then(/^`([\w.-]+\/[\w.-]+)` の Actions に、(secret|variable) `([^`]+)` が登録される$/u, function (this: World, fullName: string, kind: string, name: string) {
  const found = registrations(this).filter(each => each.kind === kind && each.scope === `/repos/${fullName}` && each.name === name)
  if (found.length !== 1) throw new Error(`${fullName} の ${kind} ${name} が登録されていない: ${JSON.stringify(registrations(this))}`)
})

Then('`gh secret set` と `gh variable set` は実行されない', function (this: World) {
  const calls = readFakeCalls(stateOf(this).bin, 'gh').filter(call => call[0] === 'secret' || call[0] === 'variable')
  if (calls.length > 0) throw new Error(`gh で登録している: ${JSON.stringify(calls)}`)
})

Then('作成画面の URL を提示しない', function (this: World) {
  checkNoUrl(this)
})

Then('結果の `isError` が true で、`structuredContent` の `problems` が 1 件になる', function (this: World) {
  const result = resultOf(this)
  if (result.isError !== true || (result.structuredContent.problems ?? []).length !== 1) throw new Error(`isError か problems が違う: ${JSON.stringify(result)}`)
})

Then(/^その問題の `code` が `([^`]+)` で、`message` が `([^`]+)` を名指しする$/u, function (this: World, code: string, name: string) {
  const [problem] = resultOf(this).structuredContent.problems ?? []
  if (problem?.code !== code || !problem.message.includes(name)) throw new Error(`問題が ${code} で ${name} を名指ししていない: ${JSON.stringify(problem)}`)
})

function kindAndCode(result: Result): string {
  return JSON.stringify([result.structuredContent.kind, (result.structuredContent.problems ?? []).map(problem => problem.code)])
}

function checkKindAndCode(result: Result, kind: string, code: string): void {
  if (kindAndCode(result) !== JSON.stringify([kind, [code]])) throw new Error(`kind が ${kind}、code が ${code} でない: ${JSON.stringify(result)}`)
}

function checkIsError(result: Result): void {
  if (result.isError !== true) throw new Error(`isError が true でない: ${JSON.stringify(result)}`)
}

function checkNoUrl(world: World): void {
  const { elicitations } = stateOf(world)
  if (elicitations !== 0) throw new Error(`URL を ${String(elicitations)} 回提示した`)
}

function checkNoRegistration(world: World, scope = ''): void {
  const found = registrations(world).filter(each => each.scope.startsWith(scope))
  if (found.length > 0) throw new Error(`鍵を登録している: ${JSON.stringify(found)}`)
}

// scope に、secret と variable が 1 つずつ登録される
function checkKeyPair(world: World, scope: string): void {
  const found = registrations(world).filter(each => each.scope === scope).map(each => `${each.kind} ${each.name}`)
  if (JSON.stringify(found) !== JSON.stringify([`secret ${PRIVATE_KEY_NAME}`, `variable ${CLIENT_ID_NAME}`])) throw new Error(`${scope} の鍵が 1 組でない: ${JSON.stringify(registrations(world))}`)
}

function checkSharedWith(world: World, repositories: readonly string[]): void {
  const expected = JSON.stringify(repositories.map(fullName => idOf(fullName)))
  const found = registrations(world).filter(each => each.scope === '/orgs/acme')
  if (found.length === 0 || found.some(each => each.body['visibility'] !== 'selected' || JSON.stringify(each.body['selected_repository_ids']) !== expected)) throw new Error(`公開先が ${expected} でない: ${JSON.stringify(found)}`)
}

function checkRegistered(world: World, expected: readonly (readonly [string, readonly string[]])[]): void {
  const registered = (resultOf(world).structuredContent.registered ?? []).map(entry => [entry.target, entry.repositories])
  if (JSON.stringify(registered) !== JSON.stringify(expected)) throw new Error(`registered が ${JSON.stringify(expected)} でない: ${JSON.stringify(registered)}`)
}

function checkNoPrivateKey(value: unknown): void {
  const text = JSON.stringify(value)
  if (text.includes('MIIEtestkey') || text.includes('BEGIN RSA PRIVATE KEY')) throw new Error(`秘密鍵が含まれている: ${text}`)
}

function checkMessages(world: World, fragments: readonly string[]): void {
  const { results } = stateOf(world)
  const messages = results.map(result => result.structuredContent.problems?.[0]?.message ?? '')
  const isComplete = messages.length > 0 && messages.every(message => fragments.every(fragment => message.includes(fragment)))
  if (!isComplete) throw new Error(`message に ${JSON.stringify(fragments)} が無い: ${JSON.stringify(messages)}`)
}

Given(/^組織 acme が GitHub Free のプランで、private のリポ `acme\/a` と public のリポ `acme\/b` がある$/u, function (this: World) {
  stateOf(this).rules.push(organizationPlan('free'), ...repositoryWithoutKeys('acme/a'), ...repositoryWithoutKeys('acme/b', 'public'))
})

Given('利用者の gh のログインが組織 acme の owner で、`PECOT_WORKFLOW_APP_*` はどこにも登録されていない', function (this: World) {
  stateOf(this).rules.push(membership('admin', ALL_SCOPES), ...registration('/orgs/acme'), ...organizationWithoutKeys(), conversion('acme'))
})

Given(/^組織 acme が GitHub Free のプランで、private のリポ `acme\/a` に `PECOT_WORKFLOW_APP_\*` が登録されていない$/u, function (this: World) {
  stateOf(this).rules.push(organizationPlan('free'), ...repositoryWithoutKeys('acme/a'), conversion('acme'))
})

Given('組織 acme には、別の App の `PECOT_WORKFLOW_APP_CLIENT_ID` が登録されている', function (this: World) {
  stateOf(this).rules.push(organizationVariable(200))
})

Given('利用者の gh のログインが組織 acme の owner で、トークンに `admin:org` のスコープが無い', function (this: World) {
  stateOf(this).rules.push(membership('admin', 'repo, workflow'), ...registration('/orgs/acme'))
})

Given(/^組織 acme が有料のプランで、利用者の gh のログインがリポ `acme\/a`・`acme\/b` の admin になっている$/u, function (this: World) {
  stateOf(this).rules.push(...organizationOwner(), repository('acme/a'), repository('acme/b'), conversion('acme'))
})

Given(/^`acme\/a`・`acme\/b` に `PECOT_WORKFLOW_APP_\*` が登録されていない$/u, function (this: World) {
  stateOf(this).rules.push(...['acme/a', 'acme/b'].flatMap(fullName => [...registration(`/repos/${fullName}`), ...repositoryKeys(fullName)]))
})

Given('GitHub が、組織 acme の secret の登録を 403 で拒否する', function (this: World) {
  stateOf(this).overrides.push(rule('PUT', `/orgs/acme/actions/secrets/${PRIVATE_KEY_NAME}`, 403, FORBIDDEN))
})

Given(/^GitHub が、`acme\/a` の secret の登録を 403 で拒否する$/u, function (this: World) {
  stateOf(this).overrides.push(rule('PUT', `/repos/acme/a/actions/secrets/${PRIVATE_KEY_NAME}`, 403, FORBIDDEN))
})

Given('GitHub が、一時コードの交換に 404 を返す', function (this: World) {
  stateOf(this).overrides.push(rule('POST', `/app-manifests/${CODE}/conversions`, 404, NOT_FOUND))
})

Given('MCP のクライアントが、URL の elicitation への対応を宣言していない', function (this: World) {
  stateOf(this).declares = false
})

Given('利用者の gh のログインが、組織 acme の member で、owner ではない', function (this: World) {
  stateOf(this).rules.push(membership('member', ALL_SCOPES))
})

Given('gh のトークンに `admin:org` のスコープが無い', function (this: World) {
  stateOf(this).overrides.push(membership('admin', 'repo, workflow'))
})

Given(/^利用者の gh のログインが、リポ `kohei\/x` の admin ではない$/u, function (this: World) {
  stateOf(this).rules.push(repository('kohei/x', 'private', false), ...repositoryKeys('kohei/x'))
})

Given('組織 acme に、variable `PECOT_WORKFLOW_APP_CLIENT_ID` は無く、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が登録されている', function (this: World) {
  stateOf(this).rules.push(organizationVariable(404), organizationSecret(200), ...repositoryWithoutKeys('acme/a'))
})

Given(/^組織 acme に鍵は無く、リポ `acme\/a` に secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が登録されている$/u, function (this: World) {
  stateOf(this).rules.push(...organizationWithoutKeys(), ...registration('/repos/acme/a'), repository('acme/a'), ...repositoryKeys('acme/a', { secret: true }))
})

Given(/^利用者の gh のログインがリポ `kohei\/x` の admin で、`kohei\/x` に variable `PECOT_WORKFLOW_APP_CLIENT_ID` が登録されている$/u, function (this: World) {
  stateOf(this).rules.push(...registration('/repos/kohei/x'), repository('kohei/x'), ...repositoryKeys('kohei/x', { variable: true }), conversion('kohei'))
})

When('クライアントが次の入力で `app_create` を呼び出す', async function (this: World, input: string) {
  await callAppCreate(this, input)
})

When('エージェントが `app_create` を次の入力で 1 回ずつ呼び出す', async function (this: World, inputs: string) {
  for (const input of inputs.split('\n')) await callAppCreate(this, input)
})

When('エージェントが次の入力で `app_create` を呼び出し、利用者が URL を開くことを拒否する', async function (this: World, input: string) {
  stateOf(this).declares = true
  await callAppCreate(this, input, declines)
})

When('エージェントが次の入力で `app_create` を呼び出し、利用者が作成画面を開き、App を作成せずに Claude Code で続行し、URL の提示から 10 分を経過する', async function (this: World, input: string) {
  stateOf(this).declares = true
  await callAppCreateUntilTimeout(this, input)
})

When('エージェントが次の入力で `app_create` を呼び出し、作成画面に送信した値と異なる `state` のリダイレクトが、ブラウザから届く', async function (this: World, input: string) {
  stateOf(this).declares = true
  await callAppCreate(this, input, forgesState)
})

Then(/^利用者が開いた作成画面の URL が、クエリを除いて `([^`]+)` になる$/u, function (this: World, expected: string) {
  const pages = stateOf(this).pages.map(page => `${page.origin}${page.pathname}`)
  if (JSON.stringify(pages) !== JSON.stringify([expected])) throw new Error(`作成画面の URL が ${expected} でない: ${JSON.stringify(pages)}`)
})

Then(/^結果の `app` の `html_url` が `([^`]+)` になる$/u, function (this: World, expected: string) {
  const { app } = resultOf(this).structuredContent
  if (app?.html_url !== expected) throw new Error(`html_url が ${expected} でない: ${JSON.stringify(app)}`)
})

Then(/^結果の `install_url` が `([^`]+)` になる$/u, function (this: World, expected: string) {
  const { install_url: installUrl } = resultOf(this).structuredContent
  if (installUrl !== expected) throw new Error(`install_url が ${expected} でない: ${String(installUrl)}`)
})

Then(/^組織 acme の Actions に鍵が登録され、その鍵の公開先が `acme\/b` だけになる$/u, function (this: World) {
  checkKeyPair(this, '/orgs/acme')
  checkSharedWith(this, ['acme/b'])
})

Then(/^`acme\/a` の Actions に鍵が登録される$/u, function (this: World) {
  checkKeyPair(this, '/repos/acme/a')
})

Then(/^結果の `registered` が、組織とリポ `acme\/a` の 2 件になる$/u, function (this: World) {
  checkRegistered(this, [['organization', ['acme/b']], ['repository', ['acme/a']]])
})

Then('結果の `registered` が、組織 acme の 1 件になる', function (this: World) {
  checkRegistered(this, [['organization', ['acme/b']]])
})

Then(/^`acme\/a` の Actions に鍵が登録され、組織 acme の鍵は変更されない$/u, function (this: World) {
  checkKeyPair(this, '/repos/acme/a')
  checkNoRegistration(this, '/orgs/')
})

Then(/^`acme\/a` と `acme\/b` の Actions に、鍵が 1 組ずつ登録される$/u, function (this: World) {
  checkKeyPair(this, '/repos/acme/a')
  checkKeyPair(this, '/repos/acme/b')
})

Then('組織 acme の Actions に、鍵は登録されない', function (this: World) {
  checkNoRegistration(this, '/orgs/')
})

Then('結果に App の秘密鍵が含まれない', function (this: World) {
  checkNoPrivateKey(resultOf(this))
})

Then('GitHub に送信される値は、暗号化されていない秘密鍵を含まない', function (this: World) {
  if (registrations(this).length === 0) throw new Error('GitHub に鍵を送信していない')
  checkNoPrivateKey(stateOf(this).github?.requests())
})

Then('secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` に登録される値を、登録先の鍵で復号すると、App の秘密鍵と一致する', function (this: World) {
  const { keyPair } = stateOf(this)
  const secret = registrations(this).find(each => each.kind === 'secret')
  if (keyPair === undefined || secret === undefined) throw new Error('secret が登録されていない')
  const sealed = sodium.from_base64(String(secret.body['encrypted_value']), sodium.base64_variants.ORIGINAL)
  if (sodium.to_string(sodium.crypto_box_seal_open(sealed, keyPair.publicKey, keyPair.privateKey)) !== PRIVATE_KEY) throw new Error('復号した値が App の秘密鍵と一致しない')
})

Then('結果の `isError` が true で、結果に App の秘密鍵が含まれない', function (this: World) {
  checkIsError(resultOf(this))
  checkNoPrivateKey(resultOf(this))
})

Then(/^結果の `isError` が true で、`kind` が `([^`]+)`、問題の `code` が `([^`]+)` になる$/u, function (this: World, kind: string, code: string) {
  checkIsError(resultOf(this))
  checkKindAndCode(resultOf(this), kind, code)
})

Then(/^どちらの結果も `isError` が true で、`kind` が `([^`]+)`、問題の `code` が `([^`]+)` になる$/u, function (this: World, kind: string, code: string) {
  const { results } = stateOf(this)
  if (results.length !== 2) throw new Error(`結果が 2 件でない: ${JSON.stringify(results)}`)
  for (const result of results) {
    checkIsError(result)
    checkKindAndCode(result, kind, code)
  }
})

Then('作成画面の URL は提示されない', function (this: World) {
  checkNoUrl(this)
})

Then(/^作成画面の URL は提示されず、結果の `kind` が `([^`]+)`、問題の `code` が `([^`]+)` になる$/u, function (this: World, kind: string, code: string) {
  checkNoUrl(this)
  checkKindAndCode(resultOf(this), kind, code)
})

Then(/^鍵は登録されず、結果の `kind` が `([^`]+)`、問題の `code` が `([^`]+)` になる$/u, function (this: World, kind: string, code: string) {
  checkNoRegistration(this)
  checkKindAndCode(resultOf(this), kind, code)
})

Then('一時コードは App の鍵に交換されず、鍵は登録されない', function (this: World) {
  const exchanged = (stateOf(this).github?.requests() ?? []).filter(request => request.type === 'rest' && request.path.startsWith('/app-manifests/'))
  if (exchanged.length > 0) throw new Error(`一時コードを交換している: ${JSON.stringify(exchanged)}`)
  checkNoRegistration(this)
})

Then(/^結果の `kind` が `([^`]+)`、問題の `code` が `([^`]+)` になる$/u, function (this: World, kind: string, code: string) {
  checkKindAndCode(resultOf(this), kind, code)
})

// 案内の文ごとの、英語の message に含まれる語句
const MESSAGES: ReadonlyMap<string, readonly string[]> = new Map([
  ['Claude Code のセッションで `app_create` を呼び出すことが記載される', ['app_create', 'in a Claude Code session']],
  ['同じ owner のリポを `owner/repo` の形式で 1 つ以上指定することが記載される', ['one or more repositories in the form owner/repo, all with the same owner']],
  ['組織の owner に `app_create` の呼び出しを依頼することが記載される', ['ask an owner of the organization to call app_create']],
  ['`gh auth refresh -s admin:org` の実行が記載される', ['gh auth refresh -s admin:org']],
  ['`kohei/x` の admin に `app_create` の呼び出しを依頼することが記載される', ['kohei/x', 'ask an admin of the repository to call app_create']],
  ['使用していない `PECOT_WORKFLOW_APP_*` を組織から削除して、`app_create` をもう一度呼び出すことが記載される', ['not in use', `delete ${CLIENT_ID_NAME} and ${PRIVATE_KEY_NAME}`, 'Actions of the organization', 'call app_create again']],
  ['リポの鍵が組織の鍵より優先されることと、リポの鍵の削除が記載される', ['take precedence over the keys of the organization', 'delete them']],
  ['`repos` からの `kohei/x` の除外と、`kohei/x` の鍵の削除が記載される', ['kohei/x', 'leave the repository out of repos', `delete ${CLIENT_ID_NAME} and ${PRIVATE_KEY_NAME}`]],
  ['`app_create` をもう一度呼び出し、作成画面を開くことが記載される', ['app_create', 'again', 'open the page']],
  ['App を削除する設定画面 `https://github.com/organizations/acme/settings/apps` が記載される', ['delete', 'https://github.com/organizations/acme/settings/apps,']],
  ['App の client ID と、鍵を登録するリポ `acme/a` が記載される', [CLIENT_ID, 'the repository acme/a']],
])

Then(/^問題の `message` に、((?!秘密鍵を作成し直す).+)$/u, function (this: World, text: string) {
  const fragments = MESSAGES.get(text)
  if (fragments === undefined) throw new Error(`message の語句の表に無い: ${text}`)
  checkMessages(this, fragments)
})

Then('問題の `message` に、秘密鍵を作成し直す次の設定画面が記載される', function (this: World, url: string) {
  checkMessages(this, [`generate a new private key in ${url},`])
})

Then(/^組織 acme とリポ `acme\/a` の Actions に、鍵は登録されない$/u, function (this: World) {
  checkNoRegistration(this)
})

Given('テスト環境のリポの Actions に、`PECOT_WORKFLOW_APP_*` が登録されていない', async function (this: AssertWorld) {
  const state = stateOf(this)
  const fullName = temporaryRepository()
  this.afterScenario.push(async () => {
    await deleteRepositoryKeys(fullName, KEY_NAMES)
  })
  await deleteRepositoryKeys(fullName, KEY_NAMES)
  state.relay = await startGithubRelay(fullName, KEY_NAMES, CODE)
  useApi(state, state.relay.url)
})

Given('GitHub の作成画面で App を作成すると、GitHub がテスト用の App の鍵を返す', function (this: World) {
  stateOf(this).relay?.convertTo({ ...convertedApp('pecotcraft'), slug: TEST_APP, html_url: `https://github.com/apps/${TEST_APP}` })
})

When('エージェントが次の入力で `app_create` を呼び出し、無効な一時コードのリダイレクトが、ブラウザから届く', async function (this: World, input: string) {
  stateOf(this).declares = true
  await callAppCreate(this, input)
})

Then('テスト環境のリポの Actions に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が登録される', async function (this: World) {
  const keys = await readRepositoryKeys(temporaryRepository(), KEY_NAMES)
  if (!keys.hasSecret) throw new Error(`secret が登録されていない: ${JSON.stringify(stateOf(this).results)}`)
})

Then('テスト環境のリポの Actions に、App の client ID を値に持つ variable `PECOT_WORKFLOW_APP_CLIENT_ID` が登録される', async function (this: World) {
  const { variable } = await readRepositoryKeys(temporaryRepository(), KEY_NAMES)
  if (variable !== CLIENT_ID) throw new Error(`variable が client ID の値で登録されていない: ${String(variable)}`)
})

Then('テスト環境のリポの Actions に、鍵は登録されない', async function (this: World) {
  const keys = await readRepositoryKeys(temporaryRepository(), KEY_NAMES)
  if (keys.hasSecret || keys.variable !== undefined) throw new Error(`鍵が登録されている: ${JSON.stringify(keys)}`)
})

After(async function (this: World) {
  const state = stateOf(this)
  state.restore?.()
  await state.github?.close()
  await state.relay?.close()
  if (state.bin !== '') rmSync(state.bin, { recursive: true, force: true })
})
