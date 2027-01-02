/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { After, Given, Then, When } from '@cucumber/cucumber'

import { printNul } from '../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { recordPath } from '../../src/domain/projects.js'
import type { ScenarioRecord } from '../../src/domain/record.js'
import { readRunRecords, writeScenarioRecord } from '../../src/infra/files.js'
import { AT_10, AT_11, blobOf, commitAll, commitRecord, createSkillRepository, evalRunRecord, git, placeRecord, PR_FEATURE, PR_SCENARIO, PR_SCENARIO_ID, PR_SKILL, WORKFLOW_FEATURES, write, writeSkillFiles } from './run-records.js'
import { installGit, REPO_ROOT, runDeveloperCommand } from './world.js'
import type { FeatureRunWorld } from './world.js'

const SKILL_TEXT = 'w-pr のスキル\n'
// .feature に無いシナリオの識別子
const REMOVED_SCENARIO_ID = '@PW-SKILL-PR-001-002'
const ASSERT_SCENARIO = 'システムテストの例'
const AFTER_MERGE = 'plugins/pecot-workflow/skills/w-pr/references/after-merge.md'
// git のテストダブルが答える SHA
const COMMIT = 'c'.repeat(40)
const SKILL_BLOB = 'a'.repeat(40)
const OTHER_BLOB = 'b'.repeat(40)

interface CliState {
  repository: string
  outside?: string
  deleted: string[]
  // 実行の時から、記録のファイルのパス
  readonly placed: Map<number, string>
}

const states = new WeakMap<FeatureRunWorld, CliState>()

function stateOf(world: FeatureRunWorld): CliState {
  const found = states.get(world)
  if (found !== undefined) return found
  const created: CliState = { repository: path.join(world.runDirectory, 'cli-repository'), deleted: [], placed: new Map() }
  states.set(world, created)
  return created
}

// w-pr の eval のシナリオと SKILL.md を commit したリポジトリ
function skillRepository(world: FeatureRunWorld): string {
  const { repository } = stateOf(world)
  createSkillRepository(repository)
  world.commandDirectory = repository
  return repository
}

// w-pr の eval のシナリオと SKILL.md を持つディレクトリ。git はテストダブルに置き換える
function skillDirectory(world: FeatureRunWorld, responses: Parameters<typeof installGit>[1] = []): string {
  const { repository } = stateOf(world)
  writeSkillFiles(repository)
  installGit(world, responses)
  world.commandDirectory = repository
  return repository
}

function head(repository: string): string {
  return git(repository, 'rev-parse', 'HEAD').trim()
}

function skillRecord(repository: string, executedAt: string, skillText: string): ScenarioRecord {
  return evalRunRecord({ commit: head(repository), executedAt, files: [{ path: PR_SKILL, blob: blobOf(repository, skillText) }] })
}

interface Selected {
  readonly name: string
  readonly reason: string
}

function isSelected(value: unknown): value is Selected {
  return typeof value === 'object' && value !== null && 'name' in value && typeof value.name === 'string' && 'reason' in value && typeof value.reason === 'string'
}

function selected(world: FeatureRunWorld): Selected[] {
  if (world.exitCode !== 0) throw new Error(`コマンドが失敗しました:\n${world.output}`)
  const parsed: unknown = JSON.parse(world.stdout)
  const entries = Array.isArray(parsed) ? parsed.filter(entry => isSelected(entry)) : []
  if (!Array.isArray(parsed) || entries.length !== parsed.length) throw new TypeError(`select の出力の形ではありません: ${world.stdout}`)
  return entries
}

After(function (this: FeatureRunWorld) {
  const state = states.get(this)
  if (state === undefined) return
  rmSync(this.runDirectory, { recursive: true, force: true })
  if (state.outside !== undefined) rmSync(state.outside, { recursive: true, force: true })
})

Given('開発者が、git のリポジトリの外のディレクトリにいる', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  state.outside = mkdtempSync(path.join(tmpdir(), 'scenario-runs-outside-'))
  this.commandDirectory = state.outside
})

Given('開発者が、git のリポジトリのディレクトリにいる', function (this: FeatureRunWorld) {
  const { repository } = stateOf(this)
  mkdirSync(repository, { recursive: true })
  installGit(this)
  this.commandDirectory = repository
})

Given('開発者が、eval のシナリオが 1 つある git のリポジトリのディレクトリにいる', function (this: FeatureRunWorld) {
  skillDirectory(this)
})

Given('リポジトリに、実行の記録が無い w-pr の eval がある', function (this: FeatureRunWorld) {
  skillDirectory(this)
})

