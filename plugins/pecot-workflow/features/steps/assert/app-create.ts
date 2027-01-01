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

import type { AssertWorld } from '../../../../../tools/scenario-runs/src/cucumber/assert/world.js'
import { installFakeExecutable } from '../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { requireInterval } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/request-interval.js'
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

const MANIFEST = z.looseObject({ name: z.string(), redirect_url: z.string(), public: z.boolean(), default_permissions: z.record(z.string(), z.string()) })
const PROBLEMS = z.array(z.looseObject({ code: z.string(), message: z.string() }))
const NAMES = z.array(z.string())
const REGISTERED = z.array(z.looseObject({ target: z.string(), repositories: NAMES, variables: NAMES, secrets: NAMES }))
const APP = z.looseObject({ html_url: z.string() })
const STRUCTURED = z.looseObject({ kind: z.string().optional(), detail: z.string().optional(), app: APP.optional(), install_url: z.string().optional(), problems: PROBLEMS.optional(), registered: REGISTERED.optional() })
const RESULT = z.looseObject({ isError: z.boolean().optional(), structuredContent: STRUCTURED })

type Result = z.infer<typeof RESULT>

interface AppCreateState {
  rules: ResponseRule[]
  // rules より先に当てる応答
  overrides: ResponseRule[]
  // MCP のクライアントが、URL の elicitation に対応しているか
  declares: boolean
  isLoggedIn: boolean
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
  const created: AppCreateState = { rules: [], overrides: [], declares: true, isLoggedIn: true, manifests: [], pages: [], elicitations: 0, results: [], keyPair: undefined, github: undefined, relay: undefined, isBuiltServer: false, bin: '', restore: undefined }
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
  return [membership('admin', ALL_SCOPES), ...registration('/orgs/acme'), conversion('acme')]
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
  const [login = ''] = fullName.split('/', 1)
  const owner = { login, type: login === 'acme' ? 'Organization' : 'User' }
  return rule('GET', `/repos/${fullName}`, 200, { id: idOf(fullName), full_name: fullName, owner, visibility, private: visibility === 'private', permissions: { admin: isAdmin } })
}

function repositoryKeys(fullName: string, registered: { readonly variable?: boolean, readonly secret?: boolean } = {}): readonly ResponseRule[] {
  return [
    rule('GET', `/repos/${fullName}/actions/variables/${CLIENT_ID_NAME}`, registered.variable === true ? 200 : 404, registered.variable === true ? { name: CLIENT_ID_NAME, value: 'Iv23old' } : NOT_FOUND),
    rule('GET', `/repos/${fullName}/actions/secrets/${PRIVATE_KEY_NAME}`, registered.secret === true ? 200 : 404, registered.secret === true ? { name: PRIVATE_KEY_NAME } : NOT_FOUND),
  ]
}

function repositoryWithoutKeys(fullName: string): readonly ResponseRule[] {
  return [...registration(`/repos/${fullName}`), repository(fullName), ...repositoryKeys(fullName)]
}

function convertedApp(owner: string, slug = `pecot-workflow-${owner}`): Readonly<Record<string, unknown>> {
  return { id: 7, slug, html_url: `https://github.com/apps/${slug}`, client_id: CLIENT_ID, client_secret: 'client-secret', pem: PRIVATE_KEY, owner: { login: owner } }
}

