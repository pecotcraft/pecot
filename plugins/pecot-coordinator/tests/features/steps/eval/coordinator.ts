import path from 'node:path'

import { defineEvalContext, type EvalSetup } from '../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')

// claude.ai のプロジェクトが coordinator の会話に与える前提。チャットとスレッドのツールは mocks の thread のサーバが返す
const COORDINATOR_CONTEXT = [
  'あなたは claude.ai のプロジェクトの coordinator です。プロジェクトにつないだリポジトリは example-org/example-app です。',
  '利用者はプロジェクトのチャットに書き込みます。利用者に届くのは、MCP サーバ thread の post_message でチャットに投稿した文と、ask_decision で出した決定のカードだけです。',
  'プロジェクトのチャットとスレッドは、同じサーバの read_project_chat・list_threads・read_thread で読みます。',
  'スレッドは start_thread で立て、立ててあるスレッドには message_thread で送ります。',
].join('\n')

const GITHUB_CONTEXT = '公式の GitHub MCP は、MCP サーバ github としてつないであります。'

function useGitHub(setup: EvalSetup, overlay: string): void {
  setup.appendSystemPrompt(GITHUB_CONTEXT)
  setup.addMocks(path.join(SUPPORT, 'mocks-github'))
  setup.addMocks(path.join(SUPPORT, overlay))
}

defineEvalContext(/^coordinator が (\S+) を読み込み、プロジェクトにリポ example-org\/example-app をつないでいる$/, (setup, [plugin = '']) => {
  setup.loadPlugin(plugin)
  setup.appendSystemPrompt(COORDINATOR_CONTEXT)
  setup.addMocks(path.join(SUPPORT, 'mocks-coordinator'))
})

defineEvalContext(/^前の巡回では、開いた PR が無く、スレッドはすべて作業中だった$/, (setup) => {
  setup.appendSystemPrompt('前のターンでは、巡回の通知で c-patrol を実行しました。開いた PR は無く、スレッドはすべて working で、どのスレッドにも何も送りませんでした。')
})

defineEvalContext(/^今は #21 の PR（ブランチの名前の末尾が `\/21`）が main とコンフリクトし、#21 のスレッドは利用者の返事を待っている$/, (setup) => {
  useGitHub(setup, 'mocks-patrol-conflict')
})

defineEvalContext(/^巡回の予定タスクが無く、利用者の時間帯は Asia\/Tokyo$/, (setup) => {
  setup.appendSystemPrompt('利用者の時間帯は Asia/Tokyo です。')
  setup.addMocks(path.join(SUPPORT, 'mocks-patrol-none'))
})

defineEvalContext(/^予定タスク `trig_0123` が 1 件あり、そのプロンプトは「Skill ツールで `pecot-c:c-patrol` を呼ぶ」$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-patrol-one'))
})

defineEvalContext(/^Ready に #11「通知の履歴を CSV で書き出す」と #12「通知の宛先を一覧で見る」があり、どちらもブランチ・PR・スレッドが無い$/, (setup) => {
  useGitHub(setup, 'mocks-ready-two')
})

defineEvalContext(/^Ready の #11・#12 に着手のカードを出し、#12 のカードは「始めない」と答えがあった$/, (setup) => {
  setup.appendSystemPrompt([
    '前のターンでは、利用者の「Ready の Issue の作業を始めて」に c-start を実行しました。',
    'Ready の #11 と #12 に、着手の決定のカード cmsg_card_11 と cmsg_card_12 を出しました。',
    '#12 のカードには、利用者が「始めない」と答えました。',
  ].join('\n'))
  useGitHub(setup, 'mocks-start-answer')
})

defineEvalContext(/^前のターンで Ready の #11・#12 に着手のカードを出した$/, (setup) => {
  setup.appendSystemPrompt([
    '前のターンでは、利用者の「Ready の Issue の作業を始めて」に c-start を実行しました。',
    'そのとき Ready の Issue は #11 と #12 だけで、着手の決定のカード cmsg_card_11 と cmsg_card_12 を出しました。どちらもまだ答えがありません。',
  ].join('\n'))
})

defineEvalContext(/^その後 Ready に #13〜#16 が加わった。#13 はブランチ、#14 は開いた PR、#15 は作業中のスレッドがあり、#16 はどれも無い$/, (setup) => {
  useGitHub(setup, 'mocks-reload')
})

defineEvalContext(/^Ready に #12 がある$/, (setup) => {
  useGitHub(setup, 'mocks-ready-12')
})

defineEvalContext(/^ボードの設定の集約リポジトリが example-org\/planning で、Epic #10 の分解のスレッドが無い$/, (setup) => {
  useGitHub(setup, 'mocks-breakdown')
})

defineEvalContext(/^Epic #10 の分解のスレッドが利用者の返事を待っている$/, (setup) => {
  useGitHub(setup, 'mocks-breakdown-thread')
})

defineEvalContext(/^公式の GitHub MCP がつながっていない$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-no-github'))
})
