/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import { Given, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { connectInProcess, inWork } from './in-process-server.js'
import { invokeTool } from './tool-call.js'

Given('エージェントが、存在しない図の変換を要求し、エラーを受け取っている', async function (this: AssertWorld) {
  const client = await connectInProcess(this)
  const failed = await client.callTool({ name: 'drawio_create', arguments: { input_path: inWork(this, '/work/none.drawio') } })
  if (failed.isError !== true) throw new Error(`存在しない図の呼び出しが成功しました: ${JSON.stringify(failed)}`)
})

// 前の step がつないだ接続のまま、ツールを呼び出す
When('エージェントが、同じ接続で、図を変換する', async function (this: AssertWorld) {
  await invokeTool(this, 'drawio_create', { input_path: '/work/flow.drawio' })
})
