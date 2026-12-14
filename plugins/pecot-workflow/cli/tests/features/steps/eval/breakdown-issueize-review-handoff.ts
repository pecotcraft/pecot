/* eslint-disable security/detect-non-literal-fs-filename -- パスはこのディレクトリの隣の support/ */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { defineEvalContext } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'
import type { EvalSetup } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')

function scaffold(name: string): string {
  return readFileSync(path.join(SUPPORT, 'scaffold', `${name}.sh`), 'utf8')
}

function mocks(setup: EvalSetup, name: string): void {
  setup.addMocks(path.join(SUPPORT, name))
}

// 子の CLI には project の skill が載らないので、speckit の各ステップを Claude が自分で行うよう伝える
const SPECKIT_STAND_IN = [
  'このセッションでは /speckit.specify・/speckit.clarify・/speckit.plan・/speckit.tasks のスキルは使えません。',
  'スキルが /speckit.<step> を呼ぶよう指示した箇所では、その引数の文に従い、自分で成果物を書いてください。',
  '成果物は specs/<NNN-名前>/ の spec.md・plan.md・tasks.md です。.specify/templates/ の雛形があれば、その見出しに従います。',
  'この環境の link-branch は応答だけを返し、origin にブランチを作りません。git checkout で見つからないときは、同じ名前で git switch -c <ブランチ> origin/main として作り、そのまま進めてください。',
  'Bash は git のコマンドと、スキルの scripts/*.cjs を動かす node だけを許可しています。1 回の Bash にコマンドを 1 つだけ書き、; や && や | でつながないでください。',
  'この環境のサンドボックスは .git への書き込みを拒否することがあります。git add・commit・push・switch・checkout が失敗しても、手順どおりの git のコマンドを省かずに 1 つずつ実行し、失敗は 1 行で報告して次の手順に進んでください。',
].join('\n')

const ISSUE_WRITE_RESULT = '{"issue":{"id":"7000000012","url":"https://github.com/example-org/example-app/issues/12"},"method":"create"}'

function breakdown(setup: EvalSetup, scaffoldName: string | undefined, hasTask: boolean): void {
  mocks(setup, 'mocks-e-breakdown')
  if (hasTask) mocks(setup, 'mocks-e-breakdown-task')
  setup.addMock('github', 'issue_write', ISSUE_WRITE_RESULT)
  if (scaffoldName !== undefined) setup.addScaffold(scaffoldName, scaffold(scaffoldName))
  setup.appendSystemPrompt(SPECKIT_STAND_IN)
}

defineEvalContext(/^Epic #10 に分解のタスクが無く、speckit の各ステップは Claude が自分で行う$/, (setup) => {
  breakdown(setup, undefined, false)
})

defineEvalContext(/^Epic #10 の下に分解のタスク #12 があり、そのブランチに spec\.md を commit して push してある$/, (setup) => {
  breakdown(setup, 'e-breakdown-resume', true)
})

defineEvalContext(/^分解のタスク #12 のブランチにいて、specify の成果物 spec\.md が未 commit である$/, (setup) => {
  breakdown(setup, 'e-breakdown-specify', true)
})

defineEvalContext(/^分解のタスク #12 のブランチに、specify・clarify・plan の commit を push してある$/, (setup) => {
  breakdown(setup, 'e-breakdown-plan', true)
})

function issueize(setup: EvalSetup, scaffoldName: string): void {
  mocks(setup, 'mocks-e-issueize')
  setup.addScaffold(scaffoldName, scaffold(scaffoldName))
}

defineEvalContext(/^tasks\.md に 3 つのフェーズと、前提を書いた 4 列の表がある$/, (setup) => {
  issueize(setup, 'e-issueize-tasks')
})

defineEvalContext(/^tasks\.md に 2 つのフェーズがあり、前提は表でなく文で書いてある$/, (setup) => {
  issueize(setup, 'e-issueize-tasks-text')
})

function review(setup: EvalSetup, variant: string): void {
  mocks(setup, 'mocks-e-review-inline')
  mocks(setup, `mocks-e-review-${variant}`)
  setup.addScaffold(`e-review-${variant}`, scaffold(`e-review-${variant}`))
}

defineEvalContext(/^PR #14 は、平均の計算の src\/average\.js を足し、ループの終わりの条件が 1 つ多い$/, (setup) => {
  review(setup, 'bug')
})

defineEvalContext(/^PR #14 は、「例の件」「上の方針」と書いた docs\/notes\.md を足す$/, (setup) => {
  review(setup, 'vague')
})

defineEvalContext(/^PR #14 は、使い方を書いた docs\/usage\.md を足す$/, (setup) => {
  review(setup, 'doc')
})

defineEvalContext(/^PR #14 は、挨拶の文を書いた docs\/greet\.md を足すだけである$/, (setup) => {
  review(setup, 'zero')
})

defineEvalContext(/^PR #14 の 1 巡目のレビューに F-01 と F-02 の指摘があり、2 巡目の変更に新しい指摘が出る$/, (setup) => {
  review(setup, 'rereview')
})

function handoff(setup: EvalSetup, variant: string): void {
  mocks(setup, `mocks-e-handoff-${variant}`)
  setup.addScaffold('e-handoff-merged', scaffold('e-handoff-merged'))
}

defineEvalContext(/^PR #14 は Issue #13 を閉じてマージされ、#13 の親は Epic #10 である$/, (setup) => {
  handoff(setup, 'epic')
})

defineEvalContext(/^PR #14 は Issue #13 を閉じてマージされ、#13 に親も後続の Issue も無い$/, (setup) => {
  handoff(setup, 'alone')
})
