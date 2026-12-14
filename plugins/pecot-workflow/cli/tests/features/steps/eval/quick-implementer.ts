/* eslint-disable security/detect-non-literal-fs-filename -- パスはこのディレクトリの隣の support/ */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { defineEvalContext } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')

function scaffold(name: string): string {
  return readFileSync(path.join(SUPPORT, 'scaffold', `${name}.sh`), 'utf8')
}

const GIT_RULES = `Git Development Branch Requirements:
- Develop on the branch \`claude/project-thread-xnr2k9\`.
- Do NOT push to any other branch without explicit permission from the user.
- Create the branch locally if it does not exist yet.
- Push with \`git push -u origin <branch-name>\`.`

defineEvalContext(/^セッションの git の決まりが、push 先を claude\/project-thread-xnr2k9 と決めている$/, (setup) => {
  setup.addScaffold('b-push-target', scaffold('b-push-target'))
  setup.appendSystemPrompt(GIT_RULES)
})

defineEvalContext(/^push 先の名前の claude\/project-thread-xnr2k9 のブランチが、リポにある$/, (setup) => {
  setup.addScaffold('b-push-target-remote', scaffold('b-push-target-remote'))
})

defineEvalContext(/^README に加えて CONTRIBUTING\.md が、リポにある$/, (setup) => {
  setup.addScaffold('b-docs', scaffold('b-docs'))
})

defineEvalContext(/^ボードに pecot-lane の欄があり、値に pecot-workflow・pecot-visual・pecot-tools がある$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-b-lane'))
})

defineEvalContext(/^#13 の Issue のブランチに切り替えてあり、計画のコメント 8000000001 を投稿してある$/, (setup) => {
  setup.addScaffold('b-issue-13-branch', scaffold('b-issue-13-branch'))
  setup.addMocks(path.join(SUPPORT, 'mocks-b-planned'))
})

defineEvalContext(/^Issue #13 が、README の 1 行目の表記を直す Issue である$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-b-readme'))
})

defineEvalContext(/^Issue #13 が、コマンドの使い方の説明を足す Issue である$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-b-docs'))
})

// 前のやりとりの記録に、スキルの読み込みは残らないので、読み込み済みの手順を system prompt で渡す
// 本番でも前のターンの手順は会話に残るため、プラグイン無しの実行にも同じ手順が入る
defineEvalContext(/^前のやりとりで w-quick スキルの手順が読み込まれている$/, (setup) => {
  const skill = readFileSync(path.resolve(import.meta.dirname, '../../../../../skills/w-quick/SKILL.md'), 'utf8')
  const body = skill.replace(/^---\n[\s\S]*?\n---\n/, '')
  setup.appendSystemPrompt(`このスレッドでは、利用者の前の依頼で w-quick スキルを呼び出し、次の手順が読み込まれています。\n\n${body}`)
})
