import { chmodSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { Server as NetServer } from 'node:net'
import path from 'node:path'
import process from 'node:process'

import { z } from 'zod'

import { prerequisitesData, pullRequestNode } from '../../../../../../libs/workflow-core/tests/_helpers/prerequisites.js'
import type { IssueSpec, PullRequestSpec, TargetSpec } from '../../../../../../libs/workflow-core/tests/_helpers/prerequisites.js'
import { ignoredDiagnostics } from '../../../../../../libs/workflow-core/tests/_helpers/recording-diagnostics.js'
import { GitHubClient } from '../../../../../../libs/workflow-core/src/infra/github/index.js'
import type { CoreState } from './state.js'

export interface ReceivedRequest {
  readonly method: string
  // 受信したままの、符号化されたパスとクエリ
  readonly url: string
}

export interface RestReply {
  readonly status: number
  readonly body?: unknown
  readonly headers?: Readonly<Record<string, string>>
}

// 'hang' は、接続を受け付けたまま応答しない
export type RestResponder = (request: ReceivedRequest) => RestReply | 'hang'

export interface HttpDouble {
  readonly url: string
  readonly requests: ReceivedRequest[]
  readonly server: Server
}

/**
GitHub の API のテストダブルが返す状態。Given の step が書き込む
*/
export class GithubState {
  readonly issues = new Map<number, IssueSpec>()
  readonly blockedBy = new Map<number, readonly number[]>()
  readonly bodies = new Map<number, string>()
  // Issue に関連付けない PR。前提の PR のマージ先のブランチからの PR に使う
  readonly pullRequests: PullRequestSpec[] = []
  // 前提の件数として応答に記載する値。省略すると、応答に含めた件数
  blockedByTotal: number | undefined
  graphqlErrorMessage: string | undefined
  // GraphQL のすべての要求に返す応答。省略すると、issues と blockedBy から作成した応答
  graphql: RestReply | undefined
  rest: RestResponder = () => ({ status: 404, body: { message: 'Not Found' } })
  token = 'ghp_secret_for_test'
  // 読み取る対象のリポジトリとブランチの名前、Issue の番号
  repository = 'demo'
  branch = 'main'
  issueNumber = 12
  api: HttpDouble | undefined
  other: HttpDouble | undefined

  issue(number: number): IssueSpec {
    return this.issues.get(number) ?? { number, column: 'Ready' }
  }

  update(number: number, change: Readonly<Partial<IssueSpec>>): void {
    this.issues.set(number, { ...this.issue(number), ...change })
  }
}

async function readBody(request: IncomingMessage): Promise<string> {
  request.setEncoding('utf8')
  let body = ''
  for await (const chunk of request) body += String(chunk)
  return body
}

function reply(response: ServerResponse, sent: RestReply): void {
  response.writeHead(sent.status, { 'content-type': 'application/json', ...sent.headers })
  response.end(JSON.stringify(sent.body ?? {}))
}

async function listen(handle: (request: IncomingMessage, response: ServerResponse) => Promise<void>): Promise<HttpDouble> {
  const requests: ReceivedRequest[] = []
  const server = createServer((request, response) => {
    requests.push({ method: request.method ?? '', url: request.url ?? '' })
    void handle(request, response)
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  return { url: `http://127.0.0.1:${String(portOf(server))}`, requests, server }
}

export function portOf(server: Server | NetServer): number {
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('サーバが TCP のポートで待ち受けていない')
  return address.port
}

const graphqlRequest = z.object({ variables: z.object({ number: z.number().optional(), headRefName: z.string().optional() }) })
type GraphqlRequest = z.output<typeof graphqlRequest>

const blockedByShape = z.looseObject({ totalCount: z.number() })
const issueShape = z.looseObject({ blockedBy: blockedByShape })
const prerequisitesShape = z.looseObject({ repository: z.looseObject({ issue: issueShape }) })

function targetOf(state: GithubState, number: number): TargetSpec {
  const blockers = (state.blockedBy.get(number) ?? []).map(blocker => state.issue(blocker))
  const body = state.bodies.get(number)
  return { ...state.issue(number), blockedBy: blockers, ...(body !== undefined && { body }) }
}

function prerequisitesOf(state: GithubState, number: number): unknown {
  const data = prerequisitesShape.parse(prerequisitesData(targetOf(state, number)))
  if (state.blockedByTotal !== undefined) data.repository.issue.blockedBy.totalCount = state.blockedByTotal
  return data
}

function pullRequestsByHead(state: GithubState, head: string): unknown {
  const linked = [...state.issues].flatMap(([, { owner = 'acme', repo: repository = 'demo', pullRequests = [] }]) => pullRequests.map(pullRequest => ({ owner, repository, pullRequest })))
  const others = state.pullRequests.map(pullRequest => ({ owner: 'acme', repository: 'demo', pullRequest }))
  const nodes = [...linked, ...others].filter(({ pullRequest }) => pullRequest.head === head).map(({ owner, repository, pullRequest }) => pullRequestNode(pullRequest, owner, repository))
  return { repository: { pullRequests: { pageInfo: { hasNextPage: false }, nodes } } }
}

function graphqlReply(state: GithubState, request: GraphqlRequest): RestReply {
  if (state.graphql !== undefined) return state.graphql
  if (state.graphqlErrorMessage !== undefined) return { status: 200, body: { errors: [{ message: state.graphqlErrorMessage }] } }
  // 製品のクエリには操作の名前が無いので、変数で見分ける
  const { headRefName, number } = request.variables
  if (headRefName !== undefined) return { status: 200, body: { data: pullRequestsByHead(state, headRefName) } }
  if (number !== undefined) return { status: 200, body: { data: prerequisitesOf(state, number) } }
  return { status: 400, body: { message: 'unknown operation' } }
}

/**
`gh auth token` が失敗する gh を、PATH の先頭に配置する。本物の gh のトークンを読み取らないようにする
*/
export function installFailingGh(core: CoreState): void {
  const bin = core.temporaryDirectory()
  const gh = path.join(bin, 'gh')
  writeFileSync(gh, '#!/bin/sh\nexit 1\n')
  chmodSync(gh, 0o755)
  process.env['PATH'] = `${bin}${path.delimiter}${process.env['PATH'] ?? ''}`
}

/**
GitHub の API のテストダブルを起動し、PECOT_GITHUB_API_URL で接続先にする。起動済みなら、同じテストダブルを返す
*/
export async function startGithub(core: CoreState): Promise<HttpDouble> {
  const state = core.github
  if (state.api !== undefined) return state.api
  installFailingGh(core)
  state.api = await listen(async (request, response) => {
    if (request.method === 'POST' && request.url === '/graphql') {
      const body: unknown = JSON.parse(await readBody(request))
      reply(response, graphqlReply(state, graphqlRequest.parse(body)))
      return
    }
    const sent = state.rest({ method: request.method ?? '', url: request.url ?? '' })
    if (sent !== 'hang') reply(response, sent)
  })
  process.env['PECOT_GITHUB_API_URL'] = state.api.url
  return state.api
}

/**
GitHub の API と異なるホストのテストダブルを起動する。URL のホストの名前を localhost にする
*/
export async function startOtherHost(core: CoreState): Promise<HttpDouble> {
  const started = await listen(async (_request, response) => {
    reply(response, { status: 200, body: [] })
    await Promise.resolve()
  })
  core.github.other = { ...started, url: started.url.replace('127.0.0.1', 'localhost') }
  return core.github.other
}

/**
接続を拒否するアドレス。テストダブルを起動して閉じた後のポートを使用する
*/
export async function refusedUrl(): Promise<string> {
  const started = await listen(async () => {
    await Promise.resolve()
  })
  await closeDouble(started)
  return started.url
}

export async function closeDouble(double: HttpDouble): Promise<void> {
  double.server.closeAllConnections()
  await new Promise<void>((resolve) => {
    double.server.close(() => {
      resolve()
    })
  })
}

export function clientOf(core: CoreState, timeoutMilliseconds?: number): GitHubClient {
  return new GitHubClient({ host: 'github.com', token: core.github.token, diagnostics: ignoredDiagnostics, timeoutMilliseconds })
}
