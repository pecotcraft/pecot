/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- node:http の型は readonly にできない */
// app_create の要求を実物の GitHub に転送する、127.0.0.1 の中継サーバと、登録された鍵の読み取りと削除。
// CI のトークンと GitHub の画面の操作では得られない 2 つの応答（一時コードの交換と permissions.admin）だけを置き換える
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createServer } from 'node:http'
import { text } from 'node:stream/consumers'

import { z } from 'zod'

import { forwardRequest } from '../../../../../tools/scenario-runs/src/infra/forward-request.js'
import type { ForwardedAnswer } from '../../../../../tools/scenario-runs/src/infra/forward-request.js'
import { githubRequests } from '../../../../../tools/scenario-runs/src/infra/github-requests.js'
import { requireSandboxGhCall } from '../../../../../tools/scenario-runs/src/infra/sandbox-target.js'

const API = 'https://api.github.com'
const TEMPORARY_REPOSITORY = /^pecotcraft\/pecot-ci-tmp-[\w-]+$/u
const REQUEST_HEADERS = ['accept', 'authorization', 'content-type', 'if-none-match', 'user-agent', 'x-github-api-version']

const REPOSITORY = z.looseObject({ permissions: z.record(z.string(), z.boolean()).optional() })
const SECRET = z.looseObject({ name: z.string() })
const SECRETS = z.looseObject({ secrets: z.array(SECRET) })
const VARIABLE = z.looseObject({ name: z.string(), value: z.string() })
const VARIABLES = z.looseObject({ variables: z.array(VARIABLE) })

/**
リポの Actions に登録する variable と secret の名前
*/
export interface KeyNames {
  readonly variable: string
  readonly secret: string
}

export interface RelayedRead {
  readonly path: string
  readonly status: number
  readonly body: string
}

/**
GET の要求だけを転送し、応答を記録する中継サーバ
*/
export interface GithubReadRelay {
  readonly url: string
  readonly reads: () => readonly RelayedRead[]
  readonly close: () => Promise<void>
}

export interface GithubRelay {
  readonly url: string
  /**
  一時コードの交換に、GitHub へ転送せずに 201 で返す App を決める。呼び出さなければ、交換も転送する
  */
  readonly convertTo: (app: Readonly<Record<string, unknown>>) => void
  readonly close: () => Promise<void>
}

/**
CI が作成した一時的なリポ。ほかのリポの鍵を変更しないよう、名前が違えば例外を投げる
*/
export function temporaryRepository(): string {
  const fullName = process.env['PECOT_SANDBOX_REPOSITORY'] ?? ''
  if (!TEMPORARY_REPOSITORY.test(fullName)) throw new Error(`鍵を登録できるのは、CI が作成する pecotcraft/pecot-ci-tmp-* だけです: PECOT_SANDBOX_REPOSITORY=${fullName}`)
  return fullName
}

function send(response: ServerResponse, status: number, body: string, headers?: Readonly<Record<string, string>>): void {
  response.writeHead(status, headers ?? { 'content-type': 'application/json' })
  response.end(body)
}

interface Upstream {
  readonly kind: 'conversion' | 'keys' | 'repository'
  readonly method: string
  readonly url: string
}

// app_create がリポへの登録で使う要求の一覧。トークンをほかの宛先に送らないよう、宛先は要求の URL でなく、この一覧の値から決める
function upstreamsOf(fullName: string, names: KeyNames, code: string): ReadonlyMap<string, Upstream> {
  const repository = `/repos/${fullName}`
  const secret = `${repository}/actions/secrets/${names.secret}`
  const variable = `${repository}/actions/variables/${names.variable}`
  const requests: readonly (readonly [Upstream['kind'], string, string])[] = [
    ['conversion', 'POST', `/app-manifests/${code}/conversions`],
    ['repository', 'GET', repository],
    ['keys', 'GET', `${repository}/actions/secrets/public-key`],
    ['keys', 'GET', secret],
    ['keys', 'PUT', secret],
    ['keys', 'GET', variable],
    ['keys', 'PATCH', variable],
    ['keys', 'POST', `${repository}/actions/variables`],
  ]
  return new Map(requests.map(([kind, method, path]) => [`${method} ${path}`, { kind, method, url: `${API}${path}` }]))
}

async function forward(upstream: Pick<Upstream, 'method' | 'url'>, request: IncomingMessage, body: string): Promise<ForwardedAnswer> {
  const headers = Object.fromEntries(REQUEST_HEADERS.flatMap((name) => {
    const value = Object.entries(request.headers).find(([key]) => key === name)?.[1]
    return typeof value === 'string' ? [[name, value]] : []
  }))
  return await forwardRequest({ method: upstream.method, url: upstream.url, headers, body })
}

