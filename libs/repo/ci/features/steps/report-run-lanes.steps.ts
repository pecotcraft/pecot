import { spawnSync } from 'node:child_process'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { featureRun, REPO_ROOT } from '../../../scenario-runs/features/steps/feature-run.ts'
import type { FeatureRun } from '../../../scenario-runs/features/steps/feature-run.ts'
import type { CiWorld } from './world.ts'

const SCRIPT = path.join(REPO_ROOT, 'libs/repo/ci/features/steps/report-run-lanes.py')
const SUITE = 'pecot-workflow:test-features-github'

const sides = new WeakMap<FeatureRun, 'dev' | 'release'>()
const results = new WeakMap<FeatureRun, string[]>()

Given('`test-features-github` に、前の開発版のテストレポートの結果が無い', function (this: CiWorld) {
  const state = featureRun(this)
  sides.set(state, 'dev')
})

Given('リリース版のテストレポートの対象に、`test-features-github` がある', function (this: CiWorld) {
  const state = featureRun(this)
  sides.set(state, 'release')
})

When('GitHub が、テストレポートの作成のために実行するテストスイートの選択を開始する', function (this: CiWorld) {
  const state = featureRun(this)
  const side = sides.get(state)
  if (side === undefined) throw new Error('Given が、開発版かリリース版かを決めていません')
  const run = spawnSync('python3', [SCRIPT, side], { encoding: 'utf8' })
  if (run.status !== 0) throw new Error(`実行するテストスイートを決める処理が失敗しました: ${run.stderr}`)
  const lanes: unknown = JSON.parse(run.stdout)
  if (!Array.isArray(lanes)) throw new TypeError(`一覧ではありません: ${run.stdout}`)
  results.set(state, lanes.map(String))
})

Then('実行するテストスイートが、`test-features-github` だけになる', function (this: CiWorld) {
  const state = featureRun(this)
  const lanes = results.get(state) ?? []
  if (lanes.join('\n') !== SUITE) throw new Error(`一覧が違います: ${lanes.join(', ')}`)
})

Then('実行するテストスイートに、`test-features-github` が含まれる', function (this: CiWorld) {
  const state = featureRun(this)
  const lanes = results.get(state) ?? []
  if (!lanes.includes(SUITE)) throw new Error(`一覧に ${SUITE} がありません: ${lanes.join(', ')}`)
})
