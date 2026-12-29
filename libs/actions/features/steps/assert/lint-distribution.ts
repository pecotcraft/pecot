/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時のリポの中とこのリポの project.json だけ */
import { execFileSync, spawnSync } from 'node:child_process'
import type { SpawnSyncReturns } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { After, Before, Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { cleanDistribution } from '../../../bin/clean-distribution.js'
import { installFakeExecutable, readFakeCalls } from '../../../../workflow-core/tests/_helpers/fake-executables.js'

const PROJECT = path.resolve(import.meta.dirname, '../../../project.json')
const TARGET = z.looseObject({ options: z.looseObject({ command: z.string().optional() }).optional() })
const TARGETS = z.looseObject({ targets: z.record(z.string(), TARGET) })
const SOURCE = 'libs/actions/src/session-finish.ts'
const DISTRIBUTIONS = ':(glob)actions/*/dist/**'
const COMMITTED = 'export const a = 1\n'
const CHANGED = 'export const a = 2\n'
// git diff --exit-code が差分のあるときに返す 1 と区別する
const UNEXPECTED_CALL = 97

interface DistributionFiles {
  readonly committed: ReadonlyMap<string, string>
  readonly sourceChanges: ReadonlyMap<string, string>
  readonly built: ReadonlyMap<string, string>
}

interface DistributionState {
  // リポにコミットするファイル
  readonly committed: Map<string, string>
  // コミットの後に変更するソース
  readonly sourceChanges: Map<string, string>
  // ビルドが出力するファイル
  readonly built: Map<string, string>
  readonly directories: string[]
  // システムテストでは、git をテストダブルに置き換える
  isGitReplaced: boolean
  result: { readonly status: number | null, readonly output: string } | undefined
}

// World は scenario-runs の AssertWorld を共有するので、この step の状態は World ごとの WeakMap で持つ
const STATES = new WeakMap<World, DistributionState>()

function stateOf(world: World): DistributionState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: DistributionState = { committed: new Map([[SOURCE, COMMITTED]]), sourceChanges: new Map(), built: new Map(), directories: [], isGitReplaced: false, result: undefined }
  STATES.set(world, created)
  return created
}

// nx の target の名前から、project.json の command を選ぶ
function commandOf(line: string): string {
  const target = /^pnpm exec nx run pecot-actions:([\w\-]+)$/v.exec(line.trim())?.[1]
  const { targets } = TARGETS.parse(JSON.parse(readFileSync(PROJECT, 'utf8')))
  const command = Object.entries(targets).find(([name]) => name === target)?.[1].options?.command
  if (command === undefined) throw new Error(`project.json に、次のコマンドの target の command がありません: ${line}`)
  return command
}

// 利用者の git の設定と、フックの中の GIT_* を読まない
function gitEnvironment(): Record<string, string | undefined> {
  return {
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))),
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  }
}

function git(repository: string, ...arguments_: readonly string[]): void {
  execFileSync('git', arguments_, { cwd: repository, env: gitEnvironment(), stdio: ['ignore', 'ignore', 'pipe'] })
}

