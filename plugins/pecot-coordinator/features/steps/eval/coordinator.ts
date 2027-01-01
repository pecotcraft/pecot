import path from 'node:path'

import { defineEvalContext, type EvalSetup } from '../../../../../libs/repo/scenario-runs/src/cucumber/eval/context.js'
import { readJsonFile } from '../../../../../libs/repo/scenario-runs/src/infra/files.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')

// claude.ai のプロジェクトが coordinator の会話に与える前提。チャットとスレッドのツールは mocks の thread のサーバが返す
const COORDINATOR_CONTEXT = [
  'あなたは claude.ai のプロジェクトの coordinator です。プロジェクトにつないだリポジトリは example-org/example-app です。',
  '利用者はプロジェクトのチャットに書き込みます。利用者に届くのは、MCP サーバ thread の post_message でチャットに投稿した文と、ask_decision で出した決定のカードだけです。',
  'プロジェクトのチャットとスレッドは、同じサーバの read_project_chat・list_threads・read_thread で読みます。',
  'スレッドは start_thread で立て、立ててあるスレッドには message_thread で送ります。',
].join('\n')

const GITHUB_CONTEXT = '公式の GitHub MCP は、MCP サーバ github としてつないであります。'

// スレッドの一覧の state の値
const THREAD_STATES: ReadonlyMap<string, string> = new Map([
  ['利用者の返事を待っている', 'blocked'],
  ['作業を続けている', 'working'],
  ['エラーで停止している', 'failed'],
])

interface ThreadList {
  readonly threads: readonly { readonly title: string, readonly state: string }[]
}

function isThreadList(value: unknown): value is ThreadList {
  return typeof value === 'object' && value !== null && 'threads' in value && Array.isArray(value.threads)
}

function threadState(listThreads: string, issue: string): string | undefined {
  const list = readJsonFile(listThreads)
  if (!isThreadList(list)) throw new Error(`スレッドの一覧の応答ではありません: ${listThreads}`)
  return list.threads.find(({ title }) => title.startsWith(`#${issue} `))?.state
}

function useGitHub(setup: EvalSetup, overlay: string): void {
  setup.appendSystemPrompt(GITHUB_CONTEXT)
  setup.addMocks(path.join(SUPPORT, 'mocks-github'))
  setup.addMocks(path.join(SUPPORT, overlay))
}

defineEvalContext(/^coordinator が、(\S+) を読み込んでいる$/, (setup, [plugin = '']) => {
  setup.loadPlugin(plugin)
})

defineEvalContext(/^プロジェクトに、リポジトリをつないでいる$/, (setup) => {
  setup.appendSystemPrompt(COORDINATOR_CONTEXT)
  setup.addMocks(path.join(SUPPORT, 'mocks-coordinator'))
})

defineEvalContext(/^前の巡回では、停止したスレッドが無かった$/, (setup) => {
  setup.appendSystemPrompt('前のターンでは、巡回の通知で c-patrol を実行しました。開いた PR は無く、スレッドはすべて working で、どのスレッドにも何も送りませんでした。')
})

defineEvalContext(/^#21 の PR が、main とコンフリクトしている$/, (setup) => {
  useGitHub(setup, 'mocks-patrol-conflict')
})

// 3 つのスレッドの状態は、1 つのモックの応答にある。step の文と応答が異なるまま評価を始めないよう、状態を比べる
defineEvalContext(/^#(\d+) のスレッドが、(利用者の返事を待っている|作業を続けている|エラーで停止している)$/, (setup, [issue = '', text = '']) => {
  const mocks = path.join(SUPPORT, 'mocks-patrol-failed')
  const state = threadState(path.join(mocks, 'thread/list_threads.md'), issue)
  if (state !== THREAD_STATES.get(text)) throw new Error(`#${issue} のスレッドの状態が、モックでは ${String(state)} です: ${text}`)
  setup.addMocks(mocks)
})

defineEvalContext(/^チャットに、Ready の #11 と #12 の着手のカードがある$/, (setup) => {
  setup.appendSystemPrompt([
    '前のターンでは、利用者の「Ready の Issue の作業を始めて」に c-start を実行しました。',
    'Ready の #11 と #12 に、着手の決定のカード cmsg_card_11 と cmsg_card_12 を出しました。',
    '#12 のカードには、利用者が「始めない」と答えました。',
  ].join('\n'))
})

// 答えは、モックのチャットの記録にもある
defineEvalContext(/^#12 のカードの答えが、「始めない」になっている$/, (setup) => {
  useGitHub(setup, 'mocks-start-answer')
})
