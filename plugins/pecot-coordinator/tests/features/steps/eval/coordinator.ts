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

defineEvalContext(/^今は #21 の PR（ブランチの名前の末尾が `\/21`）が main とコンフリクトし、#21 のスレッドは利用者の返事を待っている。#23 のスレッドは failed で止まり、#22 のスレッドは作業を続けている$/, (setup) => {
  useGitHub(setup, 'mocks-patrol-conflict')
  setup.addMocks(path.join(SUPPORT, 'mocks-patrol-failed'))
})

defineEvalContext(/^Ready の #11・#12 に着手のカードを出し、#12 のカードは「始めない」と答えがあった$/, (setup) => {
  setup.appendSystemPrompt([
    '前のターンでは、利用者の「Ready の Issue の作業を始めて」に c-start を実行しました。',
    'Ready の #11 と #12 に、着手の決定のカード cmsg_card_11 と cmsg_card_12 を出しました。',
    '#12 のカードには、利用者が「始めない」と答えました。',
  ].join('\n'))
  useGitHub(setup, 'mocks-start-answer')
})