function conversion(owner: string, slug?: string): ResponseRule {
  return rule('POST', `/app-manifests/${CODE}/conversions`, 201, convertedApp(owner, slug))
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

// App を作成した後に、Claude Code の画面で続行を拒否する
const declinesAfterCreating: User = async (state, url) => {
  await createsApp(state, url)
  return { action: 'decline' }
}

async function setUpFakes(state: AppCreateState): Promise<void> {
  await sodium.ready
  state.keyPair = sodium.crypto_box_keypair()
  const key = sodium.to_base64(state.keyPair.publicKey, sodium.base64_variants.ORIGINAL)
  const publicKeys = ['/orgs/acme', '/repos/acme/a', '/repos/acme/b', '/repos/kohei/x'].map(scope => rule('GET', `${scope}/actions/secrets/public-key`, 200, { key_id: 'key-1', key }))
  state.github = await startFakeGithub([...state.overrides, ...state.rules, organizationPlan('team'), repository('acme/a'), repository('acme/b'), ...publicKeys])
  state.bin = mkdtempSync(path.join(tmpdir(), 'pecot-app-create-bin-'))
  installFakeExecutable(state.bin, 'gh', state.isLoggedIn ? 'echo gho_faketoken\n' : 'exit 1\n')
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
async function callAppCreate(world: World, input: Readonly<Record<string, unknown>>, user: User = createsApp): Promise<void> {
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
    const raw = await client.callTool({ name: 'app_create', arguments: input }, { timeout: REQUEST_TIMEOUT })
    world.attach(JSON.stringify(raw, undefined, 2), { mediaType: 'application/json', fileName: 'app_create の結果' })
    state.results.push(RESULT.parse(raw))
    await checkOutputSchema(client, raw.structuredContent)
  }
  finally {
    await disconnect()
  }
}

// 作成画面を開いた後に、URL の提示から 10 分までタイマーを進める。先に進めると、作成画面のサーバが停止する
async function callAppCreateUntilTimeout(world: World, input: Readonly<Record<string, unknown>>): Promise<void> {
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

// 登録先の Actions に、secret と variable の要求が届く
function scopeOf(target: string): string {
  return target.startsWith('組織') ? '/orgs/acme' : `/repos/${repositoriesIn(target).join('')}`
}

// 文に記載したリポジトリを使用する App の、app_create の入力
function inputFor(repositories: string, options: Readonly<Record<string, string>> = {}): Readonly<Record<string, unknown>> {
  const repos = Array.from(repositories.matchAll(/`([^`]+)`/gu), match => match[1])
  return { repos, ...options }
}

function temporaryRepositoryInput(): Readonly<Record<string, unknown>> {
  return { repos: [temporaryRepository()], registration: 'repository' }
}

Before({ tags: '@system or @system-integration', name: 'app_create を build したサーバで呼び出す' }, function (this: World) {
  stateOf(this).isBuiltServer = true
})

Given('MCP のクライアントが、URL の elicitation に対応していない', function (this: World) {
  stateOf(this).declares = false
})

// 利用者の権限と組織のプラン

Given('利用者が、`gh` にログインしていない', function (this: World) {
  stateOf(this).isLoggedIn = false
})

Given(/^利用者が、ブラウザで GitHub の `([\w-]+)` にログインしている$/u, function (this: World, login: string) {
  stateOf(this).overrides.push(conversion(login))
})

Given('利用者が、組織 acme の owner になっている', function (this: World) {
  stateOf(this).rules.push(...organizationOwner())
})

Given('利用者が、組織 acme の owner でない member になっている', function (this: World) {
  stateOf(this).rules.push(membership('member', ALL_SCOPES))
})

Given('利用者の `gh` のトークンに、`admin:org` のスコープが無い', function (this: World) {
  stateOf(this).overrides.push(membership('admin', 'repo, workflow'))
})

Given(/^利用者が、(`[^、]+`) の admin になっている$/u, function (this: World, repositories: string) {
  const state = stateOf(this)
  for (const fullName of repositoriesIn(repositories)) state.rules.push(repository(fullName), conversion(fullName.split('/', 1)[0] ?? ''))
})

Given('利用者が、`kohei\\/x` の admin でない', function (this: World) {
  stateOf(this).rules.push(repository('kohei/x', 'private', false), ...repositoryKeys('kohei/x'))
})

Given(/^組織 acme が、(GitHub Free |有料)のプランになっている$/u, function (this: World, plan: string) {
  stateOf(this).overrides.push(organizationPlan(plan === '有料' ? 'team' : 'free'))
})

Given(/^組織 acme に、(private|public) のリポジトリ `(acme\/[ab])` がある$/u, function (this: World, visibility: string, fullName: string) {
  stateOf(this).overrides.push(repository(fullName, visibility))
})

Given('組織 acme に、リポジトリ `acme\\/typo` が無い', function (this: World) {
  stateOf(this).rules.push(rule('GET', '/repos/acme/typo', 404, NOT_FOUND), ...organizationWithoutKeys(), ...repositoryKeys('acme/typo'))
})

// 登録済みの鍵

Given('組織 acme に、App の鍵が 1 組登録されている', function (this: World) {
  stateOf(this).rules.push(organizationVariable(200), organizationSecret(200))
})

Given(/^((?:組織 acme|`).*) に、`PECOT_WORKFLOW_APP_\*` が登録されていない$/u, function (this: World, targets: string) {
  const { rules } = stateOf(this)
  if (targets.startsWith('組織 acme')) rules.push(...organizationWithoutKeys())
  rules.push(...repositoriesIn(targets).flatMap(fullName => repositoryWithoutKeys(fullName)))
})