Given('リポジトリに、w-pr のスキルを読み込んだ w-pr の eval の記録がある', function (this: FeatureRunWorld) {
  const repository = skillRepository(this)
  commitRecord(repository, skillRecord(repository, AT_10, SKILL_TEXT))
})

Given('記録の後に、開発者が w-pr のスキルを変更している', function (this: FeatureRunWorld) {
  const { repository } = stateOf(this)
  write(path.join(repository, PR_SKILL), '変更したスキル\n')
  commitAll(repository, 'skill')
})

Given('リポジトリに、読み込まれたファイルが不明と記載された w-pr の eval の記録だけがある', function (this: FeatureRunWorld) {
  const repository = skillDirectory(this)
  placeRecord(repository, { ...evalRunRecord({ commit: COMMIT, executedAt: AT_10 }), read_files: { known: false, files: [] } })
})

Given(/^リポジトリに、現在のファイルと一致(する|しない)、w-pr の eval の (\d+) 時の記録がある$/u, function (this: FeatureRunWorld, match: string, hour: number) {
  const { placed, repository } = stateOf(this)
  if (placed.size === 0) skillRepository(this)
  const record = skillRecord(repository, hour === 10 ? AT_10 : AT_11, match === 'する' ? SKILL_TEXT : '別のスキル\n')
  placed.set(hour, recordPath(PR_FEATURE, PR_SCENARIO_ID, record.executed_at, record.commit))
  commitRecord(repository, record)
})

Given('リポジトリに、実行の記録が無いシステムテストのシナリオがある', function (this: FeatureRunWorld) {
  write(path.join(stateOf(this).repository, WORKFLOW_FEATURES, 'w-help.feature'), ['Feature: w-help', '', '  @system', `  Scenario: ${ASSERT_SCENARIO}`, '    Given 前提がある', ''].join('\n'))
})

Given('リポジトリに、w-pr のスキルとその手順書を読み込んだ w-pr の eval の記録がある', function (this: FeatureRunWorld) {
  const repository = skillDirectory(this, [{ pattern: '\'hash-object --stdin-paths\'', body: `[ "$(cat)" = '${PR_SKILL}' ] || exit 1\necho ${SKILL_BLOB}` }])
  write(path.join(repository, AFTER_MERGE), 'マージ後の手順\n')
  placeRecord(repository, evalRunRecord({ commit: COMMIT, executedAt: AT_10, files: [{ path: PR_SKILL, blob: SKILL_BLOB }, { path: AFTER_MERGE, blob: OTHER_BLOB }] }))
})

Given('記録の後に、開発者が w-pr のスキルの手順書を削除している', function (this: FeatureRunWorld) {
  rmSync(path.join(stateOf(this).repository, AFTER_MERGE))
})

Given(/^リポジトリに、コミットされたファイルと一致(する|しない)、w-pr の eval の (\d+) 時の記録がある$/u, function (this: FeatureRunWorld, match: string, hour: number) {
  const state = stateOf(this)
  if (state.placed.size === 0) {
    const entries = [[PR_FEATURE, OTHER_BLOB], [PR_SKILL, SKILL_BLOB]].map(([file, blob]) => `100644 blob ${String(blob)}\t${String(file)}`)
    skillDirectory(this, [{ pattern: '\'ls-tree -r -z HEAD\'', body: printNul(entries) }])
  }
  const executedAt = hour === 10 ? AT_10 : AT_11
  state.placed.set(hour, placeRecord(state.repository, evalRunRecord({ commit: COMMIT, executedAt, files: [{ path: PR_SKILL, blob: match === 'する' ? SKILL_BLOB : OTHER_BLOB }] })))
})

Given(/^リポジトリに、`\.feature` にある w-pr の eval の記録が 1 つある$/u, function (this: FeatureRunWorld) {
  const repository = skillRepository(this)
  commitRecord(repository, skillRecord(repository, AT_10, SKILL_TEXT))
})

Given(/^リポジトリに、`\.feature` から削除したシナリオの記録が 2 つある$/u, function (this: FeatureRunWorld) {
  const state = stateOf(this)
  const { repository } = state
  for (const executedAt of [AT_10, AT_11]) {
    state.deleted.push(writeScenarioRecord(repository, PR_FEATURE, REMOVED_SCENARIO_ID, skillRecord(repository, executedAt, SKILL_TEXT)))
    commitAll(repository, `removed ${executedAt}`)
  }
})

// scenario-runs のコマンドを、開発者のいるディレクトリで実行する
function runScenarioRuns(world: FeatureRunWorld, arguments_: string): void {
  runDeveloperCommand(world, `node "$SCENARIO_RUNS" ${arguments_}`, world.commandDirectory ?? REPO_ROOT)
}

