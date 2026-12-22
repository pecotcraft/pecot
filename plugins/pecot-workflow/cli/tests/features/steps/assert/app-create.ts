/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World と SDK の型は mutable */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { After, Given, Then, When, type World } from '@cucumber/cucumber'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import type { ElicitResult } from '@modelcontextprotocol/client'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { z } from 'zod'

import { installFakeExecutable, readFakeCalls } from '../../../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { startFakeGithub } from '../../../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, ResponseRule } from '../../../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { TOOLS } from '../../../../src/commands/registry.js'
import { createMcpServer } from '../../../../src/mcp/server.js'

const CLIENT_ID_NAME = 'PECOT_WORKFLOW_APP_CLIENT_ID'
const PRIVATE_KEY_NAME = 'PECOT_WORKFLOW_APP_PRIVATE_KEY'
const CODE = 'temporary-code'
const CLIENT_ID = 'Iv23liClientId'
const PRIVATE_KEY = '-----BEGIN RSA PRIVATE KEY-----\nMIIEtestkey\n-----END RSA PRIVATE KEY-----\n'
const NOT_FOUND = { message: 'Not Found' }
// sealed box の宛先にできる 32 バイトの値。テストダブルは復号しない
const PUBLIC_KEY = Buffer.alloc(32, 7).toString('base64')
const REPOSITORY = /`([\w.-]+\/[\w.-]+)`/gu

const ARGUMENTS = z.record(z.string(), z.unknown())
const MANIFEST = z.looseObject({ name: z.string(), redirect_url: z.string() })
const PROBLEMS = z.array(z.looseObject({ code: z.string(), message: z.string() }))
const NAMES = z.array(z.string())
const REGISTERED = z.array(z.looseObject({ variables: NAMES, secrets: NAMES }))
const STRUCTURED = z.looseObject({ problems: PROBLEMS.optional(), registered: REGISTERED.optional() })
const RESULT = z.looseObject({ isError: z.boolean().optional(), structuredContent: STRUCTURED })

type Result = z.infer<typeof RESULT>

interface AppCreateState {
  rules: ResponseRule[]
  declares: boolean
  manifests: z.infer<typeof MANIFEST>[]
  elicitations: number
  result: Result | undefined
  github: FakeGithub | undefined
  bin: string
  restore: (() => void) | undefined
}

// World は scenario-runs の AssertWorld を共有するので、この step の状態は World ごとの WeakMap で持つ
const STATES = new WeakMap<World, AppCreateState>()

function stateOf(world: World): AppCreateState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: AppCreateState = { rules: [], declares: false, manifests: [], elicitations: 0, result: undefined, github: undefined, bin: '', restore: undefined }
  STATES.set(world, created)
  return created
}

function rule(method: string, path_: string, status: number, body: unknown, headers?: Readonly<Record<string, string>>): ResponseRule {
  return { match: { method, path: path_ }, respond: { status, body, ...headers !== undefined && { headers } }, times: 10 }
}

function organizationOwner(): readonly ResponseRule[] {
  return [
    rule('GET', '/user/memberships/orgs/acme', 200, { role: 'admin', state: 'active', organization: { login: 'acme' } }, { 'x-oauth-scopes': 'admin:org, repo, workflow' }),
    rule('GET', '/orgs/acme', 200, { login: 'acme', plan: { name: 'team' } }),
    ...registration('/orgs/acme'),
  ]
}

function organizationVariable(status: number): ResponseRule {
  return rule('GET', `/orgs/acme/actions/variables/${CLIENT_ID_NAME}`, status, status === 200 ? { name: CLIENT_ID_NAME, value: 'Iv23old', visibility: 'selected' } : NOT_FOUND)
}

function idOf(fullName: string): number {
  return Buffer.from(fullName).reduce((sum, byte) => sum + byte, 0)
}

// 公開鍵を返し、secret と variable の登録を受ける
function registration(scope: string): readonly ResponseRule[] {
  return [
    rule('GET', `${scope}/actions/secrets/public-key`, 200, { key_id: 'key-1', key: PUBLIC_KEY }),
    rule('PUT', `${scope}/actions/secrets/${PRIVATE_KEY_NAME}`, 201, {}),
    rule('POST', `${scope}/actions/variables`, 201, {}),
  ]
}

function repositoryWithoutKeys(fullName: string): readonly ResponseRule[] {
  return [
    ...registration(`/repos/${fullName}`),
    rule('GET', `/repos/${fullName}`, 200, { id: idOf(fullName), full_name: fullName, visibility: 'private', private: true, permissions: { admin: true } }),
    rule('GET', `/repos/${fullName}/actions/variables/${CLIENT_ID_NAME}`, 404, NOT_FOUND),
    rule('GET', `/repos/${fullName}/actions/secrets/${PRIVATE_KEY_NAME}`, 404, NOT_FOUND),
  ]
}

