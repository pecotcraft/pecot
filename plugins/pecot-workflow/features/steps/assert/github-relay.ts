/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- node:http の型は readonly にできない */
// app_create の要求を実物の GitHub に転送する、127.0.0.1 の中継サーバと、登録された鍵の読み取りと削除。
// CI のトークンと GitHub の画面の操作では得られない 2 つの応答（一時コードの交換と permissions.admin）だけを置き換える
import { execFile } from 'node:child_process'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createServer } from 'node:http'
import { text } from 'node:stream/consumers'
import { promisify } from 'node:util'

import { z } from 'zod'

import { requireSandboxGhCall } from '../../../../../libs/scenario-runs/src/infra/sandbox-target.js'

const API = 'https://api.github.com'
const TEMPORARY_REPOSITORY = /^pecotcraft\/pecot-ci-tmp-[\w-]+$/u
const REQUEST_HEADERS = ['accept', 'authorization', 'content-type', 'user-agent', 'x-github-api-version']
// fetch が本文を展開するので、元の本文の長さと圧縮の形式は返さない
const DROPPED_HEADERS: ReadonlySet<string> = new Set(['connection', 'content-encoding', 'content-length', 'transfer-encoding'])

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

async function forward(upstream: Upstream, request: IncomingMessage, body: string): Promise<{ readonly status: number, readonly text: string, readonly headers: Readonly<Record<string, string>> }> {
  const headers = Object.fromEntries(REQUEST_HEADERS.flatMap((name) => {
    const value = Object.entries(request.headers).find(([key]) => key === name)?.[1]
    return typeof value === 'string' ? [[name, value]] : []
  }))
  const answer = await fetch(upstream.url, { method: upstream.method, headers, redirect: 'manual', ...body !== '' && { body } })
  return { status: answer.status, text: await answer.text(), headers: Object.fromEntries([...answer.headers].filter(([name]) => !DROPPED_HEADERS.has(name))) }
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
    convertTo: (app) => {
      converted = app
    },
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

async function ghApi(arguments_: readonly string[]): Promise<string> {
  const all = ['api', ...arguments_]
  requireSandboxGhCall(all)
  const { stdout } = await promisify(execFile)('gh', all, { encoding: 'utf8' })
  return stdout
}

/**
リポの Actions の鍵。secret の値は GitHub から読めないので、有無だけを返す
*/
export async function readRepositoryKeys(fullName: string, names: KeyNames): Promise<{ readonly hasSecret: boolean, readonly variable: string | undefined }> {
  const [secrets, variables] = await Promise.all([ghApi([`repos/${fullName}/actions/secrets?per_page=100`]), ghApi([`repos/${fullName}/actions/variables?per_page=30`])])
  return {
    hasSecret: SECRETS.parse(JSON.parse(secrets)).secrets.some(({ name }) => name === names.secret),
    variable: VARIABLES.parse(JSON.parse(variables)).variables.find(({ name }) => name === names.variable)?.value,
  }
}

/**
リポの Actions から、登録されている 2 つの鍵を削除する
*/
export async function deleteRepositoryKeys(fullName: string, names: KeyNames): Promise<void> {
  const keys = await readRepositoryKeys(fullName, names)
  if (keys.hasSecret) await ghApi(['-X', 'DELETE', `repos/${fullName}/actions/secrets/${names.secret}`])
  if (keys.variable !== undefined) await ghApi(['-X', 'DELETE', `repos/${fullName}/actions/variables/${names.variable}`])
}
