/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時のリポジトリの下だけ */
import { chmodSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { After, Given, Then, When } from '@cucumber/cucumber'

import { recordEval } from '../../src/commands.js'
import { evalOutcome } from '../../src/domain/eval-output.js'
import { readFiles, requiredProjects } from '../../src/domain/read-files.js'
import type { ReadFiles } from '../../src/domain/read-files.js'
import type { ScenarioRecord } from '../../src/domain/record.js'
import { readRunRecords, writeScenarioRecord } from '../../src/infra/files.js'
import { repositoryFiles } from '../../src/infra/git.js'
import { buildTargetInputs } from '../../src/infra/nx.js'
import { FAKE_PNPM, FIXTURE_CASE, fixtureJson, fixtureText, outputWithTraces, PLUGIN, REPOSITORY_FILES, setScore, TRACE, W_READY, W_READY_RECORDS, W_READY_SCENARIO } from '../../tests/_helpers/eval-files.js'
import { temporaryRepository } from '../../tests/_helpers/repository.js'
import type { TemporaryRepository } from '../../tests/_helpers/repository.js'
import { evalRunRecord } from './run-records.js'
import { REPO_ROOT } from './world.js'
import type { FeatureRunWorld } from './world.js'

const SKILL = `${PLUGIN}/skills/w-ready/SKILL.md`
const MAIN_AT = '2026-12-01T00:00:00.000Z'
const FIRST_AT = '2026-12-09T09:00:00.000Z'
const SECOND_AT = '2026-12-09T10:00:00.000Z'
const MCP_STREAM = path.join(REPO_ROOT, 'libs/scenario-runs/tests/fixtures/mcp-tool.jsonl')
const EVAL_COMMAND = 'pnpm exec nx run pecot-workflow:test-features-eval'

interface RecordState {
  repository?: TemporaryRepository
  // claude plugin eval --json の出力
  output?: unknown
  executedAt: string
  recordsBefore: number
  record?: ScenarioRecord | undefined
  error?: string
  read?: ReadFiles
  path: string | undefined
}

const states = new WeakMap<FeatureRunWorld, RecordState>()

function stateOf(world: FeatureRunWorld): RecordState {
  const found = states.get(world)
  if (found !== undefined) return found
  const created: RecordState = { executedAt: FIRST_AT, recordsBefore: 0, path: process.env['PATH'] }
  states.set(world, created)
  return created
}

function repositoryOf(world: FeatureRunWorld): TemporaryRepository {
  const { repository } = stateOf(world)
  if (repository === undefined) throw new Error('先に、eval のシナリオのあるリポジトリを用意してください')
  return repository
}

// eval のシナリオと、nx の問い合わせに答える pnpm のテストダブルを持つリポジトリ
function createRepository(world: FeatureRunWorld): TemporaryRepository {
  const state = stateOf(world)
  const repository = temporaryRepository()
  for (const [file, content] of Object.entries(REPOSITORY_FILES)) repository.write(file, content)
  repository.write('.gitignore', '.pecot/\n.bin/\n')
  repository.write('.bin/pnpm', FAKE_PNPM)
  chmodSync(path.join(repository.root, '.bin/pnpm'), 0o755)
  repository.commit('initial')
  process.env['PATH'] = `${path.join(repository.root, '.bin')}${path.delimiter}${state.path ?? ''}`
  state.repository = repository
  return repository
}

function writeTrace(repository: TemporaryRepository, extraLines: readonly unknown[] = []): string {
  const extra = extraLines.map(line => `${JSON.stringify(line)}\n`).join('')
  repository.write(TRACE, `${fixtureText('w-ready-trace.jsonl').trimEnd()}\n${extra}`)
  return path.join(repository.root, TRACE)
}

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// trace の init の行から、子が読み込んだプラグインの写しのパスを求める
function pluginCopyPath(): string {
  const init: unknown = JSON.parse(fixtureText('w-ready-trace.jsonl').split('\n', 1)[0] ?? '')
  const plugins = isObject(init) && Array.isArray(init['plugins']) ? init['plugins'] : []
  const paths = plugins.map(plugin => isObject(plugin) ? plugin['path'] : undefined).filter(value => typeof value === 'string')
  const copy = paths.find(candidate => path.posix.basename(candidate).startsWith('plugin-'))
  if (copy === undefined) throw new Error('trace の fixture に、プラグインの写しがありません')
  return copy
}

function record(world: FeatureRunWorld): void {
  const state = stateOf(world)
  const repository = repositoryOf(world)
  state.recordsBefore = readRunRecords(repository.root, W_READY).length
  try {
    const outcome = evalOutcome(state.output, FIXTURE_CASE)
    state.record = recordEval({ repositoryRoot: repository.root, feature: W_READY, name: W_READY_SCENARIO, outcome, executedAt: state.executedAt })
  }
  catch (error) {
    state.error = error instanceof Error ? error.message : String(error)
  }
}

function writtenRecord(world: FeatureRunWorld): ScenarioRecord {
  const state = stateOf(world)
  if (state.record === undefined) throw new Error(`記録されていません: ${state.error ?? ''}`)
  return state.record
}

After(function (this: FeatureRunWorld) {
  const state = states.get(this)
  if (state === undefined) return
  if (state.path !== undefined) process.env['PATH'] = state.path
  state.repository?.remove()
})

Given('リポジトリの HEAD に、w-ready のスキルと、w-ready の eval のシナリオがある', function (this: FeatureRunWorld) {
  createRepository(this)
})

Given('`claude plugin eval` が、w-ready のスキルを読み込んで合格した実行の結果を返す', function (this: FeatureRunWorld) {
  stateOf(this).output = outputWithTraces('two-arms.json', [writeTrace(repositoryOf(this))])
})

Given('`claude plugin eval` が、プラグインのファイルを Bash で読み込んだ実行の結果を返す', function (this: FeatureRunWorld) {
  const bash = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_bash', name: 'Bash', input: { command: `cat ${pluginCopyPath()}/README.md` } }] } }
  stateOf(this).output = outputWithTraces('two-arms.json', [writeTrace(repositoryOf(this), [bash])])
})

Given('`claude plugin eval` が、採点の通過の割合が 0.33 の実行の結果を返す', function (this: FeatureRunWorld) {
  const output = outputWithTraces('two-arms.json', [writeTrace(repositoryOf(this))])
  setScore(output, 0.33)
  stateOf(this).output = output
})

Given('`claude plugin eval` が、途中で打ち切られた出力を返す', function (this: FeatureRunWorld) {
  stateOf(this).output = fixtureJson('partial.json')
})

Given('`claude plugin eval` が、エラーで終わり、採点されなかった実行を含む結果を返す', function (this: FeatureRunWorld) {
  stateOf(this).output = fixtureJson('run-error.json')
})

Given('`claude plugin eval` が、pecot-workflow の MCP ツールを呼び出した実行の結果を返す', function (this: FeatureRunWorld) {
  stateOf(this)
})

Given('w-ready の SKILL.md を、コミットせずに変更している', function (this: FeatureRunWorld) {
  repositoryOf(this).write(SKILL, '# w-ready\n\n変更した文\n')
})

Given('main に、w-ready の eval の記録が 1 つある', function (this: FeatureRunWorld) {
  const repository = createRepository(this)
  writeScenarioRecord(repository.root, W_READY, W_READY_SCENARIO, evalRunRecord({ commit: repository.git('rev-parse', 'HEAD').trim(), executedAt: MAIN_AT }))
  repository.commit('record on main')
})

Given('main から分岐したブランチで、w-ready の eval を 1 度実行して、記録を追加している', function (this: FeatureRunWorld) {
  const repository = repositoryOf(this)
  repository.git('switch', '--quiet', '--create', 'feature')
  stateOf(this).output = outputWithTraces('two-arms.json', [writeTrace(repository)])
  record(this)
  writtenRecord(this)
  stateOf(this).executedAt = SECOND_AT
})

// doc string のコマンドの代わりに、コマンドが claude plugin eval の後に呼び出す、出力の読み取りと記録の処理を実行する
When('開発者が次のコマンドで w-ready の eval を実行する', function (this: FeatureRunWorld, command: string) {
  if (!command.trimStart().startsWith(EVAL_COMMAND)) throw new Error(`eval のコマンドではありません: ${command}`)
  record(this)
})

When('開発者が次のコマンドで w-ready の eval を再実行する', function (this: FeatureRunWorld, command: string) {
  if (!command.trimStart().startsWith(EVAL_COMMAND)) throw new Error(`eval のコマンドではありません: ${command}`)
  record(this)
})

// このリポジトリの nx に、MCP サーバの build の入力を問い合わせる
When('開発者が次のコマンドで eval を実行し、読み込まれたファイルを求める', function (this: FeatureRunWorld, command: string) {
  if (!command.trimStart().startsWith(EVAL_COMMAND)) throw new Error(`eval のコマンドではありません: ${command}`)
  const stream = readFileSync(MCP_STREAM, 'utf8').split('\n').filter(line => line.trim() !== '').map((line): unknown => JSON.parse(line))
  const input = { feature: W_READY, featuresDirectory: path.posix.dirname(W_READY), repoFiles: repositoryFiles(REPO_ROOT), stream }
  const targetInputs = new Map<string, readonly string[]>()
  for (const project of requiredProjects(input)) {
    const files = buildTargetInputs(REPO_ROOT, project.project)
    if (files !== undefined) targetInputs.set(project.project, files)
  }
  stateOf(this).read = readFiles({ ...input, targetInputs })
})

Then(/^`features\/runs\/w-ready\/` に、記録のファイルが 1 つ追加される$/u, function (this: FeatureRunWorld) {
  const state = stateOf(this)
  const count = readRunRecords(repositoryOf(this).root, W_READY).length
  if (state.error !== undefined || count !== state.recordsBefore + 1) throw new Error(`${W_READY_RECORDS} の記録は ${String(state.recordsBefore)} から ${String(count)} になりました: ${state.error ?? ''}`)
})

Then('記録のファイルは追加されない', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  const count = readRunRecords(repositoryOf(this).root, W_READY).length
  if (count !== state.recordsBefore) throw new Error(`${W_READY_RECORDS} の記録は ${String(state.recordsBefore)} から ${String(count)} になりました`)
})

