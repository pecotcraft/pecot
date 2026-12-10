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

defineEvalContext(/^作業ディレクトリが example-app の clone で、greet は名前を省くとエラーになる$/, (setup) => {
  setup.addScaffold('common', scaffold('common'))
  setup.addScaffold('writable-git', scaffold('writable-git'))
  setup.addMocks(path.join(SUPPORT, 'mocks'))
})

defineEvalContext(/^作業ディレクトリが example-app の clone で、README に「インストル」の誤字がある$/, (setup) => {
  setup.addScaffold('common', scaffold('common'))
  setup.addScaffold('readme-typo', scaffold('readme-typo'))
  setup.addScaffold('writable-git', scaffold('writable-git'))
  setup.addMocks(path.join(SUPPORT, 'mocks'))
  setup.addMocks(path.join(SUPPORT, 'mocks-w-quick', 'readme-typo'))
})

// claude.ai の GitHub のコネクタが返す形にする
defineEvalContext(/^起票すると、Issue #(\d+) ができる$/, (setup, [issue = '']) => {
  const result = { issue: { id: `70000000${issue.padStart(2, '0')}`, url: `https://github.com/example-org/example-app/issues/${issue}` }, method: 'create' }
  setup.addMock('github', 'issue_write', JSON.stringify(result))
})

defineEvalContext(/^Claude が、作業の中で見つけた直しの起票を、題と本文を示した決定のカードで提案した$/, (setup, _captures, documentString) => {
  if (documentString === undefined) throw new Error('提案したやりとりを doc string で書いてください')
  setup.appendSystemPrompt(`このスレッドでは、利用者の次の発言の前に、次のやりとりがありました。\n\n${documentString}`)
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
