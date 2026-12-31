/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリ */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { commitFile, git, installGh, literal, record, REPOSITORY, respondGit, runScript, writeExecutable, writeFile } from './world.ts'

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
    [`${report}?event=workflow_run&status=success&per_page=100`, { workflow_runs: [] }],
    [`repos/${REPO}/actions/runs?event=push&head_sha=${head}&per_page=100`, { workflow_runs: [] }],
    [`repos/${REPO}/actions/runs?event=push&head_sha=${previous}&per_page=100`, { workflow_runs: [] }],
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

When(literal('`test-report.yml` が、main のシステム統合テストの実行の完了後に、開発版のテストレポートの材料を決定する'), function (this: CiWorld, command: string) {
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

// --- PR と main で分けて実行した結果 ---

const SPLIT_LANE = 'ci:test-features'
const SPLIT_RESULTS = 'libs/ci/test-results/test-features/allure-results'
const PR_RUN = 10
const QUEUE_RUN = 11
const MAIN_RUN = 12
const SPLIT_SCENARIOS = { システムテストのシナリオ: 'system', システム統合テストのシナリオ: 'system-integration' }

function artifactsOf(run: number): string {
  return `repos/${REPO}/actions/runs/${String(run)}/artifacts?per_page=100&page=1`
}

function writeSplitResult(world: CiWorld, run: number, name: keyof typeof SPLIT_SCENARIOS): void {
  const directory = path.join(world.directory, 'gh/artifacts', String(run), 'allure-results-ci-test-features', SPLIT_RESULTS)
  // eslint-disable-next-line security/detect-object-injection -- 上の定数の名前
  writeFile(path.join(directory, `${String(run)}-result.json`), JSON.stringify({ fullName: `@pecot/ci:features/sample.feature#${name}`, name, status: 'passed', labels: [{ name: 'layer', value: SPLIT_SCENARIOS[name] }] }))
}

Given(literal('PR の CI が、`ci:test-features` のシステムテストのシナリオを実行している'), function (this: CiWorld) {
  const directory = root(this)
  git(this.directory, ['init', '-q', '-b', 'main', directory])
  writeExecutable(path.join(directory, 'libs/ci/bin/list-test-lanes.sh'), '#!/bin/sh\necho \'lanes=[]\'\n')
  writeFile(path.join(directory, 'libs/ci/project.json'), JSON.stringify({ name: 'ci', targets: { 'test-features': { options: { command: 'cucumber-js --config features/cucumber.mjs' } } } }))
  writeFile(path.join(directory, 'libs/ci/features/sample.feature'), ['Feature: 試しの機能', ...Object.entries(SPLIT_SCENARIOS).flatMap(([name, level]) => [`  @${level}`, `  Scenario: ${name}`, '    Given 前提がある']), ''].join('\n'))
  git(directory, ['add', '-A'])
  this.values.set('HEAD', commitFile(directory, LANES, JSON.stringify([{ project: 'ci', target: 'test-features', plugin: 'repo', results: SPLIT_RESULTS }]), 'head'))
  this.values.set('ROOT', directory)
})

Given(literal('main の実行が、`ci:test-features` のシステム統合テストのシナリオを実行している'), function (this: CiWorld) {
  const head = this.value('HEAD')
  const pullHead = 'e'.repeat(40)
  const own = { head_repository: { full_name: REPO } }
  const queue = { ...own, id: QUEUE_RUN, path: '.github/workflows/ci.yml', event: 'merge_group', status: 'completed', conclusion: 'success', head_sha: head }
  const main = { ...own, id: MAIN_RUN, path: '.github/workflows/system-integration.yml', event: 'push', status: 'completed', conclusion: 'success', head_sha: head }
  const report = `repos/${REPO}/actions/workflows/test-report.yml/runs`
  const results = { artifacts: [{ name: 'allure-results-ci-test-features' }] }
  const directory = installGh(this, {
    [`${report}?head_sha=${head}&status=success&per_page=100`]: { workflow_runs: [] },
    [`${report}?event=workflow_run&status=success&per_page=100`]: { workflow_runs: [] },
    [`repos/${REPO}/actions/runs?event=push&head_sha=${head}&per_page=100`]: { workflow_runs: [main] },
    [`repos/${REPO}/actions/runs?event=merge_group&head_sha=${head}&per_page=100`]: { workflow_runs: [queue] },
    [`repos/${REPO}/actions/runs/${String(QUEUE_RUN)}/jobs?filter=latest&per_page=100`]: { jobs: [{ name: 'ci-result', conclusion: 'success' }] },
    [`repos/${REPO}/actions/runs/${String(PR_RUN)}`]: { ...own, id: PR_RUN, path: '.github/workflows/ci.yml', event: 'pull_request', head_sha: pullHead, head_branch: 'feature' },
    [`repos/${REPO}/pulls/1`]: { base: { repo: { full_name: REPO } }, head: { repo: { full_name: REPO }, sha: pullHead, ref: 'feature' } },
    [artifactsOf(QUEUE_RUN)]: { artifacts: [{ name: 'lane-sources' }] },
    [artifactsOf(PR_RUN)]: results,
    [artifactsOf(MAIN_RUN)]: results,
  })
  writeFile(path.join(directory, 'artifacts', String(QUEUE_RUN), 'lane-sources/lane-sources.json'), JSON.stringify({ commit: head, pr: 1, pr_head: pullHead, pr_run: PR_RUN, merge_group: [], pull_request: [SPLIT_LANE] }))
  writeSplitResult(this, PR_RUN, 'システムテストのシナリオ')
  writeSplitResult(this, MAIN_RUN, 'システム統合テストのシナリオ')
})

When(literal('`test-report.yml` が、main の実行が完了した後に、開発版のテストレポートの材料を収集する'), function (this: CiWorld, command: string) {
  const environment = { RUNNER_TEMP: this.subdirectory('runner') }
  runScript(this, command, root(this), environment)
  const sources = path.join(this.directory, 'report-sources.json')
  writeFile(sources, JSON.stringify(output(this)['sources']))
  runScript(this, `python3 libs/ci/src/test_report/dev_sources.py fetch --sources ${sources} --repo ${REPO} --root ${root(this)}`, root(this), environment)
})

Then(literal('`ci:test-features` の結果に、システムテストのシナリオとシステム統合テストのシナリオの両方が含まれる'), function (this: CiWorld) {
  assert.equal(this.last.status, 0, this.last.stderr)
  const results = path.join(root(this), SPLIT_RESULTS)
  const names = readdirSync(results).map((file) => {
    const source = readFileSync(path.join(results, file), 'utf8')
    return record(JSON.parse(source))['name']
  })
  assert.deepEqual(new Set(names), new Set(Object.keys(SPLIT_SCENARIOS)))
})

// --- generate.py ---

const SUITES = ['a:test', 'b:test']

function suiteResults(lane: string): string {
  return `${lane.slice(0, 1)}/test-results/test/allure-results`
}

// 2 つのテストスイートの結果と、結果の commit を記載した材料を作成する。generate.py の main() には、一時ディレクトリをリポジトリとして渡す
function writeSuites(world: CiWorld, commits: readonly string[]): void {
  const directory = root(world)
  const lanes = path.join(directory, 'report-lanes.json')
  writeFile(lanes, JSON.stringify(SUITES.map(lane => ({ project: lane.slice(0, 1), target: 'test', results: suiteResults(lane) }))))
  for (const [index, lane] of SUITES.entries()) {
    const results = path.join(directory, suiteResults(lane))
    writeFile(path.join(results, `${String(index)}-result.json`), '{}')
    writeFile(path.join(path.dirname(results), 'source.json'), JSON.stringify({ lane, commit: commits.at(index) }))
  }
  const sources = path.join(world.directory, 'report-sources.json')
  writeFile(sources, JSON.stringify({ side: 'dev', runs: SUITES.map((lane, index) => ({ commit: commits.at(index), lanes: [lane] })), missing: [], latest: [] }))
  const wrapper = path.join(world.directory, 'generate.py')
  writeFile(wrapper, [
    'import runpy, sys',
    'from pathlib import Path',
    `main = runpy.run_path(${JSON.stringify(path.join(REPOSITORY, 'libs/ci/src/test_report/generate.py'))})["main"]`,
    `sys.exit(main(sys.argv, root=Path(${JSON.stringify(directory)}), lanes_path=Path(${JSON.stringify(lanes)})))`,
    '',
  ].join('\n'))
  world.values.set('GENERATE', wrapper).set('SOURCES', sources).set('REPORT', path.join(world.directory, 'site'))
}

function notAncestor(world: CiWorld, lane: string): string {
  return `  ${lane}: コミット ${world.value(lane)} が HEAD の祖先ではありません`
}

function reportedSuites(world: CiWorld): readonly string[] {
  return world.last.stderr.split('\n').filter(line => line.startsWith(' '))
}

Given('テストスイート `a:test` の結果の commit が、main から分岐したブランチにだけある', function (this: CiWorld) {
  const directory = root(this)
  git(this.directory, ['init', '-q', '-b', 'main', directory])
  this.values.set('b:test', commitFile(directory, 'main.txt', 'main', 'main'))
  git(directory, ['switch', '-q', '-c', 'topic'])
  this.values.set('a:test', commitFile(directory, 'topic.txt', 'topic', 'topic'))
  git(directory, ['switch', '-q', 'main'])
})

Given('テストスイート `b:test` の結果の commit が、main にある', function (this: CiWorld) {
  assert.equal(git(root(this), ['rev-parse', 'main']), this.value('b:test'))
  writeSuites(this, SUITES.map(lane => this.value(lane)))
})

Given('テストスイート `a:test` と `b:test` の結果の commit が、どちらも main に無い', function (this: CiWorld) {
  const commits = SUITES.map(lane => lane.slice(0, 1).repeat(40))
  for (const [index, lane] of SUITES.entries()) this.values.set(lane, commits.at(index) ?? '')
  writeSuites(this, commits)
  respondGit(this, Object.fromEntries(commits.map(commit => [`merge-base --is-ancestor ${commit} HEAD`, [{ status: 1 }]])))
})

When(literal('`test-report.yml` が、開発版のテストレポートを作成する'), function (this: CiWorld, command: string) {
  const [program = '', ...arguments_] = this.fill(command).trim().split(' ')
  this.run(program, arguments_, this.directory)
})

Then('終了コード {int} で終了する', function (this: CiWorld, status: number) {
  assert.equal(this.last.status, status, this.last.stdout + this.last.stderr)
})

Then('`a:test` の名前と commit だけが表示される', function (this: CiWorld) {
  assert.deepEqual(reportedSuites(this), [notAncestor(this, 'a:test')])
})

Then('`a:test` と `b:test` の名前と commit が表示される', function (this: CiWorld) {
  assert.deepEqual(reportedSuites(this), SUITES.map(lane => notAncestor(this, lane)))
})

Then('テストレポートが作成されない', function (this: CiWorld) {
  assert.equal(existsSync(this.value('REPORT')), false)
})
