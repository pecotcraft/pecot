import { spawnSync } from 'node:child_process'
import { createPrivateKey, sign } from 'node:crypto'
import process from 'node:process'

import { sandboxRepositoryName } from './sandbox-target.js'

const OWNER = 'pecotcraft'
// 1 つの Scenario は github-mcp-server を最初のトークンのまま使い続ける。step の上限（30 分）より長く残るトークンだけを使い回す
const REUSE_MARGIN_MS = 30 * 60 * 1000

/**
検証用のリポに入れた GitHub App の Client ID と秘密鍵（PEM）
*/
export interface SandboxAppKey {
  readonly clientId: string
  readonly privateKey: string
}

/**
GitHub の REST API を、App の JWT で呼ぶ口。body があれば POST で送り、応答の JSON を返す
*/
export type AppApi = (path: string, jwt: string, body?: unknown) => unknown

/**
トークンの権限。省略すると、App に許可された権限のすべてになる
*/
export type TokenPermissions = Readonly<Record<string, 'read' | 'write'>>

export interface AppTokenOptions {
  readonly api?: AppApi
  readonly now?: () => number
}

export interface SandboxTokenOptions extends AppTokenOptions {
  readonly repositoryName?: string
  readonly permissions?: TokenPermissions | undefined
}

function base64url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

/**
App として API を呼ぶ JWT（RS256）。iat は時計のずれを見込んで 60 秒前、exp は GitHub の上限の 10 分より手前の 9 分後にする
*/
export function appJwt(key: SandboxAppKey, nowMs: number): string {
  const now = Math.floor(nowMs / 1000)
  const unsigned = `${base64url({ alg: 'RS256', typ: 'JWT' })}.${base64url({ iat: now - 60, exp: now + 9 * 60, iss: key.clientId })}`
  const signature = sign('sha256', Buffer.from(unsigned), createPrivateKey(key.privateKey)).toString('base64url')
  return `${unsigned}.${signature}`
}

/**
子のプロセスを動かす口。spawnSync の結果のうち、読むところだけ
*/
export type GhRunner = (arguments_: readonly string[], options: { readonly input: string | undefined, readonly env: Readonly<Record<string, string | undefined>> }) => { readonly status: number | null, readonly stdout: string, readonly stderr: string, readonly error?: Error }

const spawnGh: GhRunner = (arguments_, options) => spawnSync('gh', arguments_, { encoding: 'utf8', ...options })

/**
gh api で呼ぶ口を作る。gh はプロキシと CA の環境変数を読む。JWT は gh の付ける token の形でなく Bearer で送る
*/
export function ghAppApi(run: GhRunner = spawnGh, environment: Readonly<Record<string, string | undefined>> = process.env): AppApi {
  return (path, jwt, body) => {
    const arguments_ = ['api', '-H', `Authorization: Bearer ${jwt}`, '-H', 'Accept: application/vnd.github+json', path, ...(body === undefined ? [] : ['--method', 'POST', '--input', '-'])]
    const result = run(arguments_, { input: body === undefined ? undefined : JSON.stringify(body), env: { ...environment, GH_TOKEN: jwt } })
    // 例外の文に引数の JWT を載せないよう、gh の標準エラーだけを返す
    if (result.status !== 0) throw new Error(`GitHub App のトークンを作れませんでした: gh api ${path}: ${result.error?.message ?? result.stderr.trim()}`)
    const parsed: unknown = JSON.parse(result.stdout)
    return parsed
  }
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

interface InstallationToken {
  readonly token: string
  readonly expiresAt: number
}

// target は App を入れた先（repos/<owner>/<名前> か orgs/<owner>）、scope はトークンを限定するリポと権限
function installationToken(key: SandboxAppKey, api: AppApi, nowMs: number, target: string, scope: Readonly<Record<string, unknown>>): InstallationToken {
  const jwt = appJwt(key, nowMs)
  const installation = api(`${target}/installation`, jwt)
  const id = isRecord(installation) ? installation['id'] : undefined
  if (typeof id !== 'number') throw new TypeError(`GitHub App が ${target.slice(target.indexOf('/') + 1)} に入っていません: ${JSON.stringify(installation)}`)
  const created = api(`app/installations/${String(id)}/access_tokens`, jwt, scope)
  const token = isRecord(created) ? created['token'] : undefined
  const expiresAt = isRecord(created) && typeof created['expires_at'] === 'string' ? Date.parse(created['expires_at']) : NaN
  if (typeof token !== 'string' || Number.isNaN(expiresAt)) throw new TypeError('installation access token の応答に token と expires_at がありません')
  return { token, expiresAt }
}

/**
リポを作成する installation access token を作る。まだ存在しないリポには限定できないので、権限だけを限定する
*/
export function organizationToken(key: SandboxAppKey, permissions: TokenPermissions, options: AppTokenOptions = {}): string {
  const { api = ghAppApi(), now = Date.now } = options
  return installationToken(key, api, now(), `orgs/${OWNER}`, { permissions }).token
}

/**
検証用のリポだけに書ける installation access token を返す関数を作る。Client ID と秘密鍵のどちらかが無ければ、何も作らず undefined を返す関数にする。
残りが長いあいだは、前に作ったトークンを返す
*/
export function sandboxTokenSource(key: { readonly clientId?: string | undefined, readonly privateKey?: string | undefined }, options: SandboxTokenOptions = {}): () => string | undefined {
  const { clientId = '', privateKey = '' } = key
  const api = options.api ?? ghAppApi()
  const now = options.now ?? Date.now
  const repositoryName = options.repositoryName ?? sandboxRepositoryName()
  const scope = { repositories: [repositoryName], ...options.permissions !== undefined && { permissions: options.permissions } }
  let current: InstallationToken | undefined
  return () => {
    if (clientId === '' || privateKey === '') return
    const nowMs = now()
    if (current === undefined || current.expiresAt - nowMs < REUSE_MARGIN_MS) current = installationToken({ clientId, privateKey }, api, nowMs, `repos/${OWNER}/${repositoryName}`, scope)
    return current.token
  }
}