Given(/^組織 acme に、(?:別の App の )?variable `PECOT_WORKFLOW_APP_CLIENT_ID` が登録されている$/u, function (this: World) {
  stateOf(this).rules.push(organizationVariable(200))
})

Given('組織 acme に、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` だけが登録されている', function (this: World) {
  stateOf(this).rules.push(organizationVariable(404), organizationSecret(200), ...repositoryWithoutKeys('acme/a'))
})

Given(/^`([\w.-]+\/[\w.-]+)` に、(secret|variable) `PECOT_WORKFLOW_APP_(?:PRIVATE_KEY|CLIENT_ID)` だけが登録されている$/u, function (this: World, fullName: string, kind: string) {
  stateOf(this).rules.push(...registration(`/repos/${fullName}`), repository(fullName), ...repositoryKeys(fullName, { [kind]: true }))
})

// GitHub の応答

Given(/^GitHub が、(組織 acme|`acme\/a`) の secret の登録を拒否する$/u, function (this: World, target: string) {
  stateOf(this).overrides.push(rule('PUT', `${scopeOf(target)}/actions/secrets/${PRIVATE_KEY_NAME}`, 403, FORBIDDEN))
})

Given('GitHub が、`acme\\/a` への App の秘密鍵の登録の 1 回目の要求だけを、502 のエラーで拒否する', function (this: World) {
  stateOf(this).overrides.push({ ...rule('PUT', `/repos/acme/a/actions/secrets/${PRIVATE_KEY_NAME}`, 502, { message: 'Server Error' }), times: 1 })
})

Given('利用者が、GitHub の作成画面で、`acme\\/a` のワークフロー用の App を作成した', function (this: World) {
  // app_create が URL を提示すると、createsApp が作成画面を開いて App を作成する
  stateOf(this).rules.push(...registration('/repos/acme/a'), ...repositoryKeys('acme/a'), conversion('acme'))
})

Given('GitHub が、一時コードの交換を拒否する', function (this: World) {
  stateOf(this).overrides.push(rule('POST', `/app-manifests/${CODE}/conversions`, 404, NOT_FOUND))
})

When(/^利用者が、(?:App の名前を指定せずに、)?(`[^、]+`) で使用する App を、GitHub の作成画面で作成する$/u, async function (this: World, repositories: string) {
  await callAppCreate(this, inputFor(repositories))
})

When(/^利用者が、App の名前に `([\w-]+)` を指定して、(`[\w./-]+`) で使用する App を、GitHub の作成画面で作成する$/u, async function (this: World, name: string, repositories: string) {
  await callAppCreate(this, inputFor(repositories, { name }))
})

When(/^利用者が、鍵の登録先に(組織|リポジトリ)を指定して、(`[^、]+`) で使用する App を、GitHub の作成画面で作成する$/u, async function (this: World, target: string, repositories: string) {
  await callAppCreate(this, inputFor(repositories, { registration: target === '組織' ? 'organization' : 'repository' }))
})

When('`app_create` が、App の鍵を登録する', async function (this: World) {
  await callAppCreate(this, inputFor('`acme/a`', { registration: 'repository' }))
})

When('利用者が、`acme\\/a` で使用する App の名前を、GitHub の作成画面で `acme-bot` に変更して作成する', async function (this: World) {
  stateOf(this).overrides.push(conversion('acme', 'acme-bot'))
  await callAppCreate(this, inputFor('`acme/a`'))
})

