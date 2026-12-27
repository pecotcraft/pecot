/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { After, Given, Then, When } from '@cucumber/cucumber'

import { main } from '../../src/cli.js'
import type { ScenarioRecord } from '../../src/domain/record.js'
import { readRunRecords, writeScenarioRecord } from '../../src/infra/files.js'
import { AT_10, AT_11, blobOf, commitAll, commitRecord, createSkillRepository, evalRunRecord, git, PR_FEATURE, PR_SCENARIO, PR_SKILL, WORKFLOW_FEATURES, write } from './run-records.js'
import type { FeatureRunWorld } from './world.js'

const SKILL_TEXT = 'w-pr のスキル\n'
const REMOVED_SCENARIO = '.feature から削除したシナリオ'
const ASSERT_SCENARIO = 'eval でないシナリオ'

interface CliState {
  repository: string
  outside?: string
  deleted: string[]
}

const states = new WeakMap<FeatureRunWorld, CliState>()

function stateOf(world: FeatureRunWorld): CliState {
  const found = states.get(world)
  if (found !== undefined) return found
  const created: CliState = { repository: path.join(world.runDirectory, 'cli-repository'), deleted: [] }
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

Given('開発者が、git のリポジトリの中のディレクトリにいる', function (this: FeatureRunWorld) {
  const { repository } = stateOf(this)
  mkdirSync(repository, { recursive: true })
  git(repository, 'init', '--quiet', '--initial-branch=main')
  this.commandDirectory = repository
})

Given('開発者が、eval のシナリオを 1 つ持つ git のリポジトリの中のディレクトリにいる', function (this: FeatureRunWorld) {
  skillRepository(this)
})

Given('一時のリポジトリに、実行の記録の無い w-pr の eval のシナリオがある', function (this: FeatureRunWorld) {
  skillRepository(this)
})

Given('一時のリポジトリの w-pr の eval に実行の記録があり、記録の後に、読み込まれた SKILL.md を変更している', function (this: FeatureRunWorld) {
  const repository = skillRepository(this)
  commitRecord(repository, skillRecord(repository, AT_10, SKILL_TEXT))
  write(path.join(repository, PR_SKILL), '変更したスキル\n')
  commitAll(repository, 'skill')
})

Given('一時のリポジトリの w-pr の eval に、読み込まれたファイルを不明と記載した記録が 1 つある', function (this: FeatureRunWorld) {
  const repository = skillRepository(this)
  commitRecord(repository, { ...evalRunRecord({ commit: head(repository), executedAt: AT_10 }), read_files: { known: false, files: [] } })
})

Given('一時のリポジトリの w-pr の eval に記録が 2 つあり、10 時の記録は現在のファイルと一致し、11 時の記録は現在の SKILL.md と一致しない', function (this: FeatureRunWorld) {
  const repository = skillRepository(this)
  commitRecord(repository, skillRecord(repository, AT_10, SKILL_TEXT))
  commitRecord(repository, skillRecord(repository, AT_11, '別のスキル\n'))
})

Given('一時のリポジトリに、実行の記録の無い w-pr の eval のシナリオと、eval でない @system のシナリオがある', function (this: FeatureRunWorld) {
  const repository = skillRepository(this)
  write(path.join(repository, WORKFLOW_FEATURES, 'w-help.feature'), ['Feature: w-help', '', '  @system', `  Scenario: ${ASSERT_SCENARIO}`, '    Given 前提がある', ''].join('\n'))
  commitAll(repository, 'assert scenario')
})

Given(/^一時のリポジトリに、w-pr の eval の記録が 1 つと、`\.feature` から削除したシナリオの記録が 2 つある$/u, function (this: FeatureRunWorld) {
  const repository = skillRepository(this)
  commitRecord(repository, skillRecord(repository, AT_10, SKILL_TEXT))
  const state = stateOf(this)
  for (const executedAt of [AT_10, AT_11]) {
    state.deleted.push(writeScenarioRecord(repository, PR_FEATURE, REMOVED_SCENARIO, skillRecord(repository, executedAt, SKILL_TEXT)))
    commitAll(repository, `removed ${executedAt}`)
  }
})

When('開発者が次のコマンドを、一時のリポジトリで実行する', function (this: FeatureRunWorld, command: string) {
  const [name, ...arguments_] = command.trim().split(/\s+/u)
  if (name !== 'scenario-runs') throw new Error(`scenario-runs のコマンドではありません: ${command}`)
  const stdout: string[] = []
  const stderr: string[] = []
  this.exitCode = main(arguments_, {
    cwd: stateOf(this).repository,
    stdout: (text) => {
      stdout.push(text)
    },
    stderr: (text) => {
      stderr.push(text)
    },
  })
  this.stdout = stdout.join('')
  this.stderr = stderr.join('')
  this.output = `${this.stdout}${this.stderr}`
  this.attach(this.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
})

Then('標準出力には何も出力されない', function (this: FeatureRunWorld) {
  if (this.stdout !== '') throw new Error(`標準出力に出力があります:\n${this.stdout}`)
})

Then('標準エラー出力に、`scenario-runs:` で始まる 1 行だけが出力される', function (this: FeatureRunWorld) {
  if (!/^scenario-runs: .+\n$/u.test(this.stderr)) throw new Error(`標準エラー出力が 1 行ではありません:\n${this.stderr}`)
})

Then(/^終了コードは (\d+) になる$/u, function (this: FeatureRunWorld, code: string) {
  if (this.exitCode !== Number(code)) throw new Error(`終了コードは ${String(this.exitCode)} です:\n${this.output}`)
})

Then('標準出力は JSON として読み取れる', function (this: FeatureRunWorld) {
  const parsed: unknown = JSON.parse(this.stdout)
  if (!Array.isArray(parsed) || parsed.length !== 1) throw new Error(`シナリオの 1 件の一覧ではありません:\n${this.stdout}`)
})

Then(/^出力に、w-pr の eval が理由 `([\w-]+)` で含まれる$/u, function (this: FeatureRunWorld, reason: string) {
  const found = selected(this)
  if (JSON.stringify(found.map(entry => [entry.name, entry.reason])) !== JSON.stringify([[PR_SCENARIO, reason]])) throw new Error(`出力が違います:\n${this.stdout}`)
})

Then('出力に、w-pr の eval は含まれない', function (this: FeatureRunWorld) {
  if (selected(this).length > 0) throw new Error(`出力にシナリオがあります:\n${this.stdout}`)
})

Then('出力に、eval でないシナリオは含まれない', function (this: FeatureRunWorld) {
  const names = selected(this).map(entry => entry.name)
  if (JSON.stringify(names) !== JSON.stringify([PR_SCENARIO])) throw new Error(`出力が違います:\n${this.stdout}`)
})

Then(/^`\.feature` から削除したシナリオの記録の 2 つが削除される$/u, function (this: FeatureRunWorld) {
  const state = stateOf(this)
  const remaining = state.deleted.filter(file => existsSync(path.join(state.repository, file)))
  if (this.exitCode !== 0 || state.deleted.length !== 2 || remaining.length > 0) throw new Error(`削除されていない記録があります: ${remaining.join(', ')}\n${this.output}`)
})

Then('w-pr の eval の記録は残る', function (this: FeatureRunWorld) {
  const names = readRunRecords(stateOf(this).repository, PR_FEATURE).map(found => found.record.scenario)
  if (JSON.stringify(names) !== JSON.stringify([PR_SCENARIO])) throw new Error(`残った記録が違います: ${JSON.stringify(names)}`)
})
