/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { occupiedOf, occupy } from './external-interface.js'
import { assertNoticed } from './hook-notice.js'
import { useInProcess } from './in-process-server.js'

const completed = new WeakSet<AssertWorld>()

Given('同じ MCP サーバで、ほかのツールが実行中で、まだ完了していない', async function (this: AssertWorld) {
  await occupy(this)
  const { occupying, release } = occupiedOf(this)
  const observe = async (): Promise<void> => {
    await occupying
    completed.add(this)
  }
  const observed = observe()
  // 接続を閉じる後片付けより先に、実行中のツールを完了させる
  this.afterScenario.unshift(async () => {
    release()
    await observed
  })
  useInProcess(this)
})

Then(/^実行中のツールが完了する前に、結果の `additionalContext` に `([^`]+)` が記載される$/, function (this: AssertWorld, text: string) {
  assert.equal(completed.has(this), false)
  assertNoticed(this, [text])
})
