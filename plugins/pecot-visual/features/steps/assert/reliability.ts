/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { connectInProcess, inWork } from './in-process-server.js'
import { resultOf, structuredOf } from './tool-call.js'

Given(/^エージェントが `drawio_create` を、存在しない `\/work\/none\.drawio` を指定して呼び出し、エラーの結果を受け取っている$/, async function (this: AssertWorld) {
  const client = await connectInProcess(this)
  const failed = await client.callTool({ name: 'drawio_create', arguments: { input_path: inWork(this, '/work/none.drawio') } })
  if (failed.isError !== true) throw new Error(`存在しない図の呼び出しが成功しました: ${JSON.stringify(failed)}`)
})

Then('結果に `isError` が無く、`url` が返る', function (this: AssertWorld) {
  assert.deepEqual(
    { failed: 'isError' in resultOf(this), url: String(structuredOf(this)['url']).startsWith('https://') },
    { failed: false, url: true },
  )
})
