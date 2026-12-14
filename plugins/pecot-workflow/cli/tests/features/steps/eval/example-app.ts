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

defineEvalContext(/^#7 のブランチに、greet の出力と README を変える 2 つの commit を push してある$/, (setup) => {
  setup.addScaffold('w-pr', scaffold('w-pr'))
})

defineEvalContext(/^ボードの設定の集約リポジトリが example-org\/example-app である$/, (setup) => {
  setup.addScaffold('aggregation-repo', scaffold('aggregation-repo'))
})

defineEvalContext(/^Claude はスレッドの返信と決定のカードで利用者に伝える$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-w-backlog'))
})
