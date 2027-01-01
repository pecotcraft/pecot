import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { runFeaturesTarget, scenarioStatuses, writeSampleScenarios } from './cucumber-messages.js'
import type { ScenarioStatuses } from './cucumber-messages.js'
import type { FeatureRunWorld } from './world.js'

const PASSING = '@scenario-sample-001'
const FAILING = '@scenario-sample-002'

function statusesOf(world: FeatureRunWorld): ScenarioStatuses {
  return scenarioStatuses(path.join(world.runDirectory, 'test-results/test-features/cucumber-messages/messages.ndjson'))
}

Given('project に、成功するシナリオと失敗するシナリオが 1 つずつある', function (this: FeatureRunWorld) {
  writeSampleScenarios(this, [{ id: PASSING, result: '成功' }, { id: FAILING, result: '失敗' }])
})

When('開発者が、project の `test-features` を実行する', function (this: FeatureRunWorld) {
  runFeaturesTarget(this, 'libs/repo/living-docs/project.json')
  this.attach(this.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
})

Then('出力された Cucumber Messages に、2 つのシナリオの識別子がある', function (this: FeatureRunWorld) {
  const statuses = statusesOf(this)
  if (statuses.size !== 2 || !statuses.has(PASSING) || !statuses.has(FAILING)) throw new Error(`シナリオの識別子が違います: ${JSON.stringify([...statuses])}\n${this.output}`)
})

Then('成功したシナリオの状態が PASSED に、失敗したシナリオの状態が FAILED になる', function (this: FeatureRunWorld) {
  const statuses = statusesOf(this)
  if (statuses.get(PASSING) !== 'PASSED' || statuses.get(FAILING) !== 'FAILED') throw new Error(`シナリオの状態が違います: ${JSON.stringify([...statuses])}\n${this.output}`)
})
