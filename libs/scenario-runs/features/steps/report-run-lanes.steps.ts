import { spawnSync } from 'node:child_process'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { REPO_ROOT } from './world.js'
import type { FeatureRunWorld } from './world.js'

const SCRIPT = path.join(REPO_ROOT, 'libs/scenario-runs/features/steps/report-run-lanes.py')
const SUITE = 'pecot-workflow:test-features-github'

const sides = new WeakMap<FeatureRunWorld, 'dev' | 'release'>()
const results = new WeakMap<FeatureRunWorld, string[]>()

Given('test-features-github のテストスイートに、引き継ぐ結果が無い', function (this: FeatureRunWorld) {
  sides.set(this, 'dev')
})

Given('test-features-github が実行する Scenario のうち 1 つを、3 か月の間どの PR も変更していない', function (this: FeatureRunWorld) {
  sides.set(this, 'release')
})

When('テストレポートを作成する run が、次のコマンドで、main で実行するテストスイートを決める', function (this: FeatureRunWorld, command: string) {
  const side = sides.get(this) ?? 'dev'
  const expected = side === 'dev' ? 'dev_sources.py resolve' : 'release_sources.py --report release'
  if (!command.includes(expected)) throw new Error(`${expected} ではありません: ${command}`)
  const run = spawnSync('python3', [SCRIPT, side], { encoding: 'utf8' })
  if (run.status !== 0) throw new Error(`実行するテストスイートを決める処理が失敗しました: ${run.stderr}`)
  const lanes: unknown = JSON.parse(run.stdout)
  if (!Array.isArray(lanes)) throw new TypeError(`一覧ではありません: ${run.stdout}`)
  results.set(this, lanes.map(String))
})

Then('main で実行するテストスイートは、test-features-github だけになる', function (this: FeatureRunWorld) {
  const lanes = results.get(this) ?? []
  if (lanes.join('\n') !== SUITE) throw new Error(`一覧が違います: ${lanes.join(', ')}`)
})

Then('main で実行するテストスイートに、test-features-github が含まれる', function (this: FeatureRunWorld) {
  const lanes = results.get(this) ?? []
  if (!lanes.includes(SUITE)) throw new Error(`一覧に ${SUITE} がありません: ${lanes.join(', ')}`)
})
