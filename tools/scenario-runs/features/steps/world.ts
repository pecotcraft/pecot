/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

import { setDefaultTimeout, setWorldConstructor, Then, When, World } from '@cucumber/cucumber'

import { installFakeResponses, unexpectedFakeCalls } from '../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import type { FakeResponse } from '../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { REPO_ROOT, runCommand } from './feature-run.js'
import type { FeatureRun } from './feature-run.js'

export { REPO_ROOT, runCommand, writeFixture } from './feature-run.js'

const SCENARIO_RUNS = path.join(REPO_ROOT, 'tools/scenario-runs/bin/scenario-runs.mjs')
/**
テスト用のシナリオを実行するコマンド
*/
export const RUN_SCENARIOS = 'node tools/scenario-runs/bin/test-features.mjs --features "$FIXTURE"'

// 中で cucumber-js と allure generate を起動するので、既定の 5 秒では足りない
setDefaultTimeout(10 * 60 * 1000)

export class FeatureRunWorld extends World implements FeatureRun {
  readonly runDirectory = path.join(homedir(), '.cache', 'pecot', 'scenario-runs', `features-${randomBytes(4).toString('hex')}`)
  readonly fixture = path.join(this.runDirectory, 'features')
  readonly results = path.join(this.runDirectory, 'allure-results')
  readonly report = path.join(this.runDirectory, 'report')
  readonly fakeBin = path.join(this.runDirectory, 'bin')
  readonly fakeLog = path.join(this.runDirectory, 'fake-claude')
  output = ''
  exitCode = 0
  stdout = ''
  stderr = ''
  // コマンドを実行するディレクトリ。無ければ、このリポジトリのルート
  commandDirectory: string | undefined
  targetRuns: readonly { readonly project: string, readonly output: string, readonly exitCode: number }[] = []
}

setWorldConstructor(FeatureRunWorld)

/**
システムテストのコマンドが起動する git を、テストダブルに置き換える。リポのルートは、起動されたディレクトリを答える
*/
export function installGit(world: FeatureRunWorld, responses: readonly FakeResponse[] = []): void {
  mkdirSync(world.fakeBin, { recursive: true })
  installFakeResponses(world.fakeBin, 'git', [{ pattern: '\'rev-parse --show-toplevel\'', body: 'pwd -P' }, ...responses])
}

/**
command を実行し、結果を World に保存する。git のテストダブルに無い呼び出しがあれば失敗にする
*/
export function runDeveloperCommand(world: FeatureRunWorld, command: string, cwd: string): void {
  const run = runCommand(world, command, cwd, { SCENARIO_RUNS })
  world.output = run.output
  world.exitCode = run.exitCode
  world.stdout = run.stdout
  world.stderr = run.stderr
  world.attach(world.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
  const unexpected = unexpectedFakeCalls(world.fakeBin, 'git')
  if (unexpected.length > 0) throw new Error(`git の呼び出しが想定と違います: ${unexpected.join(', ')}`)
}

When('開発者が、シナリオを実行する', function (this: FeatureRunWorld) {
  runDeveloperCommand(this, RUN_SCENARIOS, REPO_ROOT)
})

Then('実行が成功する', function (this: FeatureRunWorld) {
  if (this.exitCode !== 0) throw new Error(`実行が失敗しました。出力:\n${this.output}`)
})

Then('実行が失敗する', function (this: FeatureRunWorld) {
  if (this.exitCode === 0) throw new Error(`実行が成功しました。出力:\n${this.output}`)
})
