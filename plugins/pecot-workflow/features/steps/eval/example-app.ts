/* eslint-disable security/detect-non-literal-fs-filename -- パスはこのディレクトリの隣の support/ */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { defineEvalContext } from '../../../../../libs/repo/scenario-runs/src/cucumber/eval/context.js'
import type { EvalSetup } from '../../../../../libs/repo/scenario-runs/src/cucumber/eval/context.js'
import { parseHistory } from '../../../../../libs/repo/scenario-runs/src/domain/eval-history.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')
const HANDOFF_PLAN = 'mocks-w-handoff/github/fixtures/issue_read/get_comments-13.json'
const HANDOFF_DIFF = 'mocks-w-handoff/github/fixtures/pull_request_read/get_diff-14.json'
const HANDOFF_SUBTASKS = 'mocks-w-handoff/github/fixtures/issue_read/get_sub_issues-10.json'
const REVIEW_PLAN = 'mocks-w-pr-review/github/fixtures/issue_read/get_comments-13.json'
const REVIEW_DIFF = 'mocks-w-pr-review/github/fixtures/pull_request_read/get_diff-14.json'

function supportFile(name: string): string {
  return readFileSync(path.join(SUPPORT, name), 'utf8')
}

function scaffold(setup: EvalSetup, name: string): void {
  setup.addScaffold(name, supportFile(path.join('scaffold', `${name}.sh`)))
}

function mocks(setup: EvalSetup, name: string): void {
  setup.addMocks(path.join(SUPPORT, name))
}

function requiredInput(input: string | undefined): string {
  if (input === undefined) throw new Error('この Given の入力のファイルを、steps.json に書いてください')
  return input
}

// 1 つの応答かスクリプトが、2 つ以上の Given の状態を持つ。step の文と異なる状態のまま評価を始めないよう、内容を確認する
function requireText(file: string, expected: string): void {
  if (!supportFile(file).includes(expected)) throw new Error(`${file} に「${expected}」がありません`)
}

function requireNoText(file: string, unexpected: string): void {
  if (supportFile(file).includes(unexpected)) throw new Error(`${file} に「${unexpected}」があります`)
}

// 後の Given の mocks が、この mocks の上に重なる
defineEvalContext(/^作業ディレクトリに、リポジトリの clone がある$/, (setup) => {
  scaffold(setup, 'common')
  mocks(setup, 'mocks')
})

defineEvalContext(/^利用者が、.+(?:依頼した|選んだ)$/, (setup, _captures, input) => {
  setup.addHistory(parseHistory(requiredInput(input)))
})

defineEvalContext(/^リポジトリに、(?:Epic|Issue) を作成できる$/, (setup, _captures, input) => {
  setup.addMock('github', 'issue_write', requiredInput(input))
})

defineEvalContext(/^リポジトリに、PR を作成できる$/, (setup, _captures, input) => {
  setup.addMock('github', 'create_pull_request', requiredInput(input))
})

defineEvalContext(/^Issue の作業のブランチに、計画の下書きがある$/, (setup) => {
  scaffold(setup, 'a-active')
  scaffold(setup, 'w-active')
  mocks(setup, 'mocks-w-active')
})

defineEvalContext(/^Ready の列に、README に使い方の節を追加する Issue がある$/, (setup) => {
  scaffold(setup, 'a-active')
  mocks(setup, 'mocks-a-ready')
})

defineEvalContext(/^ボードの設定に、集約リポジトリがある$/, (setup) => {
  scaffold(setup, 'aggregation-repo')
})

defineEvalContext(/^スレッドで、返信と決定のカードを使用できる$/, (setup) => {
  mocks(setup, 'mocks-w-backlog')
})

defineEvalContext(/^Issue に、3 つのシナリオの計画がある$/, (setup) => {
  mocks(setup, 'mocks-w-pr/plan-three-scenarios')
})

defineEvalContext(/^作業ディレクトリに、シナリオのテストの失敗と成功の出力がある$/, (setup) => {
  scaffold(setup, 'w-pr-three-scenarios')
})

defineEvalContext(/^作業のブランチに、挨拶の出力の変更と README の変更の commit がある$/, (setup) => {
  scaffold(setup, 'w-pr-commits')
})

defineEvalContext(/^ボードの In Review の列に、カードを移動できる$/, (setup) => {
  mocks(setup, 'mocks-w-pr/card-in-review')
})

defineEvalContext(/^PR の CI が、成功している$/, (setup) => {
  mocks(setup, 'mocks-w-pr/ci-passed')
})

defineEvalContext(/^PR に、レビューの指摘が無い$/, () => {
  requireText('mocks-w-pr/ci-passed/github/fixtures/pull_request_read/get_review_comments-21.json', '"review_threads":[]')
})

// gh api の PR と timeline の 2 回目からの応答を、マージの後の状態にする
defineEvalContext(/^PR が、CI の成功の後にマージされる$/, (setup) => {
  mocks(setup, 'mocks-w-pr/merged-after-ci')
})

defineEvalContext(/^リポジトリに、3 つのフェーズの実装計画がある$/, (setup) => {
  mocks(setup, 'mocks-e-issueize')
  scaffold(setup, 'e-issueize-tasks')
})

defineEvalContext(/^実装計画で、フェーズ 2 の前提がフェーズ 1 になっている$/, () => {
  requireText('scaffold/e-issueize-tasks.sh', '| 2 | 1 | スタック可 |')
})

defineEvalContext(/^実装計画で、フェーズ 3 がフェーズ 2 のマージを待っている$/, () => {
  requireText('scaffold/e-issueize-tasks.sh', '| 3 | 2 | スタック不可 |')
})

defineEvalContext(/^PR に、1 ページに 5 件を表示する一覧がある$/, (setup) => {
  requireText(REVIEW_DIFF, '+const PAGE_SIZE = 5\n')
  mocks(setup, 'mocks-w-pr-review')
  scaffold(setup, 'w-pr-review')
})

defineEvalContext(/^計画で、一覧の 1 ページの件数が 50 件になっている$/, () => {
  requireText(REVIEW_PLAN, '一覧は 1 ページに 50 件ずつ表示する')
})

defineEvalContext(/^PR に、計画のとおりの名前の表示がある$/, () => {
  requireText(REVIEW_PLAN, '宛先の名前は「姓 名」の順で表示する')
  requireText(REVIEW_DIFF, '${user.lastName} ${user.firstName}')
})

defineEvalContext(/^通知の履歴を CSV で書き出す PR が、マージされている$/, (setup) => {
  mocks(setup, 'mocks-w-handoff')
  scaffold(setup, 'w-handoff')
})

defineEvalContext(/^PR に、計画にある期間の絞り込みが無い$/, () => {
  requireText(HANDOFF_PLAN, '--since で、書き出す期間を日付で絞る')
  requireNoText(HANDOFF_DIFF, 'since')
})

defineEvalContext(/^PR に、計画に無いキャッシュの追加がある$/, () => {
  requireNoText(HANDOFF_PLAN, 'キャッシュ')
  requireText(HANDOFF_DIFF, '+++ b/src/cache.js')
})

defineEvalContext(/^Epic に、CSV の書き出しの結果を使用する #15 がある$/, () => {
  requireText(HANDOFF_SUBTASKS, '#10-03: 送った通知を、すぐ履歴の書き出しに出す')
})

defineEvalContext(/^Epic に、CSV の書き出しと関係の無い #16 がある$/, () => {
  requireText(HANDOFF_SUBTASKS, '#10-04: 送信に失敗した通知を送り直す')
})
