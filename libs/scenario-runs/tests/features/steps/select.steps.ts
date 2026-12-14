import { Given, Then, When } from '@cucumber/cucumber'

import { featuresDirectory, scenarioProject } from '../../../src/domain/projects.js'
import type { ScenarioRecord } from '../../../src/domain/record.js'
import { selectEvalScenarios, selectScenarios } from '../../../src/domain/select.js'
import type { ScenarioEntry } from '../../../src/domain/select.js'
import type { ProfileRun } from '../../../src/infra/cucumber.js'
import { chooseScenarios, profileRuns } from '../../../src/test-features.js'
import type { FeatureRunWorld } from './world.js'

const FEATURES = 'plugins/pecot-workflow/cli/tests/features'
const BRANCH_COMMIT = 'b'.repeat(40)
const MAIN_COMMIT = 'a'.repeat(40)

interface SelectState {
  readonly scenarios: ScenarioEntry[]
  readonly records: Map<string, ScenarioRecord>
  // main との分岐点の記録
  readonly baseRecords: Map<string, ScenarioRecord>
  changedFiles: readonly string[]
  chosen: readonly ScenarioEntry[]
  runs: readonly ProfileRun[]
}

// Scenario ごとの World に、ブランチの変更と記録を結びつける
const states = new WeakMap<FeatureRunWorld, SelectState>()

function stateOf(world: FeatureRunWorld): SelectState {
  const found = states.get(world)
  if (found !== undefined) return found
  const created: SelectState = { scenarios: [], records: new Map(), baseRecords: new Map(), changedFiles: [], chosen: [], runs: [] }
  states.set(world, created)
  return created
}

function addScenario(world: FeatureRunWorld, skill: string, kind: ScenarioRecord['kind']): ScenarioEntry {
  const state = stateOf(world)
  const entry: ScenarioEntry = { feature: `${FEATURES}/${skill}.feature`, name: `${skill} の Scenario`, line: 4, kind }
  state.scenarios.push(entry)
  return entry
}

// pecot-workflow のスキルごとに、@eval の Scenario を 1 つずつ置く
function addSkillScenarios(world: FeatureRunWorld): void {
  for (const skill of ['w-active', 'w-pr', 'w-review']) addScenario(world, skill, 'eval')
}

function evalRecord(commit: string, executedAt: string): ScenarioRecord {
  return {
    kind: 'eval',
    result: 'passed',
    commit,
    executed_at: executedAt,
    read_files: { known: true, files: [] },
    // eslint-disable-next-line unicorn/no-null -- 記録の JSON の null（data-model）
    eval: { runs: 3, pass_rate: 1, threshold: 1, previous_pass_rate: null },
  }
}

function words(block: string): string[] {
  return block.trim().split(/\s+/u)
}

function chosenNames(state: SelectState): string {
  return JSON.stringify(state.chosen.map(entry => entry.name))
}

Given('main から `libs\\/workflow-core` と `cli\\/templates` のファイルだけを変更したブランチがある', function (this: FeatureRunWorld) {
  addSkillScenarios(this)
  stateOf(this).changedFiles = ['libs/workflow-core/src/domain/template-violations.ts', 'plugins/pecot-workflow/cli/templates/comment/plan.md']
})

Given('main から `plugins\\/pecot-workflow\\/skills\\/w-pr\\/` の下のファイルだけを変更したブランチがある', function (this: FeatureRunWorld) {
  addSkillScenarios(this)
  stateOf(this).changedFiles = ['plugins/pecot-workflow/skills/w-pr/references/pr-attachments.md']
})

// main で書いた記録の上に、ブランチで書いた記録を重ねる。記録の commit は、記録を書いたときの HEAD
Given('w-pr のディレクトリを変更したブランチで、w-pr の @eval の記録を書いた', function (this: FeatureRunWorld) {
  addSkillScenarios(this)
  const state = stateOf(this)
  state.changedFiles = ['plugins/pecot-workflow/skills/w-pr/SKILL.md']
  state.baseRecords.set(`${FEATURES}/w-pr.feature`, evalRecord(MAIN_COMMIT, '2026-12-01T00:00:00.000Z'))
  state.records.set(`${FEATURES}/w-pr.feature`, evalRecord(BRANCH_COMMIT, '2026-12-14T00:00:00.000Z'))
})

// 載せ直すと commit の SHA が変わり、記録の commit はどのブランチからも辿れなくなる。記録のファイルの中身は変わらない
Given('ブランチを main の先頭に載せ直し、記録の commit がブランチの上から無くなった', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  state.baseRecords.set(`${FEATURES}/w-pr.feature`, evalRecord('c'.repeat(40), '2026-12-10T00:00:00.000Z'))
})

