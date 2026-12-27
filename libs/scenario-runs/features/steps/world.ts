import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'

import { setDefaultTimeout, setWorldConstructor, When, World } from '@cucumber/cucumber'

import { REPO_ROOT, runCommand } from './feature-run.js'
import type { FeatureRun } from './feature-run.js'

export { REPO_ROOT, runCommand, writeFixture } from './feature-run.js'

const SCENARIO_RUNS = path.join(REPO_ROOT, 'libs/scenario-runs/bin/scenario-runs.mjs')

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

When('開発者が次のコマンドを実行する', function (this: FeatureRunWorld, command: string) {
  const run = runCommand(this, command, this.commandDirectory ?? REPO_ROOT, { SCENARIO_RUNS })
  this.output = run.output
  this.exitCode = run.exitCode
  this.stdout = run.stdout
  this.stderr = run.stderr
  this.attach(this.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
})