function writeFiles(repository: string, files: ReadonlyMap<string, string>): void {
  for (const [relative, content] of files) {
    const file = path.join(repository, relative)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
}

function distributionOf(action: string): string {
  return `actions/${action}/dist/index.mjs`
}

function shellQuote(value: string): string {
  return `'${value.replaceAll('\'', String.raw`'\''`)}'`
}

// git diff と git ls-files のテストダブル。ビルドの結果とコミットされた dist の違いを、git と同じ終了コードで返す
function installGit(bin: string, files: DistributionFiles): void {
  const distributions = [...files.committed].filter(([file]) => file.startsWith('actions/'))
  const changed = distributions.filter(([file, content]) => files.built.get(file) !== content)
    .map(([file]) => `${files.built.has(file) ? 'M' : 'D'} ${file}\n`)
  const untracked = [...files.built].filter(([file]) => !files.committed.has(file)).map(([file]) => `${file}\n`)
  const differences = `'diff --exit-code '*${shellQuote(` -- ${DISTRIBUTIONS}`)}`
  const untrackedFiles = shellQuote(`ls-files --others --exclude-standard -- ${DISTRIBUTIONS}`)
  installFakeExecutable(bin, 'git', [
    'case "$*" in',
    `${differences}) printf '%s' ${shellQuote(changed.join(''))}; exit ${changed.length > 0 ? '1' : '0'} ;;`,
    `${untrackedFiles}) printf '%s' ${shellQuote(untracked.join(''))}; exit 0 ;;`,
    'esac',
    'echo "git のテストダブルに無い呼び出しです: $*" >&2',
    `exit ${String(UNEXPECTED_CALL)}`,
    '',
  ].join('\n'))
}

function runWithRealGit(repository: string, command: string, files: DistributionFiles): SpawnSyncReturns<string> {
  mkdirSync(path.join(repository, 'actions'))
  writeFiles(repository, files.committed)
  git(repository, 'init', '-q', '-b', 'main')
  git(repository, 'add', '-A')
  git(repository, 'commit', '-q', '-m', 'init')
  writeFiles(repository, files.sourceChanges)
  // lint-dist が依存する build の代わり。build と同じに、dist を消してから出力する
  cleanDistribution(path.join(repository, 'actions'))
  writeFiles(repository, files.built)
  return spawnSync('sh', ['-c', command], { cwd: repository, env: gitEnvironment(), encoding: 'utf8' })
}

function runWithFakeGit(directory: string, command: string, files: DistributionFiles): SpawnSyncReturns<string> {
  installGit(directory, files)
  const run = spawnSync('sh', ['-c', command], { cwd: directory, env: { ...process.env, PATH: `${directory}${path.delimiter}${process.env['PATH'] ?? ''}` }, encoding: 'utf8' })
  const unexpected = readFakeCalls(directory, 'git').filter(call => call[0] !== 'diff' && call[0] !== 'ls-files')
  if (unexpected.length > 0 || run.stderr !== '') throw new Error(`git の呼び出しが想定と違います: ${JSON.stringify(unexpected)}\n${run.stderr}`)
  return run
}

function resultOf(world: World): NonNullable<DistributionState['result']> {
  const { result } = stateOf(world)
  if (result === undefined) throw new Error('lint-dist をまだ実行していません')
  return result
}

Before({ tags: '@system and not @eval' }, function (this: World) {
  stateOf(this).isGitReplaced = true
})

Given(/^コミットされた `(\S+)` と(異なる|同じ)内容を、ビルドが出力する$/, function (this: World, file: string, difference: string) {
  const state = stateOf(this)
  state.committed.set(file, COMMITTED)
  state.built.set(file, difference === '同じ' ? COMMITTED : CHANGED)
})

Given(/^ビルドが `(\S+)` を出力し、開発者がこのファイルをコミットしていない$/, function (this: World, file: string) {
  stateOf(this).built.set(file, COMMITTED)
})

Given(/^ソースの無い action の `(\S+)` がコミットされている$/, function (this: World, file: string) {
  stateOf(this).committed.set(file, COMMITTED)
})

Given(/^`(\S+)` に、コミットしていない変更がある$/, function (this: World, file: string) {
  const state = stateOf(this)
  if (!state.committed.has(file)) throw new Error(`コミットするファイルに ${file} がありません`)
  state.sourceChanges.set(file, CHANGED)
})

Given('ソースに、コミットしていない変更が無い', function (this: World) {
  stateOf(this).sourceChanges.clear()
})

Given(/^開発者が、action `([\w-]+)` のソースを(変更|追加)した$/, function (this: World, action: string, change: string) {
  const state = stateOf(this)
  const file = distributionOf(action)
  if (change === '変更') state.committed.set(file, COMMITTED)
  state.built.set(file, change === '変更' ? CHANGED : COMMITTED)
})

function requireUncommitted(world: World, file: string): void {
  const state = stateOf(world)
  if (!state.built.has(file) || state.built.get(file) === state.committed.get(file)) throw new Error(`ビルドが出力した ${file} は、コミットした内容と同じです`)
}

Given(/^`(actions\/\S+)` が、コミットされていない$/, function (this: World, file: string) {
  requireUncommitted(this, file)
})

Given(/^`([\w-]+)` と `([\w-]+)` の dist の変更が、コミットされていない$/, function (this: World, first: string, second: string) {
  for (const action of [first, second]) requireUncommitted(this, distributionOf(action))
})

When(/^開発者が `pnpm exec nx run pecot-actions:lint-dist` を実行する$/, function (this: World, line: string) {
  const state = stateOf(this)
  const command = commandOf(line)
  const directory = mkdtempSync(path.join(os.tmpdir(), 'lint-dist-'))
  state.directories.push(directory)
  const run = state.isGitReplaced ? runWithFakeGit(directory, command, state) : runWithRealGit(directory, command, state)
  state.result = { status: run.status, output: `${run.stdout}${run.stderr}` }
  this.attach(state.result.output, { mediaType: 'text/plain', fileName: 'lint-dist の出力' })
})

Then('`lint-dist` が失敗する', function (this: World) {
  const { status, output } = resultOf(this)
  if (status === 0) throw new Error(`lint-dist が終了コード 0 で終了しました: ${output}`)
})

Then('`lint-dist` が成功する', function (this: World) {
  const { status, output } = resultOf(this)
  if (status !== 0) throw new Error(`lint-dist が終了コード ${String(status)} で終了しました: ${output}`)
})

Then(/^`(actions\/\S+)` のパスが表示される$/, function (this: World, file: string) {
  const { output } = resultOf(this)
  if (!output.includes(file)) throw new Error(`lint-dist の出力に ${file} がありません: ${output}`)
})

Then(/^`lint-dist` が `(\S+)` のパスを表示しない$/, function (this: World, file: string) {
  const { output } = resultOf(this)
  if (output.includes(file)) throw new Error(`lint-dist の出力に ${file} があります: ${output}`)
})

After(function (this: World) {
  const directories = STATES.get(this)?.directories ?? []
  for (const directory of directories) rmSync(directory, { recursive: true, force: true })
})
