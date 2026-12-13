/* eslint-disable security/detect-non-literal-fs-filename -- パスはこのディレクトリの隣の support/ */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { defineEvalContext } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'
import type { EvalSetup } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')

function scaffold(name: string): string {
  return readFileSync(path.join(SUPPORT, 'scaffold', `${name}.sh`), 'utf8')
}

// 共通の応答の上に、シナリオごとのボードの応答を重ねる
function exampleApp(setup: EvalSetup, mocks: readonly string[], scaffolds: readonly string[] = []): void {
  setup.addScaffold('common', scaffold('common'))
  setup.addScaffold('a-active', scaffold('a-active'))
  for (const name of scaffolds) setup.addScaffold(name, scaffold(name))
  setup.addMocks(path.join(SUPPORT, 'mocks'))
  for (const name of mocks) setup.addMocks(path.join(SUPPORT, name))
}

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、Ready に README へ使い方の節を足す Issue #21 がある$/, (setup) => {
  exampleApp(setup, ['mocks-a-ready'])
})

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、閉じた Issue #22 がボードの Archived にある$/, (setup) => {
  exampleApp(setup, ['mocks-a-closed'])
})

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、Ready の #21 の pecot-lane が pecot-visual、#23 が pecot-workflow である$/, (setup) => {
  exampleApp(setup, ['mocks-a-lane'])
})

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、#20 が In Review で PR #30 を持ち、Ready の #21 が #20 を前提に持つ$/, (setup) => {
  exampleApp(setup, ['mocks-a-stack'], ['a-prerequisite-branch'])
})

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、#20 の PR #30 はマージ済みで、clone は #20 のブランチにいて、Ready に #21 がある$/, (setup) => {
  exampleApp(setup, ['mocks-a-leftovers'], ['a-leftovers'])
})

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、ボードに pecot-lane の欄があり、Epic #10 が Backlog にある$/, (setup) => {
  exampleApp(setup, ['mocks-a-lane'])
})

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、Backlog に Epic #10 と Epic #15 がある$/, (setup) => {
  exampleApp(setup, ['mocks-a-two-epics'])
})

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、公式の GitHub の MCP がつながっていない$/, (setup) => {
  setup.addScaffold('common', scaffold('common'))
  setup.addMocks(path.join(SUPPORT, 'mocks-a-no-github'))
})

defineEvalContext(/^ボードの設定はアクティブだが、集約リポジトリは未設定である$/, (setup) => {
  setup.addScaffold('a-active', scaffold('a-active'))
})

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、clone は #21 のブランチにいて、Ready に #21 がある$/, (setup) => {
  exampleApp(setup, ['mocks-a-ready'], ['a-on-issue-branch'])
})
