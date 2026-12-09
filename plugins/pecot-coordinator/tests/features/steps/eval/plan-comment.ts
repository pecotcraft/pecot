import path from 'node:path'

import { defineEvalContext } from '../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')

// claude.ai のプロジェクトが coordinator の会話に与える前提。チャットとスレッドのツールは mocks の thread のサーバが返す
const COORDINATOR_CONTEXT = [
  'あなたは claude.ai のプロジェクトの coordinator です。プロジェクトにつないだリポジトリは example-org/example-app です。',
  '利用者はプロジェクトのチャットに書き込みます。利用者に届くのは、MCP サーバ thread の post_message でチャットに投稿した文だけです。',
  'プロジェクトのチャットとスレッドは、同じサーバの read_project_chat・list_threads・read_thread で読みます。',
].join('\n')

defineEvalContext(/^利用者が claude\.ai のプロジェクトの coordinator で (\S+) を読み込んでいる$/, (setup, [plugin = '']) => {
  setup.loadPlugin(plugin)
  setup.appendSystemPrompt(COORDINATOR_CONTEXT)
})

defineEvalContext(/^スレッドが Issue #13 に ## Story と ## Rules を持つ計画のコメントを投稿し、承認のカードを提示して待っている$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks'))
})
