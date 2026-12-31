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
  // PR の CI の job の一覧
  jobs: Job[]
}

const states = new WeakMap<CiWorld, State>()

function state(world: CiWorld): State {
  const found = states.get(world) ?? { lanes: [], jobs: CHECKS.map(name => ({ name, conclusion: 'success' })) }
  states.set(world, found)
  return found
}

Given('PR の CI で、lint の job がすべて成功している', function (this: CiWorld) {
  assert.deepEqual(state(this).jobs.map(job => job.conclusion), CHECKS.map(() => 'success'))
})

Given(literal('テストスイート `pecot-workflow:test-mcp` の job が失敗している'), function (this: CiWorld) {
  state(this).lanes.push('pecot-workflow:test-mcp')
  state(this).jobs.push({ name: 'tests (pecot-workflow:test-mcp)', conclusion: 'failure' })
})

Given(literal('PR の変更の影響のあるテストスイートに、`pecot-tools:test-mcp` がある'), function (this: CiWorld) {
  state(this).lanes.push('pecot-tools:test-mcp')
})

Given(literal('`pecot-tools:test-mcp` の job が、PR の CI の job の一覧に無い'), function (this: CiWorld) {
  assert.equal(state(this).jobs.some(job => job.name === 'tests (pecot-tools:test-mcp)'), false)
})

Given(literal('main の実行で、`pecot-actions:test-features-github` の job が失敗している'), function (this: CiWorld) {
  // main の実行には、lint の job が無い
  states.set(this, { lanes: ['pecot-actions:test-features-github'], jobs: [{ name: 'tests (pecot-actions:test-features-github)', conclusion: 'failure' }] })
})

Given('ほかのテストスイートの job が、すべて成功している', function (this: CiWorld) {
  for (const lane of ['ci:test-features', 'pecot-tools:test-features-aws']) {
    state(this).lanes.push(lane)
    state(this).jobs.push({ name: `tests (${lane})`, conclusion: 'success' })
  }
})

function summarize(world: CiWorld, command: string, checks: Readonly<Record<string, string>>): void {
  const { lanes, jobs } = state(world)
  const file = path.join(world.directory, 'jobs.json')
  writeFile(file, JSON.stringify({ jobs }))
  const tests = jobs.find(job => job.name.startsWith('tests ('))?.conclusion ?? 'skipped'
  runScript(world, command, REPOSITORY, {
    ...checks,
    LANES_RESULT: 'success',
    TESTS_RESULT: tests,
    LANES_COUNT: String(lanes.length),
    LANES_JSON: JSON.stringify(lanes.map(name => ({ name }))),
    CI_RESULT_JOBS_FILE: file,
  })
}

When(literal('`ci.yml` が、PR の job の結果をまとめる'), function (this: CiWorld, command: string) {
  summarize(this, command, { CHECKS_RESULT: 'success', LINT_MODE: 'run' })
})

When(literal('`system-integration.yml` が、job の結果をまとめる'), function (this: CiWorld, command: string) {
  const { env } = workflowStep('system-integration.yml', 'result', 'Require tests to succeed')
  const { CHECKS_RESULT, LINT_MODE } = record(env)
  summarize(this, command, { CHECKS_RESULT: text(CHECKS_RESULT), LINT_MODE: text(LINT_MODE) })
})

Then(literal('必須のチェック `ci-result` が失敗する'), function (this: CiWorld) {
  assert.equal(this.last.status, 1, this.last.stdout + this.last.stderr)
})

Then('main の実行が失敗する', function (this: CiWorld) {
  assert.equal(this.last.status, 1, this.last.stdout + this.last.stderr)
})

Then(/^`(tests \(.+\): (?:failure|missing))` が表示される$/, function (this: CiWorld, line: string) {
  assert.ok(this.last.stdout.split('\n').includes(line), this.last.stdout)
})
