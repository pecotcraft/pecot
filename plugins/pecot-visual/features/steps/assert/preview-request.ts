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

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { expectedPort } from './slide-dev.js'
import { callsOf } from './system-doubles.js'

const DOCUMENT_ADDRESS = '192.0.2.10'
const EDITOR_WAIT_MS = 1000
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

When('利用者が別の PC で次のコマンドを実行する', async function (this: AssertWorld, command: string) {
  const localized = command.replace(/http:\/\/[^\s']+/u, url => localUrl(this, url))
  const { stdout } = await run('sh', ['-c', `${localized} --silent --noproxy '*' --write-out '${STATUS_FORMAT}'`])
  const lines = stdout.split('\n')
  recordResponse(this, { status: Number(lines.at(-1)), body: lines.slice(0, -1).join('\n') })
})

When(/^別の PC の MCP クライアントが `(http:\/\/192\.0\.2\.10:\d+\/__mcp)` に `tools\/list` を送信する$/, async function (this: AssertWorld, url: string, message: string) {
  const response = await fetch(localUrl(this, url), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream' },
    body: message,
  })
  recordResponse(this, { status: response.status, body: await response.text() })
})

Then(/^応答のステータスコードが (\d+) になる$/, function (this: AssertWorld, status: string) {
  assert.equal(responseOf(this).status, Number(status))
})

Then('応答に、スライドを変更するツールの名前が無い', function (this: AssertWorld) {
  assert.doesNotMatch(responseOf(this).body, /slidev_|"tools"/u)
})

Then('起動した PC で、エディタが起動しない', async function (this: AssertWorld) {
  await delay(EDITOR_WAIT_MS)
  assert.deepEqual(callsOf(this, 'editor/calls.log'), [])
})

Then(/^`(http:\/\/localhost:\d+)` に接続すると、Slidev のページが返る$/, async function (this: AssertWorld, url: string) {
  const response = await fetch(localUrl(this, url))
  const html = await response.text()
  this.attach(html, { mediaType: 'text/html', fileName: 'プレビューのページ' })
  assert.deepEqual({ status: response.status, slidev: html.includes('slidev:version') }, { status: 200, slidev: true })
})

Then(/^別の PC から `(http:\/\/192\.0\.2\.10:\d+)` に接続できない$/, async function (this: AssertWorld, url: string) {
  const { hostname, port } = new URL(localUrl(this, url))
  const socket = connect({ host: hostname, port: Number(port) })
  try {
    await assert.rejects(once(socket, 'connect'), { code: 'ECONNREFUSED' })
  }
  finally {
    socket.destroy()
  }
})
