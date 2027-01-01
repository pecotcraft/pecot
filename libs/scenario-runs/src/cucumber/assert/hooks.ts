import { After, Before, setDefaultTimeout } from '@cucumber/cucumber'

import type { AssertWorld } from './world.js'

// 外のシステムの応答を待つ step がある。Cucumber.js の既定の 5 秒では足りない
setDefaultTimeout(30 * 60 * 1000)

// CI が GH_TOKEN に渡すトークンは 1 時間で切れるので、App の鍵があれば Scenario ごとに作り直す
Before({ tags: '@github', name: '検証用のリポのトークンを更新する' }, async function (this: AssertWorld) {
  await this.refreshToken()
})

After({ name: '検証用の書き込みを片付ける' }, async function (this: AssertWorld) {
  try {
    for (const close of this.afterScenario) await close()
  }
  finally {
    await this.closeGithub()
  }
})
