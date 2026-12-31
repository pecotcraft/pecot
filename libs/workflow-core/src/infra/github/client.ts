// GitHub API クライアントの基底（認証・REST と GraphQL の実行・エラー変換）。cli/core/github/client.py の移植。
// issues・pulls・projects・repos の操作はこの基底に足す。
//
// Python は httpx と gql で送っていた。ここでは fetch で送り、次の点を揃える。
// - redirect: 'manual' で呼ぶ。301 などは成功にせず、Python と同じ失敗にする。
// - URL は文字列の連結で作る。new URL は GHE の base（/api/v3）を落とす。
// - 失敗の文は httpx と gql の文言を写す。

import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import { isJsonObject, parseJsonText } from '../../domain/json.js'
import type { JsonObject } from '../../domain/json.js'
import { BaseError, CancelledError, InvalidValueError } from '../../domain/errors.js'
import type { JsonValue } from '../../domain/python-format.js'
import {
  formatHttpStatusError,
  isJsonArray,
  pythonRepr,
  pythonStrip,
  pythonTypeName,
  splitCodePoints,
} from '../../domain/python-format.js'
import { configDirectory } from '../config-store.js'
import type { Diagnostics } from '../diagnostics.js'
import { projectRoot } from '../paths.js'
import { cancelledBy, runProcess } from '../process-run.js'
import {
  ensureEnvironmentFile,
  environmentValue,
  getEnvironmentVariableName,
  loadEnvironmentFile,
  pythonString,
  ROOT_ENV_VAR_MAP,
  scopesFor,
  tokenUrlFor,
} from './auth.js'
import {
  GitHubAPIError,
  GitHubAuthError,
  GitHubNotFoundError,
  GitHubRateLimitError,
  RateLimitStop,
} from './errors.js'
import { asObject, isTruthy } from './payload.js'

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost'])
const MAX_PORT = 65_535

// Python の TOKEN_FALLBACK_WARNING と同じ文。前置きと字下げを含まない
const TOKEN_FALLBACK_WARNING = 'the token in the environment variable is invalid (401 Unauthorized); fell back to gh auth token\n'
  + 'update or remove the token in .env'

function isControlOrSpace(character: string): boolean {
  return (character.codePointAt(0) ?? 0) <= 0x20
}

function trimTrailingSlashes(text: string): string {
  let end = text.length
  while (end > 0 && text.charAt(end - 1) === '/') end -= 1
  return text.slice(0, end)
}

