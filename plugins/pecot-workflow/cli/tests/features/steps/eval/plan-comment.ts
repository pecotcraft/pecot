/* eslint-disable security/detect-non-literal-fs-filename -- パスはこのディレクトリの隣の support/ */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { defineEvalContext } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'
import type { EvalSetup } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')

function scaffold(name: string): string {
  return readFileSync(path.join(SUPPORT, 'scaffold', `${name}.sh`), 'utf8')
}

// Issue #13 の Given は Scenario の最初の準備なので、clone とボードの mocks を置いてから、その Scenario の mocks で上書きする
function exampleApp(setup: EvalSetup, mocks: string): void {
  setup.addScaffold('common', scaffold('common'))
  setup.addMocks(path.join(SUPPORT, 'mocks'))
  setup.addMocks(path.join(SUPPORT, 'mocks-plan-comment', mocks))
}

// 題は mocks の Issue #13 の題と同じ文にする。.feature では、感嘆符を含む英文をバッククォートで囲む
defineEvalContext(/^Issue #13「.+」が Ready にある$/, (setup) => {
  exampleApp(setup, 'ready-13')
})

defineEvalContext(/^Issue #13 に、## Story と ## Rules を持ち、Questions で「設定のファイルは足さない」と答えた計画のコメントがある$/, (setup) => {
  exampleApp(setup, 'plan-greet')
})

defineEvalContext(/^PR #14 は #13 を閉じ、src\/greet\.js と src\/config\.js を変更する$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-plan-comment', 'pr-14-greet'))
  setup.addScaffold('pr-14-greet', scaffold('pr-14-greet'))
})

defineEvalContext(/^Issue #13 に、## Story と ## Rules を持ち、Questions で「列の順は設定ファイルで決める」と答えた計画のコメントがある$/, (setup) => {
  exampleApp(setup, 'plan-export')
})

defineEvalContext(/^Issue #13 の本文には、列の順の記述が無い$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-plan-comment', 'issue-13-export'))
})

defineEvalContext(/^PR #14 は #13 を閉じ、列の順をコードに書いた src\/export\.js を足してマージされた$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-plan-comment', 'pr-14-export'))
  setup.addScaffold('pr-14-export', scaffold('pr-14-export'))
})
