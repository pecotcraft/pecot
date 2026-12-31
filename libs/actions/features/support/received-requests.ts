// GitHub サーバのテストダブルが、When の実行で受信した要求と、その時刻
import type { World } from '@cucumber/cucumber'

import type { FakeGithub, RecordedRequest, RequestTiming } from '../../../workflow-core/tests/_helpers/fake-github/server.js'

export interface ReceivedRequest {
  readonly request: RecordedRequest
  readonly timing: RequestTiming
  /**
  Authorization ヘッダーのトークン。要求を送信した job を区別する
  */
  readonly token: string
}

const SERVERS = new WeakMap<World, FakeGithub>()

export function setServer(world: World, github: FakeGithub): void {
  SERVERS.set(world, github)
}

/**
受信した要求の全部。受信した順
*/
export function receivedRequests(world: World): readonly ReceivedRequest[] {
  const github = SERVERS.get(world)
  if (github === undefined) throw new Error('ワークフローをまだ実行していません')
  const timings = github.timings()
  const tokens = github.tokens()
  return github.requests().map((request, index) => {
    const timing = timings.at(index)
    if (timing === undefined) throw new Error('受信した時刻の無い要求があります')
    return { request, timing, token: tokens.at(index) ?? '' }
  })
}