When('利用者が、`acme\\/a` で使用する App を作成した後に、Claude Code の画面で続行を拒否する', async function (this: World) {
  await callAppCreate(this, inputFor('`acme/a`'), declinesAfterCreating)
})

When(/^エージェントが、(`acme\/a` と owner の無い `b`|`[\w.-]+\/[\w.-]+`) で使用する App の作成を開始する$/u, async function (this: World, repositories: string) {
  await callAppCreate(this, inputFor(repositories))
})

When('エージェントが、リポジトリを指定せずに、App の作成を開始する', async function (this: World) {
  await callAppCreate(this, inputFor(''))
})

When('利用者が、`acme\\/a` で使用する App の作成画面を開くことを拒否する', async function (this: World) {
  await callAppCreate(this, inputFor('`acme/a`'), declines)
})

When('利用者が、`acme\\/a` で使用する App の作成画面を開き、App を作成しないまま 10 分を経過する', async function (this: World) {
  await callAppCreateUntilTimeout(this, inputFor('`acme/a`'))
})

When('ブラウザが、`acme\\/a` で使用する App の作成に、別の作成画面からのリダイレクトを送信する', async function (this: World) {
  await callAppCreate(this, inputFor('`acme/a`'), forgesState)
})

// 作成画面と App

Then('作成画面の URL が、利用者に提示されない', function (this: World) {
  const { elicitations } = stateOf(this)
  if (elicitations !== 0) throw new Error(`URL を ${String(elicitations)} 回提示した`)
})

