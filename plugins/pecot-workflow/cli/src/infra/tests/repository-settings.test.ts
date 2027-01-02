/**
@module-tag component-integration
*/
/* eslint-disable import-x/no-named-as-default-member -- libsodium の関数は、ready の後に default の値に入る */
// app_create の鍵の登録先の決定と REST API での登録を GitHub のテストダブルのサーバで、gh のトークンの取得を PATH の先頭の gh のテストダブルで確かめる。
import sodium from 'libsodium-wrappers'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { GitHubAuthError, RateLimitStop } from '@pecot/workflow-core/infra/github/errors.js'
import { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { installFakeExecutable, prependToPath } from '../../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { startFakeGithub } from '../../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, ResponseRule } from '../../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { ignoredDiagnostics } from '../../../../../../libs/workflow-core/tests/_helpers/recording-diagnostics.js'
import { makeTemporaryDirectory } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { replayAsync, settledOf } from '../../../../../../tools/living-docs/src/vitest/outcome.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStep, givenStepSync, thenStep, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import { planRegistration, readGhToken, readRepositories, registerKeys } from '../repository-settings.js'
import type { RegistrationKind, RegistrationTarget, RepositoryDetails } from '../repository-settings.js'

testFeature('PW-MCP-APP_CREATE')

useIsolatedEnvironment()

const PRIVATE_KEY = '-----BEGIN RSA PRIVATE KEY-----\nMIIEtestkeyMIIEtestkey\n-----END RSA PRIVATE KEY-----\n'
const PRIVATE_KEY_MARK = 'BEGIN RSA PRIVATE KEY'
const CLIENT_ID = 'Iv23liClientId'
const NOT_FOUND = { message: 'Not Found' }
const UNPROCESSABLE = { message: 'Unprocessable Entity' }

function rule(path_: string, status: number, body: unknown, headers?: Readonly<Record<string, string>>): ResponseRule {
  return { match: { method: 'GET', path: path_ }, respond: { status, body, ...headers !== undefined && { headers } }, times: 10 }
}

function membership(role: string, scopes?: string): ResponseRule {
  return rule('/user/memberships/orgs/acme', 200, { role, state: 'active', organization: { login: 'acme' } }, scopes === undefined ? undefined : { 'x-oauth-scopes': scopes })
}

const OWNER = membership('admin', 'admin:org, repo, workflow')

function organizationVariable(status: number): ResponseRule {
  return rule('/orgs/acme/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID', status, status === 200 ? { name: 'PECOT_WORKFLOW_APP_CLIENT_ID', value: 'Iv23old' } : NOT_FOUND)
}

function organizationSecret(status: number): ResponseRule {
  return rule('/orgs/acme/actions/secrets/PECOT_WORKFLOW_APP_PRIVATE_KEY', status, status === 200 ? { name: 'PECOT_WORKFLOW_APP_PRIVATE_KEY' } : NOT_FOUND)
}

function organizationPlan(plan: string): ResponseRule {
  return rule('/orgs/acme', 200, { login: 'acme', plan: { name: plan } })
}

function repositoryKeys(fullName: string, variable = 404, secret = 404): readonly ResponseRule[] {
  return [
    rule(`/repos/${fullName}/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID`, variable, variable === 200 ? { name: 'PECOT_WORKFLOW_APP_CLIENT_ID', value: 'Iv23old' } : NOT_FOUND),
    rule(`/repos/${fullName}/actions/secrets/PECOT_WORKFLOW_APP_PRIVATE_KEY`, secret, secret === 200 ? { name: 'PECOT_WORKFLOW_APP_PRIVATE_KEY' } : NOT_FOUND),
  ]
}

const REPOSITORY_IDS = new Map([['acme/a', 11], ['acme/b', 12], ['kohei/x', 21], ['kohei/y', 22]])

// readRepositories で読み取ったリポ
function details(fullName: string, options: { readonly isPrivate?: boolean, readonly isAdmin?: boolean } = {}): RepositoryDetails {
  return { fullName, id: REPOSITORY_IDS.get(fullName) ?? 0, isPrivate: options.isPrivate ?? false, isAdmin: options.isAdmin ?? true }
}

