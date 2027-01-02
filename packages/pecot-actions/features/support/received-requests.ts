/* eslint-disable security/detect-non-literal-fs-filename -- Scenario が作成した一時ファイルだけを読む */
// GitHub サーバのテストダブルと、公開スキーマの取得先のテストダブルが、When の実行で受信した要求と、その時刻
import { existsSync, readFileSync } from 'node:fs'

import type { World } from '@cucumber/cucumber'

import { z } from 'zod'

import type { FakeGithub, RecordedRequest, RequestTiming } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'

export interface ReceivedRequest {
  readonly request: RecordedRequest
  readonly timing: RequestTiming
  /**
  Authorization ヘッダーのトークン。要求を送信した job を区別する
  */
  readonly token: string
  /**
  応答の状態コード。応答しなければ 0
  */
  readonly status: number
}

const SERVERS = new WeakMap<World, FakeGithub>()
const SCHEMA_LOGS = new WeakMap<World, string>()
const SCHEMA_REQUEST = z.object({ url: z.string(), receivedAt: z.number(), respondedAt: z.number() })

export function setServer(world: World, github: FakeGithub): void {
  SERVERS.set(world, github)
}

/**
公開スキーマの取得先のテストダブル（schema-stub.mjs）が、要求を記録するファイルを設定する
*/
export function setSchemaLog(world: World, file: string): void {
  SCHEMA_LOGS.set(world, file)
}

// schema-stub.mjs は action のプロセスで動くので、時刻をこのプロセスの performance.now に換算する
function schemaRequests(file: string): readonly ReceivedRequest[] {
  const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(line => line !== '') : []
  return lines.map((line) => {
    const { url, receivedAt, respondedAt } = SCHEMA_REQUEST.parse(JSON.parse(line))
    return {
      request: { type: 'rest', method: 'GET', path: url, query: {}, auth: '' },
      timing: { receivedAt: receivedAt - performance.timeOrigin, respondedAt: respondedAt - performance.timeOrigin },
      token: '',
      status: 200,
    }
  })
}

/**
受信した要求の全部。受信した順
*/
export function receivedRequests(world: World): readonly ReceivedRequest[] {
  const github = SERVERS.get(world)
  if (github === undefined) throw new Error('ワークフローをまだ実行していません')
  const timings = github.timings()
  const tokens = github.tokens()
  const statuses = github.statuses()
  const received = github.requests().map((request, index) => {
    const timing = timings.at(index)
    if (timing === undefined) throw new Error('受信した時刻の無い要求があります')
    return { request, timing, token: tokens.at(index) ?? '', status: statuses.at(index) ?? 0 }
  })
  const log = SCHEMA_LOGS.get(world)
  return log === undefined ? received : [...received, ...schemaRequests(log)].toSorted((a, b) => a.timing.receivedAt - b.timing.receivedAt)
}
