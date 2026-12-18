// app_create の振る舞い（PW-APP-CREATE-*）を、2026-07-28 の版でつないだ同じプロセスの MCP のクライアントから呼んで確かめる。
// GitHub はサーバのテストダブル、gh は PATH の先頭のテストダブルで置き換える。ブラウザの操作は、クライアントの elicitation の受け口が代わりに行う。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- SDK の型は mutable */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { InMemoryTransport } from '@modelcontextprotocol/client'
import type { ElicitResult } from '@modelcontextprotocol/client'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { setEnvironment, useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { installFakeExecutable, prependToPath, readFakeCalls } from '../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { startFakeGithub } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, ResponseRule } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { makeTemporaryDirectory } from '../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { TOOLS } from '../../src/commands/registry.js'
import { createMcpServer } from '../../src/mcp/server.js'
import { AttachingClient } from '../_helpers/attaching-client.js'
import { explains } from '../_helpers/explains.js'
import { outputSchemaIssues, toolOutcomeOf } from '../_helpers/mcp-client.js'
import type { ToolOutcome } from '../_helpers/mcp-client.js'
import { givenStep, thenStep, whenStep } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'

useIsolatedEnvironment()

const PRIVATE_KEY = '-----BEGIN RSA PRIVATE KEY-----\nMIIEtestkey\n-----END RSA PRIVATE KEY-----\n'
const PRIVATE_KEY_MARK = 'BEGIN RSA PRIVATE KEY'
const CODE = 'temporary-code'
const CLIENT_ID = 'Iv23liClientId'
const ORGANIZATION_CREATE_URL = 'https://github.com/organizations/acme/settings/apps/new'
const USER_CREATE_URL = 'https://github.com/settings/apps/new'
// タイマーのテストダブルを進めるので、クライアントの要求の期限（既定 60 秒）を長くする
const LONG_REQUEST_TIMEOUT = 24 * 60 * 60 * 1000

function rule(method: string, path_: string, status: number, body: unknown, headers?: Readonly<Record<string, string>>): ResponseRule {
  return { match: { method, path: path_ }, respond: { status, body, ...headers !== undefined && { headers } }, times: 10 }
}

const NOT_FOUND = { message: 'Not Found' }

function organizationOwner(role = 'admin', scopes = 'admin:org, repo, workflow'): ResponseRule {
  return rule('GET', '/user/memberships/orgs/acme', 200, { role, state: 'active', organization: { login: 'acme' } }, { 'x-oauth-scopes': scopes })
}

function organizationVariable(status: number): ResponseRule {
  return rule('GET', '/orgs/acme/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID', status, status === 200 ? { name: 'PECOT_WORKFLOW_APP_CLIENT_ID', value: 'Iv23old', visibility: 'selected' } : NOT_FOUND)
}

function organizationPlan(plan: string): ResponseRule {
  return rule('GET', '/orgs/acme', 200, { login: 'acme', plan: { name: plan } })
}

// リポの Actions の PECOT_WORKFLOW_APP_*。組織の鍵と同じ名前のリポの鍵は、組織の鍵より優先される
function repositoryKeys(fullName: string, secretStatus = 404): readonly ResponseRule[] {
  return [
    rule('GET', `/repos/${fullName}/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID`, 404, NOT_FOUND),
    rule('GET', `/repos/${fullName}/actions/secrets/PECOT_WORKFLOW_APP_PRIVATE_KEY`, secretStatus, secretStatus === 200 ? { name: 'PECOT_WORKFLOW_APP_PRIVATE_KEY' } : NOT_FOUND),
  ]
}

function repository(fullName: string, visibility: string): readonly ResponseRule[] {
  return [
    rule('GET', `/repos/${fullName}`, 200, { full_name: fullName, visibility, private: visibility === 'private', permissions: { admin: true } }),
    ...repositoryKeys(fullName),
  ]
}

function conversion(status = 201): ResponseRule {
  return rule('POST', `/app-manifests/${CODE}/conversions`, status, status === 201
    ? { id: 7, slug: 'pecot-workflow-acme', html_url: 'https://github.com/apps/pecot-workflow-acme', client_id: CLIENT_ID, client_secret: 'client-secret', pem: PRIVATE_KEY, owner: { login: 'acme' } }
    : { message: 'Not Found' })
}

const PAID_ORGANIZATION: readonly ResponseRule[] = [organizationOwner(), organizationVariable(404), organizationPlan('team'), ...repositoryKeys('acme/a'), ...repositoryKeys('acme/b'), conversion()]

interface Visit {
  readonly action: URL
  readonly manifest: Readonly<Record<string, unknown>>
}

type Browser = (url: string) => Promise<ElicitResult>

function decodeAttribute(value: string): string {
  return value.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&#39;', '\'').replaceAll('&amp;', '&')
}

async function openPage(url: string): Promise<Visit> {
  const response = await fetch(url)
  const html = await response.text()
  const action = /<form[^>]*\saction="([^"]*)"/u.exec(html)?.[1]
  const manifest = /<input[^>]*\sname="manifest"[^>]*\svalue="([^"]*)"/u.exec(html)?.[1]
  if (action === undefined || manifest === undefined) throw new Error(`作成画面へ送るフォームを読めません: ${html}`)
  // eslint-disable-next-line no-restricted-syntax -- ページに埋めた manifest の JSON。直後に項目を読むだけ
  return { action: new URL(decodeAttribute(action)), manifest: JSON.parse(decodeAttribute(manifest)) as Readonly<Record<string, unknown>> }
}

