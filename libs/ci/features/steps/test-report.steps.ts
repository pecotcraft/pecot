import assert from 'node:assert/strict'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { commitFile, git, installGh, literal, record, runScript, writeExecutable, writeFile } from './world.ts'

const REPO = 'owner/repo'
const LANE = 'pecot-tools:test-mcp'
const LANES = 'libs/ci/src/test_report/report-lanes.json'
const RESULTS = 'plugins/pecot-tools/test-results/test-mcp/allure-results'
// 前の開発版のテストレポートを作成した run と、その run が結果を引き継いだ run
const PREVIOUS_RUN = 5
const RESULT_RUN = 3

function root(world: CiWorld): string {
  return path.join(world.directory, 'main')
}

// 前の開発版の run と、その run の artifact `lane-latest-index` を、gh のテストダブルに用意する
function previousReport(world: CiWorld, lanes: Readonly<Record<string, unknown>>): void {
  const previous = world.value('PREVIOUS')
  const head = world.value('HEAD')
  const report = `repos/${REPO}/actions/workflows/test-report.yml/runs`
  const run = { id: PREVIOUS_RUN, path: '.github/workflows/test-report.yml', event: 'push', conclusion: 'success', head_repository: { full_name: REPO }, head_sha: previous }
  const directory = installGh(world, Object.fromEntries([
    [`${report}?head_sha=${head}&status=success&per_page=100`, { workflow_runs: [] }],
    [`${report}?head_sha=${previous}&status=success&per_page=100`, { workflow_runs: [run] }],
    [`repos/${REPO}/actions/runs?event=merge_group&head_sha=${head}&per_page=100`, { workflow_runs: [] }],
    [`repos/${REPO}/actions/runs/${String(PREVIOUS_RUN)}/artifacts?per_page=100&page=1`, { artifacts: [{ name: 'lane-latest' }, { name: 'lane-latest-index' }] }],
  ]))
  writeFile(path.join(directory, 'artifacts/lane-latest-index/lane-latest-index.json'), JSON.stringify({ commit: previous, lanes }))
}

function output(world: CiWorld): Record<string, unknown> {
  assert.equal(world.last.status, 0, world.last.stderr)
  return record(JSON.parse(world.last.stdout))
}

Given(literal('main のコミットの CI が、テストスイート `pecot-tools:test-mcp` を実行していない'), function (this: CiWorld) {
  const directory = root(this)
  git(this.directory, ['init', '-q', '-b', 'main', directory])
  // どのコミットでも、CI が実行するテストスイートが無いと答える
  writeExecutable(path.join(directory, 'libs/ci/bin/list-test-lanes.sh'), '#!/bin/sh\necho \'lanes=[]\'\n')
  git(directory, ['add', '-A'])
  const lane = { project: 'pecot-tools', target: 'test-mcp', plugin: 'pecot-tools', results: RESULTS }
  this.values.set('PREVIOUS', commitFile(directory, LANES, JSON.stringify([lane]), 'previous'))
  git(directory, ['commit', '-q', '--allow-empty', '-m', 'head'])
  this.values.set('HEAD', git(directory, ['rev-parse', 'HEAD']))
  this.values.set('ROOT', directory)
})

Given(literal('前の開発版のテストレポートに、`pecot-tools:test-mcp` の結果がある'), function (this: CiWorld) {
  previousReport(this, { [LANE]: { commit: this.value('PREVIOUS'), run_id: RESULT_RUN } })
})

Given(literal('前の開発版のテストレポートに、`pecot-tools:test-mcp` の結果が無い'), function (this: CiWorld) {
  previousReport(this, {})
})

When(literal('`test-report.yml` が、main への push で開発版のテストレポートの材料を決定する'), function (this: CiWorld, command: string) {
  runScript(this, command, root(this), { RUNNER_TEMP: this.subdirectory('runner') })
})

Then(literal('`pecot-tools:test-mcp` の結果が、前の開発版から取得される'), function (this: CiWorld) {
  const latest = { lane: LANE, commit: this.value('PREVIOUS'), run_id: RESULT_RUN, from_run: PREVIOUS_RUN, artifact: 'lane-latest' }
  assert.deepEqual(record(output(this)['sources'])['latest'], [latest])
})

Then(literal('`pecot-tools:test-mcp` は、実行するテストスイートに含まれない'), function (this: CiWorld) {
  assert.deepEqual(output(this)['matrix'], [])
})

Then(literal('`pecot-tools:test-mcp` が、実行するテストスイートに含まれる'), function (this: CiWorld) {
  const job = { lane: LANE, slug: 'pecot-tools-test-mcp', results: RESULTS, commit: this.value('HEAD') }
  assert.deepEqual(output(this)['matrix'], [job])
})
