import assert from 'node:assert/strict'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { literal, record, REPOSITORY, runScript, text, workflowStep, writeFile } from './world.ts'

// ci.yml の checks の job の名前
const CHECKS = ['hooks', 'lint-pecot-workflow', 'lint-pecot-visual', 'lint-others'].map(part => `checks (${part})`)

interface Job {
  readonly name: string
  readonly conclusion: string
}

interface State {
  // PR の変更の影響のあるテストスイート
  lanes: string[]
  // CI の job の一覧
  jobs: Job[]
  // 結果を集計するワークフロー
  workflow: 'ci.yml' | 'system-integration.yml'
}

// 追加したシステム統合テストの job の名前。split-ci-lanes.mjs が job の一覧に記載する
function addedName(lane: string): string {
  return `${lane} (追加したシステム統合テスト)`
}

const states = new WeakMap<CiWorld, State>()

function state(world: CiWorld): State {
  const found = states.get(world) ?? { lanes: [], jobs: CHECKS.map(name => ({ name, conclusion: 'success' })), workflow: 'ci.yml' }
  states.set(world, found)
  return found
}

for (const step of ['PR の CI で、lint がすべて成功している', 'マージキューの CI で、lint がすべて成功している']) {
  Given(step, function (this: CiWorld) {
    assert.deepEqual(state(this).jobs.map(job => job.conclusion), CHECKS.map(() => 'success'))
  })
}

Given(literal('PR の CI で、`pecot-workflow:test-mcp` が失敗している'), function (this: CiWorld) {
  state(this).lanes.push('pecot-workflow:test-mcp')
  state(this).jobs.push({ name: 'tests (pecot-workflow:test-mcp)', conclusion: 'failure' })
})

// 追加したシステム統合テストは、通常のテストスイートとは別の job で実行する
for (const { step, lane } of [
  { step: 'PR の CI で、`pecot-workflow:test-features-github` に追加したシステム統合テストのシナリオが失敗している', lane: 'pecot-workflow:test-features-github' },
  { step: 'マージキューの CI で、`pecot-tools:test-features-aws` に追加したシステム統合テストのシナリオが失敗している', lane: 'pecot-tools:test-features-aws' },
]) {
  Given(literal(step), function (this: CiWorld) {
    state(this).lanes.push(addedName(lane))
    state(this).jobs.push({ name: `tests (${addedName(lane)})`, conclusion: 'failure' })
  })
}

Given(literal('PR の変更が、`pecot-tools:test-mcp` に影響する'), function (this: CiWorld) {
  state(this).lanes.push('pecot-tools:test-mcp')
})

Given(literal('PR の CI で、`pecot-tools:test-mcp` が実行されていない'), function (this: CiWorld) {
  assert.equal(state(this).jobs.some(job => job.name === 'tests (pecot-tools:test-mcp)'), false)
})

Given(literal('main の CI で、`pecot-actions:test-features-github` が失敗している'), function (this: CiWorld) {
  // main の実行には、lint の job が無い
  states.set(this, { lanes: ['pecot-actions:test-features-github'], jobs: [{ name: 'tests (pecot-actions:test-features-github)', conclusion: 'failure' }], workflow: 'system-integration.yml' })
})

Given('main の CI で、ほかのテストスイートがすべて成功している', function (this: CiWorld) {
  for (const lane of ['ci:test-features', 'pecot-tools:test-features-aws']) {
    state(this).lanes.push(lane)
    state(this).jobs.push({ name: `tests (${lane})`, conclusion: 'success' })
  }
})

// 結果を集計する step に、ワークフローが指定する lint の結果
function checks(world: CiWorld): Record<string, string> {
  if (state(world).workflow === 'ci.yml') return { CHECKS_RESULT: 'success', LINT_MODE: 'run' }
  const { env } = workflowStep('system-integration.yml', 'result', 'Require tests to succeed')
  const { CHECKS_RESULT, LINT_MODE } = record(env)
  return { CHECKS_RESULT: text(CHECKS_RESULT), LINT_MODE: text(LINT_MODE) }
}

When('GitHub が、テストスイートの結果の集計を開始する', function (this: CiWorld) {
  const { lanes, jobs } = state(this)
  const file = path.join(this.directory, 'jobs.json')
  writeFile(file, JSON.stringify({ jobs }))
  runScript(this, 'bash tools/ci/bin/check-ci-result.sh', REPOSITORY, {
    ...checks(this),
    LANES_RESULT: 'success',
    TESTS_RESULT: jobs.find(job => job.name.startsWith('tests ('))?.conclusion ?? 'skipped',
    LANES_COUNT: String(lanes.length),
    LANES_JSON: JSON.stringify(lanes.map(name => ({ name }))),
    CI_RESULT_JOBS_FILE: file,
  })
})

for (const step of ['PR の必須のチェックが失敗する', 'マージキューの必須のチェックが失敗する']) {
  Then(step, function (this: CiWorld) {
    assert.equal(this.last.status, 1, this.last.stdout + this.last.stderr)
  })
}

Then('main の実行が失敗する', function (this: CiWorld) {
  assert.equal(this.last.status, 1, this.last.stdout + this.last.stderr)
})

Then(/^失敗したテストスイートとして、`([\w:-]+)` が表示される$/, function (this: CiWorld, lane: string) {
  const lines = new Set(this.last.stdout.split('\n'))
  assert.ok([lane, addedName(lane)].some(name => lines.has(`tests (${name}): failure`)), this.last.stdout)
})

Then(/^実行されていないテストスイートとして、`([\w:-]+)` が表示される$/, function (this: CiWorld, lane: string) {
  assert.ok(this.last.stdout.split('\n').includes(`tests (${lane}): missing`), this.last.stdout)
})