// 作成画面で「Create GitHub App」を押した後の、GitHub のリダイレクトを送る
async function redirectBack(visit: Readonly<Visit>, state: string | undefined): Promise<void> {
  const target = new URL(String(visit.manifest['redirect_url']))
  target.searchParams.set('code', CODE)
  target.searchParams.set('state', state ?? visit.action.searchParams.get('state') ?? '')
  const response = await fetch(target)
  await response.text()
}

interface BrowserLog {
  readonly visits: Visit[]
}

function createsApp(log: BrowserLog, forgedState?: string): Browser {
  return async (url) => {
    const visit = await openPage(url)
    log.visits.push(visit)
    await redirectBack(visit, forgedState)
    return { action: 'accept' }
  }
}

const declines: Browser = async () => {
  await Promise.resolve()
  return { action: 'decline' }
}

function leavesPage(log: BrowserLog, onPageOpened: () => void): Browser {
  return async (url) => {
    log.visits.push(await openPage(url))
    onPageOpened()
    return { action: 'accept' }
  }
}

interface Call {
  readonly outcome: ToolOutcome
  readonly raw: Readonly<Record<string, unknown>>
  readonly elicitations: number
}

interface CallOptions {
  /**
  無ければ、クライアントは elicitation の URL モードを宣言しない
  */
  readonly browser?: Browser
  readonly settle?: <T>(pending: Promise<T>) => Promise<T>
}

// Claude Code と同じく 2026-07-28 の版でつなぎ、input_required はクライアントが受けて呼び直す
async function callAppCreate(arguments_: Readonly<Record<string, unknown>>, options: Readonly<CallOptions> = {}): Promise<Call> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const handle = serveStdio(() => createMcpServer(TOOLS), { transport: serverTransport })
  const { browser } = options
  const client = new AttachingClient({ name: 'test-client', version: '0.0.0' }, { capabilities: browser === undefined ? {} : { elicitation: { url: {} } }, versionNegotiation: { mode: { pin: '2026-07-28' } } })
  let elicitations = 0
  if (browser !== undefined) {
    client.setRequestHandler('elicitation/create', async (request) => {
      elicitations += 1
      const { params } = request
      if (params.mode !== 'url') throw new Error(`URL モードでない elicitation です: ${JSON.stringify(params)}`)
      return await browser(params.url)
    })
  }
  await client.connect(clientTransport)
  try {
    const pending = client.callTool({ name: 'app_create', arguments: { ...arguments_ } }, { timeout: LONG_REQUEST_TIMEOUT })
    const raw = await (options.settle === undefined ? pending : options.settle(pending))
    return { outcome: toolOutcomeOf(raw), raw, elicitations }
  }
  finally {
    await client.close()
    await handle.close()
  }
}