function repositoryBody(fullName: string, ownerType: string, options: { readonly visibility?: string, readonly admin?: boolean } = {}): Readonly<Record<string, unknown>> {
  const { visibility = 'public', admin = true } = options
  return { id: REPOSITORY_IDS.get(fullName), full_name: fullName, visibility, permissions: { admin }, owner: { login: fullName.split('/', 1)[0], type: ownerType } }
}

const opened: FakeGithub[] = []

afterEach(async () => {
  await Promise.all(opened.splice(0).map(async (github) => {
    await github.close()
  }))
})

interface Planning {
  readonly github: FakeGithub
  readonly client: GitHubClient
}

async function setUpGithub(rules: readonly ResponseRule[]): Promise<Planning> {
  const github = await startFakeGithub(rules)
  opened.push(github)
  setEnvironment({ PECOT_GITHUB_API_URL: github.url })
  return { github, client: new GitHubClient({ token: 'gho_faketoken', diagnostics: ignoredDiagnostics }) }
}

function restPaths(github: Readonly<FakeGithub>): readonly string[] {
  return github.requests().map(request => request.type === 'rest' ? `${request.method} ${request.path}` : request.type)
}

// gh は、auth token にテスト用のトークンを返す
function setUpGh(): void {
  const bin = makeTemporaryDirectory('pecot-repository-settings-bin-')
  installFakeExecutable(bin, 'gh', `if [ "$1" = auth ] && [ "$2" = token ]; then echo '  gho_faketoken  '; exit 0; fi\nexit 1\n`)
  prependToPath(bin)
}

const ORGANIZATION_TARGET: RegistrationTarget = { target: 'organization', repositories: ['acme/a', 'acme/b'], repositoryIds: [11, 12] }
const REPOSITORY_TARGET: RegistrationTarget = { target: 'repository', repositories: ['acme/c'], repositoryIds: [13] }

function entry(target: RegistrationKind, repositories: readonly string[]): Readonly<Record<string, unknown>> {
  return { target, repositories, variables: ['PECOT_WORKFLOW_APP_CLIENT_ID'], secrets: ['PECOT_WORKFLOW_APP_PRIVATE_KEY'] }
}

interface ProblemCase {
  readonly name: string
  readonly registration: RegistrationKind
  readonly code: string
  readonly next: string
  readonly isAdmin?: boolean
  readonly rules: readonly ResponseRule[]
}

