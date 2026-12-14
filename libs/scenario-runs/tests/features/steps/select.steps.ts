import { Given, Then, When } from '@cucumber/cucumber'

import { featuresDirectory, scenarioProject } from '../../../src/domain/projects.js'
import type { ScenarioRecord } from '../../../src/domain/record.js'
import { selectScenarios } from '../../../src/domain/select.js'
import type { ScenarioEntry, Selection } from '../../../src/domain/select.js'
import type { ProfileRun } from '../../../src/infra/cucumber.js'
import { chooseScenarios, profileRuns } from '../../../src/test-features.js'
import type { FeatureRunWorld } from './world.js'

const FEATURE = 'plugins/pecot-workflow/cli/tests/features/sample.feature'
const SKILL = 'plugins/pecot-workflow/skills/w-pr/SKILL.md'
const REFERENCE = 'plugins/pecot-workflow/skills/w-help/references/ask-user.md'

interface SelectState {
  readonly scenarios: ScenarioEntry[]
  readonly records: Map<string, ScenarioRecord>
  readonly currentBlobs: Map<string, string>
  selection: readonly Selection[]
  runs: readonly ProfileRun[]
}

// Scenario ごとの World に、記録と作業ツリーの blob を結びつける
const states = new WeakMap<FeatureRunWorld, SelectState>()

function stateOf(world: FeatureRunWorld): SelectState {
  const found = states.get(world)
  if (found !== undefined) return found
  const created: SelectState = { scenarios: [], records: new Map(), currentBlobs: new Map(), selection: [], runs: [] }
  states.set(world, created)
  return created
}

function recordOf(file: string, blob: string, kind: ScenarioRecord['kind']): ScenarioRecord {
  return {
    kind,
    result: 'passed',
    commit: 'c'.repeat(40),
    executed_at: '2026-12-10T00:00:00.000Z',
    read_files: { known: true, files: [{ path: file, blob }] },
    // eslint-disable-next-line unicorn/no-null -- 記録の JSON の null（data-model）
    eval: kind === 'eval' ? { runs: 3, pass_rate: 1, threshold: 0.66, without_plugin_pass_rate: 0.33, previous_pass_rate: null } : null,
  }
}

function addScenario(world: FeatureRunWorld, name: string, kind: ScenarioRecord['kind'], recorded?: { readonly file: string, readonly before: string, readonly now: string }): void {
  const state = stateOf(world)
  state.scenarios.push({ feature: FEATURE, name, line: 3 + (state.scenarios.length * 6), kind })
  if (recorded === undefined) return
  state.records.set(name, recordOf(recorded.file, recorded.before, kind))
  state.currentBlobs.set(recorded.file, recorded.now)
}

function select(state: SelectState, project: string): Selection[] {
  const directory = `${featuresDirectory(scenarioProject(project))}/`
  const scenarios = state.scenarios.filter(entry => entry.feature.startsWith(directory))
  return selectScenarios({ scenarios, recordOf: (_feature, name) => state.records.get(name), currentBlobs: state.currentBlobs })
}

function words(block: string): string[] {
  return block.trim().split(/\s+/u)
}

function describeSelection(selection: readonly Selection[]): string {
  return JSON.stringify(selection.map(entry => ({ name: entry.name, reason: entry.reason })))
}

Given('@eval のシナリオ B の記録の後で、B が読み込んだ SKILL.md が変わった', function (this: FeatureRunWorld) {
  addScenario(this, 'B', 'eval', { file: SKILL, before: 'a'.repeat(40), now: 'b'.repeat(40) })
})

Given('@eval のシナリオ D の記録の後で、D が読み込んだファイルは変わっていない', function (this: FeatureRunWorld) {
  addScenario(this, 'D', 'eval', { file: REFERENCE, before: 'd'.repeat(40), now: 'd'.repeat(40) })
})

Given('@eval のシナリオ E に、実行の記録が無い', function (this: FeatureRunWorld) {
  addScenario(this, 'E', 'eval')
})

Given('pecot-workflow に、ファイルの変わっていない @eval のシナリオと、@eval の無いシナリオがある', function (this: FeatureRunWorld) {
  addScenario(this, '判定する', 'eval', { file: SKILL, before: 'a'.repeat(40), now: 'a'.repeat(40) })
  addScenario(this, '確かめる', 'assert', { file: REFERENCE, before: 'd'.repeat(40), now: 'd'.repeat(40) })
})

// scenario-runs select --project <p> を、選択の関数で求める
When('利用者が次のコマンドで再実行するシナリオを選ぶ', function (this: FeatureRunWorld, block: string) {
  const [command, subcommand, option, project] = words(block)
  if (command !== 'scenario-runs' || subcommand !== 'select' || option !== '--project' || project === undefined) throw new Error(`scenario-runs select --project <p> ではありません: ${block}`)
  const state = stateOf(this)
  state.selection = select(state, project)
})

// pnpm exec nx run <p>:test-features-system -- <引数> を、シナリオの選び方と profile の分け方の関数で求める
When('利用者が次のコマンドでシナリオを実行する', function (this: FeatureRunWorld, block: string) {
  const match = /^pnpm exec nx run ([\w-]+):test-features-system -- (.*)$/u.exec(block.trim())
  if (match?.[1] === undefined || match[2] === undefined) throw new Error(`pnpm exec nx run <p>:test-features-system -- <引数> ではありません: ${block}`)
  const project = match[1]
  const arguments_ = words(match[2])
  const state = stateOf(this)
  const chosen = chooseScenarios({ positionals: arguments_.filter(argument => !argument.startsWith('--')), all: arguments_.includes('--all') }, {
    at: (argument) => { throw new Error(`<feature>:<line> は渡していません: ${argument}`) },
    list: () => state.scenarios,
    select: () => select(state, project),
  })
  state.runs = profileRuns(chosen, `${featuresDirectory(scenarioProject(project))}/cucumber.mjs`, '/repository')
})

function expectSelection(world: FeatureRunWorld, expected: readonly { readonly name: string, readonly reason: Selection['reason'] }[]): void {
  const actual = describeSelection(stateOf(world).selection)
  if (actual !== JSON.stringify(expected)) throw new Error(`選ばれたシナリオが違います: ${actual}`)
}

Then('B だけが、理由 `changed` で選ばれる', function (this: FeatureRunWorld) {
  expectSelection(this, [{ name: 'B', reason: 'changed' }])
})

Then('E が、理由 `no-record` で選ばれる', function (this: FeatureRunWorld) {
  expectSelection(this, [{ name: 'E', reason: 'no-record' }])
})

Then('2 つのシナリオが、それぞれ eval と 1 回の実行で判定される', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  const [evalEntry, assertEntry] = state.scenarios
  if (evalEntry === undefined || assertEntry === undefined) throw new Error('シナリオが 2 つありません')
  const CONFIG = 'plugins/pecot-workflow/cli/tests/features/cucumber.mjs'
  const expected: ProfileRun[] = [
    { config: CONFIG, profile: 'default', tags: '@system', paths: [`${FEATURE}:${String(assertEntry.line)}`], cwd: '/repository' },
    { config: CONFIG, profile: 'eval', tags: '@system', paths: [`${FEATURE}:${String(evalEntry.line)}`], cwd: '/repository' },
  ]
  if (JSON.stringify(state.runs) !== JSON.stringify(expected)) throw new Error(`profile の実行が違います: ${JSON.stringify(state.runs)}`)
})