/**
urlsplit(raw) の結果が、ループバックの http URL（query・fragment・userinfo なし）かを判定する。
host は new URL で正規化せず、元の文字列の authority で比べる。
そのため `127.1`・`0x7f.0.0.1` は拒否し、`HTTP://LOCALHOST:5` は受ける（urlsplit が scheme と host を小文字にする）。
空の query と fragment（クエリ記号やハッシュだけの末尾）は受ける
*/
function isLoopbackHttpUrl(raw: string): boolean {
  let start = 0
  while (start < raw.length && isControlOrSpace(raw.charAt(start))) start += 1
  const url = raw.slice(start).replaceAll(/[\t\n\r]/gu, '')
  const scheme = /^([A-Za-z][\d+.A-Za-z-]*):/u.exec(url)
  if (scheme?.[1]?.toLowerCase() !== 'http') return false
  const rest = url.slice(scheme[0].length)
  if (!rest.startsWith('//')) return false
  const afterSlashes = rest.slice(2)
  const delimiter = afterSlashes.search(/[#/?]/u)
  const netloc = delimiter === -1 ? afterSlashes : afterSlashes.slice(0, delimiter)
  const tail = delimiter === -1 ? '' : afterSlashes.slice(delimiter)
  const fragmentStart = tail.indexOf('#')
  const fragment = fragmentStart === -1 ? '' : tail.slice(fragmentStart + 1)
  const beforeFragment = fragmentStart === -1 ? tail : tail.slice(0, fragmentStart)
  const queryStart = beforeFragment.indexOf('?')
  const query = queryStart === -1 ? '' : beforeFragment.slice(queryStart + 1)
  // userinfo があるもの、IPv6 の角括弧があるものは、ループバックの 2 つのいずれでもない
  if (query !== '' || fragment !== '' || /[@[\]]/u.test(netloc)) return false
  const portStart = netloc.indexOf(':')
  const hostname = (portStart === -1 ? netloc : netloc.slice(0, portStart)).toLowerCase()
  if (!LOOPBACK_HOSTS.has(hostname)) return false
  if (portStart === -1) return true
  const port = netloc.slice(portStart + 1)
  return port === '' || (/^\d+$/u.test(port) && Number(port) <= MAX_PORT)
}

/**
PECOT_GITHUB_API_URL を検証して返す。未設定・空文字なら undefined。
前後比較のテストが GitHub の代わりにサーバのテストダブルへ向けるための差し替え口。
ループバックの http URL だけを受け付け、それ以外は InvalidValueError。末尾の `/` は落とす
*/
export function resolveApiUrlOverride(): string | undefined {
  const raw = process.env['PECOT_GITHUB_API_URL'] ?? ''
  if (raw === '') return undefined
  if (!isLoopbackHttpUrl(raw)) {
    throw new InvalidValueError(`PECOT_GITHUB_API_URL accepts only an http://127.0.0.1 or http://localhost URL: ${raw}`)
  }
  return trimTrailingSlashes(raw)
}

interface ApiUrls {
  readonly apiUrl: string
  readonly graphqlUrl: string
}

function urlsOfHost(host: string): ApiUrls {
  if (host === 'github.com') return { apiUrl: 'https://api.github.com', graphqlUrl: 'https://api.github.com/graphql' }
  // /api/v3 と /api/graphql は GitHub Enterprise Server だけの形
  if (host.endsWith('.ghe.com')) return { apiUrl: `https://api.${host}`, graphqlUrl: `https://api.${host}/graphql` }
  return { apiUrl: `https://${host}/api/v3`, graphqlUrl: `https://${host}/api/graphql` }
}

/**
host の API の URL。GitHub Actions の runner の環境変数は、別の GitHub にトークンを送信しないように、host が GITHUB_SERVER_URL と同じときだけ使う
*/
function resolveApiUrls(host: string): ApiUrls {
  const fromHost = urlsOfHost(host)
  if (URL.parse(process.env['GITHUB_SERVER_URL'] ?? '')?.hostname !== host) return fromHost
  const apiUrl = trimTrailingSlashes(process.env['GITHUB_API_URL'] ?? '')
  const graphqlUrl = trimTrailingSlashes(process.env['GITHUB_GRAPHQL_URL'] ?? '')
  return { apiUrl: apiUrl === '' ? fromHost.apiUrl : apiUrl, graphqlUrl: graphqlUrl === '' ? fromHost.graphqlUrl : graphqlUrl }
}

export type HttpMethod = 'DELETE' | 'GET' | 'PATCH' | 'POST' | 'PUT'

/**
クエリの値。undefined は Python の None に当たり、`key=` と書く
*/
export type QueryValue = boolean | number | string | undefined

export interface RestRequestOptions {
  readonly params?: Readonly<Record<string, QueryValue>> | undefined
  /**
  JSON の本文
  */
  readonly json?: JsonValue | undefined
  /**
  X-GitHub-Api-Version の値。省略すると DEFAULT_API_VERSION
  */
  readonly apiVersion?: string | undefined
}

export const DEFAULT_API_VERSION = '2022-11-28'

/**
送信の失敗（接続できない・時間切れ）。Python の httpx の例外に当たり、PecotError ではない
*/
export class TransportFailure extends BaseError {}

function errorCode(error: unknown): string | undefined {
  return error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : undefined
}

const SOCKET_FAILURES: ReadonlyMap<string, string> = new Map([
  ['ECONNREFUSED', '[Errno 111] Connection refused'],
  ['ECONNRESET', '[Errno 104] Connection reset by peer'],
  ['ENOTFOUND', '[Errno -2] Name or service not known'],
  ['EAI_AGAIN', '[Errno -3] Temporary failure in name resolution'],
])

/**
fetch の失敗の文。接続の失敗は errno の文、時間切れは httpx の ReadTimeout の文（timed out）にする。
それ以外は例外の文そのもの
*/
function describeTransportFailure(error: unknown): string {
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) return 'timed out'
  const cause = error instanceof Error ? error.cause : undefined
  const code = errorCode(cause) ?? errorCode(error)
  const known = code === undefined ? undefined : SOCKET_FAILURES.get(code)
  if (known !== undefined) return known
  if (cause instanceof Error) return cause.message
  return error instanceof Error ? error.message : String(error)
}

// urllib.parse.quote_plus と同じ。英数字と `_.-~` 以外は UTF-8 の %XX にし、空白は `+`
function quotePlus(text: string): string {
  let result = ''
  const bytes = new TextEncoder().encode(text)
  for (const byte of bytes) {
    const character = String.fromCodePoint(byte)
    if (/[\w.~-]/u.test(character)) result += character
    else if (byte === 0x20) result += '+'
    else result += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`
  }
  return result
}

function queryValueText(value: QueryValue): string {
  if (value === undefined) return ''
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return String(value)
}

const ABSOLUTE_URL = /^[A-Za-z][\d+.A-Za-z-]*:\/\//u

function buildUrl(base: string, target: string, parameters: Readonly<Record<string, QueryValue>> | undefined): string {
  const url = ABSOLUTE_URL.test(target) ? target : `${base}/${target.replace(/^\/+/u, '')}`
  if (parameters === undefined) return url
  const query = Object.entries(parameters).map(([key, value]) => `${quotePlus(key)}=${quotePlus(queryValueText(value))}`).join('&')
  // params を指定すると、URL に書かれたクエリは置き換わる。空の params は URL のクエリを消す（httpx と同じ）
  const queryStart = url.indexOf('?')
  const withoutQuery = queryStart === -1 ? url : url.slice(0, queryStart)
  return query === '' ? withoutQuery : `${withoutQuery}?${query}`
}

export interface HeaderLink {
  readonly url: string
  readonly rel?: string | undefined
}

const LINK_STRIP = new Set([' ', '\'', '"'])

function stripCharacters(text: string, characters: ReadonlySet<string>): string {
  let start = 0
  let end = text.length
  while (start < end && characters.has(text.charAt(start))) start += 1
  while (end > start && characters.has(text.charAt(end - 1))) end -= 1
  return text.slice(start, end)
}

// `key=value;key=value` を読む。要素が `=` で 2 つに割れなければ、そこで打ち切る
function parseLinkParameters(text: string): ReadonlyMap<string, string> {
  const parameters = new Map<string, string>()
  for (const parameter of text.split(';')) {
    const pieces = parameter.split('=')
    if (pieces.length !== 2) return parameters
    parameters.set(stripCharacters(pieces[0] ?? '', LINK_STRIP), stripCharacters(pieces[1] ?? '', LINK_STRIP))
  }
  return parameters
}

/**
Link ヘッダを httpx の Response.links と同じ規則で読む。キーは rel、無ければ url
*/
function parseLinks(header = ''): ReadonlyMap<string, HeaderLink> {
  const links = new Map<string, HeaderLink>()
  const value = stripCharacters(header, LINK_STRIP)
  if (value === '') return links
  const urlStrip = new Set([...LINK_STRIP, '<', '>'])
  for (const part of value.split(/, *</u)) {
    const semicolon = part.indexOf(';')
    const url = stripCharacters(semicolon === -1 ? part : part.slice(0, semicolon), urlStrip)
    const relation = parseLinkParameters(semicolon === -1 ? '' : part.slice(semicolon + 1)).get('rel')
    links.set(relation === undefined || relation === '' ? url : relation, { url, rel: relation })
  }
  return links
}

/**
REST の応答。Python の httpx.Response のうち、呼び出し側が使う部分
*/
export class RestResponse {
  private readonly headers: ReadonlyMap<string, string>
  readonly statusCode: number
  readonly statusText: string
  readonly url: string
  readonly text: string

  constructor(init: Readonly<{ statusCode: number, statusText: string, url: string, text: string, headers: ReadonlyMap<string, string> }>) {
    this.statusCode = init.statusCode
    this.statusText = init.statusText
    this.url = init.url
    this.text = init.text
    this.headers = init.headers
  }

  /**
  状態コードが 2xx
  */
  get isSuccess(): boolean {
    return this.statusCode >= 200 && this.statusCode < 300
  }

  /**
  ヘッダの値。名前は大文字小文字を区別しない
  */
  header(name: string): string | undefined {
    return this.headers.get(name.toLowerCase())
  }

  /**
  Link ヘッダ。キーは rel（無ければ url）
  */
  get links(): ReadonlyMap<string, HeaderLink> {
    return parseLinks(this.header('link'))
  }

  /**
  本文を JSON として読む。不正なら InvalidValueError
  */
  json(): JsonValue {
    return parseJsonText(this.text)
  }
}

interface GraphqlFailureDetail {
  /**
  応答の状態コード。送信に失敗して応答が無いときは undefined
  */
  readonly statusCode?: number | undefined
  /**
  errors[0] の type（GitHub が付ける種類）
  */
  readonly errorType?: string | undefined
  /**
  errors の無いエラーの応答の本文
  */
  readonly responseBody?: string | undefined
  readonly cause?: unknown
}

/**
gql の例外に当たる。分類には文ではなく、応答の状態コードと errors の type を使う
*/
class GraphqlFailure extends BaseError {
  readonly statusCode: number | undefined
  readonly errorType: string | undefined
  readonly responseBody: string | undefined

  constructor(message: string, detail: Readonly<GraphqlFailureDetail> = {}) {
    super(message, detail.cause === undefined ? undefined : { cause: detail.cause })
    this.statusCode = detail.statusCode
    this.errorType = detail.errorType
    this.responseBody = detail.responseBody
  }
}

// errors[0] が辞書で type が文字列なら、その type
function firstErrorType(errors: JsonValue): string | undefined {
  const first = isJsonArray(errors) ? errors.at(0) : errors
  const type = isJsonObject(first) ? first['type'] : undefined
  return typeof type === 'string' ? type : undefined
}

// gql の str_first_element。list は先頭、str は先頭の 1 文字、dict などは全体
function firstErrorText(errors: JsonValue): string {
  if (isJsonArray(errors)) {
    const first = errors.at(0)
    return first === undefined ? '' : pythonString(first)
  }
  return pythonString(typeof errors === 'string' ? splitCodePoints(errors).slice(0, 1).join('') : errors)
}

/**
errors[].path（フィールドの道筋）を受けて、許す errors かを答える
*/
export type PathPredicate = (path: readonly JsonValue[]) => boolean

/**
executeGraphqlTolerating の結果。data と、許した errors
*/
export interface GraphqlOutcome {
  readonly data: JsonObject
  readonly errors: readonly JsonObject[]
}

// data があり、errors のすべてが道筋を持って isTolerated を満たすとき、その errors。それ以外は undefined
function toleratedErrors(errors: JsonValue | undefined, data: JsonValue | undefined, isTolerated: PathPredicate | undefined): readonly JsonObject[] | undefined {
  if (isTolerated === undefined || !isJsonObject(data) || !isJsonArray(errors) || errors.length === 0) return undefined
  const objects = errors.filter(error => isJsonObject(error))
  const areAllTolerated = objects.length === errors.length && objects.every((error) => {
    const path = error['path']
    return isJsonArray(path) && isTolerated(path)
  })
  return areAllTolerated ? objects : undefined
}

// 認証エラーの判定。文に 401 が入っていても（Issue 番号の 401 など）、認証エラーにはしない
function isUnauthorized(failure: Readonly<GraphqlFailure>): boolean {
  return failure.statusCode === 401 || failure.errorType === 'UNAUTHORIZED'
}

/**
レート制限の判定は、REST と GraphQL でこの 1 つを使う。
状態が 429、GitHub の種類が RATE_LIMITED、または文に rate limit を含むとき
*/
function isRateLimited(signal: Readonly<{ statusCode?: number | undefined, errorType?: string | undefined, text: string }>): boolean {
  return signal.statusCode === 429 || signal.errorType === 'RATE_LIMITED' || signal.text.toLowerCase().includes('rate limit')
}

function toGraphqlFailure(error: unknown): GraphqlFailure {
  if (error instanceof GraphqlFailure) return error
  return new GraphqlFailure(error instanceof Error ? error.message : pythonRepr(String(error)), { cause: error })
}

export interface GitHubClientOptions {
  /**
  GitHub のホスト。既定は github.com
  */
  readonly host?: string | undefined
  /**
  認証トークン。省略または空なら、config/.env・ルート .env・gh auth token の順で取る
  */
  readonly token?: string | undefined
  /**
  true なら、host によらず Bearer で送る。App の JWT は Bearer でしか通らない
  */
  readonly bearer?: boolean | undefined
  /**
  MCP の要求の取り消し。gh auth token と HTTP の要求を止める
  */
  readonly signal?: Readonly<AbortSignal> | undefined
  /**
  1 回の要求の時間切れ（ミリ秒）。既定は 30000
  */
  readonly timeoutMilliseconds?: number | undefined
  /**
  true なら、GitHub の一時的なエラーか接続の失敗で失敗した要求を、最大 3 回再送する。既定は false
  */
  readonly retriesTransientFailures?: boolean | undefined
  /**
  true なら、前の変更の要求の完了から 1 秒が経過するまで、次の変更の要求を送信しない。要求を 1 件ずつ送信する呼び出し側だけが指定する。既定は false
  */
  readonly pausesBetweenMutations?: boolean | undefined
  /**
  true なら、レート制限の応答を受信すると RateLimitStop をスローする。既定は false
  */
  readonly stopsAtRateLimit?: boolean | undefined
  /**
  gh auth token の時間切れ（ミリ秒）。既定は 10000
  */
  readonly ghTimeoutMilliseconds?: number | undefined
  /**
  警告の受け口。トークンを切り替えたときの案内を渡す。省略できない（省くと警告が出ない）
  */
  readonly diagnostics: Diagnostics
}

const DEFAULT_TIMEOUT_MILLISECONDS = 30_000
// 再送の回数・間隔・対象は @octokit/plugin-retry 8.1.1 の既定に合わせる
const MAX_RETRIES = 3
const PERMANENT_STATUSES: ReadonlySet<number> = new Set([400, 401, 403, 404, 410, 422, 451])
const TRANSIENT_GRAPHQL_MESSAGE = 'Something went wrong while executing your query'

// GitHub の公式の文書の推奨値（Rate limits and query limits for the GraphQL API）
const MUTATION_INTERVAL_MILLISECONDS = 1000
const DEFAULT_RATE_LIMIT_WAIT_MILLISECONDS = 60_000

function retryDelayMilliseconds(retryCount: number): number {
  return (retryCount + 1) ** 2 * 1000
}

function firstGraphqlError(response: RestResponse): JsonObject | undefined {
  try {
    const result = response.json()
    const errors = isJsonObject(result) ? result['errors'] : undefined
    const first = isJsonArray(errors) ? errors.at(0) : undefined
    return isJsonObject(first) ? first : undefined
  }
  catch {
    return undefined
  }
}

function hasNoRemainingRequests(response: RestResponse): boolean {
  return response.header('x-ratelimit-remaining') === '0'
}

// 404 は対象外にする。レート制限が無効の GHES は、GET /rate_limit に 404 と「Rate limiting is not enabled.」を返す
function isRateLimitResponse(response: RestResponse, isGraphql: boolean): boolean {
  const { statusCode } = response
  if (statusCode === 404) return false
  const error = isGraphql ? firstGraphqlError(response) : undefined
  const { type, message } = error ?? {}
  const text = response.isSuccess ? message : response.text
  if (isRateLimited({ statusCode, errorType: typeof type === 'string' ? type : undefined, text: typeof text === 'string' ? text : '' })) return true
  return (statusCode === 403 || error !== undefined) && hasNoRemainingRequests(response)
}

// レート制限は、GitHub の指定した時刻まで再送してはならないので、対象にしない
function isTransientFailure(response: RestResponse, isGraphql: boolean): boolean {
  if (isRateLimitResponse(response, isGraphql)) return false
  const { statusCode } = response
  if (statusCode >= 400 && !PERMANENT_STATUSES.has(statusCode)) return true
  const message = isGraphql ? firstGraphqlError(response)?.['message'] : undefined
  return typeof message === 'string' && message.includes(TRANSIENT_GRAPHQL_MESSAGE)
}

function headerSeconds(response: RestResponse, name: string): number | undefined {
  const value = response.header(name) ?? ''
  return /^\d+$/u.test(value) ? Number(value) * 1000 : undefined
}

// 順序は GitHub の公式の文書に従う（Best practices for using the REST API の Handle rate limit errors appropriately）
function retryAtOf(response: RestResponse, receivedAt: number): number {
  const retryAfter = headerSeconds(response, 'retry-after')
  if (retryAfter !== undefined) return receivedAt + retryAfter
  const reset = hasNoRemainingRequests(response) ? headerSeconds(response, 'x-ratelimit-reset') : undefined
  return reset ?? receivedAt + DEFAULT_RATE_LIMIT_WAIT_MILLISECONDS
}
// gh auth token は手元の資格情報を読むだけで、ネットワークを使わない。
// OS のキーチェーンの解錠待ちを見込んで 10 秒にする。それ以上かかるなら、無応答として認証エラーに倒す
const DEFAULT_GH_TIMEOUT_MILLISECONDS = 10_000

/**
GitHub API クライアント（REST と GraphQL）。github.com・GHE.com・GHES に対応する。

トークンの優先順位は、token の指定、config/.env、ルート .env、gh auth token の順。
issues・pulls・projects・repos の操作は、次のメソッドを使って作る。
restJson・restObject・restRequest・handleHttpError・executeGraphql。
*/
export class GitHubClientBase {
  private readonly diagnostics: Diagnostics
  private usedFallback = false
  private readonly signal: Readonly<AbortSignal> | undefined
  private ghToken: Promise<void> | undefined
  private readonly bearer: boolean
  private readonly retriesTransientFailures: boolean
  private readonly pausesBetweenMutations: boolean
  private readonly stopsAtRateLimit: boolean
  private lastMutationAt: number | undefined
  readonly host: string
  token: string
  readonly timeoutMilliseconds: number
  readonly ghTimeoutMilliseconds: number
  readonly apiUrl: string
  readonly graphqlUrl: string

  constructor(options: Readonly<GitHubClientOptions>) {
    this.diagnostics = options.diagnostics
    this.host = options.host ?? 'github.com'
    this.bearer = options.bearer ?? false
    this.retriesTransientFailures = options.retriesTransientFailures ?? false
    this.pausesBetweenMutations = options.pausesBetweenMutations ?? false
    this.stopsAtRateLimit = options.stopsAtRateLimit ?? false
    this.ghTimeoutMilliseconds = options.ghTimeoutMilliseconds ?? DEFAULT_GH_TIMEOUT_MILLISECONDS
    this.signal = options.signal
    // gh auth token は子プロセスを待つので、構築では読まず ensureToken に回す。空はまだ読んでいない印
    this.token = options.token === undefined || options.token === '' ? this.tokenFromEnvironment(this.host) ?? '' : options.token
    this.timeoutMilliseconds = options.timeoutMilliseconds ?? DEFAULT_TIMEOUT_MILLISECONDS
    const override = resolveApiUrlOverride()
    const urls = override === undefined ? resolveApiUrls(this.host.toLowerCase()) : { apiUrl: override, graphqlUrl: `${override}/graphql` }
    this.apiUrl = urls.apiUrl
    this.graphqlUrl = urls.graphqlUrl
  }

  private failAuthentication(host: string): never {
    throw new GitHubAuthError(this.authErrorMessage(host))
  }

  private async loadGhToken(): Promise<void> {
    this.token = await this.tokenFromGh(this.host) ?? this.failAuthentication(this.host)
  }

  private tokenFromEnvironment(host: string): string | undefined {
    loadEnvironmentFile(path.join(configDirectory(), '.env'))
    const token = environmentValue(getEnvironmentVariableName(host))
    if (token !== undefined && token !== '') return token

    loadEnvironmentFile(path.join(projectRoot(), '.env'))
    const rootName = ROOT_ENV_VAR_MAP.get(host)
    if (rootName === undefined) return undefined
    const rootToken = environmentValue(rootName)
    return rootToken === undefined || rootToken === '' ? undefined : rootToken
  }

  private async tokenFromGh(host: string): Promise<string | undefined> {
    const arguments_ = host === 'github.com' ? ['auth', 'token'] : ['auth', 'token', '-h', host]
    let token = ''
    try {
      const result = await runProcess('gh', arguments_, { stdin: 'ignore', timeoutMilliseconds: this.ghTimeoutMilliseconds, signal: this.signal })
      token = result.exitCode === 0 && !result.isTimedOut ? pythonStrip(result.stdout) : ''
    }
    catch (error: unknown) {
      // 取り消しは認証の失敗にしない（authErrorMessage が .env を作るため）。gh が無いときは読めなかった扱い
      if (error instanceof CancelledError) throw error
    }
    return token.length === 0 ? undefined : token
  }

  /**
  認証エラーの文を作る。.env が無ければ生成し、あるときはホストの変数が無ければ追記する。
  設定ディレクトリが無く .env を作れないときは、gh auth login と起動前の環境変数を案内する
  */
  private authErrorMessage(host: string): string {
    const file = ensureEnvironmentFile(host)
    const scopes = scopesFor(host)
    const scopesLine = scopes.length > 0 ? `   required scopes: ${scopes.join(', ')}` : ''
    if (file === undefined) {
      return [
        'authentication error: could not get a GitHub API token',
        '',
        'authenticate with the GitHub CLI:',
        `   gh auth login -h ${host}`,
        '',
        'or set a token in an environment variable:',
        `1. get a token: ${tokenUrlFor(host)}`,
        ...(scopesLine === '' ? [] : [scopesLine]),
        `2. set it in ${getEnvironmentVariableName(host)} before starting pecot (for the MCP server, before starting the session)`,
      ].join('\n')
    }
    return `authentication error: could not get a GitHub API token

${file} was generated. Set the token as follows:

1. get a token: ${tokenUrlFor(host)}
${scopesLine}

2. edit ${file} and set the token in ${getEnvironmentVariableName(host)}

or authenticate with the GitHub CLI:
   gh auth login -h ${host}`
  }

  // github.com は Bearer、GHE Server は token（gh CLI 互換）
  private requestHeaders(apiVersion = DEFAULT_API_VERSION): Record<string, string> {
    return {
      'Authorization': `${this.bearer || this.host === 'github.com' ? 'Bearer' : 'token'} ${this.token}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': apiVersion,
    }
  }

  /**
  env のトークンが失効したとき、gh auth token に 1 回だけ切り替える。切り替えたら true
  */
  private async retryWithFallbackToken(): Promise<boolean> {
    if (this.usedFallback) return false
    this.usedFallback = true
    const newToken = await this.tokenFromGh(this.host)
    if (newToken === undefined || newToken === this.token) return false
    this.diagnostics.warning(TOKEN_FALLBACK_WARNING)
    this.token = newToken
    return true
  }

  private async send(method: HttpMethod, url: string, headers: Readonly<Record<string, string>>, body: string | undefined, isMutation: boolean): Promise<RestResponse> {
    const response = await this.sendAtInterval(method, url, headers, body, isMutation)
    if (this.stopsAtRateLimit && isRateLimitResponse(response, url === this.graphqlUrl)) throw new RateLimitStop(retryAtOf(response, Date.now()))
    return response
  }

  private async sendAtInterval(method: HttpMethod, url: string, headers: Readonly<Record<string, string>>, body: string | undefined, isMutation: boolean): Promise<RestResponse> {
    if (!isMutation || !this.pausesBetweenMutations) return await this.sendWithRetries(method, url, headers, body)
    await this.waitForMutationInterval()
    try {
      return await this.sendWithRetries(method, url, headers, body)
    }
    finally {
      this.lastMutationAt = performance.now()
    }
  }

  private async waitForMutationInterval(): Promise<void> {
    if (this.lastMutationAt === undefined) return
    const remaining = Math.ceil(this.lastMutationAt + MUTATION_INTERVAL_MILLISECONDS - performance.now())
    if (remaining > 0) await delay(remaining)
  }

  private async sendWithRetries(method: HttpMethod, url: string, headers: Readonly<Record<string, string>>, body: string | undefined): Promise<RestResponse> {
    const retries = this.retriesTransientFailures ? MAX_RETRIES : 0
    for (let retryCount = 0; retryCount < retries; retryCount += 1) {
      try {
        const response = await this.sendOnce(method, url, headers, body)
        if (!isTransientFailure(response, url === this.graphqlUrl)) return response
      }
      catch (error: unknown) {
        if (!(error instanceof TransportFailure)) throw error
      }
      await delay(retryDelayMilliseconds(retryCount))
    }
    return this.sendOnce(method, url, headers, body)
  }

  private async sendOnce(method: HttpMethod, url: string, headers: Readonly<Record<string, string>>, body: string | undefined): Promise<RestResponse> {
    try {
      const response = await fetch(url, {
        method,
        headers,
        ...(body !== undefined && { body }),
        redirect: 'manual',
        signal: this.signal === undefined
          ? AbortSignal.timeout(this.timeoutMilliseconds)
          : AbortSignal.any([AbortSignal.timeout(this.timeoutMilliseconds), this.signal]),
      })
      const text = await response.text()
      return new RestResponse({
        statusCode: response.status,
        statusText: response.statusText,
        url: response.url === '' ? url : response.url,
        text,
        headers: new Map(response.headers),
      })
    }
    catch (error: unknown) {
      this.throwIfCancelled()
      throw new TransportFailure(describeTransportFailure(error), { cause: error })
    }
  }

  // 取り消しは時間切れ（AbortError）と名前で分けられないので、signal で見分ける
  private throwIfCancelled(): void {
    if (this.signal?.aborted === true) throw cancelledBy(this.signal)
  }

  // GraphQL の失敗に変換しない例外は、そのままスローする
  private throwIfStopped(error: unknown): void {
    this.throwIfCancelled()
    if (error instanceof RateLimitStop) throw error
  }

  private async sendRest(method: HttpMethod, url: string, options: Readonly<RestRequestOptions>): Promise<RestResponse> {
    await this.ensureToken()
    const { json } = options
    const base = this.requestHeaders(options.apiVersion)
    const headers = json === undefined ? base : { ...base, 'Content-Type': 'application/json' }
    return this.send(method, url, headers, json === undefined ? undefined : JSON.stringify(json), method !== 'GET')
  }

  // gql の HTTPXTransport.execute と同じ 4 つの失敗の文を作る。成功したら data と、許した errors
  private async sendGraphql(query: string, variables: Readonly<Record<string, JsonValue>>, isTolerated?: PathPredicate): Promise<GraphqlOutcome> {
    let response: RestResponse
    try {
      response = await this.send('POST', this.graphqlUrl, { ...this.requestHeaders(), 'Content-Type': 'application/json' }, JSON.stringify({ query, variables }), /^\s*mutation\b/u.test(query))
    }
    catch (error: unknown) {
      this.throwIfStopped(error)
      throw new GraphqlFailure(error instanceof Error ? error.message : String(error), { cause: error })
    }
    const { statusCode } = response

    // JSON でない応答。2xx 以外は httpx の状態の文、2xx は gql の文
    const raiseResponseError = (reason: string): never => {
      if (!response.isSuccess) {
        throw new GraphqlFailure(formatHttpStatusError({
          statusCode: response.statusCode,
          statusText: response.statusText,
          url: response.url,
          location: response.header('location'),
        }), { statusCode, responseBody: response.text })
      }
      throw new GraphqlFailure(`Server did not return a GraphQL result: ${reason}: ${response.text}`, { statusCode })
    }

    let result: JsonValue
    try {
      result = response.json()
    }
    catch {
      return raiseResponseError('Not a JSON answer')
    }

    // "errors" not in result and "data" not in result。オブジェクトはキーの有無、配列と文字列は「含まない」とみなす
    if (result === null || typeof result === 'number' || typeof result === 'boolean') {
      throw new GraphqlFailure(`argument of type '${pythonTypeName(result)}' is not a container or iterable`, { statusCode })
    }
    const object = isJsonObject(result) ? result : {}
    if (!Object.hasOwn(object, 'errors') && !Object.hasOwn(object, 'data')) {
      return raiseResponseError('No "data" or "errors" keys in answer')
    }

    // errors は status を問わず先頭の要素の文になる。許す errors（isTolerated）だけで data もあるときは、data と一緒に返す
    const errors = object['errors']
    const data = object['data']
    const tolerated = toleratedErrors(errors, data, isTolerated)
    if (tolerated === undefined && errors !== undefined && isTruthy(errors)) throw new GraphqlFailure(firstErrorText(errors), { statusCode, errorType: firstErrorType(errors) })

    if (data === undefined || data === null) throw new GraphqlFailure('Transport returned an ExecutionResult without data or errors', { statusCode })
    return { data: isJsonObject(data) ? data : {}, errors: tolerated ?? [] }
  }

  private classifyGraphqlFailure(failure: Readonly<GraphqlFailure>): GitHubAPIError {
    const { message } = failure
    const detail = { cause: failure, errorType: failure.errorType }
    if (isUnauthorized(failure)) return new GitHubAuthError(`GraphQL authentication error: ${message}`, detail)
    // 本文を参照するのは 403 だけにする。secondary rate limit は、errors の無い 403 で返ることがある
    const body = failure.statusCode === 403 ? failure.responseBody ?? '' : ''
    return isRateLimited({ statusCode: failure.statusCode, errorType: failure.errorType, text: `${message}\n${body}` })
      ? new GitHubRateLimitError(`GraphQL rate limit error: ${message}`, detail)
      : new GitHubAPIError(`GraphQL query error: ${message}`, detail)
  }

  private async runGraphql(query: string, variables: Readonly<Record<string, JsonValue>>, isTolerated?: PathPredicate): Promise<GraphqlOutcome> {
    // 認証の失敗と取り消しを、GraphQL の失敗に包まないよう try の外で待つ
    await this.ensureToken()
    try {
      return await this.sendGraphql(query, variables, isTolerated)
    }
    catch (error: unknown) {
      this.throwIfStopped(error)
      const failure = toGraphqlFailure(error)
      if (!isUnauthorized(failure)) throw this.classifyGraphqlFailure(failure)
      if (!await this.retryWithFallbackToken()) throw new GitHubAuthError(`GraphQL authentication error: ${failure.message}`, { cause: failure })
      try {
        return await this.sendGraphql(query, variables, isTolerated)
      }
      catch (retryError: unknown) {
        this.throwIfStopped(retryError)
        throw this.classifyGraphqlFailure(toGraphqlFailure(retryError))
      }
    }
  }

  // 絶対 URL（Link ヘッダの next など）は、API と同じ origin だけを辿る。
  // 別のホストへ Authorization を付けて送らないため
  private assertSameOrigin(target: string): void {
    if (!ABSOLUTE_URL.test(target)) return
    if (URL.canParse(target) && new URL(target).origin === new URL(this.apiUrl).origin) return
    throw new GitHubAPIError(`refusing to follow a URL on a different host than the API: ${target}`)
  }

  /**
  トークンが無ければ gh auth token を 1 回だけ読む。読めなければ GitHubAuthError、取り消されたら CancelledError
  */
  async ensureToken(): Promise<void> {
    if (this.token !== '') return
    this.ghToken ??= this.loadGhToken()
    await this.ghToken
  }

  /**
  REST の要求（401 のときは gh auth token に切り替えて 1 回だけ再試行する）。
  target は `/user` のようなパス（base の後ろにつなぐ）か、`https://` で始まる絶対 URL（Link ヘッダの next など）。
  失敗の状態コードは例外にせず、そのまま返す。呼び出し側が isSuccess を見て handleHttpError に渡す
  */
  async restRequest(method: HttpMethod, target: string, options: Readonly<RestRequestOptions> = {}): Promise<RestResponse> {
    this.assertSameOrigin(target)
    const url = buildUrl(this.apiUrl, target, options.params)
    const response = await this.sendRest(method, url, options)
    return response.statusCode === 401 && await this.retryWithFallbackToken() ? this.sendRest(method, url, options) : response
  }

  /**
  REST の要求を送り、成功した応答の JSON を返す。失敗の応答は handleHttpError の例外にする。
  本文が無い応答（204 など）には使わない
  */
  async restJson(method: HttpMethod, target: string, options: Readonly<RestRequestOptions> = {}): Promise<JsonValue> {
    const response = await this.restRequest(method, target, options)
    if (!response.isSuccess) this.handleHttpError(response)
    return response.json()
  }

  /**
  restJson の結果をオブジェクトとして返す（オブジェクトでなければ空のオブジェクト。Python の as_dict と同じ）
  */
  async restObject(method: HttpMethod, target: string, options: Readonly<RestRequestOptions> = {}): Promise<JsonObject> {
    return asObject(await this.restJson(method, target, options))
  }

  /**
  HTTP エラーの応答を、状態コード別の例外にして投げる
  */
  handleHttpError(response: RestResponse): never {
    const detail = { statusCode: response.statusCode, responseBody: response.text }
    if (response.statusCode === 401) {
      throw new GitHubAuthError('authentication failed: check the token', detail)
    }
    if (response.statusCode === 404) {
      throw new GitHubNotFoundError(`resource not found: ${response.url}`, detail)
    }
    if (response.statusCode === 429 || (response.statusCode === 403 && isRateLimited({ statusCode: 403, text: response.text }))) {
      throw new GitHubRateLimitError('API rate limit reached', detail)
    }
    if (response.statusCode === 403) {
      throw new GitHubAPIError('access denied', detail)
    }
    throw new GitHubAPIError(`GitHub API error: ${String(response.statusCode)}`, detail)
  }

  /**
  GraphQL を実行する。失敗は応答の状態コードと errors の type で分類する。
  状態が 401（または type が UNAUTHORIZED）は GitHubAuthError。gh auth token に 1 回切り替えて再試行する。
  レート制限は GitHubRateLimitError、それ以外は GitHubAPIError
  */
  async executeGraphql(query: string, variables: Readonly<Record<string, JsonValue>> = {}): Promise<JsonObject> {
    const { data } = await this.runGraphql(query, variables)
    return data
  }

  /**
  executeGraphql の、部分エラーを許す版。data があり、errors のすべてが isTolerated を満たすとき、例外にせず data と errors を返す。
  それ以外の errors は executeGraphql と同じ例外になる
  */
  async executeGraphqlTolerating(query: string, variables: Readonly<Record<string, JsonValue>>, isTolerated: PathPredicate): Promise<GraphqlOutcome> {
    return this.runGraphql(query, variables, isTolerated)
  }
}
