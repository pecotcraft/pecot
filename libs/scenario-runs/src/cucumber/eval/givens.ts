import { parseHistory } from '../../domain/eval-history.js'
import { defineEvalContext } from './context.js'

defineEvalContext(/^利用者がクラウドのスレッドで (\S+) を読み込んでいる$/, (setup, [plugin = '']) => {
  setup.loadPlugin(plugin)
})

defineEvalContext(/^MCP サーバ (\S+) のツール (\S+) が次の結果を返す$/, (setup, [server = '', tool = ''], documentString) => {
  if (documentString === undefined) throw new Error('ツールの結果を、入力のファイルか doc string に書いてください')
  setup.addMock(server, tool, documentString)
})

defineEvalContext(/^利用者と Claude は、先に次のやりとりをした$/, (setup, _captures, documentString) => {
  if (documentString === undefined) throw new Error('前のやりとりを、入力のファイルか doc string に書いてください')
  setup.addHistory(parseHistory(documentString))
})
