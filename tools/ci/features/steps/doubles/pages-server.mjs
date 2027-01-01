#!/usr/bin/env node
// ドキュメントサイトのテストダブル。どのパスにも、引数の内容（前の公開の目印）を返す。待ち受けるポートを標準出力に出す
import { createServer } from 'node:http'
import process from 'node:process'

const server = createServer((_, response) => {
  response.writeHead(200, { 'content-type': 'text/plain' })
  response.end(`${process.argv[2]}\n`)
})
server.listen(0, '127.0.0.1', () => {
  process.stdout.write(`${String(server.address().port)}\n`)
})