interface Fakes {
  readonly github: FakeGithub
  readonly bin: string
}

const opened: FakeGithub[] = []

afterEach(async () => {
  vi.useRealTimers()
  await Promise.all(opened.splice(0).map(async (github) => {
    await github.close()
  }))
})

// gh は、auth token にテスト用のトークンを返し、ほかの呼び出しの標準入力を gh.stdin に追記する
async function setUpFakes(rules: readonly ResponseRule[], failing?: 'secret'): Promise<Fakes> {
  const github = await startFakeGithub(rules)
  opened.push(github)
  const bin = makeTemporaryDirectory('pecot-app-create-bin-')
  const stdinFile = path.join(bin, 'gh.stdin')
  const failure = failing === undefined ? '' : `if [ "$1" = ${failing} ]; then echo 'HTTP 403: Resource not accessible by integration' >&2; exit 1; fi\n`
  installFakeExecutable(bin, 'gh', `if [ "$1" = auth ] && [ "$2" = token ]; then echo gho_faketoken; exit 0; fi\ncat >> '${stdinFile}'\n${failure}exit 0\n`)
  prependToPath(bin)
  setEnvironment({ PECOT_GITHUB_API_URL: github.url })
  return { github, bin }
}

function ghCalls(fakes: Readonly<Fakes>): readonly (readonly string[])[] {
  return readFakeCalls(fakes.bin, 'gh').filter(call => call[0] !== 'auth')
}

function ghStdin(fakes: Readonly<Fakes>): string {
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- gh のテストダブルを置いた一時のディレクトリのファイル
    return readFileSync(path.join(fakes.bin, 'gh.stdin'), 'utf8')
  }
  catch {
    return ''
  }
}

function conversions(fakes: Readonly<Fakes>): number {
  return fakes.github.requests().filter(request => request.type === 'rest' && request.path.startsWith('/app-manifests/')).length
}

function problemsOf(outcome: Readonly<ToolOutcome>): readonly Readonly<Record<string, unknown>>[] {
  const problems = outcome.structured['problems']
  // eslint-disable-next-line no-restricted-syntax -- structuredContent の problems の配列。直後に項目を比べるだけ
  return Array.isArray(problems) ? problems as Readonly<Record<string, unknown>>[] : []
}

function expectProblem(outcome: Readonly<ToolOutcome>, code: string, next: Readonly<RegExp>): void {
  const problems = problemsOf(outcome)
  expect(problems.map(problem => problem['code'])).toEqual([code])
  expect(String(problems[0]?.['message'])).toMatch(next)
}

async function expectMatchesOutputSchema(outcome: Readonly<ToolOutcome>): Promise<void> {
  const listed = await outputSchemaOfAppCreate()
  expect(await outputSchemaIssues(listed, outcome.structured)).toEqual([])
}

async function outputSchemaOfAppCreate(): Promise<Readonly<Record<string, unknown>>> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const server = createMcpServer(TOOLS)
  const client = new AttachingClient({ name: 'test-client', version: '0.0.0' })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  try {
    const { tools } = await client.listTools()
    const schema = tools.find(tool => tool.name === 'app_create')?.outputSchema
    if (schema === undefined) throw new Error('tools/list に app_create の outputSchema がありません')
    return schema
  }
  finally {
    await client.close()
    await server.close()
  }
}

// 作成画面を開き終えてからタイマーのテストダブルを進める。先に 10 分を過ぎると、作成画面のサーバが閉じる
function settleWithFakeTimersAfter(pageOpened: Promise<undefined>): <T>(pending: Promise<T>) => Promise<T> {
  return async <T>(pending: Promise<T>): Promise<T> => {
    const state = { isSettled: false }
    const watched = (async (): Promise<T> => {
      try {
        return await pending
      }
      finally {
        state.isSettled = true
      }
    })()
    await Promise.race([pageOpened, watched])
    await advanceFakeTimersUntil(state)
    return await watched
  }
}

