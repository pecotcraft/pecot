import assert from 'node:assert/strict'
import { globSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { runFeaturesTarget, scenarioStatuses, writeSampleScenarios } from '../../../scenario-runs/features/steps/cucumber-messages.ts'
import { createFeatureRun } from '../../../scenario-runs/features/steps/feature-run.ts'
import type { SampleScenario } from '../../../scenario-runs/features/steps/cucumber-messages.ts'
import type { FeatureRun } from '../../../scenario-runs/features/steps/feature-run.ts'
import type { CiWorld } from './world.ts'
import { record, text, workflowStep } from './world.ts'

const PROJECT = 'libs/repo/living-docs'
const SCENARIO_ID = '@scenario-sample-001'

interface State {
  readonly run: FeatureRun
  // artifact に保存される、リポジトリのルートからのパス
  artifact: string[]
}

const states = new WeakMap<CiWorld, State>()

function stateOf(world: CiWorld): State {
  const found = states.get(world)
  if (found === undefined) throw new Error('先に、シナリオを変更した PR を用意してください')
  return found
}

// PR の head の clone にあたる一時ディレクトリに、project のシナリオを書く
function changeScenario(world: CiWorld, result: SampleScenario['result']): void {
  const run = createFeatureRun(path.join(world.directory, 'repository', PROJECT))
  writeSampleScenarios(run, [{ id: SCENARIO_ID, result }])
  states.set(world, { run, artifact: [] })
}

Given('シナリオを変更した PR がある', function (this: CiWorld) {
  changeScenario(this, '成功')
})

Given('失敗するシナリオを追加した PR がある', function (this: CiWorld) {
  changeScenario(this, '失敗')
})

// tests の job と同じように、テストを実行し、artifact に保存するファイルを選ぶ。保存の step は、テストが失敗したときも実行する条件にしている
When('GitHub が、PR の CI を実行する', function (this: CiWorld) {
  const state = stateOf(this)
  runFeaturesTarget(state.run, `${PROJECT}/project.json`)
  this.attach(state.run.output, { mediaType: 'text/plain', fileName: 'テストスイートの出力' })
  const upload = workflowStep('ci.yml', 'tests', 'Upload Cucumber Messages')
  assert.equal(upload['if'], '${{ !cancelled() }}')
  const patterns = text(record(upload['with'])['path']).split('\n').filter(line => line !== '')
  state.artifact = patterns.flatMap(pattern => globSync(pattern, { cwd: path.join(this.directory, 'repository') }))
})

function requireStatus(world: CiWorld, status: string): void {
  const { artifact, run } = stateOf(world)
  const [file, ...others] = artifact
  assert.ok(file !== undefined && others.length === 0, `artifact のファイルが 1 つではありません: ${JSON.stringify(artifact)}\n${run.output}`)
  assert.deepEqual([...scenarioStatuses(path.join(world.directory, 'repository', file))], [[SCENARIO_ID, status]])
}

Then('CI の実行の artifact に、実行したシナリオの結果の Cucumber Messages のファイルがある', function (this: CiWorld) {
  requireStatus(this, 'PASSED')
})

Then('CI の実行の artifact に、失敗したシナリオの結果の Cucumber Messages のファイルがある', function (this: CiWorld) {
  requireStatus(this, 'FAILED')
})
