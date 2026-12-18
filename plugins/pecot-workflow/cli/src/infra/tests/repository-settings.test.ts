// app_create の鍵の登録先の決定を GitHub のテストダブルのサーバで、gh での登録を PATH の先頭の gh のテストダブルで確かめる。
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { GitHubAuthError } from '@pecot/workflow-core/infra/github/errors.js'
import { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { installFakeExecutable, prependToPath, readFakeCalls } from '../../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { startFakeGithub } from '../../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, ResponseRule } from '../../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { ignoredDiagnostics } from '../../../../../../libs/workflow-core/tests/_helpers/recording-diagnostics.js'
import { makeTemporaryDirectory } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { replayAsync, settledOf } from '../../../../../../libs/interface-spec/src/vitest/outcome.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStep, givenStepSync, thenStep, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import { planRegistration, readGhToken, registerKeys } from '../repository-settings.js'
import type { RegistrationKind, RegistrationTarget } from '../repository-settings.js'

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

function organizationPlan(plan: string): ResponseRule {
  return rule('/orgs/acme', 200, { login: 'acme', plan: { name: plan } })
}

function repositoryKeys(fullName: string, variable = 404, secret = 404): readonly ResponseRule[] {
  return [
    rule(`/repos/${fullName}/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID`, variable, variable === 200 ? { name: 'PECOT_WORKFLOW_APP_CLIENT_ID', value: 'Iv23old' } : NOT_FOUND),
    rule(`/repos/${fullName}/actions/secrets/PECOT_WORKFLOW_APP_PRIVATE_KEY`, secret, secret === 200 ? { name: 'PECOT_WORKFLOW_APP_PRIVATE_KEY' } : NOT_FOUND),
  ]
}

function repository(fullName: string, visibility: string, options: { readonly admin?: boolean, readonly variable?: number, readonly secret?: number } = {}): readonly ResponseRule[] {
  const { admin = true, variable = 404, secret = 404 } = options
  return [
    rule(`/repos/${fullName}`, 200, { full_name: fullName, visibility, private: visibility === 'private', permissions: { admin } }),
    ...repositoryKeys(fullName, variable, secret),
  ]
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

// gh は、auth token にテスト用のトークンを返し、ほかの呼び出しの標準入力を gh.stdin に追記する。failing の最初の引数の呼び出しは失敗する
function setUpGh(failing?: string): string {
  const bin = makeTemporaryDirectory('pecot-repository-settings-bin-')
  const stdinFile = path.join(bin, 'gh.stdin')
  const failure = failing === undefined ? '' : `if [ "$1" = ${failing} ]; then echo 'HTTP 403: Resource not accessible by integration' >&2; exit 1; fi\n`
  installFakeExecutable(bin, 'gh', `if [ "$1" = auth ] && [ "$2" = token ]; then echo '  gho_faketoken  '; exit 0; fi\ncat >> '${stdinFile}'\n${failure}exit 0\n`)
  prependToPath(bin)
  return bin
}

function ghStdin(bin: string): string {
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- gh のテストダブルを置いた一時のディレクトリのファイル
    return readFileSync(path.join(bin, 'gh.stdin'), 'utf8')
  }
  catch {
    return ''
  }
}

const ORGANIZATION_TARGET: RegistrationTarget = { target: 'organization', repositories: ['acme/a', 'acme/b'] }
const REPOSITORY_TARGET: RegistrationTarget = { target: 'repository', repositories: ['acme/c'] }

function entry(target: RegistrationKind, repositories: readonly string[]): Readonly<Record<string, unknown>> {
  return { target, repositories, variables: ['PECOT_WORKFLOW_APP_CLIENT_ID'], secrets: ['PECOT_WORKFLOW_APP_PRIVATE_KEY'] }
}

interface ProblemCase {
  readonly name: string
  readonly registration: RegistrationKind
  readonly code: string
  readonly next: string
  readonly rules: readonly ResponseRule[]
}