// タイマーのテストダブルを 5 秒ずつ進め、実の setImmediate で I/O に順番を譲る
async function advanceFakeTimersUntil(state: Readonly<{ isSettled: boolean }>): Promise<void> {
  const startedAt = performance.now()
  while (!state.isSettled) {
    if (performance.now() - startedAt > 30_000) throw new Error('app_create がタイマーのテストダブルで終わりませんでした')
    await vi.advanceTimersByTimeAsync(5000)
    await new Promise<void>((resolve) => {
      setImmediate(resolve)
    })
  }
}

function browserFor(kind: StopAfterUrl['browser'], log: BrowserLog, onPageOpened: () => void): Browser {
  switch (kind) {
    case 'declines': {
      return declines
    }
    case 'leaves': {
      return leavesPage(log, onPageOpened)
    }
    case 'forges': {
      return createsApp(log, 'forged-state')
    }
    case 'creates': {
      return createsApp(log)
    }
  }
}

interface StopAfterUrl {
  readonly name: string
  readonly id: string
  readonly code: string
  readonly kind: string
  readonly next: RegExp
  readonly browser: 'declines' | 'leaves' | 'forges' | 'creates'
  readonly failing: 'secret' | undefined
  readonly conversionStatus: number
}

describe('app_create', () => {
  it('組織のリポを渡すと、App を作成し、鍵を組織に 1 組登録して公開先にリポを選ぶ', async (context) => {
    await verifies(context, 'PW-APP-CREATE-01')
    await explains('組織 `acme` の owner が、有料のプランの組織のリポ 2 つを渡した場合のテストです。作成画面で App を作成すると、`gh` で組織の variable と secret を公開先 2 つで 1 回ずつ登録し、結果に App と登録先が入ることを確認します。')
    const log: BrowserLog = { visits: [] }
    const fakes = await givenStep('組織 acme の owner で、組織に PECOT_WORKFLOW_APP_* が無い', async () => await setUpFakes(PAID_ORGANIZATION))
    const call = await whenStep('app_create を呼び、作成画面で App を作成する', async () => await callAppCreate({ repos: ['acme/a', 'acme/b'], owner_type: 'organization' }, { browser: createsApp(log) }))
    await thenStep('組織の作成画面を開き、鍵を組織に登録して、App と登録先を返す', async () => {
      expect(call.outcome.isError).toBe(false)
      expect(`${log.visits[0]?.action.origin ?? ''}${log.visits[0]?.action.pathname ?? ''}`).toBe(ORGANIZATION_CREATE_URL)
      expect(ghCalls(fakes)).toEqual([
        ['secret', 'set', 'PECOT_WORKFLOW_APP_PRIVATE_KEY', '--org', 'acme', '--repos', 'a,b'],
        ['variable', 'set', 'PECOT_WORKFLOW_APP_CLIENT_ID', '--org', 'acme', '--repos', 'a,b', '--body', CLIENT_ID],
      ])
      expect(call.outcome.structured).toMatchObject({
        app: { slug: 'pecot-workflow-acme', html_url: 'https://github.com/apps/pecot-workflow-acme' },
        install_url: 'https://github.com/apps/pecot-workflow-acme/installations/new',
        registered: [{ target: 'organization', repositories: ['acme/a', 'acme/b'], variables: ['PECOT_WORKFLOW_APP_CLIENT_ID'], secrets: ['PECOT_WORKFLOW_APP_PRIVATE_KEY'] }],
        problems: [],
      })
      await expectMatchesOutputSchema(call.outcome)
    })
  })

  it('App を作成しても、秘密鍵を結果と gh の引数に出さず、gh の標準入力で渡す', async (context) => {
    await verifies(context, 'PW-APP-CREATE-02')
    await explains('作成した App の秘密鍵の扱いのテストです。秘密鍵が結果の JSON と `gh` の引数に含まれず、`gh secret set` の標準入力で渡されることを確認します。')
    const log: BrowserLog = { visits: [] }
    const fakes = await givenStep('組織 acme の owner で、組織に PECOT_WORKFLOW_APP_* が無い', async () => await setUpFakes(PAID_ORGANIZATION))
    const call = await whenStep('app_create を呼び、作成画面で App を作成する', async () => await callAppCreate({ repos: ['acme/a'], owner_type: 'organization' }, { browser: createsApp(log) }))
    await thenStep('秘密鍵は結果と引数に無く、標準入力にある', () => {
      expect(call.outcome.isError).toBe(false)
      expect(JSON.stringify(call.raw)).not.toContain(PRIVATE_KEY_MARK)
      expect(JSON.stringify(readFakeCalls(fakes.bin, 'gh'))).not.toContain(PRIVATE_KEY_MARK)
      expect(ghStdin(fakes)).toContain(PRIVATE_KEY)
    })
  })

  it('GitHub Free の組織の private リポは、組織の鍵の公開先にせず、リポに鍵を登録する', async (context) => {
    await verifies(context, 'PW-APP-CREATE-03')
    await explains('GitHub Free の組織で、private のリポ `acme/a` と public のリポ `acme/b` を渡した場合のテストです。`acme/b` だけを組織の鍵の公開先にし、`acme/a` にはリポの鍵を登録することを確認します。')
    const log: BrowserLog = { visits: [] }
    const fakes = await givenStep('組織 acme が GitHub Free で、private の acme/a と public の acme/b がある', async () => await setUpFakes([
      organizationOwner(),
      organizationVariable(404),
      organizationPlan('free'),
      ...repository('acme/a', 'private'),
      ...repository('acme/b', 'public'),
      conversion(),
    ]))
    const call = await whenStep('app_create を呼び、作成画面で App を作成する', async () => await callAppCreate({ repos: ['acme/a', 'acme/b'], owner_type: 'organization' }, { browser: createsApp(log) }))
    await thenStep('acme/b は組織の公開先、acme/a はリポに登録する', () => {
      expect(call.outcome.isError).toBe(false)
      expect(ghCalls(fakes)).toEqual([
        ['secret', 'set', 'PECOT_WORKFLOW_APP_PRIVATE_KEY', '--org', 'acme', '--repos', 'b'],
        ['variable', 'set', 'PECOT_WORKFLOW_APP_CLIENT_ID', '--org', 'acme', '--repos', 'b', '--body', CLIENT_ID],
        ['secret', 'set', 'PECOT_WORKFLOW_APP_PRIVATE_KEY', '--repo', 'acme/a'],
        ['variable', 'set', 'PECOT_WORKFLOW_APP_CLIENT_ID', '--repo', 'acme/a', '--body', CLIENT_ID],
      ])
      expect(call.outcome.structured['registered']).toEqual([
        { target: 'organization', repositories: ['acme/b'], variables: ['PECOT_WORKFLOW_APP_CLIENT_ID'], secrets: ['PECOT_WORKFLOW_APP_PRIVATE_KEY'] },
        { target: 'repository', repositories: ['acme/a'], variables: ['PECOT_WORKFLOW_APP_CLIENT_ID'], secrets: ['PECOT_WORKFLOW_APP_PRIVATE_KEY'] },
      ])
    })
  })

  it('GitHub Free の組織の private リポだけを渡すと、組織の鍵を確かめずに、リポの Actions へ鍵を登録する', async (context) => {
    await verifies(context, 'PW-APP-CREATE-03')
    await explains('GitHub Free の組織で、private のリポ `acme/a` だけを渡した場合のテストです。組織に別の App の鍵があり、gh に `admin:org` が無くても止まらず、`acme/a` にリポの鍵を登録することを確認します。')
    const log: BrowserLog = { visits: [] }
    const fakes = await givenStep('組織 acme が GitHub Free で、組織に別の App の鍵があり、gh に admin:org が無い', async () => await setUpFakes([
      organizationOwner('admin', 'repo, workflow'),
      organizationVariable(200),
      organizationPlan('free'),
      ...repository('acme/a', 'private'),
      conversion(),
    ]))
    const call = await whenStep('app_create を呼び、作成画面で App を作成する', async () => await callAppCreate({ repos: ['acme/a'], owner_type: 'organization' }, { browser: createsApp(log) }))
    await thenStep('組織の鍵で止まらず、acme/a にリポの鍵を登録する', () => {
      expect(call.outcome.isError).toBe(false)
      expect(ghCalls(fakes)).toEqual([
        ['secret', 'set', 'PECOT_WORKFLOW_APP_PRIVATE_KEY', '--repo', 'acme/a'],
        ['variable', 'set', 'PECOT_WORKFLOW_APP_CLIENT_ID', '--repo', 'acme/a', '--body', CLIENT_ID],
      ])
    })
  })

  it('個人のアカウントのリポを渡すと、個人の作成画面を開き、リポに鍵を登録する', async (context) => {
    await verifies(context, 'PW-APP-CREATE-04')
    await explains('個人のアカウント `kohei` のリポ `kohei/x` を渡した場合のテストです。作成画面を `settings/apps/new` で開き、`kohei/x` にリポの鍵を登録することを確認します。')
    const log: BrowserLog = { visits: [] }
    const fakes = await givenStep('個人のアカウントのリポ kohei/x に PECOT_WORKFLOW_APP_* が無い', async () => await setUpFakes([...repository('kohei/x', 'private'), conversion()]))
    const call = await whenStep('app_create を呼び、作成画面で App を作成する', async () => await callAppCreate({ repos: ['kohei/x'], owner_type: 'user' }, { browser: createsApp(log) }))
    await thenStep('個人の作成画面を開き、kohei/x に登録する', async () => {
      expect(call.outcome.isError).toBe(false)
      expect(`${log.visits[0]?.action.origin ?? ''}${log.visits[0]?.action.pathname ?? ''}`).toBe(USER_CREATE_URL)
      expect(log.visits[0]?.manifest).toMatchObject({ name: 'pecot-workflow-kohei' })
      expect(ghCalls(fakes)).toEqual([
        ['secret', 'set', 'PECOT_WORKFLOW_APP_PRIVATE_KEY', '--repo', 'kohei/x'],
        ['variable', 'set', 'PECOT_WORKFLOW_APP_CLIENT_ID', '--repo', 'kohei/x', '--body', CLIENT_ID],
      ])
      await expectMatchesOutputSchema(call.outcome)
    })
  })

  it.for([
    { name: 'クライアントが URL モードを宣言していない', id: 'PW-APP-CREATE-05', code: 'elicitation-unsupported', kind: 'preflight-failed', next: /Claude Code/u, declares: false, repos: ['acme/a'], rules: [] },
    { name: 'repos の持ち主が違う', id: 'PW-APP-CREATE-06', code: 'invalid-repos', kind: 'invalid-input', next: /same owner/u, declares: true, repos: ['acme/a', 'other/b'], rules: [] },
    { name: '組織の owner でない', id: 'PW-APP-CREATE-07', code: 'permission-missing', kind: 'preflight-failed', next: /owner of the organization/u, declares: true, repos: ['acme/a'], rules: [organizationOwner('member')] },
    { name: 'gh に admin:org のスコープが無い', id: 'PW-APP-CREATE-07', code: 'permission-missing', kind: 'preflight-failed', next: /gh auth refresh -s admin:org/u, declares: true, repos: ['acme/a'], rules: [organizationOwner('admin', 'repo, workflow'), organizationPlan('team')] },
    { name: '組織に PECOT_WORKFLOW_APP_CLIENT_ID がある', id: 'PW-APP-CREATE-08', code: 'already-registered', kind: 'preflight-failed', next: /Secrets and variables/u, declares: true, repos: ['acme/a'], rules: [organizationOwner(), organizationVariable(200), organizationPlan('team')] },
    { name: '公開先のリポに PECOT_WORKFLOW_APP_PRIVATE_KEY がある', id: 'PW-APP-CREATE-08', code: 'already-registered', kind: 'preflight-failed', next: /take precedence/u, declares: true, repos: ['acme/a'], rules: [organizationOwner(), organizationVariable(404), organizationPlan('team'), ...repositoryKeys('acme/a', 200)] },
  ])('$name と、App を作成せず、URL も出さずに $code を返す', async ({ name, id, code, kind, next, declares, repos, rules }, context) => {
    await verifies(context, id)
    await explains(`事前の確認で止まる場合のテストです。条件が「${name}」の場合に、作成画面の URL を提示せず、App と鍵を作成せずに \`${code}\` とやり直しの手順を返すことを確認します。`)
    const log: BrowserLog = { visits: [] }
    const fakes = await givenStep(name, async () => await setUpFakes(rules))
    const call = await whenStep('app_create を呼ぶ', async () => await callAppCreate({ repos, owner_type: 'organization' }, declares ? { browser: createsApp(log) } : {}))
    await thenStep(`URL を出さず、problems に ${code} とやり直しの手順が入る`, async () => {
      expect(call.outcome.isError).toBe(true)
      expect(call.elicitations).toBe(0)
      expect(conversions(fakes)).toBe(0)
      expect(ghCalls(fakes)).toEqual([])
      expect(call.outcome.structured['kind']).toBe(kind)
      expectProblem(call.outcome, code, next)
      await expectMatchesOutputSchema(call.outcome)
    })
  })

  it.for<StopAfterUrl>([
    { name: '利用者が URL を開くことを拒否した', id: 'PW-APP-CREATE-09', code: 'declined', kind: 'aborted', next: /app_create/u, browser: 'declines', failing: undefined, conversionStatus: 201 },
    { name: '10 分のうちにリダイレクトが届かない', id: 'PW-APP-CREATE-10', code: 'timeout', kind: 'other', next: /delete/u, browser: 'leaves', failing: undefined, conversionStatus: 201 },
    { name: '/callback の state が一致しない', id: 'PW-APP-CREATE-11', code: 'state-mismatch', kind: 'other', next: /app_create/u, browser: 'forges', failing: undefined, conversionStatus: 201 },
    { name: '一時コードの交換が失敗した', id: 'PW-APP-CREATE-12', code: 'conversion-failed', kind: 'github-api', next: /delete/u, browser: 'creates', failing: undefined, conversionStatus: 404 },
    { name: 'gh の登録が失敗した', id: 'PW-APP-CREATE-13', code: 'register-failed', kind: 'partial-failure', next: /private key/u, browser: 'creates', failing: 'secret', conversionStatus: 201 },
  ])('URL を出した後に「$name」と、鍵を登録せずに $code を返す', async ({ name, id, code, kind, next, browser, failing, conversionStatus }, context) => {
    await verifies(context, id)
    await explains(`作成画面の URL を提示した後に止まる場合のテストです。条件が「${name}」の場合に、鍵を登録せず、\`${code}\` とやり直しの手順を返すことを確認します。`)
    const log: BrowserLog = { visits: [] }
    const fakes = await givenStep('組織 acme の owner で、組織に PECOT_WORKFLOW_APP_* が無い', async () => await setUpFakes([organizationOwner(), organizationVariable(404), organizationPlan('team'), ...repositoryKeys('acme/a'), conversion(conversionStatus)], failing))
    const pageOpened = Promise.withResolvers<undefined>()
    if (browser === 'leaves') vi.useFakeTimers({ toFake: ['setTimeout'] })
    const call = await whenStep(`app_create を呼び、${name}`, async () => await callAppCreate({ repos: ['acme/a'], owner_type: 'organization' }, { browser: browserFor(browser, log, () => {
      pageOpened.resolve(undefined)
    }), ...browser === 'leaves' && { settle: settleWithFakeTimersAfter(pageOpened.promise) } }))
    await thenStep(`鍵を登録せず、problems に ${code} とやり直しの手順が入る`, async () => {
      expect(call.outcome.isError).toBe(true)
      expect(call.elicitations).toBe(1)
      expect(ghCalls(fakes).filter(call_ => call_[0] === 'variable')).toEqual([])
      expect(call.outcome.structured['kind']).toBe(kind)
      expect(call.outcome.structured['registered'] ?? []).toEqual([])
      expectProblem(call.outcome, code, next)
      expect(JSON.stringify(call.raw)).not.toContain(PRIVATE_KEY_MARK)
      await expectMatchesOutputSchema(call.outcome)
    })
  })
})