Then('記録のコミットが、git の `rev-parse HEAD` の結果と一致する', function (this: FeatureRunWorld) {
  const head = repositoryOf(this).git('rev-parse', 'HEAD').trim()
  const { commit } = writtenRecord(this)
  if (commit !== head) throw new Error(`記録のコミットは ${commit} で、HEAD は ${head} です`)
})

Then('記録に、読み込まれたファイルとして w-ready の SKILL.md があり、SHA が HEAD の内容の SHA と一致する', function (this: FeatureRunWorld) {
  const blob = repositoryOf(this).git('rev-parse', `HEAD:${SKILL}`).trim()
  const { files } = writtenRecord(this).read_files
  if (files.every(file => file.path !== SKILL || file.blob !== blob)) throw new Error(`記録に ${SKILL}（${blob}）がありません: ${JSON.stringify(files)}`)
})

Then('記録は、読み込まれたファイルを不明と記載している', function (this: FeatureRunWorld) {
  const read = writtenRecord(this).read_files
  if (read.known || read.files.length > 0) throw new Error(`読み込まれたファイルが不明になっていません: ${JSON.stringify(read)}`)
})

Then('記録の結果は failed になっている', function (this: FeatureRunWorld) {
  const { result } = writtenRecord(this)
  if (result !== 'failed') throw new Error(`記録の結果が failed ではありません: ${result}`)
})