describe('planRegistration', () => {
  it('有料のプランの組織の owner なら、渡したリポをすべて組織の鍵の公開先にし、リポの鍵の有無だけを読む', async () => {
    await explains('有料のプランの組織に登録する場合のテストです。owner の確認と組織の鍵の確認の後に、すべてのリポを組織の登録先の公開先にし、`/repos` ではリポの Actions の鍵の有無だけを読むことを確認します。')
    const { github, client } = await givenStep('有料のプランの組織 acme の owner で、組織とリポに PECOT_WORKFLOW_APP_* が無い', async () => await setUpGithub([OWNER, organizationVariable(404), organizationPlan('team'), ...repositoryKeys('acme/a'), ...repositoryKeys('acme/b')]))
    const plan = await whenStep('組織への登録を計画する', async () => await planRegistration(client, { owner: 'acme', repositories: ['acme/a', 'acme/b'], registration: 'organization' }))
    await thenStep('組織の登録先を 1 つ返し、リポの鍵の有無だけを読む', () => {
      expect(plan).toEqual({ kind: 'ready', targets: [{ target: 'organization', repositories: ['acme/a', 'acme/b'] }] })
      expect(restPaths(github)).toEqual([
        'GET /user/memberships/orgs/acme',
        'GET /orgs/acme',
        'GET /orgs/acme/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID',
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
      organizationPlan('free'),
      ...repository('acme/a', 'private'),
      ...repository('acme/b', 'public'),
    ]))
    const plan = await whenStep('組織への登録を計画する', async () => await planRegistration(client, { owner: 'acme', repositories: ['acme/a', 'acme/b'], registration: 'organization' }))
    thenStepSync('組織の登録先を先に、acme/a のリポの登録先を後に返す', () => {
      expect(plan).toEqual({ kind: 'ready', targets: [{ target: 'organization', repositories: ['acme/b'] }, { target: 'repository', repositories: ['acme/a'] }] })
    })
  })

  it('GitHub Free の組織で private のリポだけなら、admin:org と組織の鍵を確かめずにリポの登録先を返す', async () => {
    await explains('GitHub Free の組織で、組織の鍵の公開先にするリポが無い場合のテストです。gh に `admin:org` が無くても止まらず、組織の variable を読まずに、リポの登録先だけを返すことを確認します。')
    const { github, client } = await givenStep('GitHub Free の組織 acme に private の acme/a があり、gh に admin:org が無い', async () => await setUpGithub([
      membership('admin', 'repo, workflow'),
      organizationPlan('free'),
      ...repository('acme/a', 'private'),
    ]))
    const plan = await whenStep('組織への登録を計画する', async () => await planRegistration(client, { owner: 'acme', repositories: ['acme/a'], registration: 'organization' }))
    await thenStep('リポの登録先だけを返し、組織の鍵を読まない', () => {
      expect(plan).toEqual({ kind: 'ready', targets: [{ target: 'repository', repositories: ['acme/a'] }] })
      expect(restPaths(github)).not.toContain('GET /orgs/acme/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID')
    })
  })

  it('リポへの登録では、組織を読まずに、リポごとに登録先を 1 つずつ返す', async () => {
    await explains('リポへの登録を計画する場合のテストです。組織の membership を読まず、リポごとに管理者の権限と既存の variable を確認して、リポの登録先を 1 つずつ返すことを確認します。')
    const { github, client } = await givenStep('管理者の権限を持つリポ kohei/x と kohei/y に PECOT_WORKFLOW_APP_CLIENT_ID が無い', async () => await setUpGithub([...repository('kohei/x', 'private'), ...repository('kohei/y', 'public')]))
    const plan = await whenStep('リポへの登録を計画する', async () => await planRegistration(client, { owner: 'kohei', repositories: ['kohei/x', 'kohei/y'], registration: 'repository' }))
    await thenStep('リポの登録先を渡した順に返し、組織を読まない', () => {
      expect(plan).toEqual({ kind: 'ready', targets: [{ target: 'repository', repositories: ['kohei/x'] }, { target: 'repository', repositories: ['kohei/y'] }] })
      expect(restPaths(github).filter(request => !request.startsWith('GET /repos/'))).toEqual([])
    })
  })

  it.for<ProblemCase>([
    { name: '組織の member', registration: 'organization', code: 'permission-missing', next: 'owner of the organization', rules: [membership('member', 'admin:org')] },
    { name: '組織の membership が 404', registration: 'organization', code: 'permission-missing', next: 'owner of the organization', rules: [rule('/user/memberships/orgs/acme', 404, NOT_FOUND)] },
    { name: 'admin:org のスコープが無い', registration: 'organization', code: 'permission-missing', next: 'gh auth refresh -s admin:org', rules: [membership('admin', 'repo, workflow'), organizationPlan('team')] },
    { name: 'スコープのヘッダが無く組織の secret を読めない', registration: 'organization', code: 'permission-missing', next: 'gh auth refresh -s admin:org', rules: [membership('admin'), organizationPlan('team'), rule('/orgs/acme/actions/secrets/public-key', 403, { message: 'Forbidden' })] },
    { name: '組織に PECOT_WORKFLOW_APP_CLIENT_ID がある', registration: 'organization', code: 'already-registered', next: 'Secrets and variables', rules: [OWNER, organizationVariable(200), organizationPlan('team')] },
    { name: '公開先のリポに PECOT_WORKFLOW_APP_CLIENT_ID がある', registration: 'organization', code: 'already-registered', next: 'take precedence', rules: [OWNER, organizationVariable(404), organizationPlan('team'), ...repositoryKeys('acme/a', 200)] },
    { name: 'リポの管理者でない', registration: 'repository', code: 'permission-missing', next: 'admin of the repository acme/a', rules: [...repository('acme/a', 'private', { admin: false })] },
    { name: 'リポを読めない', registration: 'repository', code: 'permission-missing', next: 'admin of the repository acme/a', rules: [rule('/repos/acme/a', 404, NOT_FOUND)] },
    { name: 'リポに PECOT_WORKFLOW_APP_CLIENT_ID がある', registration: 'repository', code: 'already-registered', next: 'overwrite', rules: [...repository('acme/a', 'private', { variable: 200 })] },
    { name: 'リポに PECOT_WORKFLOW_APP_PRIVATE_KEY がある', registration: 'repository', code: 'already-registered', next: 'overwrite', rules: [...repository('acme/a', 'private', { secret: 200 })] },
  ])('$name と、$code とやり直しの手順を返す', async ({ name, registration, code, next, rules }) => {
    await explains(`事前の確認で止まる場合のテストです。条件が「${name}」の場合に、\`${code}\` と、やり直しの手順を含む英語の文を返すことを確認します。`)
    const { github, client } = await givenStep(name, async () => await setUpGithub(rules))
    const plan = await whenStep('登録を計画する', async () => await planRegistration(client, { owner: 'acme', repositories: ['acme/a'], registration }))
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
    { name: '公開先のリポの secret', registration: 'organization', rules: [OWNER, organizationVariable(404), organizationPlan('team'), ...repositoryKeys('acme/a', 404, 422)] },
    { name: 'リポ', registration: 'repository', rules: [rule('/repos/acme/a', 422, UNPROCESSABLE)] },
  ])('$name の読み取りが 403・404 以外で失敗すると、problem を返さずに GitHub の失敗を投げる', async ({ name, registration, rules }) => {
    await explains(`事前の確認の読み取りが失敗する場合のテストです。「${name}」の読み取りが 422 を返した場合に、権限の不足や登録済みの鍵とせずに、GitHub の API の失敗を投げることを確認します。`)
    const { client } = await givenStep(`${name} の読み取りが 422 を返す`, async () => await setUpGithub(rules))
    const outcome = await whenStep('登録を計画する', async () => await settledOf(async () => await planRegistration(client, { owner: 'acme', repositories: ['acme/a'], registration })))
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
      organizationPlan('team'),
      ...repositoryKeys('acme/a'),
    ]))
    const plan = await whenStep('組織への登録を計画する', async () => await planRegistration(client, { owner: 'acme', repositories: ['acme/a'], registration: 'organization' }))
    await thenStep('組織の登録先を返し、公開鍵を読む', () => {
      expect(plan).toEqual({ kind: 'ready', targets: [{ target: 'organization', repositories: ['acme/a'] }] })
      expect(restPaths(github)).toContain('GET /orgs/acme/actions/secrets/public-key')
    })
  })
})

