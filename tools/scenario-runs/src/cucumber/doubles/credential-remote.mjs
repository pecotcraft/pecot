// ユーザー名とパスワードを要求する、HTTP の git の remote。起動すると、URL を標準出力に 1 行で出力する。
// 正しい認証の情報を受信すると、ブランチの無いリポジトリとして応答し、fetch が成功する
import { Buffer } from 'node:buffer'
import { createServer } from 'node:http'
import process from 'node:process'

const [username, password] = process.argv.slice(2)
const expected = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`

const server = createServer((request, response) => {
  if (request.headers.authorization !== expected) {
    response.writeHead(401, { 'www-authenticate': 'Basic realm="git"' }).end()
    return
  }
  response.writeHead(200, { 'content-type': 'text/plain' }).end()
})

server.listen(0, '127.0.0.1', () => {
  process.stdout.write(`http://127.0.0.1:${server.address().port}\n`)
})
