/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import { installFakeExecutable } from '../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { REPO_ROOT, writeFixture } from './world.js'
import type { FeatureRunWorld } from './world.js'

const CLEANUP_FAILURE = '片付けに失敗した理由'

function markerOf(world: FeatureRunWorld): string {
  return path.join(world.fixture, 'cleanup-done')
}

// テスト用のシナリオの step 定義。片付けは、AssertWorld の afterScenario に登録する
function writeCleanupSteps(world: FeatureRunWorld, cleanup: string, then: string): void {
  const directory = path.join(world.fixture, 'steps', 'assert')
  mkdirSync(directory, { recursive: true })
  // テスト用の step 定義が、実行する cucumber と同じ @cucumber/cucumber を読み込むようにする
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

Given('終了時の片付けがあり、Then が失敗するシナリオがある', function (this: FeatureRunWorld) {
  writeFixture(this, [cleanupScenario()])
  writeCleanupSteps(this, `writeFileSync(${JSON.stringify(markerOf(this))}, 'done')`, 'throw new Error(\'Then の失敗\')')
})

Given('終了時の片付けが失敗し、Then が成功するシナリオがある', function (this: FeatureRunWorld) {
  writeFixture(this, [cleanupScenario()])
  writeCleanupSteps(this, `throw new Error(${JSON.stringify(CLEANUP_FAILURE)})`, '')
})

Given('When に依頼の文が無い eval のシナリオがある', function (this: FeatureRunWorld) {
  writeFixture(this, [[
    '  @system @eval',
    '  Scenario: 依頼の文の無い例',
    '    When 利用者が PR を作るよう頼む',
    '    Then PR が作られる',
    '',
  ].join('\n')])
  mkdirSync(this.fakeBin, { recursive: true })
  installFakeExecutable(this.fakeBin, 'claude', 'exit 0\n')
})

Then('終了時の片付けが実行される', function (this: FeatureRunWorld) {
  if (!existsSync(markerOf(this))) throw new Error(`片付けが実行されていません。出力:\n${this.output}`)
})

Then('片付けの失敗の理由が表示される', function (this: FeatureRunWorld) {
  if (!this.output.includes(CLEANUP_FAILURE)) throw new Error(`出力に「${CLEANUP_FAILURE}」がありません:\n${this.output}`)
})

Then('実行が、依頼の文が無いことを理由に失敗する', function (this: FeatureRunWorld) {
  if (this.exitCode === 0) throw new Error(`実行が成功しました。出力:\n${this.output}`)
  if (!this.output.includes('When の依頼の文がありません')) throw new Error(`依頼の文が無いことのエラーではありません:\n${this.output}`)
})