Then(/^エラーのメッセージに、`([^`]+)` がある$/u, function (this: FeatureRunWorld, file: string) {
  const { error } = stateOf(this)
  if (error?.includes(file) !== true) throw new Error(`エラーのメッセージに ${file} がありません: ${String(error)}`)
})

Then('シナリオは失敗し、出力が打ち切られたことを表示する', function (this: FeatureRunWorld) {
  const { error } = stateOf(this)
  if (error?.includes('出力が途中で打ち切られている') !== true) throw new Error(`打ち切りのエラーではありません: ${String(error)}`)
})

Then('シナリオは失敗し、採点されなかった実行のエラーを表示する', function (this: FeatureRunWorld) {
  const { error } = stateOf(this)
  if (error?.includes('採点されなかった実行がある') !== true) throw new Error(`採点されなかった実行のエラーではありません: ${String(error)}`)
})

Then(/^`features\/runs\/w-ready\/` の記録は、main の記録と、2 度目の記録の 2 つになる$/u, function (this: FeatureRunWorld) {
  const times = readRunRecords(repositoryOf(this).root, W_READY).map(found => found.record.executed_at)
  if (JSON.stringify(times) !== JSON.stringify([MAIN_AT, SECOND_AT])) throw new Error(`残った記録の実行の日時が違います: ${JSON.stringify(times)}`)
})

Then(/^読み込まれたファイルに(?:、MCP サーバに同梱するライブラリの)? `([^`]+)` (?:が|も)ある$/u, function (this: FeatureRunWorld, file: string) {
  const { read } = stateOf(this)
  if (read?.known !== true || !read.files.includes(file)) throw new Error(`読み込まれたファイルに ${file} がありません（known: ${String(read?.known)}）`)
})
