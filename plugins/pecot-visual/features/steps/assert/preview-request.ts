/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
// 起動中のプレビューへの HTTP の要求と、その応答
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { connect } from 'node:net'
import { networkInterfaces } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

import { Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { expectedPort } from './slide-dev.js'
import { callsOf } from './system-doubles.js'

const DOCUMENT_ADDRESS = '192.0.2.10'
const EDITOR_WAIT_MS = 1000
const REMOTE_ORIGIN = `http://${DOCUMENT_ADDRESS}:4000`
const LOCAL_ORIGIN = 'http://localhost:4000'
const FORBIDDEN = 403
const LIST_TOOLS = '{"jsonrpc": "2.0", "id": 1, "method": "tools/list"}'
const STATUS_FORMAT = String.raw`\n%{http_code}`

const run = promisify(execFile)

interface PreviewResponse {
  readonly status: number
  readonly body: string
}

const responses = new WeakMap<AssertWorld, PreviewResponse>()

export function recordResponse(world: AssertWorld, response: PreviewResponse): void {
  responses.set(world, response)
  world.attach(JSON.stringify(response, undefined, 2), { mediaType: 'application/json', fileName: 'プレビューの応答' })
}

function responseOf(world: AssertWorld): PreviewResponse {
  const response = responses.get(world)
  if (response === undefined) throw new Error('先に When でプレビューへ要求を送信してください')
  return response
}

// 別の PC からの接続と同じ経路になるよう、ループバックではないアドレスを使用する
function externalAddress(): string {
  const address = Object.values(networkInterfaces()).flat().find(entry => entry !== undefined && !entry.internal && entry.family === 'IPv4')?.address
  if (address === undefined) throw new Error('ループバックではない IPv4 アドレスがありません')
  return address
}

/**
.feature の URL の IP アドレスとポートを、テストの環境の値に置き換える
*/
export function localUrl(world: AssertWorld, featureUrl: string): string {
  const url = new URL(featureUrl)
  if (url.hostname === DOCUMENT_ADDRESS) url.hostname = externalAddress()
  url.port = String(expectedPort(world, url.port))
  return url.href
}

// 別の PC で curl を実行する。command は、URL の前までの引数
async function requestFromOtherPc(world: AssertWorld, command: string, route: string): Promise<void> {
  const url = localUrl(world, `${REMOTE_ORIGIN}${route}`)
  const { stdout } = await run('sh', ['-c', `${command} '${url}' --silent --noproxy '*' --write-out '${STATUS_FORMAT}'`])
  const lines = stdout.split('\n')
  recordResponse(world, { status: Number(lines.at(-1)), body: lines.slice(0, -1).join('\n') })
}

When('利用者が別の PC から、スライドの発表者ノートの変更を送信する', async function (this: AssertWorld) {
  await requestFromOtherPc(this, 'curl -X POST -d \'{"note":"REMOTE"}\'', '/__slidev/slides/1.json')
})

When('利用者が別の PC から、スライドのファイルを開くエディタの起動を要求する', async function (this: AssertWorld) {
  await requestFromOtherPc(this, 'curl', '/__open-in-editor?file=slides.md')
})

When('利用者が別の PC の MCP クライアントで、Slidev の MCP サーバにツールの一覧を要求する', async function (this: AssertWorld) {
  const response = await fetch(localUrl(this, `${REMOTE_ORIGIN}/__mcp`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream' },
    body: LIST_TOOLS,
  })
  recordResponse(this, { status: response.status, body: await response.text() })
})

Then(/^(?:変更|ツールの一覧|エディタの起動)の要求が拒否される$/, function (this: AssertWorld) {
  assert.equal(responseOf(this).status, FORBIDDEN)
})

Then('スライドを変更するツールの名前は返らない', function (this: AssertWorld) {
  assert.doesNotMatch(responseOf(this).body, /slidev_|"tools"/u)
})

Then('起動した PC で、エディタが起動しない', async function (this: AssertWorld) {
  await delay(EDITOR_WAIT_MS)
  assert.deepEqual(callsOf(this, 'editor/calls.log'), [])
})

Then('起動した PC で、`localhost` のプレビューを開ける', async function (this: AssertWorld) {
  const response = await fetch(localUrl(this, LOCAL_ORIGIN))
  const html = await response.text()
  this.attach(html, { mediaType: 'text/html', fileName: 'プレビューのページ' })
  assert.deepEqual({ status: response.status, slidev: html.includes('slidev:version') }, { status: 200, slidev: true })
})

Then('別の PC からは、プレビューを開けない', async function (this: AssertWorld) {
  const { hostname, port } = new URL(localUrl(this, REMOTE_ORIGIN))
  const socket = connect({ host: hostname, port: Number(port) })
  try {
    await assert.rejects(once(socket, 'connect'), { code: 'ECONNREFUSED' })
  }
  finally {
    socket.destroy()
  }
})