describe('readRepositories', () => {
  it.for([
    { name: '組織', ownerType: 'Organization', first: 'acme/a', second: 'acme/b', expected: { login: 'acme', type: 'organization' } },
    { name: '個人のアカウント', ownerType: 'User', first: 'kohei/x', second: 'kohei/y', expected: { login: 'kohei', type: 'user' } },
  ])('持ち主が$name のリポを読み取ると、持ち主の種類と、リポごとの id・公開範囲・管理者の権限を返す', async ({ name, ownerType, first, second, expected }) => {
    await explains(`リポの読み取りのテストです。持ち主が${name}のリポを 2 つ指定すると、リポを読む要求をリポごとに 1 回送り、応答から持ち主の種類と、登録先の決定に使用する値を返すことを確認します。`)
    const { github, client } = await givenStep(`private の ${first} と、管理者の権限が無い public の ${second} がある`, async () => await setUpGithub([
      rule(`/repos/${first}`, 200, repositoryBody(first, ownerType, { visibility: 'private' })),
      rule(`/repos/${second}`, 200, repositoryBody(second, ownerType, { admin: false })),
    ]))
    const read = await whenStep('2 つのリポを読み取る', async () => await readRepositories(client, [first, second]))
    thenStepSync('持ち主の種類とリポの値を返し、要求をリポごとに 1 回送る', () => {
      expect(read).toEqual({ kind: 'ready', owner: expected, repositories: [details(first, { isPrivate: true }), details(second, { isAdmin: false })] })
      expect(restPaths(github)).toEqual([`GET /repos/${first}`, `GET /repos/${second}`])
    })
  })

  it.for([
    { status: 403, body: { message: 'Resource protected by organization SAML enforcement' } },
    { status: 404, body: NOT_FOUND },
  ])('リポの応答が $status だと、repository-unreadable と、読み取れないリポの名前を返す', async ({ status, body }) => {
    await explains(`読み取れないリポを指定した場合のテストです。リポの応答が ${String(status)} のときに、\`repository-unreadable\` と、リポの名前とやり直しの手順を含む文を返すことを確認します。`)
    const { client } = await givenStep(`acme/b の応答が ${String(status)} になる`, async () => await setUpGithub([rule('/repos/acme/a', 200, repositoryBody('acme/a', 'Organization')), rule('/repos/acme/b', status, body)]))
    const read = await whenStep('acme/a と acme/b を読み取る', async () => await readRepositories(client, ['acme/a', 'acme/b']))
    thenStepSync('repository-unreadable と acme/b を返す', () => {
      expect(read).toMatchObject({ kind: 'problem', code: 'repository-unreadable' })
      expect(read.kind === 'problem' ? read.message : '').toContain('the repository acme/b could not be read from GitHub; check the name of the repository')
    })
  })

  it('利用の制限による 403 だと、リポの名前の誤りとせずに RateLimitStop を投げる', async () => {
    await explains('GitHub の API の利用の制限に達した場合のテストです。応答は 403 ですが、リポを読み取れない原因はリポの名前ではないので、`RateLimitStop` を投げることを確認します。')
    const { client } = await givenStep('acme/a の応答が、利用の制限による 403 になる', async () => await setUpGithub([rule('/repos/acme/a', 403, { message: 'API rate limit exceeded for user ID 1.' })]))
    const outcome = await whenStep('acme/a を読み取る', async () => await settledOf(async () => await readRepositories(client, ['acme/a'])))
    await thenStep('RateLimitStop を投げる', async () => {
      await expect(replayAsync(outcome)).rejects.toBeInstanceOf(RateLimitStop)
    })
  })

  it('403・404 以外の失敗だと、GitHub の失敗を投げる', async () => {
    await explains('リポの読み取りが失敗する場合のテストです。応答が 422 のときに、リポの名前の誤りとせずに、GitHub の API の失敗を投げることを確認します。')
    const { client } = await givenStep('acme/a の応答が 422 になる', async () => await setUpGithub([rule('/repos/acme/a', 422, UNPROCESSABLE)]))
    const outcome = await whenStep('acme/a を読み取る', async () => await settledOf(async () => await readRepositories(client, ['acme/a'])))
    await thenStep('GitHub の API の失敗を投げる', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow(/422/u)
    })
  })
})

