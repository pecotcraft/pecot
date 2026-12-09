import { Given } from '@cucumber/cucumber'

import { copyPlugin } from '../../infra/copy-plugin.js'
import { REPO_ROOT } from '../world.js'
import type { ScenarioWorld } from '../world.js'

// 利用者の端末の Copilot CLI を、利用者のログインのまま起動する
Given('利用者が Copilot CLI で {word} を読み込んでいる', function (this: ScenarioWorld, plugin: string) {
  this.cli = 'copilot'
  this.pluginDirs.push(copyPlugin({ repoRoot: REPO_ROOT, name: plugin, runDirectory: this.runDirectory }))
})

Given('Copilot CLI で {word} のエージェントを使う', function (this: ScenarioWorld, agent: string) {
  this.copilotAgent = agent
})
