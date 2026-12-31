import assert from 'node:assert/strict'
import process from 'node:process'
import { inspect } from 'node:util'

import { Given, Then } from '@cucumber/cucumber'

import { TransportFailure } from '../../src/infra/github/client.js'
import { installFailingGh, refusedUrl, startGithub, startOtherHost } from './github.js'
import type { RestReply } from './github.js'
import { errorOf } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

const TOKEN = 'ghp_secret_for_test'

// Scenario Outline の「応答」の列の値ごとの、GitHub の API の応答
const REPLIES = new Map<string, RestReply>(Object.entries({
  '401': { status: 401, body: { message: 'Bad credentials' } },
  '404': { status: 404, body: { message: 'Not Found' } },
  '429': { status: 429, body: { message: 'Too Many Requests' } },
  '403 で、本文に rate limit を含む': { status: 403, body: { message: 'API rate limit exceeded' } },
  '403 で、本文に rate limit を含まない': { status: 403, body: { message: 'Resource not accessible by integration' } },
  '500': { status: 500, body: { message: 'Server Error' } },
}))

async function replyWith(world: CoreWorld, sent: RestReply | 'hang'): Promise<void> {
  world.github.rest = () => sent
  await startGithub(world)
}

Given(literal('`gh auth token` がトークンを返さない'), function (this: CoreWorld) {
  installFailingGh(this)
})

Given(/^GitHub の API が、「(.+)」の応答を返す$/, async function (this: CoreWorld, name: string) {
  const sent = REPLIES.get(name)
  assert.ok(sent, `応答が一覧に無い: ${name}`)
  await replyWith(this, sent)
})

Given(literal('GitHub の API が 401 を返す'), async function (this: CoreWorld) {
  await replyWith(this, { status: 401, body: { message: 'Bad credentials' } })
})

Given(literal('GitHub の API が、状態コード 200 と、`type` の無いエラーを返す'), async function (this: CoreWorld) {
  this.github.graphqlErrorMessage = ''
  await startGithub(this)
})

Given(/^GitHub の API が、状態コード (\d+) と、本文が「(.+)」の応答を返す$/, async function (this: CoreWorld, status: string, message: string) {
  this.github.graphql = { status: Number(status), body: { message } }
  await startGithub(this)
})

Given(/^エラーメッセージが `(.+)` になっている$/, function (this: CoreWorld, message: string) {
  this.github.graphqlErrorMessage = message
})

Given(literal('GitHub の API が、状態コード 301 と、ほかのホストの URL の `Location` を返す'), async function (this: CoreWorld) {
  const other = await startOtherHost(this)
  await replyWith(this, { status: 301, headers: { location: `${other.url}/repos/acme/demo/git/ref/heads/main` } })
})

Given(literal('GitHub の API の一覧の応答の `Link` ヘッダーで、次のページの URL がほかのホストになっている'), async function (this: CoreWorld) {
  const other = await startOtherHost(this)
  await replyWith(this, { status: 200, body: [], headers: { link: `<${other.url}/repos/acme/demo/dependabot/alerts?page=2>; rel="next"` } })
})

Given(/^環境変数 `PECOT_GITHUB_API_URL` が `(.+)` になっている$/, function (this: CoreWorld, url: string) {
  process.env['PECOT_GITHUB_API_URL'] = url
})

Given(literal('リポジトリの owner が `acme` で、名前が `..` になっている'), async function (this: CoreWorld) {
  await startGithub(this)
})

Given(literal('ブランチの名前が `feat/a?b#c` になっている'), async function (this: CoreWorld) {
  await replyWith(this, { status: 200, body: { object: { sha: 'a'.repeat(40) } } })
})

Given(/^トークンの値が `(.+)` になっている$/, function (this: CoreWorld, token: string) {
  this.github.token = token
})

Given(literal('GitHub の API の接続先が、接続を拒否する'), async function (this: CoreWorld) {
  installFailingGh(this)
  process.env['PECOT_GITHUB_API_URL'] = await refusedUrl()
})

Given(literal('GitHub の API が、接続を受け付けた後に応答しない'), async function (this: CoreWorld) {
  await replyWith(this, 'hang')
})

Then(literal('ほかのホストは、要求を 1 件も受信しない'), function (this: CoreWorld) {
  assert.deepEqual(this.github.other?.requests, [])
})

Then(literal('エラーメッセージに、受け付ける URL の `http://127.0.0.1` と `http://localhost` が含まれる'), function (this: CoreWorld) {
  const message = String(errorOf(this))
  assert.ok(message.includes('http://127.0.0.1') && message.includes('http://localhost'), message)
})

Then(literal('GitHub の API は、要求を 1 件も受信しない'), function (this: CoreWorld) {
  assert.deepEqual(this.github.api?.requests, [])
})

Then(/^GitHub の API が受信する要求のパスの末尾が `(.+)` になる$/, function (this: CoreWorld, suffix: string) {
  const urls = this.github.api?.requests.map(request => request.url) ?? []
  assert.equal(urls.length, 1)
  assert.ok(urls[0]?.endsWith(suffix), urls[0])
})

Then(literal('要求にクエリが付かない'), function (this: CoreWorld) {
  assert.deepEqual(this.github.api?.requests.map(request => request.url.includes('?')), [false])
})

Then(/^エラーメッセージに `(.+)` が含まれない$/, function (this: CoreWorld, token: string) {
  assert.equal(token, TOKEN)
  // 例外の文・属性・原因の例外のどこにも、トークンの値が無い
  const shown = inspect(errorOf(this), { depth: 8 })
  assert.ok(!shown.includes(token), shown)
})

Then(literal('5 秒以内に接続の失敗を返し、エラーメッセージが `timed out` になる'), function (this: CoreWorld) {
  const error = errorOf(this)
  assert.ok(error instanceof TransportFailure, String(error))
  assert.equal(error.message, 'timed out')
  assert.ok(this.elapsed < 5000, `${String(this.elapsed)} ms`)
})