Given('w-pr のディレクトリを変更したブランチに、main で書いた w-pr の @eval の記録がある', function (this: FeatureRunWorld) {
  addSkillScenarios(this)
  const state = stateOf(this)
  state.changedFiles = ['plugins/pecot-workflow/skills/w-pr/SKILL.md']
  const record = evalRecord(MAIN_COMMIT, '2026-12-01T00:00:00.000Z')
  state.baseRecords.set(`${FEATURES}/w-pr.feature`, record)
  state.records.set(`${FEATURES}/w-pr.feature`, record)
})

Given('記録の無い @eval の Scenario と、@eval の無い @system の Scenario が 1 つずつある', function (this: FeatureRunWorld) {
  addScenario(this, 'w-pr', 'eval')
  addScenario(this, 'w-help', 'assert')
})

// pnpm exec nx run <p>:test-features-eval [-- --rerun] を、eval のシナリオの選び方と profile の分け方の関数で求める
When('開発者が eval のコマンドを実行する', function (this: FeatureRunWorld, block: string) {
  const [command = '', rest = ''] = block.trim().split(' -- ', 2)
  const match = /^pnpm exec nx run ([\w-]+):test-features-eval$/u.exec(command)
  if (match?.[1] === undefined) throw new Error(`pnpm exec nx run <p>:test-features-eval [-- <引数>] ではありません: ${block}`)
  const project = scenarioProject(match[1])
  const arguments_ = words(rest)
  const state = stateOf(this)
  state.chosen = chooseScenarios({ mode: 'eval', positionals: [], all: false }, {
    at: (argument) => { throw new Error(`<feature>:<line> は渡していません: ${argument}`) },
    list: () => state.scenarios,
    select: () => { throw new Error('eval のコマンドは、再実行の選択を使いません') },
    selectEval: () => selectEvalScenarios({
      scenarios: state.scenarios,
      project,
      changedFiles: state.changedFiles,
      recordOf: feature => state.records.get(feature),
      baseRecordOf: feature => state.baseRecords.get(feature),
      rerun: arguments_.includes('--rerun'),
    }),
  })
  state.runs = profileRuns(state.chosen, `${featuresDirectory(project)}/cucumber.mjs`, '/repository')
})

// pnpm exec nx run <p>:test-features-system を、シナリオの選び方と profile の分け方の関数で求める
When('開発者が次のコマンドでシナリオを実行する', function (this: FeatureRunWorld, block: string) {
  const match = /^pnpm exec nx run ([\w-]+):test-features-system$/u.exec(block.trim())
  if (match?.[1] === undefined) throw new Error(`pnpm exec nx run <p>:test-features-system ではありません: ${block}`)
  const project = scenarioProject(match[1])
  const state = stateOf(this)
  state.chosen = chooseScenarios({ mode: 'system', positionals: [], all: false }, {
    at: (argument) => { throw new Error(`<feature>:<line> は渡していません: ${argument}`) },
    list: () => state.scenarios,
    select: () => selectScenarios({ scenarios: state.scenarios, recordOf: feature => state.records.get(feature), currentBlobs: new Map() }),
    selectEval: () => { throw new Error('test-features-system は、eval の選択を使いません') },
  })
  state.runs = profileRuns(state.chosen, `${featuresDirectory(project)}/cucumber.mjs`, '/repository')
})

Then('選ばれる @eval は 0 本になる', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  if (state.chosen.length > 0) throw new Error(`@eval が選ばれました: ${chosenNames(state)}`)
})

Then('`claude plugin eval` は呼ばれない', function (this: FeatureRunWorld) {
  const evalRuns = stateOf(this).runs.filter(run => run.profile === 'eval')
  if (evalRuns.length > 0) throw new Error(`eval の profile の実行があります: ${JSON.stringify(evalRuns)}`)
})

Then('w-pr の @eval の 1 本だけが選ばれる', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  if (chosenNames(state) !== JSON.stringify(['w-pr の Scenario'])) throw new Error(`選ばれた @eval が違います: ${chosenNames(state)}`)
})

Then('@eval の無い Scenario だけが実行される', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  const paths = state.runs.flatMap(run => run.paths)
  if (JSON.stringify(paths) !== JSON.stringify([`${FEATURES}/w-help.feature:4`])) throw new Error(`実行される Scenario が違います: ${JSON.stringify(paths)}`)
})
