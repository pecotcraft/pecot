/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリ */
import { copyFileSync, cpSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { runFeaturesTarget } from '../../../scenario-runs/features/steps/cucumber-messages.ts'
import { createFeatureRun, featureRun, REPO_ROOT, runCommand } from '../../../scenario-runs/features/steps/feature-run.ts'
import type { FeatureRun } from '../../../scenario-runs/features/steps/feature-run.ts'
import { GENERATE, writeGenerateWrapper } from './test-report-generate.ts'
import type { CiWorld } from './world.ts'

// cucumber.mjs とコマンドの実物を使用する project
const PROJECT = 'libs/workflow-core'
const LANE = 'workflow-core:test-features'
const RESULTS = 'test-results/test-features/allure-results'
const COMMIT = 'a'.repeat(40)
const NAME_BEFORE = '注文を取り消すと、在庫を戻す'
const NAME_AFTER = '注文を取り消すと、在庫の数を 1 つ戻す'

const runs = new WeakMap<CiWorld, FeatureRun>()

function runOf(world: CiWorld): FeatureRun {
  const found = runs.get(world)
  if (found !== undefined) return found
  const root = path.join(world.directory, 'repository')
  const run = createFeatureRun(path.join(root, PROJECT))
  mkdirSync(path.join(run.fixture, 'steps'), { recursive: true })
  copyFileSync(path.join(REPO_ROOT, PROJECT, 'features/cucumber.mjs'), path.join(run.fixture, 'cucumber.mjs'))
  writeFileSync(path.join(run.fixture, 'steps/sample.ts'), 'import { Then } from \'@cucumber/cucumber\'\n\nThen(\'成功する\', function () {})\n')
  mkdirSync(path.join(root, 'libs/repo'), { recursive: true })
  symlinkSync(path.join(REPO_ROOT, 'libs/repo/scenario-runs'), path.join(root, 'libs/repo/scenario-runs'))
  runs.set(world, run)
  return run
}

function runScenario(world: CiWorld, feature: string, scenario: { readonly id: string, readonly name: string, readonly requirement?: string }): void {
  const run = runOf(world)
  const rule = scenario.requirement === undefined ? '' : `  ${scenario.requirement}\n  Rule: 試しの要件\n\n`
  writeFileSync(path.join(run.fixture, feature), `Feature: 試しの機能\n\n${rule}  @component ${scenario.id}\n  Scenario: ${scenario.name}\n    Then 成功する\n`)
  runFeaturesTarget(run, `${PROJECT}/project.json`)
  world.attach(run.output, { mediaType: 'text/plain', fileName: 'シナリオの実行の出力' })
  if (run.exitCode !== 0) throw new Error(`シナリオの実行に失敗しました:\n${run.output}`)
}

// generate.py の main() を、一時のリポの root と report-lanes.json で呼び出し、リリース版の材料と履歴を渡す
function generateRelease(world: CiWorld): void {
  const run = runOf(world)
  const root = path.join(world.directory, 'repository')
  writeFileSync(path.join(root, 'report-lanes.json'), JSON.stringify([{ project: 'workflow-core', target: 'test-features', results: `${PROJECT}/${RESULTS}` }]))
  writeFileSync(path.join(root, 'sources.json'), JSON.stringify({ side: 'release', runs: [{ commit: COMMIT, lanes: [LANE] }], missing: [] }))
  writeFileSync(path.join(run.runDirectory, RESULTS, '../source.json'), JSON.stringify({ lane: LANE, commit: COMMIT }))
  writeFileSync(path.join(root, 'generate-release.py'), [
    'import json, runpy, sys',
    'from pathlib import Path',
    '',
    'root = Path(__file__).resolve().parent',
    'lanes = root / "report-lanes.json"',
    'main = runpy.run_path(sys.argv[1])["main"]',
    'sys.exit(main(["generate.py", *sys.argv[2:]], root=root, lanes_path=lanes, lanes_at=lambda *_: json.loads(lanes.read_text(encoding="utf-8"))))',
    '',
  ].join('\n'))
  const command = 'python3 "$TEST_ROOT/generate-release.py" "$GENERATE" --sources "$TEST_ROOT/sources.json" --output "$REPORT" --history "$TEST_ROOT/history.jsonl"'
  const { output, exitCode } = runCommand(run, command, REPO_ROOT, { TEST_ROOT: root, GENERATE })
  world.attach(output, { mediaType: 'text/plain', fileName: 'テストレポートの作成の出力' })
  if (exitCode !== 0) throw new Error(`テストレポートの作成に失敗しました:\n${output}`)
}

interface ReportedResult {
  readonly name: string
  readonly labels: readonly { readonly name: string, readonly value: string }[]
  readonly history: readonly { readonly name: string }[]
}

// テストレポートの画面が読み込む、テストの結果の JSON
function reportedResult(report: string): ReportedResult {
  const directory = path.join(report, 'data/test-results')
  const [file, ...others] = readdirSync(directory)
  if (file === undefined || others.length > 0) throw new Error(`テストの結果が 1 件ではありません: ${String(others.length + 1)}`)
  // eslint-disable-next-line no-restricted-syntax -- Allure Report のテストの結果の JSON の形を仮定する
  return JSON.parse(readFileSync(path.join(directory, file), 'utf8')) as ReportedResult
}

// 「開発者が、テストレポートを作成する」の step に、シナリオの結果を渡す
function passResults(world: CiWorld): void {
  const state = featureRun(world)
  writeGenerateWrapper(state)
  cpSync(path.join(runOf(world).runDirectory, RESULTS), state.results, { recursive: true })
}

Given('`issue_check.feature` に、`@scenario-issue_check-001` のシナリオの結果がある', function (this: CiWorld) {
  runScenario(this, 'issue_check.feature', { id: '@scenario-issue_check-001', name: '本文に見出しが無いと、足りない見出しを返す' })
  passResults(this)
})

Given('`repo-workflow-release.feature` の要件 `REPO-WORKFLOW-RELEASE-001` に、1 つ目のシナリオの結果がある', function (this: CiWorld) {
  runScenario(this, 'repo-workflow-release.feature', { id: '@REPO-WORKFLOW-RELEASE-001-001', name: '版を更新する', requirement: '@REPO-WORKFLOW-RELEASE-001' })
  passResults(this)
})

Then('シナリオの結果に、タグ `{word}` が表示される', function (this: CiWorld, tag: string) {
  const tags = reportedResult(featureRun(this).report).labels.filter(label => label.name === 'tag').map(label => label.value)
  if (!tags.includes(tag)) throw new Error(`タグ ${tag} がありません: ${JSON.stringify(tags)}`)
})

Given('リリース版のテストレポートに、`@scenario-order-cancel-001` のシナリオ「注文を取り消すと、在庫を戻す」の結果がある', function (this: CiWorld) {
  runScenario(this, 'order-cancel.feature', { id: '@scenario-order-cancel-001', name: NAME_BEFORE })
  generateRelease(this)
})

Given('同じ識別子のシナリオの名前が、「注文を取り消すと、在庫の数を 1 つ戻す」に変更されている', function (this: CiWorld) {
  runScenario(this, 'order-cancel.feature', { id: '@scenario-order-cancel-001', name: NAME_AFTER })
})

When('開発者が、次のリリース版のテストレポートを作成する', function (this: CiWorld) {
  generateRelease(this)
})

Then('「注文を取り消すと、在庫の数を 1 つ戻す」の履歴に、変更前の結果が表示される', function (this: CiWorld) {
  const { name, history } = reportedResult(runOf(this).report)
  if (name !== NAME_AFTER) throw new Error(`シナリオの名前が違います: ${name}`)
  const names = history.map(entry => entry.name)
  if (JSON.stringify(names) !== JSON.stringify([NAME_BEFORE])) throw new Error(`履歴が違います: ${JSON.stringify(names)}`)
})
