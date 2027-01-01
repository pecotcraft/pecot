/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { occupiedOf, occupy } from './external-interface.js'
import { assertNoticed } from './hook-notice.js'
import { useInProcess } from './in-process-server.js'

// 完了を待つ実装なら、この時間の後に結果が返り、Then が失敗する。要求の時間切れ（60 秒）より短くする
const OCCUPIED_MS = 20_000

const completed = new WeakSet<AssertWorld>()

export function assertNotWaited(world: AssertWorld): void {
  assert.equal(completed.has(world), false, 'ほかのツールの完了を待ってから結果が返りました')
}

Given('同じ MCP サーバで実行中のほかのツールが、まだ完了していない', async function (this: AssertWorld) {
  await occupy(this)
  const { occupying, release } = occupiedOf(this)
  const observe = async (): Promise<void> => {
    await occupying
    completed.add(this)
  }
  const observed = observe()
  const timer = setTimeout(release, OCCUPIED_MS)
  // 接続を閉じる後片付けより先に、実行中のツールを完了させる
  this.afterScenario.unshift(async () => {
    clearTimeout(timer)
    release()
    await observed
  })
  useInProcess(this)
})

const NOTICES: ReadonlyMap<string, string> = new Map([
  ['誇張表現の違反', 'no-ai-hype-expressions'],
  ['必須の項目の不足', 'must have required property \'category\''],
])

Then(/^実行中のツールが完了する前に、(誇張表現の違反|必須の項目の不足)がエージェントに通知される$/, function (this: AssertWorld, violation: string) {
  assertNotWaited(this)
  assertNoticed(this, [NOTICES.get(violation) ?? violation])
})
