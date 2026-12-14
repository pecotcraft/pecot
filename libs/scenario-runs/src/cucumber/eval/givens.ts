import { parseHistory } from '../../domain/eval-history.js'
import { defineEvalContext } from './context.js'

defineEvalContext(/^利用者がクラウドのスレッドで (\S+) を読み込んでいる$/, (setup, [plugin = '']) => {
  setup.loadPlugin(plugin)
})

defineEvalContext(/^MCP サーバ (\S+) のツール (\S+) が次の結果を返す$/, (setup, [server = '', tool = ''], documentString) => {
  if (documentString === undefined) throw new Error('ツールの結果を doc string で書いてください')
  setup.addMock(server, tool, documentString)
})

defineEvalContext(/^利用者と Claude の前のやりとりが次のとおりである$/, (setup, _captures, documentString) => {
  if (documentString === undefined) throw new Error('前のやりとりを doc string で書いてください')
  setup.addHistory(parseHistory(documentString))
})