describe('registerKeys', () => {
  it('組織とリポの登録先に、secret を先に variable を後に登録し、秘密鍵を標準入力だけで渡す', async () => {
    await explains('鍵の登録のテストです。`gh` を組織の登録先、リポの登録先の順に、secret、variable の順で起動し、秘密鍵を引数に含めず標準入力で渡すことを確認します。')
    const bin = givenStepSync('gh のテストダブルを PATH の先頭に置く', () => setUpGh())
    const result = await whenStep('組織の登録先とリポの登録先に鍵を登録する', async () => await registerKeys([ORGANIZATION_TARGET, REPOSITORY_TARGET], 'acme', { clientId: CLIENT_ID, pem: PRIVATE_KEY }))
    thenStepSync('4 回の gh の後に両方の登録先を返し、秘密鍵は標準入力にだけある', () => {
      expect(readFakeCalls(bin, 'gh')).toEqual([
        ['secret', 'set', 'PECOT_WORKFLOW_APP_PRIVATE_KEY', '--org', 'acme', '--repos', 'a,b'],
        ['variable', 'set', 'PECOT_WORKFLOW_APP_CLIENT_ID', '--org', 'acme', '--repos', 'a,b', '--body', CLIENT_ID],
        ['secret', 'set', 'PECOT_WORKFLOW_APP_PRIVATE_KEY', '--repo', 'acme/c'],
        ['variable', 'set', 'PECOT_WORKFLOW_APP_CLIENT_ID', '--repo', 'acme/c', '--body', CLIENT_ID],
      ])
      expect(result).toEqual({ registered: [entry('organization', ['acme/a', 'acme/b']), entry('repository', ['acme/c'])] })
      expect(ghStdin(bin)).toBe(`${PRIVATE_KEY}${PRIVATE_KEY}`)
    })
  })

  it('最初の secret の登録が失敗すると、以降の gh を起動せず、登録先を返さずに失敗の要約を返す', async () => {
    await explains('`gh` の登録が途中で失敗する場合のテストです。失敗した後の `gh` を起動せず、両方を登録できた登録先と、秘密鍵を含まない標準エラーの要約を返すことを確認します。')
    const bin = givenStepSync('secret の登録で失敗する gh のテストダブルを置く', () => setUpGh('secret'))
    const result = await whenStep('リポの登録先 2 つに鍵を登録する', async () => await registerKeys([REPOSITORY_TARGET, { target: 'repository', repositories: ['acme/d'] }], 'acme', { clientId: CLIENT_ID, pem: PRIVATE_KEY }))
    thenStepSync('最初の secret の失敗で止まり、登録先を返さず、失敗の要約を返す', () => {
      expect(readFakeCalls(bin, 'gh')).toEqual([['secret', 'set', 'PECOT_WORKFLOW_APP_PRIVATE_KEY', '--repo', 'acme/c']])
      expect(result).toEqual({ registered: [], failure: 'gh secret set PECOT_WORKFLOW_APP_PRIVATE_KEY --repo acme/c failed with exit code 1: HTTP 403: Resource not accessible by integration' })
    })
  })

  it('gh が標準エラーに秘密鍵を写して失敗しても、失敗の要約から秘密鍵の行を除く', async () => {
    await explains('2 つ目の登録先で `gh secret set` が標準入力を標準エラーに写して失敗する場合のテストです。1 つ目の登録先だけを登録済みとして返し、失敗の要約に秘密鍵を含めないことを確認します。')
    const bin = givenStepSync('標準入力を標準エラーに写し、acme/d の secret の登録で失敗する gh のテストダブルを置く', () => {
      const directory = makeTemporaryDirectory('pecot-repository-settings-bin-')
      installFakeExecutable(directory, 'gh', `cat >&2\nif [ "$1" = secret ] && [ "$5" = acme/d ]; then echo 'HTTP 422: Validation Failed' >&2; exit 1; fi\nexit 0\n`)
      prependToPath(directory)
      return directory
    })
    const result = await whenStep('リポの登録先 2 つに鍵を登録する', async () => await registerKeys([REPOSITORY_TARGET, { target: 'repository', repositories: ['acme/d'] }], 'acme', { clientId: CLIENT_ID, pem: PRIVATE_KEY }))
    thenStepSync('acme/c だけを返し、失敗の要約に秘密鍵が無い', () => {
      expect(readFakeCalls(bin, 'gh')).toHaveLength(3)
      expect(result).toEqual({ registered: [entry('repository', ['acme/c'])], failure: 'gh secret set PECOT_WORKFLOW_APP_PRIVATE_KEY --repo acme/d failed with exit code 1: HTTP 422: Validation Failed' })
      expect(JSON.stringify(result)).not.toContain(PRIVATE_KEY_MARK)
    })
  })

  it('gh を起動できないと、起動の失敗を要約にして返す', async () => {
    await explains('`gh` が `PATH` に存在しない場合のテストです。例外を投げずに、登録先を返さず、起動できなかったことを示す失敗の要約を返すことを確認します。')
    givenStepSync('PATH に gh が無い', () => {
      setEnvironment({ PATH: makeTemporaryDirectory('pecot-repository-settings-empty-') })
    })
    const result = await whenStep('リポの登録先に鍵を登録する', async () => await registerKeys([REPOSITORY_TARGET], 'acme', { clientId: CLIENT_ID, pem: PRIVATE_KEY }))
    thenStepSync('起動の失敗の要約を返す', () => {
      expect(result.registered).toEqual([])
      expect(result.failure).toMatch(/^could not run gh secret set PECOT_WORKFLOW_APP_PRIVATE_KEY --repo acme\/c: /u)
    })
  })
})

describe('readGhToken', () => {
  it('gh auth token の標準出力の前後の空白を除いて返す', async () => {
    await explains('`gh auth token` でトークンを読むテストです。標準出力の前後の空白と改行を除いたトークンを返すことを確認します。')
    givenStepSync('トークンを出力する gh のテストダブルを置く', () => setUpGh())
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
