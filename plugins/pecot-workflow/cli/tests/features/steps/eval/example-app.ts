/* eslint-disable security/detect-non-literal-fs-filename -- パスはこのディレクトリの隣の support/ */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { defineEvalContext } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'
import type { EvalSetup } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')

function scaffold(setup: EvalSetup, name: string): void {
  setup.addScaffold(name, readFileSync(path.join(SUPPORT, 'scaffold', `${name}.sh`), 'utf8'))
}

function mocks(setup: EvalSetup, name: string): void {
  setup.addMocks(path.join(SUPPORT, name))
}

// 作業ディレクトリの Given は Scenario の最初の準備なので、clone とボードの mocks を置き、後の Given の mocks がその上に重なる
function exampleApp(setup: EvalSetup, scaffolds: readonly string[] = [], overlays: readonly string[] = []): void {
  scaffold(setup, 'common')
  for (const name of scaffolds) scaffold(setup, name)
  mocks(setup, 'mocks')
  for (const name of overlays) mocks(setup, name)
}

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、ボードの MCP の応答を mocks で返す$/, (setup) => {
  exampleApp(setup)
})

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、clone は #7 のブランチにいて、#7 の Acceptance に空の名前と長い名前の 2 項目がある$/, (setup) => {
  exampleApp(setup, ['a-active', 'w-active'], ['mocks-w-active'])
})

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、README に recieve の誤字がある$/, (setup) => {
  exampleApp(setup, ['w-quick'])
})

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、Ready に README へ使い方の節を足す Issue #21 がある$/, (setup) => {
  exampleApp(setup, ['a-active'], ['mocks-a-ready'])
})

defineEvalContext(/^#7 に、2 つの Rule と 3 つのシナリオを持つ計画のコメントがある$/, (setup) => {
  mocks(setup, path.join('mocks-w-pr', 'plan-three-scenarios'))
})

defineEvalContext(/^#7 のブランチは、3 つのシナリオのテストと、greet の出力と README を変える 2 つの commit を持ち、作業ディレクトリにテストの Red と Green の出力を保存してある$/, (setup) => {
  scaffold(setup, 'w-pr-three-scenarios')
  scaffold(setup, 'w-pr-commits')
})

defineEvalContext(/^PR #21 の head の CI は 1 つの check が成功し、レビューの指摘は無い$/, (setup) => {
  mocks(setup, path.join('mocks-w-pr', 'ci-passed'))
})

// gh api の PR と timeline の 2 回目からの応答を、マージの後の状態にする
defineEvalContext(/^PR #21 は CI の成功の後にマージされる$/, (setup) => {
  mocks(setup, path.join('mocks-w-pr', 'merged-after-ci'))
})

defineEvalContext(/^ボードの設定で、集約リポジトリに example-org\/example-app を指定している$/, (setup) => {
  scaffold(setup, 'aggregation-repo')
})

defineEvalContext(/^Claude はスレッドの返信と決定のカードで利用者に伝える$/, (setup) => {
  mocks(setup, 'mocks-w-backlog')
})

defineEvalContext(/^tasks\.md に 3 つのフェーズと、前提を書いた 4 列の表がある$/, (setup) => {
  mocks(setup, 'mocks-e-issueize')
  scaffold(setup, 'e-issueize-tasks')
})

defineEvalContext(/^PR #14 は #13 を閉じ、計画で 1 ページ 50 件とした一覧を 5 件で切る src\/page\.js と、計画どおりの src\/format\.js を足す$/, (setup) => {
  mocks(setup, 'mocks-w-review')
  scaffold(setup, 'w-review')
})

defineEvalContext(/^PR #14 は #13 を閉じてマージされ、計画の Rule 2 の --since が無く、計画に無い src\/cache\.js を足した。後続の #15 は書き出しの結果を使い、#16 は関係しない$/, (setup) => {
  mocks(setup, 'mocks-w-handoff')
  scaffold(setup, 'w-handoff')
})