type Handle = (request: IncomingMessage, response: ServerResponse) => Promise<void>

async function listen(handle: Handle): Promise<{ readonly url: string, readonly close: () => Promise<void> }> {
  async function answerRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      await handle(request, response)
    }
    catch (error: unknown) {
      send(response, 502, JSON.stringify({ message: `the relay could not reach GitHub: ${error instanceof Error ? error.message : String(error)}` }))
    }
  }

  const server = createServer((request, response) => {
    void answerRequest(request, response)
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('中継サーバのポートを取得できません')
  return {
    url: `http://127.0.0.1:${String(address.port)}`,
    close: async () => {
      server.closeAllConnections()
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve()
        })
      })
    },
  }
}

/**
fullName のリポの読み取りを GitHub に転送する中継サーバを起動する
*/
export async function startGithubReadRelay(fullName: string): Promise<GithubReadRelay> {
  const reads: RelayedRead[] = []
  const { url, close } = await listen(async (request, response) => {
    const target = request.url ?? ''
    const { pathname, search } = new URL(target, API)
    if (request.method !== 'GET' || !pathname.startsWith(`/repos/${fullName}/`)) {
      send(response, 500, JSON.stringify({ message: `the relay does not forward ${request.method ?? ''} ${target}` }))
      return
    }
    // 受信した値は、エンコードしてから転送先の URL に連結する（CodeQL の js/request-forgery）。受信した時点のエスケープは、二重にエンコードしない
    const path = pathname.split('/').map(segment => encodeURIComponent(segment).replaceAll('%25', '%')).join('/')
    const query = search === '' ? '' : `?${search.slice(1)}`
    const answer = await forward({ method: 'GET', url: `${API}${path}${query}` }, request, '')
    reads.push({ path: `${pathname}${search}`, status: answer.status, body: answer.text })
    send(response, answer.status, answer.text, answer.headers)
  })
  return { url, reads: () => reads, close }
}

/**
fullName への鍵の登録と、code の交換を GitHub に転送する中継サーバを起動する
*/
export async function startGithubRelay(fullName: string, names: KeyNames, code: string): Promise<GithubRelay> {
  const upstreams = upstreamsOf(fullName, names, code)
  let converted: Readonly<Record<string, unknown>> | undefined

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const target = `${request.method ?? ''} ${request.url ?? ''}`
    const upstream = upstreams.get(target)
    const body = await text(request)
    if (upstream === undefined) {
      send(response, 500, JSON.stringify({ message: `the relay does not forward ${target}` }))
      return
    }
    if (converted !== undefined && upstream.kind === 'conversion') {
      send(response, 201, JSON.stringify(converted))
      return
    }
    const answer = await forward(upstream, request, body)
    if (upstream.kind === 'repository' && answer.status === 200) {
      const repository = REPOSITORY.parse(JSON.parse(answer.text))
      send(response, 200, JSON.stringify({ ...repository, permissions: { ...repository.permissions, admin: true } }), answer.headers)
      return
    }
    send(response, answer.status, answer.text, answer.headers)
  }

  const { url, close } = await listen(handle)
  return {
    url,
    convertTo: (app) => {
      converted = app
    },
    close,
  }
}

const github = githubRequests({
  guard: (arguments_) => {
    requireSandboxGhCall(arguments_)
  },
})

/**
リポの Actions の鍵。secret の値は GitHub から読めないので、有無だけを返す
*/
export function readRepositoryKeys(fullName: string, names: KeyNames): { readonly hasSecret: boolean, readonly variable: string | undefined } {
  const secrets = github.send(`repos/${fullName}/actions/secrets?per_page=100`, 'GET')
  const variables = github.send(`repos/${fullName}/actions/variables?per_page=30`, 'GET')
  return {
    hasSecret: SECRETS.parse(secrets).secrets.some(({ name }) => name === names.secret),
    variable: VARIABLES.parse(variables).variables.find(({ name }) => name === names.variable)?.value,
  }
}

/**
リポの Actions から、登録されている 2 つの鍵を削除する
*/
export function deleteRepositoryKeys(fullName: string, names: KeyNames): void {
  const keys = readRepositoryKeys(fullName, names)
  if (keys.hasSecret) github.send(`repos/${fullName}/actions/secrets/${names.secret}`, 'DELETE')
  if (keys.variable !== undefined) github.send(`repos/${fullName}/actions/variables/${names.variable}`, 'DELETE')
}