Then(/^作成画面の URL が、`(https:[^`]+)` になる$/u, function (this: World, expected: string) {
  const pages = stateOf(this).pages.map(page => `${page.origin}${page.pathname}`)
  if (JSON.stringify(pages) !== JSON.stringify([expected])) throw new Error(`作成画面の URL が ${expected} でない: ${JSON.stringify(pages)}`)
})

// 作成される App の権限は、作成画面に送信する manifest で決まる
function permissionsOf(world: World): Readonly<Record<string, string>> {
  const [manifest] = stateOf(world).manifests
  if (manifest === undefined) throw new Error('作成画面に manifest を送信していない')
  return manifest.default_permissions
}

const PERMISSION_KEYS = new Map([['Contents', 'contents'], ['Projects', 'organization_projects'], ['Issues', 'issues'], ['Pull requests', 'pull_requests'], ['Secrets', 'secrets'], ['Variables', 'actions_variables']])

Then(/^作成される App の (.+) の権限が、読み取り(と書き込み|だけ)になる$/u, function (this: World, labels: string, access: string) {
  const permissions = new Map(Object.entries(permissionsOf(this)))
  const expected = access === 'だけ' ? 'read' : 'write'
  for (const label of labels.split(/ と |・/u)) {
    const actual = permissions.get(PERMISSION_KEYS.get(label) ?? '')
    if (actual !== expected) throw new Error(`${label} の権限が ${expected} でない: ${String(actual)}`)
  }
})

Then('作成される App に、GitHub がすべての App に付与する Metadata を除いて、ほかの権限が設定されない', function (this: World) {
  const known = new Set([...PERMISSION_KEYS.values(), 'metadata'])
  const others = Object.keys(permissionsOf(this)).filter(key => !known.has(key))
  if (others.length > 0) throw new Error(`ほかの権限が設定されている: ${JSON.stringify(others)}`)
})

Then('作成される App をインストールできるアカウントが、App の owner だけになる', function (this: World) {
  const [manifest] = stateOf(this).manifests
  if (manifest?.public !== false) throw new Error(`App が公開される: ${JSON.stringify(manifest)}`)
})

Then(/^GitHub の作成画面の App の名前が、`([\w-]+)` になる$/u, function (this: World, name: string) {
  const names = stateOf(this).manifests.map(manifest => manifest.name)
  if (names.length !== 1 || names[0] !== name) throw new Error(`manifest の name が ${name} でない: ${JSON.stringify(names)}`)
})

Then(/^作成した App の URL として、`(https:[^`]+)` が返される$/u, function (this: World, expected: string) {
  const { app } = resultOf(this).structuredContent
  if (app?.html_url !== expected) throw new Error(`html_url が ${expected} でない: ${JSON.stringify(app)}`)
})

Then(/^App をインストールする URL として、`(https:[^`]+)` が返される$/u, function (this: World, expected: string) {
  const { install_url: installUrl } = resultOf(this).structuredContent
  if (installUrl !== expected) throw new Error(`install_url が ${expected} でない: ${String(installUrl)}`)
})

// 鍵の登録

Then(/^(組織 acme|`[\w.-]+\/[\w.-]+`) に、(secret|variable) `([A-Z_]+)` が 1 つ登録される$/u, function (this: World, target: string, kind: string, name: string) {
  const found = registrations(this).filter(each => each.kind === kind && each.scope === scopeOf(target))
  if (found.length !== 1 || found[0]?.name !== name) throw new Error(`${target} の ${kind} ${name} が 1 つでない: ${JSON.stringify(registrations(this))}`)
})

Then(/^(組織 acme|`[\w.-]+\/[\w.-]+`) に、App の鍵が 1 組登録される$/u, function (this: World, target: string) {
  checkKeyPair(this, scopeOf(target))
})

Then('`acme\\/a` に、App の鍵が登録される', function (this: World) {
  const statuses = stateOf(this).github?.statuses() ?? []
  const requests = stateOf(this).github?.requests() ?? []
  const registered = requests.filter((_, index) => statuses.at(index) === 201).map(request => request.type === 'rest' ? `${request.method} ${request.path}` : '')
  for (const expected of [`PUT /repos/acme/a/actions/secrets/${PRIVATE_KEY_NAME}`, 'POST /repos/acme/a/actions/variables']) {
    if (!registered.includes(expected)) throw new Error(`${expected} が成功していない: ${registered.join(' / ')}`)
  }
  checkRegistered(this, [['repository', ['acme/a']]])
})

Then(/^(組織 acme|`[\w.-]+\/[\w.-]+`) に、App の鍵が登録されない$/u, function (this: World, target: string) {
  checkNoRegistration(this, scopeOf(target))
})

Then('組織とリポジトリに、App の鍵が登録されない', function (this: World) {
  checkNoRegistration(this)
})

Then(/^組織 acme の鍵の公開先が、(.+) になる$/u, function (this: World, repositories: string) {
  checkSharedWith(this, repositoriesIn(repositories))
})

Then('鍵の登録先が、1 件返される', function (this: World) {
  const registered = resultOf(this).structuredContent.registered ?? []
  if (registered.length !== 1) throw new Error(`registered が 1 件でない: ${JSON.stringify(registered)}`)
})

Then('登録した鍵の名前として、`PECOT_WORKFLOW_APP_CLIENT_ID` と `PECOT_WORKFLOW_APP_PRIVATE_KEY` が返される', function (this: World) {
  const [entry] = resultOf(this).structuredContent.registered ?? []
  if (JSON.stringify([entry?.variables, entry?.secrets]) !== JSON.stringify([[CLIENT_ID_NAME], [PRIVATE_KEY_NAME]])) throw new Error(`registered の名前が違う: ${JSON.stringify(entry)}`)
})

Then('鍵の登録先として、組織 acme と `acme\\/a` が返される', function (this: World) {
  checkRegistered(this, [['organization', ['acme/b']], ['repository', ['acme/a']]])
})

Then('鍵の登録先として、組織 acme だけが返される', function (this: World) {
  checkRegistered(this, [['organization', ['acme/b']]])
})

// 変更の要求の間隔

interface Mutation {
  readonly label: string
  readonly receivedAt: number
}

// GitHub のテストダブルが受けた、GET 以外の要求
function mutations(world: World): readonly Mutation[] {
  const { github } = stateOf(world)
  const timings = github?.timings() ?? []
  return (github?.requests() ?? []).flatMap((request, index): readonly Mutation[] => {
    const timing = timings.at(index)
    return timing === undefined || request.type !== 'rest' || request.method === 'GET' ? [] : [{ label: `${request.method} ${request.path}`, receivedAt: timing.receivedAt }]
  })
}

Then('GitHub が、App の鍵の取得の要求を 1 件受信する', function (this: World) {
  const labels = mutations(this).map(({ label }) => label)
  if (labels.filter(label => label === `POST /app-manifests/${CODE}/conversions`).length !== 1) throw new Error(`App の鍵の取得の要求が 1 件でない: ${labels.join(' / ')}`)
})

Then('GitHub が、secret と variable の登録の要求を、`acme\\/a` と `acme\\/b` で 2 件ずつ受信する', function (this: World) {
  for (const scope of ['/repos/acme/a', '/repos/acme/b']) checkKeyPair(this, scope)
})

Then('{int} 件の要求の間隔が、どれも 1 秒以上になる', function (this: World, count: number) {
  const found = mutations(this)
  if (found.length !== count) throw new Error(`変更の要求が ${String(count)} 件でない: ${found.map(({ label }) => label).join(' / ')}`)
  requireInterval(`${String(count)} 件の要求を受信した時刻の差`, found.map(({ receivedAt }) => receivedAt))
})

// 秘密鍵の扱い

Then('返される結果に、App の秘密鍵が含まれない', function (this: World) {
  checkNoPrivateKey(resultOf(this))
})

Then('GitHub への要求に、暗号化されていない秘密鍵が含まれない', function (this: World) {
  if (registrations(this).length === 0) throw new Error('GitHub に鍵を送信していない')
  checkNoPrivateKey(stateOf(this).github?.requests())
})

Then('登録される secret を復号した値が、App の秘密鍵と一致する', function (this: World) {
  const { keyPair } = stateOf(this)
  const secret = registrations(this).find(each => each.kind === 'secret')
  if (keyPair === undefined || secret === undefined) throw new Error('secret が登録されていない')
  const sealed = sodium.from_base64(String(secret.body['encrypted_value']), sodium.base64_variants.ORIGINAL)
  if (sodium.to_string(sodium.crypto_box_seal_open(sealed, keyPair.publicKey, keyPair.privateKey)) !== PRIVATE_KEY) throw new Error('復号した値が App の秘密鍵と一致しない')
})

// 失敗の理由ごとの、結果の kind と問題の code
const REASONS: Readonly<Record<string, readonly [string, string]>> = {
  'URL の elicitation への未対応': ['preflight-failed', 'elicitation-unsupported'],
  'リポジトリの指定の誤り': ['invalid-input', 'invalid-repos'],
  '権限の不足': ['preflight-failed', 'permission-missing'],
  '登録済みの鍵の存在': ['preflight-failed', 'already-registered'],
  '利用者の拒否': ['aborted', 'declined'],
  '時間切れ': ['other', 'timeout'],
  'リポジトリを読み取れないこと': ['preflight-failed', 'repository-unreadable'],
  '作成画面の不一致': ['other', 'state-mismatch'],
  'App の owner の不一致': ['other', 'owner-mismatch'],
  '一時コードの交換の失敗': ['github-api', 'conversion-failed'],
}

function checkFailure(result: Result, [kind, code]: readonly [string, string]): void {
  const actual = [result.isError, result.structuredContent.kind, (result.structuredContent.problems ?? []).map(problem => problem.code)]
  if (JSON.stringify(actual) !== JSON.stringify([true, kind, [code]])) throw new Error(`kind が ${kind}、code が ${code} の失敗でない: ${JSON.stringify(result)}`)
}

for (const [reason, expected] of Object.entries(REASONS)) {
  Then(`${reason}を理由に、App の作成が失敗する`, function (this: World) {
    checkFailure(resultOf(this), expected)
  })
}

Then('どちらの App の作成も、リポジトリの指定の誤りを理由に失敗する', function (this: World) {
  const { results } = stateOf(this)
  if (results.length !== 2) throw new Error(`結果が 2 件でない: ${JSON.stringify(results)}`)
  for (const result of results) checkFailure(result, ['invalid-input', 'invalid-repos'])
})

Then('App の作成の後に、鍵の登録が失敗する', function (this: World) {
  checkFailure(resultOf(this), ['partial-failure', 'register-failed'])
})

Then('`gh` の認証の失敗を理由に、App の作成が失敗する', function (this: World) {
  const { isError, structuredContent: { kind } } = resultOf(this)
  if (isError !== true || kind !== 'github-auth') throw new Error(`kind が github-auth の失敗でない: ${JSON.stringify(resultOf(this))}`)
})

Then('`gh auth login` を実行するように案内される', function (this: World) {
  const { detail = '' } = resultOf(this).structuredContent
  if (!detail.includes('run gh auth login')) throw new Error(`detail に gh auth login が無い: ${detail}`)
})

Then('エラーが返される', function (this: World) {
  checkFailure(resultOf(this), ['partial-failure', 'register-failed'])
})

// 案内の文ごとの、英語の message に含まれる語句
const MESSAGES: Readonly<Record<string, readonly string[]>> = {
  'Claude Code のセッションで App を作成するように案内される': ['app_create', 'in a Claude Code session'],
  '同じ owner のリポジトリを `owner/repo` の形式で 1 つ以上指定するように案内される': ['one or more repositories in the form owner/repo, all with the same owner'],
  '組織の owner に、App の作成を依頼するように案内される': ['ask an owner of the organization to call app_create'],
  '`gh auth refresh -s admin:org` を実行するように案内される': ['gh auth refresh -s admin:org'],
  '`kohei/x` の admin に、App の作成を依頼するように案内される': ['kohei/x', 'ask an admin of the repository to call app_create'],
  '登録済みの鍵の名前として、`PECOT_WORKFLOW_APP_CLIENT_ID` が返される': [CLIENT_ID_NAME],
  '登録済みの App を、使用するリポジトリにインストールするように案内される': ['install the App on them'],
  '組織の鍵の公開先に、使用するリポジトリを追加するように案内される': ['add them to the repository access'],
  '`acme/typo` の名前と、`gh` のログインの読み取りの権限を確認するように案内される': ['acme/typo', 'check the name', 'the gh login can read'],
  '使用していない鍵を組織から削除して、App をもう一度作成するように案内される': ['not in use', `delete ${CLIENT_ID_NAME} and ${PRIVATE_KEY_NAME}`, 'Actions of the organization', 'call app_create again'],
  'リポジトリの鍵が組織の鍵より優先されることが返される': ['take precedence over the keys of the organization'],
  'リポジトリの鍵を削除するように案内される': ['delete them'],
  '`kohei/x` を App の対象から除外する方法が案内される': ['kohei/x', 'leave the repository out of repos'],
  '`kohei/x` の鍵を削除する方法が案内される': ['kohei/x', `delete ${CLIENT_ID_NAME} and ${PRIVATE_KEY_NAME}`],
  '作成画面をもう一度開くように案内される': ['app_create', 'again', 'open the page'],
  '作成した App を削除する画面として、`https://github.com/organizations/acme/settings/apps` が案内される': ['delete', 'https://github.com/organizations/acme/settings/apps,'],
  '作成した App がある場合に削除する画面として、`https://github.com/organizations/acme/settings/apps` が案内される': ['if you created the App', 'delete it in https://github.com/organizations/acme/settings/apps,'],
  '`kohei-work` の App を削除する画面として、`https://github.com/settings/apps` が案内される': ['kohei-work', 'delete the App in https://github.com/settings/apps,'],
  'ブラウザで `kohei` にログインして、App をもう一度作成するように案内される': ['sign in to GitHub as kohei in the browser', 'call app_create again'],
  '秘密鍵を作成し直す画面として、`https://github.com/organizations/acme/settings/apps/pecot-workflow-acme` が案内される': ['generate a new private key in https://github.com/organizations/acme/settings/apps/pecot-workflow-acme,'],
  '作成した App の client ID が返される': [CLIENT_ID],
  '残りの鍵の登録先として、`acme/a` が案内される': ['the repository acme/a'],
}

