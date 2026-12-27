import { spawnSync } from 'node:child_process'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { featureRun, REPO_ROOT } from '../../../scenario-runs/features/steps/feature-run.ts'
import type { FeatureRun } from '../../../scenario-runs/features/steps/feature-run.ts'
import type { CiWorld } from './world.ts'

const SCRIPT = path.join(REPO_ROOT, 'libs/ci/features/steps/report-run-lanes.py')
const SUITE = 'pecot-workflow:test-features-github'

const sides = new WeakMap<FeatureRun, 'dev' | 'release'>()
const results = new WeakMap<FeatureRun, string[]>()

Given('test-features-github のテストスイートに、引き継ぐ結果が無い', function (this: CiWorld) {
  const state = featureRun(this)
  sides.set(state, 'dev')
})

Given('リリースのタグのコミットのテストスイートの表に、test-features-github がある', function (this: CiWorld) {
  const state = featureRun(this)
  sides.set(state, 'release')
})

When('テストレポートを作成する run が、次のコマンドで、main で実行するテストスイートを決める', function (this: CiWorld, command: string) {
  const state = featureRun(this)
  const side = sides.get(state) ?? 'dev'
  const expected = side === 'dev' ? 'dev_sources.py resolve' : 'release_sources.py --report release'
  if (!command.includes(expected)) throw new Error(`${expected} ではありません: ${command}`)
  const run = spawnSync('python3', [SCRIPT, side], { encoding: 'utf8' })
  if (run.status !== 0) throw new Error(`実行するテストスイートを決める処理が失敗しました: ${run.stderr}`)
  const lanes: unknown = JSON.parse(run.stdout)
  if (!Array.isArray(lanes)) throw new TypeError(`一覧ではありません: ${run.stdout}`)
  results.set(state, lanes.map(String))
})

Then('main で実行するテストスイートは、test-features-github だけになる', function (this: CiWorld) {
  const state = featureRun(this)
  const lanes = results.get(state) ?? []
  if (lanes.join('\n') !== SUITE) throw new Error(`一覧が違います: ${lanes.join(', ')}`)
})

Then('main で実行するテストスイートに、test-features-github が含まれる', function (this: CiWorld) {
  const state = featureRun(this)
  const lanes = results.get(state) ?? []
  if (!lanes.includes(SUITE)) throw new Error(`一覧に ${SUITE} がありません: ${lanes.join(', ')}`)
})