describe('planRegistration', () => {
  it('有料のプランの組織の owner なら、渡したリポをすべて組織の鍵の公開先にし、リポの鍵の有無だけを読む', async () => {
    await explains('有料のプランの組織に登録する場合のテストです。owner の確認と組織の鍵の確認の後に、すべてのリポを組織の登録先の公開先にし、`/repos` ではリポの Actions の鍵の有無だけを読むことを確認します。')
    const { github, client } = await givenStep('有料のプランの組織 acme の owner で、組織とリポに PECOT_WORKFLOW_APP_* が無い', async () => await setUpGithub([OWNER, organizationVariable(404), organizationSecret(404), organizationPlan('team'), ...repositoryKeys('acme/a'), ...repositoryKeys('acme/b')]))
    const plan = await whenStep('組織への登録を計画する', async () => await planRegistration(client, { owner: 'acme', repositories: [details('acme/a', { isPrivate: true }), details('acme/b')], registration: 'organization' }))
    await thenStep('組織の登録先を 1 つ返し、リポの鍵の有無だけを読む', () => {
      expect(plan).toEqual({ kind: 'ready', targets: [{ target: 'organization', repositories: ['acme/a', 'acme/b'], repositoryIds: [11, 12] }] })
      expect(restPaths(github)).toEqual([
        'GET /user/memberships/orgs/acme',
        'GET /orgs/acme',
        'GET /orgs/acme/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID',
        'GET /orgs/acme/actions/secrets/PECOT_WORKFLOW_APP_PRIVATE_KEY',
        'GET /repos/acme/a/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID',
        'GET /repos/acme/a/actions/secrets/PECOT_WORKFLOW_APP_PRIVATE_KEY',
        'GET /repos/acme/b/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID',
        'GET /repos/acme/b/actions/secrets/PECOT_WORKFLOW_APP_PRIVATE_KEY',
      ])
    })
  })

  it('GitHub Free の組織では、private のリポをリポの登録先にし、組織の登録先の後に並べる', async () => {
    await explains('GitHub Free の組織に登録する場合のテストです。private のリポ `acme/a` をリポの登録先にし、public のリポ `acme/b` だけを組織の登録先の公開先にすることを確認します。')
    const { client } = await givenStep('GitHub Free の組織 acme に private の acme/a と public の acme/b がある', async () => await setUpGithub([
      OWNER,
      organizationVariable(404),
      organizationSecret(404),
      organizationPlan('free'),
      ...repositoryKeys('acme/a'),
      ...repositoryKeys('acme/b'),
    ]))
    const plan = await whenStep('組織への登録を計画する', async () => await planRegistration(client, { owner: 'acme', repositories: [details('acme/a', { isPrivate: true }), details('acme/b')], registration: 'organization' }))
    thenStepSync('組織の登録先を先に、acme/a のリポの登録先を後に返す', () => {
      expect(plan).toEqual({ kind: 'ready', targets: [{ target: 'organization', repositories: ['acme/b'], repositoryIds: [12] }, { target: 'repository', repositories: ['acme/a'], repositoryIds: [11] }] })
    })
  })

  it('GitHub Free の組織で private のリポだけなら、admin:org と組織の鍵を確かめずにリポの登録先を返す', async () => {
    await explains('GitHub Free の組織で、組織の鍵の公開先にするリポが無い場合のテストです。gh に `admin:org` が無くても止まらず、組織の鍵を読まずに、リポの登録先だけを返すことを確認します。')
    const { github, client } = await givenStep('GitHub Free の組織 acme に private の acme/a があり、gh に admin:org が無い', async () => await setUpGithub([
      membership('admin', 'repo, workflow'),
      organizationPlan('free'),
      ...repositoryKeys('acme/a'),
    ]))
    const plan = await whenStep('組織への登録を計画する', async () => await planRegistration(client, { owner: 'acme', repositories: [details('acme/a', { isPrivate: true })], registration: 'organization' }))
    await thenStep('リポの登録先だけを返し、組織の鍵を読まない', () => {
      expect(plan).toEqual({ kind: 'ready', targets: [{ target: 'repository', repositories: ['acme/a'], repositoryIds: [11] }] })
      expect(restPaths(github)).not.toContain('GET /orgs/acme/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID')
    })
  })

  it('リポへの登録では、組織を読まずに、リポごとに登録先を 1 つずつ返す', async () => {
    await explains('リポへの登録を計画する場合のテストです。組織の membership を読まず、リポごとに管理者の権限と既存の variable を確認して、リポの登録先を 1 つずつ返すことを確認します。')
    const { github, client } = await givenStep('管理者の権限を持つリポ kohei/x と kohei/y に PECOT_WORKFLOW_APP_CLIENT_ID が無い', async () => await setUpGithub([...repositoryKeys('kohei/x'), ...repositoryKeys('kohei/y')]))
    const plan = await whenStep('リポへの登録を計画する', async () => await planRegistration(client, { owner: 'kohei', repositories: [details('kohei/x', { isPrivate: true }), details('kohei/y')], registration: 'repository' }))
    await thenStep('リポの登録先を渡した順に返し、組織を読まない', () => {
      expect(plan).toEqual({ kind: 'ready', targets: [{ target: 'repository', repositories: ['kohei/x'], repositoryIds: [21] }, { target: 'repository', repositories: ['kohei/y'], repositoryIds: [22] }] })
      expect(restPaths(github).filter(request => !request.startsWith('GET /repos/'))).toEqual([])
    })
  })

  it.for<ProblemCase>([
    { name: '組織の member', registration: 'organization', code: 'permission-missing', next: 'owner of the organization', rules: [membership('member', 'admin:org')] },
    { name: '組織の membership が 404', registration: 'organization', code: 'permission-missing', next: 'owner of the organization', rules: [rule('/user/memberships/orgs/acme', 404, NOT_FOUND)] },
    { name: 'admin:org のスコープが無い', registration: 'organization', code: 'permission-missing', next: 'gh auth refresh -s admin:org', rules: [membership('admin', 'repo, workflow'), organizationPlan('team')] },
    { name: 'スコープのヘッダが無く組織の secret を読めない', registration: 'organization', code: 'permission-missing', next: 'gh auth refresh -s admin:org', rules: [membership('admin'), organizationPlan('team'), rule('/orgs/acme/actions/secrets/public-key', 403, { message: 'Forbidden' })] },
    { name: '組織に PECOT_WORKFLOW_APP_CLIENT_ID がある', registration: 'organization', code: 'already-registered', next: 'Secrets and variables', rules: [OWNER, organizationVariable(200), organizationPlan('team')] },
    { name: '組織に PECOT_WORKFLOW_APP_PRIVATE_KEY だけがある', registration: 'organization', code: 'already-registered', next: 'delete PECOT_WORKFLOW_APP_CLIENT_ID and PECOT_WORKFLOW_APP_PRIVATE_KEY', rules: [OWNER, organizationVariable(404), organizationSecret(200), organizationPlan('team')] },
    { name: '公開先のリポに PECOT_WORKFLOW_APP_CLIENT_ID がある', registration: 'organization', code: 'already-registered', next: 'take precedence', rules: [OWNER, organizationVariable(404), organizationSecret(404), organizationPlan('team'), ...repositoryKeys('acme/a', 200)] },
    { name: 'リポの管理者でない', registration: 'repository', code: 'permission-missing', next: 'admin of the repository acme/a', isAdmin: false, rules: [] },
    { name: 'リポに PECOT_WORKFLOW_APP_CLIENT_ID がある', registration: 'repository', code: 'already-registered', next: 'overwrite', rules: [...repositoryKeys('acme/a', 200)] },
    { name: 'リポに PECOT_WORKFLOW_APP_PRIVATE_KEY がある', registration: 'repository', code: 'already-registered', next: 'overwrite', rules: [...repositoryKeys('acme/a', 404, 200)] },
  ])('$name と、$code とやり直しの手順を返す', async ({ name, registration, code, next, isAdmin = true, rules }) => {
    await explains(`事前の確認で止まる場合のテストです。条件が「${name}」の場合に、\`${code}\` と、やり直しの手順を含む英語の文を返すことを確認します。`)
    const { github, client } = await givenStep(name, async () => await setUpGithub(rules))
    const plan = await whenStep('登録を計画する', async () => await planRegistration(client, { owner: 'acme', repositories: [details('acme/a', { isAdmin })], registration }))
    await thenStep(`${code} とやり直しの手順を返す`, () => {
      expect(plan).toMatchObject({ kind: 'problem', code })
      expect(plan.kind === 'problem' ? plan.message : '').toContain(next)
      expect(github.problems()).toEqual([])
    })
  })

  it.for<{ readonly name: string, readonly registration: RegistrationKind, readonly rules: readonly ResponseRule[] }>([
    { name: '組織の membership', registration: 'organization', rules: [rule('/user/memberships/orgs/acme', 422, UNPROCESSABLE)] },
    { name: '組織の secret の公開鍵', registration: 'organization', rules: [membership('admin'), organizationPlan('team'), rule('/orgs/acme/actions/secrets/public-key', 422, UNPROCESSABLE)] },
    { name: '組織の variable', registration: 'organization', rules: [OWNER, organizationPlan('team'), rule('/orgs/acme/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID', 422, UNPROCESSABLE)] },
    { name: '組織の secret', registration: 'organization', rules: [OWNER, organizationVariable(404), organizationPlan('team'), rule('/orgs/acme/actions/secrets/PECOT_WORKFLOW_APP_PRIVATE_KEY', 422, UNPROCESSABLE)] },
    { name: '公開先のリポの secret', registration: 'organization', rules: [OWNER, organizationVariable(404), organizationSecret(404), organizationPlan('team'), ...repositoryKeys('acme/a', 404, 422)] },
    { name: 'リポの variable', registration: 'repository', rules: [...repositoryKeys('acme/a', 422)] },
  ])('$name の読み取りが 403・404 以外で失敗すると、problem を返さずに GitHub の失敗を投げる', async ({ name, registration, rules }) => {
    await explains(`事前の確認の読み取りが失敗する場合のテストです。「${name}」の読み取りが 422 を返した場合に、権限の不足や登録済みの鍵とせずに、GitHub の API の失敗を投げることを確認します。`)
    const { client } = await givenStep(`${name} の読み取りが 422 を返す`, async () => await setUpGithub(rules))
    const outcome = await whenStep('登録を計画する', async () => await settledOf(async () => await planRegistration(client, { owner: 'acme', repositories: [details('acme/a')], registration })))
    await thenStep('GitHub の API の失敗を投げる', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow(/422/u)
    })
  })

  it('スコープのヘッダが無いトークンでも、組織の secret を読めれば先へ進む', async () => {
    await explains('fine-grained のトークンのように `X-OAuth-Scopes` を返さない場合のテストです。組織の secret の公開鍵を読めたときに、スコープの不足とせずに登録先を返すことを確認します。')
    const { github, client } = await givenStep('スコープのヘッダが無く、組織の secret の公開鍵を読める', async () => await setUpGithub([
      membership('admin'),
      rule('/orgs/acme/actions/secrets/public-key', 200, { key_id: '1', key: 'x' }),
      organizationVariable(404),
      organizationSecret(404),
      organizationPlan('team'),
      ...repositoryKeys('acme/a'),
    ]))
    const plan = await whenStep('組織への登録を計画する', async () => await planRegistration(client, { owner: 'acme', repositories: [details('acme/a')], registration: 'organization' }))
    await thenStep('組織の登録先を返し、公開鍵を読む', () => {
      expect(plan).toEqual({ kind: 'ready', targets: [{ target: 'organization', repositories: ['acme/a'], repositoryIds: [11] }] })
      expect(restPaths(github)).toContain('GET /orgs/acme/actions/secrets/public-key')
    })
  })
})

