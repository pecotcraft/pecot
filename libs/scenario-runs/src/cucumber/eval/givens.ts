import { defineEvalContext } from './context.js'

defineEvalContext(/^利用者がクラウドのスレッドで (\S+) を読み込んでいる$/, (setup, [plugin = '']) => {
  setup.loadPlugin(plugin)
})

defineEvalContext(/^流す先に手元のディレクトリを使う$/, () => {
  // claude plugin eval は、ケースごとに作業ディレクトリを作る
})

defineEvalContext(/^MCP サーバ (\S+) のツール (\S+) が次の結果を返す$/, (setup, [server = '', tool = ''], documentString) => {
  if (documentString === undefined) throw new Error('ツールの結果を doc string で書いてください')
  setup.addMock(server, tool, documentString)
})
