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
SQS の ListQueues と同じく、MaxResults を受け取ったときだけ NextToken を返す
*/
async function respond(urls: readonly string[], request: IncomingMessage, response: ServerResponse): Promise<void> {
  const body = await readBody(request)
  if (request.headers['x-amz-target'] !== LIST_QUEUES_TARGET || !isRecord(body)) {
    response.writeHead(400).end()
    return
  }
  const { MaxResults: maxResults, NextToken: nextToken } = body
  const start = typeof nextToken === 'string' ? Number(nextToken) : 0
  const end = start + (typeof maxResults === 'number' ? maxResults : DEFAULT_PAGE_SIZE)
  const hasNextToken = typeof maxResults === 'number' && end < urls.length
  response.writeHead(200, { 'content-type': 'application/x-amz-json-1.0' })
  response.end(JSON.stringify({ QueueUrls: urls.slice(start, end), ...(hasNextToken && { NextToken: String(end) }) }))
}

/**
SQS のモックサーバを起動し、Scenario の AWS の設定ファイルで、実物の awscli の接続先にする
*/
export async function startSqsServer(session: Session, urls: readonly string[]): Promise<void> {
  const server = createServer((request, response) => {
    void respond(urls, request, response)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  session.closers.push(() => {
    server.closeAllConnections()
    server.close()
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('SQS のモックサーバのポートを取得できません')
  const directory = scenarioDirectory(session, 'aws')
  writeFileSync(awsConfigPath(directory), `[default]\nregion = ap-northeast-1\nendpoint_url = http://127.0.0.1:${String(address.port)}\n`)
  writeFileSync(awsCredentialsPath(directory), '[default]\naws_access_key_id = mock\naws_secret_access_key = mock\n')
}
