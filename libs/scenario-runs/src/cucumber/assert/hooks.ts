import process from 'node:process'

import { After, Before, setDefaultTimeout } from '@cucumber/cucumber'

import { sandboxTokenSource } from '../../infra/sandbox-token.js'
import type { AssertWorld } from './world.js'

// 外のシステムの応答を待つ step がある。Cucumber.js の既定の 5 秒では足りない
setDefaultTimeout(30 * 60 * 1000)

// CI が GH_TOKEN に渡す installation access token は 1 時間で切れるので、App の鍵があれば Scenario ごとに作り直す
const sandboxToken = sandboxTokenSource({ clientId: process.env['PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID'], privateKey: process.env['PECOT_CI_SANDBOX_WRITER_APP_PRIVATE_KEY'] })

Before({ name: '検証用のリポのトークンを更新する' }, function () {
  const fresh = sandboxToken()
  if (fresh !== undefined) process.env['GH_TOKEN'] = fresh
})

After({ name: '検証用の書き込みを片付ける' }, async function (this: AssertWorld) {
  try {
    for (const close of this.afterScenario) await close()
  }
  finally {
    await this.closeGithub()
  }
})