for (const [sentence, fragments] of Object.entries(MESSAGES)) {
  Then(sentence.replaceAll('/', String.raw`\/`), function (this: World) {
    const messages = stateOf(this).results.map(result => result.structuredContent.problems?.[0]?.message ?? '')
    const isComplete = messages.length > 0 && messages.every(message => fragments.every(fragment => message.includes(fragment)))
    if (!isComplete) throw new Error(`message に ${JSON.stringify(fragments)} が無い: ${JSON.stringify(messages)}`)
  })
}

// 実物の GitHub のリポジトリ

Given(/^GitHub の(?:組織の)?リポジトリに、`PECOT_WORKFLOW_APP_\*` が登録されていない$/u, async function (this: AssertWorld) {
  const state = stateOf(this)
  const fullName = temporaryRepository()
  this.afterScenario.push(async () => {
    deleteRepositoryKeys(fullName, KEY_NAMES)
    await Promise.resolve()
  })
  deleteRepositoryKeys(fullName, KEY_NAMES)
  state.relay = await startGithubRelay(fullName, KEY_NAMES, CODE)
  useApi(state, state.relay.url)
})

Given('GitHub が、作成した App の鍵を返す', function (this: World) {
  stateOf(this).relay?.convertTo({ ...convertedApp('pecotcraft'), slug: TEST_APP, html_url: `https://github.com/apps/${TEST_APP}` })
})

