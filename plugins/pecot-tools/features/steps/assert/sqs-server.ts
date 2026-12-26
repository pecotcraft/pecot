/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- http の型と Session は可変 */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の実行のディレクトリ（リポの外）の中 */
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { json } from 'node:stream/consumers'

import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { awsConfigPath, awsCredentialsPath } from './awscli-environment.js'
import { scenarioDirectory, type Session } from './session.js'

const DEFAULT_PAGE_SIZE = 1000
const LIST_QUEUES_TARGET = 'AmazonSQS.ListQueues'

/**
リージョンのキューの URL
*/
type QueueUrlsOf = (region: string) => readonly string[]

/**
JSON でない要求では undefined を返す
*/
async function readBody(request: IncomingMessage): Promise<unknown> {
  try {
    return await json(request)
  }
  catch {
    return undefined
  }
}

/**
要求の署名（`AWS4-HMAC-SHA256 Credential=<キー>/<日付>/<リージョン>/sqs/aws4_request`）のリージョン
*/
function signedRegion(request: IncomingMessage): string {
  return /Credential=[^/]+\/\d+\/([\w-]+)\/sqs\//.exec(request.headers.authorization ?? '')?.[1] ?? ''
}

/**
SQS の ListQueues と同じく、MaxResults を受け取ったときだけ NextToken を返す
*/
async function respond(queueUrlsOf: QueueUrlsOf, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const body = await readBody(request)
  if (request.headers['x-amz-target'] !== LIST_QUEUES_TARGET || !isRecord(body)) {
    response.writeHead(400).end()
    return
  }
  const urls = queueUrlsOf(signedRegion(request))
  const { MaxResults: maxResults, NextToken: nextToken } = body
  const start = typeof nextToken === 'string' ? Number(nextToken) : 0
  const end = start + (typeof maxResults === 'number' ? maxResults : DEFAULT_PAGE_SIZE)
  const hasNextToken = typeof maxResults === 'number' && end < urls.length
  response.writeHead(200, { 'content-type': 'application/x-amz-json-1.0' })
  response.end(JSON.stringify({ QueueUrls: urls.slice(start, end), ...(hasNextToken && { NextToken: String(end) }) }))
}

/**
SQS のモックサーバを起動し、接続先の URL を返す
*/
export async function startSqsServer(session: Session, queueUrlsOf: QueueUrlsOf): Promise<string> {
  const server = createServer((request, response) => {
    void respond(queueUrlsOf, request, response)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  session.closers.push(() => {
    server.closeAllConnections()
    server.close()
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('SQS のモックサーバのポートを取得できません')
  return `http://127.0.0.1:${String(address.port)}`
}

/**
Scenario の AWS の設定ファイルに、モックサーバに接続するプロファイルだけを記載する
*/
export function writeMockProfile(session: Session, profile: string, settings: { readonly region: string, readonly endpoint: string }): void {
  const directory = scenarioDirectory(session, 'aws')
  const section = profile === 'default' ? profile : `profile ${profile}`
  writeFileSync(awsConfigPath(directory), `[${section}]\nregion = ${settings.region}\nendpoint_url = ${settings.endpoint}\n`)
  writeFileSync(awsCredentialsPath(directory), `[${profile}]\naws_access_key_id = mock\naws_secret_access_key = mock\n`)
}
