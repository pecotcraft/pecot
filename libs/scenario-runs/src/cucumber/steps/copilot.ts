/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { mkdirSync } from 'node:fs'
import path from 'node:path'

import { Given } from '@cucumber/cucumber'

import { copyPlugin } from '../../infra/copy-plugin.js'
import { startModelResponder } from '../../stub/model-responder.js'
import { REPO_ROOT } from '../world.js'
import type { ScenarioWorld } from '../world.js'

Given('利用者が Copilot CLI で {word} を読み込んでいる', function (this: ScenarioWorld, plugin: string) {
  this.cli = 'copilot'
  this.pluginDirs.push(copyPlugin({ repoRoot: REPO_ROOT, name: plugin, runDirectory: this.runDirectory }))
})

Given('子のセッションのモデルを手元の応答役にする', async function (this: ScenarioWorld) {
  mkdirSync(this.runDirectory, { recursive: true })
  const responder = await startModelResponder(this.modelLog)
  this.afterScenario.push(() => responder.close())
  // 公式の BYOK。GitHub の認証を使わずに、手元の応答役へ依頼を送る
  Object.assign(this.copilotEnvironment, {
    COPILOT_OFFLINE: 'true',
    COPILOT_PROVIDER_BASE_URL: responder.baseUrl,
    COPILOT_MODEL: 'gpt-4o',
    COPILOT_HOME: path.join(this.runDirectory, 'copilot-home'),
  })
})

Given('Copilot CLI で {word} のエージェントを使う', function (this: ScenarioWorld, agent: string) {
  this.copilotAgent = agent
})
