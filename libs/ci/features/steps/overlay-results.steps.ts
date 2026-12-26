/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { featureRun, REPO_ROOT } from '../../../scenario-runs/features/steps/feature-run.ts'
import type { FeatureRun } from '../../../scenario-runs/features/steps/feature-run.ts'
import type { CiWorld } from './world.ts'

const FEATURE = 'plugins/pecot-workflow/features/x.feature'
const SCRIPT = path.join(REPO_ROOT, 'libs/ci/features/steps/overlay-results.py')

function keyOf(name: string): string {
  return `${FEATURE}#${name}`
}

function writeResult(directory: string, file: string, name: string, status: string): void {
  mkdirSync(directory, { recursive: true })
  writeFileSync(path.join(directory, `${file}-result.json`), JSON.stringify({ fullName: `@pecot/workflow-cli:features/x.feature#${name}`, status }))
}

function directoriesOf(world: FeatureRun): { base: string, over: string, keys: string } {
  return { base: path.join(world.runDirectory, 'base'), over: path.join(world.runDirectory, 'over'), keys: path.join(world.runDirectory, 'keys.json') }
}

function statusesOf(world: FeatureRun): Map<string, string> {
  const { base } = directoriesOf(world)
  const statuses = new Map<string, string>()
  for (const file of readdirSync(base)) {
    const parsed: unknown = JSON.parse(readFileSync(path.join(base, file), 'utf8'))
    if (typeof parsed !== 'object' || parsed === null || !('fullName' in parsed) || !('status' in parsed)) continue
    statuses.set(String(parsed.fullName).split('#').at(-1) ?? '', String(parsed.status))
  }
  return statuses
}

Given('マージされた PR の CI が、test-features-github の Scenario のうち、1 つの Scenario だけを実行した', function (this: CiWorld) {
  const state = featureRun(this)
  const { base, over, keys } = directoriesOf(state)
  writeResult(base, '1', '実行した Scenario', 'failed')
  writeResult(base, '2', '実行しなかった Scenario', 'passed')
  writeResult(over, '9', '実行した Scenario', 'passed')
  writeFileSync(keys, JSON.stringify([keyOf('実行した Scenario'), keyOf('実行しなかった Scenario')]))
})

Given('マージされた PR が、test-features-github が実行する Scenario を 1 つ削除している', function (this: CiWorld) {
  const state = featureRun(this)
  const { base, over, keys } = directoriesOf(state)
  writeResult(base, '1', '残した Scenario', 'passed')
  writeResult(base, '2', '削除した Scenario', 'passed')
  mkdirSync(over, { recursive: true })
  writeFileSync(keys, JSON.stringify([keyOf('残した Scenario')]))
})

When('テストレポートを作成する run が、次のコマンドで、テストレポートの材料の結果を取得する', function (this: CiWorld, command: string) {
  if (!command.includes('dev_sources.py fetch')) throw new Error(`dev_sources.py fetch ではありません: ${command}`)
  const state = featureRun(this)
  const { base, over, keys } = directoriesOf(state)
  const run = spawnSync('python3', [SCRIPT, base, over, keys], { encoding: 'utf8' })
  if (run.status !== 0) throw new Error(`結果を重ねる処理が失敗しました: ${run.stderr}`)
})

Then('実行した Scenario の結果は、その CI の結果になる', function (this: CiWorld) {
  const state = featureRun(this)
  const status = statusesOf(state).get('実行した Scenario')
  if (status !== 'passed') throw new Error(`実行した Scenario の結果が CI の結果ではありません: ${String(status)}`)
})

Then('実行しなかった Scenario の結果は、最後に実行したときの結果のまま残る', function (this: CiWorld) {
  const state = featureRun(this)
  const statuses = statusesOf(state)
  if (statuses.get('実行しなかった Scenario') !== 'passed' || statuses.size !== 2) throw new Error(`結果が違います: ${JSON.stringify(Object.fromEntries(statuses))}`)
})

Then('削除した Scenario の結果は、材料に残らない', function (this: CiWorld) {
  const state = featureRun(this)
  const names = Object.keys(Object.fromEntries(statusesOf(state)))
  if (names.join('\n') !== '残した Scenario') throw new Error(`残った結果が違います: ${names.join(', ')}`)
})