When('開発者が、シナリオの一覧を取得する', function (this: FeatureRunWorld) {
  runScenarioRuns(this, 'list')
})

When('開発者が、pecot-workflow のシナリオの一覧を取得する', function (this: FeatureRunWorld) {
  runScenarioRuns(this, 'list --project pecot-workflow')
})

When('開発者が、存在しないコマンドを実行する', function (this: FeatureRunWorld) {
  runScenarioRuns(this, 'show')
})

When('開発者が、再実行が必要な eval の一覧を取得する', function (this: FeatureRunWorld) {
  runScenarioRuns(this, 'select --project pecot-workflow')
})

When('開発者が、不要な実行の記録を削除する', function (this: FeatureRunWorld) {
  runScenarioRuns(this, 'prune')
})

Then('標準出力に、何も出力されない', function (this: FeatureRunWorld) {
  if (this.stdout !== '') throw new Error(`標準出力に出力があります:\n${this.stdout}`)
})

function requireOneErrorLine(world: FeatureRunWorld): void {
  if (!/^scenario-runs: .+\n$/u.test(world.stderr)) throw new Error(`標準エラー出力が 1 行ではありません:\n${world.stderr}`)
}

Then('標準エラー出力に、失敗の理由が 1 行だけ出力される', function (this: FeatureRunWorld) {
  requireOneErrorLine(this)
})

const USAGE = 'コマンドが違います。使い方: '

Then('標準エラー出力に、コマンドの使い方が 1 行だけ出力される', function (this: FeatureRunWorld) {
  requireOneErrorLine(this)
  if (!this.stderr.includes(USAGE)) throw new Error(`標準エラー出力に使い方がありません:\n${this.stderr}`)
})

Then('終了コードが {int} になる', function (this: FeatureRunWorld, code: number) {
  if (this.exitCode !== code) throw new Error(`終了コードは ${String(this.exitCode)} です:\n${this.output}`)
})

Then('標準出力に、シナリオ 1 件の一覧が JSON で出力される', function (this: FeatureRunWorld) {
  const parsed: unknown = JSON.parse(this.stdout)
  if (!Array.isArray(parsed) || parsed.length !== 1) throw new Error(`シナリオの 1 件の一覧ではありません:\n${this.stdout}`)
})

Then(/^w-pr の eval が、理由 `([\w-]+)` とともに出力される$/u, function (this: FeatureRunWorld, reason: string) {
  const found = selected(this)
  if (JSON.stringify(found.map(entry => [entry.name, entry.reason])) !== JSON.stringify([[PR_SCENARIO, reason]])) throw new Error(`出力が違います:\n${this.stdout}`)
})

Then('w-pr の eval が出力されない', function (this: FeatureRunWorld) {
  if (selected(this).length > 0) throw new Error(`出力にシナリオがあります:\n${this.stdout}`)
})

Then('w-pr の eval だけが出力される', function (this: FeatureRunWorld) {
  const names = selected(this).map(entry => entry.name)
  if (JSON.stringify(names) !== JSON.stringify([PR_SCENARIO])) throw new Error(`出力が違います:\n${this.stdout}`)
})

Then(/^`\.feature` から削除したシナリオの記録が、2 つとも削除される$/u, function (this: FeatureRunWorld) {
  const state = stateOf(this)
  const remaining = state.deleted.filter(file => existsSync(path.join(state.repository, file)))
  if (this.exitCode !== 0 || state.deleted.length !== 2 || remaining.length > 0) throw new Error(`削除されていない記録があります: ${remaining.join(', ')}\n${this.output}`)
})

Then('w-pr の eval の記録が削除されない', function (this: FeatureRunWorld) {
  const ids = readRunRecords(stateOf(this).repository, PR_FEATURE).map(found => found.record.scenario)
  if (JSON.stringify(ids) !== JSON.stringify([PR_SCENARIO_ID])) throw new Error(`残った記録が違います: ${JSON.stringify(ids)}`)
})

Then(/^(\d+) 時の記録が削除され(る|ない)$/u, function (this: FeatureRunWorld, hour: number, expected: string) {
  const { repository, placed } = stateOf(this)
  const file = placed.get(hour)
  if (file === undefined || this.exitCode !== 0) throw new Error(`コマンドが失敗したか、${String(hour)} 時の記録がありません:\n${this.output}`)
  if ((expected === 'ない') !== existsSync(path.join(repository, file))) throw new Error(`${String(hour)} 時の記録が${expected === 'ない' ? '削除されました' : '残っています'}:\n${this.output}`)
})
