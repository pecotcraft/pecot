/* eslint-disable import-x/no-named-as-default-member -- libsodium の関数は、ready の後に default の値に入る */
// app_create の鍵の登録先を決めて確かめ、REST API で Actions の variable と secret を登録する。
// 秘密鍵は、GitHub の公開鍵で暗号化した値だけを送り、失敗の文に入れない
import { APP_CLIENT_ID_NAME as CLIENT_ID_NAME, APP_PRIVATE_KEY_NAME as PRIVATE_KEY_NAME } from '@pecot/workflow-core/domain/app-manifest.js'
import { CancelledError } from '@pecot/workflow-core/domain/errors.js'
import { jsonField, tryParseJsonText } from '@pecot/workflow-core/domain/json.js'
import type { JsonObject } from '@pecot/workflow-core/domain/json.js'
import type { JsonValue } from '@pecot/workflow-core/domain/python-format.js'
import { TransportFailure } from '@pecot/workflow-core/infra/github/client.js'
import { GitHubAPIError, GitHubAuthError, GitHubNotFoundError, RateLimitStop } from '@pecot/workflow-core/infra/github/errors.js'
import type { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { asObject, requireNumber, requireString } from '@pecot/workflow-core/infra/github/payload.js'
import { encodePathSegment, repositoryPath } from '@pecot/workflow-core/infra/github/rest-path.js'
import { runProcess } from '@pecot/workflow-core/infra/process-run.js'
import sodium from 'libsodium-wrappers'

const GH_TOKEN_TIMEOUT_MILLISECONDS = 10_000
const MAX_FAILURE_LENGTH = 500

type Client = Readonly<GitHubClient>
type Response = Awaited<ReturnType<Client['restRequest']>>

/**
鍵の登録先の種類。organization は組織の鍵で公開先にリポを選ぶ。repository はリポの鍵
*/
export type RegistrationKind = 'organization' | 'repository'

/**
1 回の登録。repositories は `owner/name`。organization なら公開先、repository なら登録先のリポ
*/
export interface RegistrationTarget {
  readonly target: RegistrationKind
  readonly repositories: readonly string[]
  /**
  repositories と同じ順の、リポの id。組織の鍵の公開先に渡す
  */
  readonly repositoryIds: readonly number[]
}

/**
GitHub から読み取った、鍵を使用するリポ
*/
export interface RepositoryDetails {
  /**
  `owner/name` の形
  */
  readonly fullName: string
  readonly id: number
  readonly isPrivate: boolean
  readonly isAdmin: boolean
}

export interface RepositoryOwner {
  readonly login: string
  readonly type: 'organization' | 'user'
}

/**
事前の確認の結果。ready なら登録の順の targets、problem なら止まった原因とやり直しの手順（英語）
*/
export type RegistrationPlan
  = | { readonly kind: 'ready', readonly targets: readonly RegistrationTarget[] }
    | { readonly kind: 'problem', readonly code: 'permission-missing' | 'already-registered' | 'repository-unreadable', readonly message: string }

type Problem = Extract<RegistrationPlan, { readonly kind: 'problem' }>

/**
登録の済んだ target と、登録した variable と secret の名前
*/
export interface RegisteredEntry {
  readonly target: RegistrationKind
  readonly repositories: readonly string[]
  readonly variables: readonly string[]
  readonly secrets: readonly string[]
}

export interface RegistrationRequest {
  readonly owner: string
  /**
  readRepositories で読み取ったリポ。持ち主は owner と同じ
  */
  readonly repositories: readonly RepositoryDetails[]
  readonly registration: RegistrationKind
}

/**
鍵を使用するリポの読み取りの結果
*/
export type RepositoriesRead
  = Problem | { readonly kind: 'ready', readonly owner: RepositoryOwner, readonly repositories: readonly RepositoryDetails[] }

export interface RegistrationKeys {
  readonly clientId: string
  /**
  秘密鍵。暗号化した値だけを GitHub に送る
  */
  readonly pem: string
}

export interface RegistrationResult {
  readonly registered: readonly RegisteredEntry[]
  /**
  登録の失敗の要約。秘密鍵を含めない。すべて登録できたときは無い
  */
  readonly failure?: string
}

/**
`gh auth token` の標準出力。gh のログインのトークンで GitHub を読み書きするために使う。読めなければ GitHubAuthError
*/
export async function readGhToken(signal?: Readonly<AbortSignal>): Promise<string> {
  let token = ''
  try {
    const result = await runProcess('gh', ['auth', 'token'], { stdin: 'ignore', timeoutMilliseconds: GH_TOKEN_TIMEOUT_MILLISECONDS, signal })
    token = result.exitCode === 0 && !result.isTimedOut ? result.stdout.trim() : ''
  }
  catch (error: unknown) {
    if (error instanceof CancelledError) throw error
  }
  if (token.length === 0) throw new GitHubAuthError('could not read the token of the gh login: run gh auth login, then call app_create again')
  return token
}

function splitRepository(fullName: string): { readonly owner: string, readonly name: string } {
  const [owner = '', name = ''] = fullName.split('/', 2)
  return { owner, name }
}

function bodyOf(response: Readonly<Response>): JsonObject {
  return asObject(tryParseJsonText(response.text))
}

function isDenied(response: Readonly<Response>): boolean {
  return response.statusCode === 403 || response.statusCode === 404
}

function problem(code: Problem['code'], message: string): Problem {
  return { kind: 'problem', code, message }
}

function notOrganizationOwner(org: string): Problem {
  return problem('permission-missing', `nothing was created: the gh login is not an owner of the organization ${org}; ask an owner of the organization to call app_create`)
}

function missingAdminOrgScope(org: string): Problem {
  return problem('permission-missing', `nothing was created: the gh login cannot set the Actions secrets of the organization ${org}; run gh auth refresh -s admin:org, then call app_create again`)
}

async function hasAdminOrgScope(client: Client, org: string, membership: Readonly<Response>): Promise<boolean> {
  const scopes = membership.header('x-oauth-scopes')
  if (scopes !== undefined) return scopes.split(',').map(scope => scope.trim()).includes('admin:org')
  // fine-grained のトークンなどはスコープのヘッダを返さないので、組織の secret を読めるかで確かめる
  const publicKey = await client.restRequest('GET', `/orgs/${encodePathSegment(org)}/actions/secrets/public-key`)
  if (!publicKey.isSuccess && !isDenied(publicKey)) client.handleHttpError(publicKey)
  return publicKey.isSuccess
}

// 組織の owner でなければ problem。owner なら、スコープのヘッダを読むために membership の応答を返す
async function checkOrganizationOwner(client: Client, org: string): Promise<Problem | { readonly kind: 'owner', readonly membership: Response }> {
  const membership = await client.restRequest('GET', `/user/memberships/orgs/${encodePathSegment(org)}`)
  if (!membership.isSuccess && !isDenied(membership)) client.handleHttpError(membership)
  const body = bodyOf(membership)
  const isOwner = membership.isSuccess && body['role'] === 'admin' && body['state'] === 'active'
  return isOwner ? { kind: 'owner', membership } : notOrganizationOwner(org)
}

// 組織に鍵を登録するときだけ、admin:org のスコープと、組織に鍵が無いことを確かめる
async function checkOrganizationKeys(client: Client, org: string, membership: Readonly<Response>): Promise<Problem | undefined> {
  if (!await hasAdminOrgScope(client, org, membership)) return missingAdminOrgScope(org)
  if (!await hasKeys(client, `/orgs/${encodePathSegment(org)}`)) return undefined
  return problem('already-registered', `nothing was created: the organization ${org} already has ${CLIENT_ID_NAME} or ${PRIVATE_KEY_NAME} in its Actions, and app_create does not overwrite the keys of the organization; `
    + `to use the App with more repositories, install the App on them and add them to the repository access of ${CLIENT_ID_NAME} and ${PRIVATE_KEY_NAME} in Settings > Secrets and variables > Actions of the organization; `
    + `if the keys are not in use, delete ${CLIENT_ID_NAME} and ${PRIVATE_KEY_NAME} there, then call app_create again`)
}

// scope（組織かリポの API のパス）の Actions に、App の Client ID か秘密鍵の鍵があれば true
async function hasKeys(client: Client, scope: string): Promise<boolean> {
  for (const keyPath of [`variables/${CLIENT_ID_NAME}`, `secrets/${PRIVATE_KEY_NAME}`]) {
    const response = await client.restRequest('GET', `${scope}/actions/${keyPath}`)
    if (response.isSuccess) return true
    if (response.statusCode !== 404) client.handleHttpError(response)
  }
  return false
}

async function hasRepositoryKeys(client: Client, fullName: string): Promise<boolean> {
  const { owner, name } = splitRepository(fullName)
  return await hasKeys(client, repositoryPath(owner, name))
}

// 同じ名前のリポの鍵は組織の鍵より優先されるので、公開先のリポに鍵があれば止める
async function checkSharedRepository(client: Client, fullName: string): Promise<Problem | undefined> {
  const message = `nothing was created: the repository ${fullName} already has ${CLIENT_ID_NAME} or ${PRIVATE_KEY_NAME} in its Actions, and they would take precedence over the keys of the organization; `
    + `delete them in Settings > Secrets and variables > Actions of the repository, or leave the repository out of repos, then call app_create again`
  return await hasRepositoryKeys(client, fullName) ? problem('already-registered', message) : undefined
}

// 読み取れないリポ（403・404）は undefined
async function readRepository(client: Client, fullName: string): Promise<JsonObject | undefined> {
  const { owner, name } = splitRepository(fullName)
  try {
    return await client.restObject('GET', repositoryPath(owner, name))
  }
  catch (error: unknown) {
    const isUnreadable = error instanceof GitHubNotFoundError || (error instanceof GitHubAPIError && error.statusCode === 403)
    if (isUnreadable) return undefined
    throw error
  }
}

/**
指定されたリポをすべて読み取り、持ち主が組織か個人のアカウントかを判定する。
読み取れないリポがあれば problem で返し、ほかの GitHub の失敗は handleHttpError の例外にする
*/
export async function readRepositories(client: Readonly<GitHubClient>, fullNames: readonly string[]): Promise<RepositoriesRead> {
  const repositories: RepositoryDetails[] = []
  let owner: RepositoryOwner = { login: '', type: 'user' }
  for (const fullName of fullNames) {
    const body = await readRepository(client, fullName)
    if (body === undefined) {
      return problem('repository-unreadable', `nothing was created: the repository ${fullName} could not be read from GitHub; check the name of the repository and that the gh login can read it, then call app_create again`)
    }
    owner = {
      login: requireString(jsonField(body['owner'], 'login'), 'owner.login'),
      type: requireString(jsonField(body['owner'], 'type'), 'owner.type') === 'Organization' ? 'organization' : 'user',
    }
    repositories.push({ fullName, id: requireNumber(body['id'], 'id'), isPrivate: body['visibility'] === 'private', isAdmin: jsonField(body['permissions'], 'admin') === true })
  }
  return { kind: 'ready', owner, repositories }
}

async function checkRepository(client: Client, { fullName, isAdmin }: RepositoryDetails): Promise<Problem | undefined> {
  if (!isAdmin) {
    return problem('permission-missing', `nothing was created: the gh login is not an admin of the repository ${fullName}, which is needed to set its Actions secrets; ask an admin of the repository to call app_create, or leave it out of repos`)
  }
  if (!await hasRepositoryKeys(client, fullName)) return undefined
  return problem('already-registered', `nothing was created: the repository ${fullName} already has ${CLIENT_ID_NAME} or ${PRIVATE_KEY_NAME} in its Actions, and app_create would overwrite them; leave the repository out of repos to keep its App, `
    + `or delete ${CLIENT_ID_NAME} and ${PRIVATE_KEY_NAME} in Settings > Secrets and variables > Actions of the repository, then call app_create again`)
}

// GitHub Free の組織の private のリポは、組織の secret を読めないので、リポの鍵にする
async function splitByVisibility(client: Client, org: string, repositories: readonly RepositoryDetails[]): Promise<{ readonly shared: readonly RepositoryDetails[], readonly own: readonly RepositoryDetails[] }> {
  const organization = await client.restObject('GET', `/orgs/${encodePathSegment(org)}`)
  return jsonField(organization['plan'], 'name') === 'free' ? { shared: repositories.filter(repository => !repository.isPrivate), own: repositories.filter(repository => repository.isPrivate) } : { shared: repositories, own: [] }
}

function targetOf(target: RegistrationKind, repositories: readonly RepositoryDetails[]): RegistrationTarget {
  return { target, repositories: repositories.map(repository => repository.fullName), repositoryIds: repositories.map(repository => repository.id) }
}

/**
事前の確認をして、鍵の登録先を決める。組織の target（公開先があるとき）を先に、リポの target をリポごとに続ける。
権限の不足と登録済みの鍵は problem で返し、ほかの GitHub の失敗は handleHttpError の例外にする
*/
export async function planRegistration(client: Readonly<GitHubClient>, request: Readonly<RegistrationRequest>): Promise<RegistrationPlan> {
  let shared: readonly RepositoryDetails[] = []
  let own = request.repositories
  if (request.registration === 'organization') {
    // GET /orgs/{org} の plan は組織の owner にだけ返るので、owner の確認を登録先の決定より先にする
    const owner = await checkOrganizationOwner(client, request.owner)
    if (owner.kind === 'problem') return owner
    ;({ shared, own } = await splitByVisibility(client, request.owner, request.repositories))
    if (shared.length > 0) {
      const organizationProblem = await checkOrganizationKeys(client, request.owner, owner.membership)
      if (organizationProblem !== undefined) return organizationProblem
    }
    for (const { fullName } of shared) {
      const sharedProblem = await checkSharedRepository(client, fullName)
      if (sharedProblem !== undefined) return sharedProblem
    }
  }
  for (const repository of own) {
    const repositoryProblem = await checkRepository(client, repository)
    if (repositoryProblem !== undefined) return repositoryProblem
  }
  return { kind: 'ready', targets: [...shared.length > 0 ? [targetOf('organization', shared)] : [], ...own.map(repository => targetOf('repository', [repository]))] }
}

class RegistrationFailure extends Error {}

function failureOf(label: string, response: Readonly<Response>): RegistrationFailure {
  const message = bodyOf(response)['message']
  const detail = typeof message === 'string' ? `: ${message}` : ''
  const text = `${label} failed with HTTP ${String(response.statusCode)}${detail}`
  return new RegistrationFailure(text.length > MAX_FAILURE_LENGTH ? `${text.slice(0, MAX_FAILURE_LENGTH)}...` : text)
}

async function send(client: Client, label: string, method: 'PATCH' | 'POST' | 'PUT', target: string, json: JsonValue): Promise<void> {
  const response = await client.restRequest(method, target, { json })
  if (!response.isSuccess) throw failureOf(label, response)
}

// GitHub の公開鍵で秘密鍵を sealed box に暗号化する。secret の REST API は、この形の値だけを受ける
async function sealSecret(client: Client, label: string, scope: string, value: string): Promise<{ readonly encrypted_value: string, readonly key_id: string }> {
  const response = await client.restRequest('GET', `${scope}/actions/secrets/public-key`)
  const { key, key_id: keyId } = bodyOf(response)
  if (typeof key !== 'string' || typeof keyId !== 'string' || !response.isSuccess) throw failureOf(`reading the public key for ${label}`, response)
  await sodium.ready
  const sealed = sodium.crypto_box_seal(sodium.from_string(value), sodium.from_base64(key, sodium.base64_variants.ORIGINAL))
  return { encrypted_value: sodium.to_base64(sealed, sodium.base64_variants.ORIGINAL), key_id: keyId }
}

// secret を先に、variable を後に登録する。同じ名前の variable があれば値を書き換える
async function setKeys(client: Client, scope: string, place: string, keys: Readonly<RegistrationKeys>, access: Readonly<Record<string, JsonValue>>): Promise<void> {
  const secretLabel = `setting the secret ${PRIVATE_KEY_NAME} of ${place}`
  const sealed = await sealSecret(client, secretLabel, scope, keys.pem)
  await send(client, secretLabel, 'PUT', `${scope}/actions/secrets/${PRIVATE_KEY_NAME}`, { ...sealed, ...access })
  const variableLabel = `setting the variable ${CLIENT_ID_NAME} of ${place}`
  const variable = { name: CLIENT_ID_NAME, value: keys.clientId, ...access }
  const created = await client.restRequest('POST', `${scope}/actions/variables`, { json: variable, permanentStatuses: [409] })
  if (created.isSuccess) return
  if (created.statusCode !== 409) throw failureOf(variableLabel, created)
  await send(client, variableLabel, 'PATCH', `${scope}/actions/variables/${CLIENT_ID_NAME}`, variable)
}

async function registerTarget(client: Client, target: Readonly<RegistrationTarget>, owner: string, keys: Readonly<RegistrationKeys>): Promise<void> {
  if (target.target === 'organization') {
    const access = { visibility: 'selected', selected_repository_ids: [...target.repositoryIds] }
    await setKeys(client, `/orgs/${encodePathSegment(owner)}`, `the organization ${owner}`, keys, access)
    return
  }
  for (const fullName of target.repositories) {
    const repository = splitRepository(fullName)
    await setKeys(client, repositoryPath(repository.owner, repository.name), `the repository ${fullName}`, keys, {})
  }
}

/**
target の順に、REST API で secret を先に、variable を後に登録する。
失敗したら以降を実行せず、それまでに済んだ target と失敗の要約を返す。取り消しは client の CancelledError
*/
export async function registerKeys(client: Readonly<GitHubClient>, targets: readonly RegistrationTarget[], owner: string, keys: Readonly<RegistrationKeys>): Promise<RegistrationResult> {
  const registered: RegisteredEntry[] = []
  for (const target of targets) {
    try {
      await registerTarget(client, target, owner, keys)
    }
    catch (error: unknown) {
      if (error instanceof RateLimitStop) return { registered, failure: error.toolMessage }
      if (error instanceof RegistrationFailure || error instanceof GitHubAPIError || error instanceof TransportFailure) return { registered, failure: error.message }
      throw error
    }
    registered.push({ target: target.target, repositories: target.repositories, variables: [CLIENT_ID_NAME], secrets: [PRIVATE_KEY_NAME] })
  }
  return { registered }
}
