/* eslint-disable security/detect-non-literal-fs-filename -- パスはこのディレクトリの隣の support/ */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { defineEvalContext } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'
import type { EvalSetup } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')

function scaffold(setup: EvalSetup, name: string): void {
  setup.addScaffold(name, readFileSync(path.join(SUPPORT, 'scaffold', `${name}.sh`), 'utf8'))
}

function mocks(setup: EvalSetup, ...names: readonly string[]): void {
  for (const name of names) setup.addMocks(path.join(SUPPORT, name))
}

defineEvalContext(/^#7 のブランチの PR #21 が開いていて、CI は成功している$/, (setup) => {
  mocks(setup, 'mocks-c-pr21')
})

defineEvalContext(/^#7 のブランチの PR #21 は、CI の check が失敗している$/, (setup) => {
  mocks(setup, 'mocks-c-pr21', 'mocks-c-ci-failed')
})

defineEvalContext(/^#7 のブランチの PR #21 は、マージされている$/, (setup) => {
  mocks(setup, 'mocks-c-pr21', 'mocks-c-merged')
})

defineEvalContext(/^#7 のブランチの PR #21 は、マージされずに閉じている$/, (setup) => {
  mocks(setup, 'mocks-c-pr21', 'mocks-c-closed')
})

defineEvalContext(/^#7 のブランチの PR #21 に、指摘 F-01 を 1 件持つ review-findings のコメントとスレッドがある$/, (setup) => {
  mocks(setup, 'mocks-c-pr21', 'mocks-c-review')
})

defineEvalContext(/^#7 のブランチに、出力の変更で古くなったテストを足す commit を push してある$/, (setup) => {
  scaffold(setup, 'c-ci-failed')
})

defineEvalContext(/^main が README の末尾を変えていて、#7 のブランチとコンフリクトする$/, (setup) => {
  scaffold(setup, 'c-conflict')
})

defineEvalContext(/^#8 のブランチが、PR #21 を持つ #7 のブランチの上にある$/, (setup) => {
  scaffold(setup, 'c-stack')
  mocks(setup, 'mocks-c-pr21', 'mocks-c-stack')
})

defineEvalContext(/^作業の記録のあるブランチが、Issue の番号で終わらない名前で、文書を足す commit を持つ$/, (setup) => {
  scaffold(setup, 'c-head-issue')
})

defineEvalContext(/^#12 のブランチが、Epic #10 の分解のタスクのブランチで、specify の成果物を足す commit を持つ$/, (setup) => {
  scaffold(setup, 'c-task')
  mocks(setup, 'mocks-c-task')
})

defineEvalContext(/^#7 のブランチが、利用者が GitHub で閲覧する Markdown の表を変える commit を持つ$/, (setup) => {
  scaffold(setup, 'c-markdown')
  mocks(setup, 'mocks-c-markdown')
})

defineEvalContext(/^リポの pecot-github-ops\.yml は最新の雛形で、pr-attach と markdown-render を受ける$/, (setup) => {
  mocks(setup, 'mocks-c-ops')
})

defineEvalContext(/^リポの pecot-github-ops\.yml は古い雛形で、pr-attach を operation に受けない$/, (setup) => {
  mocks(setup, 'mocks-c-ops-outdated')
})
