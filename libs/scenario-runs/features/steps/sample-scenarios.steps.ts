/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { chmodSync, existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import { REPO_ROOT, writeFixture } from './world.js'
import type { FeatureRunWorld } from './world.js'

const CLEANUP_FAILURE = '片付けに失敗した理由'

function markerOf(world: FeatureRunWorld): string {
  return path.join(world.fixture, 'cleanup-done')
}

// 試しのシナリオの step 定義。片付けは、AssertWorld の afterScenario に登録する
function writeCleanupSteps(world: FeatureRunWorld, cleanup: string, then: string): void {
  const directory = path.join(world.fixture, 'steps', 'assert')
  mkdirSync(directory, { recursive: true })
  // 試しの step 定義が、実行する cucumber と同じ @cucumber/cucumber を読み込むようにする
  symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(world.runDirectory, 'node_modules'))
  writeFileSync(path.join(directory, 'cleanup.ts'), `import { writeFileSync } from 'node:fs'

import { Given, Then } from '@cucumber/cucumber'

Given('終了時の片付けを登録している', function () {
  this.afterScenario.push(async () => {
    ${cleanup}
  })
})

Then('結果を確認する', function () {
  ${then}
})
`)
}

function cleanupScenario(): string {
  return [
    '  @system',
    '  Scenario: 片付けを登録する例',
    '    Given 終了時の片付けを登録している',
    '    When 利用者が次のコマンドを実行する',
    '      """',
    '      echo ok',
    '      """',
    '    Then 結果を確認する',
    '',
  ].join('\n')
}

Given('終了時の片付けを登録し、Then が失敗するシナリオがある', function (this: FeatureRunWorld) {
  writeFixture(this, [cleanupScenario()])
  writeCleanupSteps(this, `writeFileSync(${JSON.stringify(markerOf(this))}, 'done')`, 'throw new Error(\'Then の失敗\')')
})

Given('失敗する終了時の片付けを登録し、Then が成功するシナリオがある', function (this: FeatureRunWorld) {
  writeFixture(this, [cleanupScenario()])
  writeCleanupSteps(this, `throw new Error(${JSON.stringify(CLEANUP_FAILURE)})`, '')
})

// 起動されると、自分と同じディレクトリに印のファイルを書く claude のテストダブル
const FAKE_CLAUDE = `#!/usr/bin/env node
require('node:fs').writeFileSync(require('node:path').join(__dirname, 'claude.log'), 'started')
`

Given('When に依頼の文を付けていない eval のシナリオがある', function (this: FeatureRunWorld) {
  writeFixture(this, [[
    '  @system @eval',
    '  Scenario: 依頼の文の無い例',
    '    When 利用者が PR を作るよう頼む',
    '    Then PR が作られる',
    '',
  ].join('\n')])
  mkdirSync(this.fakeBin, { recursive: true })
  writeFileSync(path.join(this.fakeBin, 'claude'), FAKE_CLAUDE)
  chmodSync(path.join(this.fakeBin, 'claude'), 0o755)
})

Then('コマンドは失敗する', function (this: FeatureRunWorld) {
  if (this.exitCode === 0) throw new Error(`コマンドが成功しました。出力:\n${this.output}`)
})

Then('終了時の片付けは実行されている', function (this: FeatureRunWorld) {
  if (!existsSync(markerOf(this))) throw new Error(`片付けが実行されていません。出力:\n${this.output}`)
})

Then('出力に、片付けの失敗の理由がある', function (this: FeatureRunWorld) {
  if (!this.output.includes(CLEANUP_FAILURE)) throw new Error(`出力に「${CLEANUP_FAILURE}」がありません:\n${this.output}`)
})

Then('`claude plugin eval` は起動されない', function (this: FeatureRunWorld) {
  if (existsSync(path.join(this.fakeBin, 'claude.log'))) throw new Error(`claude が起動されました。出力:\n${this.output}`)
  if (!this.output.includes('When には依頼の文を doc string で書いてください')) throw new Error(`依頼の文が無いことのエラーではありません:\n${this.output}`)
})