interface Registering extends Planning {
  /**
  secret の本文の `encrypted_value` を、テストの秘密鍵で復号する
  */
  readonly open: (encrypted: unknown) => string
}

function writeRule(method: string, path_: string, status: number, body: unknown = {}): ResponseRule {
  return { match: { method, path: path_ }, respond: { status, body }, times: 10 }
}

// 公開鍵を返し、secret と variable の書き込みを受ける GitHub。failing の「メソッド パス」は 403 にする
async function setUpRegistering(scopes: readonly string[], failing?: string): Promise<Registering> {
  await sodium.ready
  const pair = sodium.crypto_box_keypair()
  const statusOf = (method: string, path_: string, status: number): number => failing === `${method} ${path_}` ? 403 : status
  const rules = scopes.flatMap((scope) => {
    const secret = `${scope}/actions/secrets/PECOT_WORKFLOW_APP_PRIVATE_KEY`
    return [
      rule(`${scope}/actions/secrets/public-key`, 200, { key_id: 'key-1', key: sodium.to_base64(pair.publicKey, sodium.base64_variants.ORIGINAL) }),
      writeRule('PUT', secret, statusOf('PUT', secret, 201), failing === `PUT ${secret}` ? { message: 'Resource not accessible by integration' } : {}),
      writeRule('POST', `${scope}/actions/variables`, 201),
    ]
  })
  const planning = await setUpGithub(rules)
  const open = (encrypted: unknown): string => {
    const sealed = sodium.from_base64(String(encrypted), sodium.base64_variants.ORIGINAL)
    return sodium.to_string(sodium.crypto_box_seal_open(sealed, pair.publicKey, pair.privateKey))
  }
  return { ...planning, open }
}

