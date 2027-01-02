// ユーザー名とパスワードを要求する、HTTP の git の remote。起動すると、URL を標準出力に 1 行で出力する
import { createServer } from 'node:http'
import process from 'node:process'

const server = createServer((_request, response) => {
  response.writeHead(401, { 'www-authenticate': 'Basic realm="git"' }).end()
})

server.listen(0, '127.0.0.1', () => {
  process.stdout.write(`http://127.0.0.1:${server.address().port}\n`)
})
