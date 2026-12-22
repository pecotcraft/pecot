/* eslint-disable security/detect-non-literal-fs-filename -- パスは起動の引数のディレクトリの中 */
// eval の子の MCP サーバが PECOT_GITHUB_API_URL で読む GitHub。
// REST の GET に、mock の fixtures/gh-api/<パス>.json を返す。
// 同じパスに <パス>.1.json・<パス>.2.json があれば読まれた順に返し、最後の応答を繰り返す。
// POST /__eval/reset で順を最初に戻す
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import process from 'node:process'

const [mocks, urlFile] = process.argv.slice(2)
if (mocks === undefined || urlFile === undefined) throw new Error('usage: server.mjs <mock の github のディレクトリ> <URL を書くファイル>')
const root = path.join(mocks, 'fixtures', 'gh-api')
const counts = new Map()

const fixtureFile = (endpoint) => {
  const base = path.join(root, endpoint)
  if (!base.startsWith(`${root}${path.sep}`)) return
  if (existsSync(`${base}.json`)) return `${base}.json`
  if (!existsSync(`${base}.1.json`)) return
  let order = (counts.get(endpoint) ?? 0) + 1
  counts.set(endpoint, order)
  while (order > 1 && !existsSync(`${base}.${String(order)}.json`)) order -= 1
  return `${base}.${String(order)}.json`
}

const send = (response, status, body) => {
  response.writeHead(status, { 'Content-Type': 'application/json' })
  response.end(body)
}

const server = createServer((request, response) => {
  const { pathname } = new URL(request.url ?? '/', 'http://127.0.0.1')
  if (pathname === '/__eval/reset' && request.method === 'POST') {
    counts.clear()
    send(response, 200, '{}')
    return
  }
  const file = request.method === 'GET' ? fixtureFile(decodeURIComponent(pathname).replace(/^\/+/u, '')) : undefined
  if (file === undefined) send(response, 404, JSON.stringify({ message: `Not Found: no fixture for ${request.method ?? ''} ${pathname} in the eval mock` }))
  else send(response, 200, readFileSync(file, 'utf8'))
})

server.listen(0, '127.0.0.1', () => {
  const address = server.address()
  writeFileSync(urlFile, `http://127.0.0.1:${String(typeof address === 'object' && address !== null ? address.port : 0)}`)
})