const BODY = z.record(z.string(), z.unknown())

function writes(github: Readonly<FakeGithub>): readonly { readonly line: string, readonly body: Readonly<Record<string, unknown>> }[] {
  return github.requests()
    .filter(request => request.type === 'rest' && request.method !== 'GET')
    .map(request => request.type === 'rest' ? { line: `${request.method} ${request.path}`, body: BODY.parse(request.body) } : { line: request.type, body: {} })
}

describe('registerKeys', () => {
  it('gh を実行せずに、組織とリポの登録先に、secret を先に variable を後に REST API で登録する', async () => {
    await explains('鍵の登録のテストです。`gh` が `PATH` に無くても、組織の登録先、リポの登録先の順に、secret、variable の順で REST API を呼び出すことを確認します。秘密鍵を、GitHub の公開鍵で暗号化した値だけで送ることも確認します。')
    const { github, client, open } = await givenStep('PATH に gh が無く、GitHub が公開鍵を返す', async () => {
      setEnvironment({ PATH: makeTemporaryDirectory('pecot-repository-settings-empty-') })
      return await setUpRegistering(['/orgs/acme', '/repos/acme/c'])
    })
    const result = await whenStep('組織の登録先とリポの登録先に鍵を登録する', async () => await registerKeys(client, [ORGANIZATION_TARGET, REPOSITORY_TARGET], 'acme', { clientId: CLIENT_ID, pem: PRIVATE_KEY }))
    thenStepSync('4 回の書き込みの後に両方の登録先を返し、送った値を復号すると秘密鍵になる', () => {
      const sent = writes(github)
      expect(sent.map(each => each.line)).toEqual([
        'PUT /orgs/acme/actions/secrets/PECOT_WORKFLOW_APP_PRIVATE_KEY',
        'POST /orgs/acme/actions/variables',
        'PUT /repos/acme/c/actions/secrets/PECOT_WORKFLOW_APP_PRIVATE_KEY',
        'POST /repos/acme/c/actions/variables',
      ])
      expect(sent[0]?.body).toMatchObject({ key_id: 'key-1', visibility: 'selected', selected_repository_ids: [11, 12] })
      expect(sent[1]?.body).toEqual({ name: 'PECOT_WORKFLOW_APP_CLIENT_ID', value: CLIENT_ID, visibility: 'selected', selected_repository_ids: [11, 12] })
      expect(sent[3]?.body).toEqual({ name: 'PECOT_WORKFLOW_APP_CLIENT_ID', value: CLIENT_ID })
      expect(open(sent[0]?.body['encrypted_value'])).toBe(PRIVATE_KEY)
      expect(open(sent[2]?.body['encrypted_value'])).toBe(PRIVATE_KEY)
      expect(JSON.stringify(github.requests())).not.toContain(PRIVATE_KEY_MARK)
      expect(result).toEqual({ registered: [entry('organization', ['acme/a', 'acme/b']), entry('repository', ['acme/c'])] })
    })
  })

  it('2 つ目の登録先の secret の登録が失敗すると、以降を登録せず、1 つ目の登録先と失敗の要約を返す', async () => {
    await explains('登録が途中で失敗する場合のテストです。失敗した後の variable を登録せず、両方を登録できた登録先と、秘密鍵を含まない失敗の要約を返すことを確認します。')
    const { github, client } = await givenStep('acme/d の secret の登録だけが 403 になる', async () => await setUpRegistering(['/repos/acme/c', '/repos/acme/d'], 'PUT /repos/acme/d/actions/secrets/PECOT_WORKFLOW_APP_PRIVATE_KEY'))
    const result = await whenStep('リポの登録先 2 つに鍵を登録する', async () => await registerKeys(client, [REPOSITORY_TARGET, { target: 'repository', repositories: ['acme/d'], repositoryIds: [14] }], 'acme', { clientId: CLIENT_ID, pem: PRIVATE_KEY }))
    thenStepSync('acme/c だけを返し、失敗の要約に秘密鍵が無い', () => {
      expect(writes(github).map(each => each.line)).toHaveLength(3)
      expect(result).toEqual({ registered: [entry('repository', ['acme/c'])], failure: 'setting the secret PECOT_WORKFLOW_APP_PRIVATE_KEY of the repository acme/d failed with HTTP 403: Resource not accessible by integration' })
      expect(JSON.stringify(result)).not.toContain(PRIVATE_KEY_MARK)
    })
  })

  it('secret の登録がレート制限で停止すると、登録を再開できる時刻を失敗の要約に含める', async () => {
    await explains('登録がレート制限で停止する場合のテストです。残りの鍵を登録せず、登録を再開できる時刻を含む失敗の要約を返すことを確認します。')
    const { github, client } = await givenStep('acme/c の secret の登録が、2026-12-31T01:00:00Z に解除されるレート制限で 403 になる', async () => {
      await sodium.ready
      const key = sodium.to_base64(sodium.crypto_box_keypair().publicKey, sodium.base64_variants.ORIGINAL)
      const headers = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1798678800' }
      return await setUpGithub([
        rule('/repos/acme/c/actions/secrets/public-key', 200, { key_id: 'key-1', key }),
        { match: { method: 'PUT' }, respond: { status: 403, headers, body: { message: 'API rate limit exceeded' } }, times: 10 },
      ])
    })
    const result = await whenStep('リポの登録先に鍵を登録する', async () => await registerKeys(client, [REPOSITORY_TARGET], 'acme', { clientId: CLIENT_ID, pem: PRIVATE_KEY }))
    thenStepSync('1 回の書き込みの後に停止し、再開できる時刻を返す', () => {
      expect(writes(github)).toHaveLength(1)
      expect(result).toEqual({ registered: [], failure: 'GitHub API rate limit reached; the remaining requests were not sent; try again after 2026-12-31T01:00:00Z' })
    })
  })

  it('同じ名前の variable があると、値を書き換える', async () => {
    await explains('variable の作成が 409 になる場合のテストです。同じ名前の variable の値を `PATCH` で書き換え、登録先を返すことを確認します。')
    const { github, client } = await givenStep('acme/c の variable の作成が 409 になる', async () => {
      await sodium.ready
      const key = sodium.to_base64(sodium.crypto_box_keypair().publicKey, sodium.base64_variants.ORIGINAL)
      return await setUpGithub([
        rule('/repos/acme/c/actions/secrets/public-key', 200, { key_id: 'key-1', key }),
        writeRule('PUT', '/repos/acme/c/actions/secrets/PECOT_WORKFLOW_APP_PRIVATE_KEY', 201),
        writeRule('POST', '/repos/acme/c/actions/variables', 409, { message: 'Already exists' }),
        writeRule('PATCH', '/repos/acme/c/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID', 204),
      ])
    })
    const result = await whenStep('リポの登録先に鍵を登録する', async () => await registerKeys(client, [REPOSITORY_TARGET], 'acme', { clientId: CLIENT_ID, pem: PRIVATE_KEY }))
    thenStepSync('PATCH で書き換え、登録先を返す', () => {
      expect(writes(github).at(-1)).toEqual({ line: 'PATCH /repos/acme/c/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID', body: { name: 'PECOT_WORKFLOW_APP_CLIENT_ID', value: CLIENT_ID } })
      expect(result).toEqual({ registered: [entry('repository', ['acme/c'])] })
    })
  })
})