function conversion(owner: string): ResponseRule {
  const slug = `pecot-workflow-${owner}`
  return rule('POST', `/app-manifests/${CODE}/conversions`, 201, { id: 7, slug, html_url: `https://github.com/apps/${slug}`, client_id: CLIENT_ID, client_secret: 'client-secret', pem: PRIVATE_KEY, owner: { login: owner } })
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

// 作成画面で App を作成した後の、GitHub のリダイレクトを送る
async function createApp(state: AppCreateState, url: string): Promise<ElicitResult> {
  const { action, manifest } = await openPage(url)
  state.manifests.push(manifest)
  const target = new URL(manifest.redirect_url)
  target.searchParams.set('code', CODE)
  target.searchParams.set('state', action.searchParams.get('state') ?? '')
  const response = await fetch(target)
  await response.text()
  return { action: 'accept' }
}

async function setUpFakes(state: AppCreateState): Promise<void> {
  state.github = await startFakeGithub(state.rules)
  state.bin = mkdtempSync(path.join(tmpdir(), 'pecot-app-create-bin-'))
  installFakeExecutable(state.bin, 'gh', 'if [ "$1" = auth ] && [ "$2" = token ]; then echo gho_faketoken; exit 0; fi\ncat > /dev/null\nexit 0\n')
  const saved = { path: process.env['PATH'], api: process.env['PECOT_GITHUB_API_URL'] }
  process.env['PATH'] = `${state.bin}${path.delimiter}${saved.path ?? ''}`
  process.env['PECOT_GITHUB_API_URL'] = state.github.url
  state.restore = () => {
    process.env['PATH'] = saved.path
    if (saved.api === undefined) Reflect.deleteProperty(process.env, 'PECOT_GITHUB_API_URL')
    else process.env['PECOT_GITHUB_API_URL'] = saved.api
  }
}

// Claude Code と同じく 2026-07-28 の版でつなぎ、URL の elicitation は作成画面で App を作成する利用者が受ける
async function callAppCreate(world: World, input: string): Promise<void> {
  const state = stateOf(world)
  await setUpFakes(state)
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const handle = serveStdio(() => createMcpServer(TOOLS), { transport: serverTransport })
  const client = new Client({ name: 'test-client', version: '0.0.0' }, { capabilities: state.declares ? { elicitation: { url: {} } } : {}, versionNegotiation: { mode: { pin: '2026-07-28' } } })
  if (state.declares) {
    client.setRequestHandler('elicitation/create', async (request) => {
      state.elicitations += 1
      const { params } = request
      if (params.mode !== 'url') throw new Error(`URL モードでない elicitation です: ${JSON.stringify(params)}`)
      return await createApp(state, params.url)
    })
  }
  await client.connect(clientTransport)
  try {
    const raw = await client.callTool({ name: 'app_create', arguments: ARGUMENTS.parse(JSON.parse(input)) })
    world.attach(JSON.stringify(raw, undefined, 2), { mediaType: 'application/json', fileName: 'app_create の結果' })
    state.result = RESULT.parse(raw)
  }
  finally {
    await client.close()
    await handle.close()
  }
}

function resultOf(world: World): Result {
  const { result } = stateOf(world)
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
  state.rules.push(...organizationOwner(), organizationVariable(404), ...repositoriesIn(repositories).flatMap(fullName => repositoryWithoutKeys(fullName)), conversion('acme'))
})

Given('利用者の Claude Code が URL の elicitation を宣言している', function (this: World) {
  stateOf(this).declares = true
})

Given('組織 acme が有料のプランで、利用者の gh のログインが acme の owner になっている', function (this: World) {
  stateOf(this).rules.push(...organizationOwner(), conversion('acme'))
})

Given(/^組織 acme とリポ (.+) に `PECOT_WORKFLOW_APP_\*` が登録されていない$/u, function (this: World, repositories: string) {
  stateOf(this).rules.push(organizationVariable(404), ...repositoriesIn(repositories).flatMap(fullName => repositoryWithoutKeys(fullName)))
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
  const expected = JSON.stringify(repositoriesIn(repositories).map(fullName => idOf(fullName)))
  const found = registrations(this).filter(each => each.scope === '/orgs/acme')
  if (found.length === 0 || found.some(each => each.body['visibility'] !== 'selected' || JSON.stringify(each.body['selected_repository_ids']) !== expected)) throw new Error(`公開先が ${expected} でない: ${JSON.stringify(found)}`)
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
  const { elicitations } = stateOf(this)
  if (elicitations !== 0) throw new Error(`URL を ${String(elicitations)} 回提示した`)
})

Then('結果の `isError` が true で、`structuredContent` の `problems` が 1 件になる', function (this: World) {
  const result = resultOf(this)
  if (result.isError !== true || (result.structuredContent.problems ?? []).length !== 1) throw new Error(`isError か problems が違う: ${JSON.stringify(result)}`)
})

Then(/^その問題の `code` が `([^`]+)` で、`message` が `([^`]+)` を名指しする$/u, function (this: World, code: string, name: string) {
  const [problem] = resultOf(this).structuredContent.problems ?? []
  if (problem?.code !== code || !problem.message.includes(name)) throw new Error(`問題が ${code} で ${name} を名指ししていない: ${JSON.stringify(problem)}`)
})

After(async function (this: World) {
  const state = stateOf(this)
  state.restore?.()
  await state.github?.close()
  if (state.bin !== '') rmSync(state.bin, { recursive: true, force: true })
})