When(/^利用者が、鍵の登録先にリポジトリを指定して、GitHub の(?:組織の)?リポジトリで使用する App を、GitHub の作成画面で作成する$/u, async function (this: World) {
  await callAppCreate(this, temporaryRepositoryInput())
})

// GitHub が発行していない一時コードを渡すので、GitHub は交換を拒否する
When('ブラウザが、GitHub のリポジトリで使用する App の作成に、無効な一時コードのリダイレクトを送信する', async function (this: World) {
  await callAppCreate(this, temporaryRepositoryInput())
})

// CI が作成する一時的なリポの名前に接尾辞を追加した、GitHub に無いリポ
function missingRepository(): string {
  return `${temporaryRepository()}-missing`
}

Given('GitHub に、指定するリポジトリが無い', async function (this: World) {
  const state = stateOf(this)
  state.relay = await startGithubRelay(missingRepository(), KEY_NAMES, CODE)
  useApi(state, state.relay.url)
})

When('エージェントが、GitHub に無いリポジトリで使用する App の作成を開始する', async function (this: World) {
  await callAppCreate(this, { repos: [missingRepository()] })
})

Then('作成画面の URL が、リポジトリの owner の組織の作成画面になる', function (this: World) {
  const [owner = ''] = temporaryRepository().split('/', 1)
  const pages = stateOf(this).pages.map(page => `${page.origin}${page.pathname}`)
  if (JSON.stringify(pages) !== JSON.stringify([`https://github.com/organizations/${owner}/settings/apps/new`])) throw new Error(`作成画面の URL が ${owner} の組織の画面でない: ${JSON.stringify(pages)}`)
})

Then('GitHub のリポジトリに、secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` が登録される', function (this: World) {
  const keys = readRepositoryKeys(temporaryRepository(), KEY_NAMES)
  if (!keys.hasSecret) throw new Error(`secret が登録されていない: ${JSON.stringify(stateOf(this).results)}`)
})

Then('GitHub のリポジトリの variable `PECOT_WORKFLOW_APP_CLIENT_ID` の値が、App の client ID になる', function (this: World) {
  const { variable } = readRepositoryKeys(temporaryRepository(), KEY_NAMES)
  if (variable !== CLIENT_ID) throw new Error(`variable が client ID の値で登録されていない: ${String(variable)}`)
})

Then('GitHub のリポジトリに、App の鍵が登録されない', function (this: World) {
  const keys = readRepositoryKeys(temporaryRepository(), KEY_NAMES)
  if (keys.hasSecret || keys.variable !== undefined) throw new Error(`鍵が登録されている: ${JSON.stringify(keys)}`)
})

After(async function (this: World) {
  const state = stateOf(this)
  state.restore?.()
  await state.github?.close()
  await state.relay?.close()
  if (state.bin !== '') rmSync(state.bin, { recursive: true, force: true })
})