describe('readGhToken', () => {
  it('gh auth token の標準出力の前後の空白を除いて返す', async () => {
    await explains('`gh auth token` でトークンを読むテストです。標準出力の前後の空白と改行を除いたトークンを返すことを確認します。')
    givenStepSync('トークンを出力する gh のテストダブルを置く', setUpGh)
    const token = await whenStep('gh のトークンを読む', async () => await readGhToken())
    thenStepSync('前後の空白を除いたトークンを返す', () => {
      expect(token).toBe('gho_faketoken')
    })
  })

  it('gh にログインしていないと、gh auth login を案内する GitHubAuthError を投げる', async () => {
    await explains('`gh auth token` が失敗する場合のテストです。`gh auth login` の実行を案内する `GitHubAuthError` を投げることを確認します。')
    givenStepSync('auth token が失敗する gh のテストダブルを置く', () => {
      const bin = makeTemporaryDirectory('pecot-repository-settings-bin-')
      installFakeExecutable(bin, 'gh', 'echo "not logged in" >&2\nexit 1\n')
      prependToPath(bin)
    })
    const outcome = await whenStep('gh のトークンを読む', async () => await settledOf(async () => await readGhToken()))
    await thenStep('GitHubAuthError を投げる', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow(new GitHubAuthError('could not read the token of the gh login: run gh auth login, then call app_create again'))
      await expect(replayAsync(outcome)).rejects.toBeInstanceOf(GitHubAuthError)
    })
  })
})
