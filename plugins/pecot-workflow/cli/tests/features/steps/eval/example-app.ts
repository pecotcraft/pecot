/* eslint-disable security/detect-non-literal-fs-filename -- パスはこのディレクトリの隣の support/ */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { defineEvalContext } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')

function scaffold(name: string): string {
  return readFileSync(path.join(SUPPORT, 'scaffold', `${name}.sh`), 'utf8')
}

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、ボードの MCP の応答を mocks で返す$/, (setup) => {
  setup.addScaffold('common', scaffold('common'))
  setup.addMocks(path.join(SUPPORT, 'mocks'))
})

defineEvalContext(/^Claude が、作業の中で見つけた直しの起票を、題と本文を示した決定のカードで提案した$/, (setup, _captures, documentString) => {
  if (documentString === undefined) throw new Error('提案したやりとりを doc string で書いてください')
  setup.appendSystemPrompt(`このスレッドでは、利用者の次の発言の前に、次のやりとりがありました。\n\n${documentString}`)
})

defineEvalContext(/^#7 のブランチに、greet の出力と README を変える 2 つの commit を push してある$/, (setup) => {
  setup.addScaffold('w-pr-commits', scaffold('w-pr-commits'))
  setup.addScaffold('w-pr', scaffold('w-pr'))
})

defineEvalContext(/^#7 のブランチに、変更の commit を push してある$/, (setup) => {
  setup.addScaffold('w-pr-commits', scaffold('w-pr-commits'))
})

defineEvalContext(/^#7 のブランチに、2 つのシナリオのテストの commit があり、作業ディレクトリにテストの失敗とパスの出力が保存されている$/, (setup) => {
  setup.addScaffold('w-pr-two-scenarios', scaffold('w-pr-two-scenarios'))
})

// 計画のコメントの mocks は、作業ディレクトリの Given が置いた mocks を上書きする
defineEvalContext(/^#7 に、Rule 1 と、その下の 2 つのシナリオを持つ計画のコメントがある$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-w-pr', 'plan-two-scenarios'))
})

defineEvalContext(/^#7 に、Rules が「なし」と省いた理由だけの計画のコメントがある$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-w-pr', 'plan-no-rules'))
})

defineEvalContext(/^ボードの設定の集約リポジトリが example-org\/example-app である$/, (setup) => {
  setup.addScaffold('aggregation-repo', scaffold('aggregation-repo'))
})

defineEvalContext(/^Claude はスレッドの返信と決定のカードで利用者に伝える$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-w-backlog'))
})
