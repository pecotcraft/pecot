import assert from 'node:assert/strict'
import process from 'node:process'
import { inspect } from 'node:util'

import { Given, Then, When } from '@cucumber/cucumber'

import { kindOfFailure } from '../../src/commands-shared/failure.js'
import { resolveApiUrlOverride, TransportFailure } from '../../src/infra/github/client.js'
import { clientOf, installFailingGh, refusedUrl, startGithub, startOtherHost } from './github.js'
import type { RestReply } from './github.js'
import { elapsedOf, errorOf, runTool } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

// GitHub の応答の意味ごとの、GitHub の API の応答
const REPLIES = new Map<string, RestReply>(Object.entries({
  'トークンが正しくない': { status: 401, body: { message: 'Bad credentials' } },
  '対象が見つからない': { status: 404, body: { message: 'Not Found' } },
  '要求が多すぎる': { status: 429, body: { message: 'Too Many Requests' } },
  'API の利用の上限を超えたので、許可しない': { status: 403, body: { message: 'API rate limit exceeded' } },
  'トークンの権限が足りないので、許可しない': { status: 403, body: { message: 'Resource not accessible by integration' } },
  'GitHub のサーバでエラーが発生した': { status: 500, body: { message: 'Server Error' } },
  '短い時間の要求が多すぎるので、許可しない': { status: 403, body: { message: 'You have exceeded a secondary rate limit' } },
}))

const FAILURE_KINDS = new Map(Object.entries({
  '認証の失敗': 'github-auth',
  '対象が無い': 'github-not-found',
  'レート制限': 'github-rate-limit',
  'そのほかの API の失敗': 'github-api',
}))

async function replyWith(world: CoreWorld, sent: RestReply | 'hang'): Promise<void> {
  world.github.rest = () => sent
  await startGithub(world)
}

Given(/^GitHub が、「(.+)」と応答する$/, async function (this: CoreWorld, meaning: string) {
  const sent = REPLIES.get(meaning)
  assert.ok(sent, `GitHub の応答が一覧に無い: ${meaning}`)
  // Issue は GraphQL で、ブランチは REST で読み取る
  this.github.graphql = sent
  await replyWith(this, sent)
})

Given(literal('GitHub が、エラーの種類を示さずに、401 の数字を含むエラーメッセージを返す'), async function (this: CoreWorld) {
  this.github.issueNumber = 401
  // 応答の状態コードは 200 で、エラーに type が無い
  this.github.graphqlErrorMessage = 'Could not resolve to an Issue with the number of 401.'
  await startGithub(this)
})

Given(literal('GitHub の応答が、ほかのホストへのリダイレクトになっている'), async function (this: CoreWorld) {
  const other = await startOtherHost(this)
  await replyWith(this, { status: 301, headers: { location: `${other.url}/repos/acme/demo/git/ref/heads/main` } })
})

Given(literal('GitHub の応答で、一覧の次のページがほかのホストを指している'), async function (this: CoreWorld) {
  const other = await startOtherHost(this)
  await replyWith(this, { status: 200, body: [], headers: { link: `<${other.url}/repos/acme/demo/dependabot/alerts?page=2>; rel="next"` } })
})

Given(/^GitHub の API の接続先の設定が、(\S+) になっている$/, function (this: CoreWorld, url: string) {
  process.env['PECOT_GITHUB_API_URL'] = url
})

Given(/^リポジトリの名前が `(.+)` になっている$/, async function (this: CoreWorld, repository: string) {
  this.github.repository = repository
  await startGithub(this)
})

Given(/^ブランチの名前が `(.+)` になっている$/, async function (this: CoreWorld, branch: string) {
  this.github.branch = branch
  await replyWith(this, { status: 200, body: { object: { sha: 'a'.repeat(40) } } })
})

Given(literal('ツールが、GitHub に接続できない'), async function (this: CoreWorld) {
  installFailingGh(this)
  process.env['PECOT_GITHUB_API_URL'] = await refusedUrl()
})

Given(literal('GitHub が、接続を受け付けた後に応答しない'), async function (this: CoreWorld) {
  await replyWith(this, 'hang')
})

Given(literal('GitHub への要求の制限時間が、2 秒になっている'), function (this: CoreWorld) {
  this.timeoutMilliseconds = 2000
})

When(literal('ツールが、GitHub からブランチを読み取る'), async function (this: CoreWorld) {
  const { repository, branch } = this.github
  await runTool(this, async () => await clientOf(this, this.timeoutMilliseconds).getBranchSha('acme', repository, branch))
})

When(literal('ツールが、GitHub から Issue を読み取る'), async function (this: CoreWorld) {
  const { repository, issueNumber } = this.github
  await runTool(this, async () => await clientOf(this).getIssuePrerequisites('acme', repository, issueNumber, 'PVT_1', { columnFieldId: 'PVTSSF_workflow', labelFieldName: 'Status' }))
})

When(literal('ツールが、GitHub から一覧のすべてのページを読み取る'), async function (this: CoreWorld) {
  await runTool(this, async () => await clientOf(this).listOpenDependabotAlerts('acme', this.github.repository))
})

When(literal('ツールが、GitHub の API の接続先を決定する'), async function (this: CoreWorld) {
  await runTool(this, () => resolveApiUrlOverride())
})

Then(/^失敗の種別が「(.+)」になる$/, function (this: CoreWorld, name: string) {
  const kind = FAILURE_KINDS.get(name)
  assert.ok(kind, `失敗の種別が一覧に無い: ${name}`)
  assert.equal(kindOfFailure(errorOf(this)), kind, String(errorOf(this)))
})

Then(literal('入力の誤りとして失敗する'), function (this: CoreWorld) {
  assert.equal(kindOfFailure(errorOf(this)), 'invalid-input', String(errorOf(this)))
})

Then(literal('ほかのホストは、要求を 1 件も受信しない'), function (this: CoreWorld) {
  assert.deepEqual(this.github.other?.requests, [])
})

Then(literal('エラーメッセージに、接続先に設定できる URL が含まれる'), function (this: CoreWorld) {
  const message = String(errorOf(this))
  assert.ok(message.includes('http://127.0.0.1') && message.includes('http://localhost'), message)
})

Then(literal('GitHub は、要求を 1 件も受信しない'), function (this: CoreWorld) {
  assert.deepEqual(this.github.api?.requests, [])
})

Then(literal('GitHub は、ブランチ `feat/a?b#c` を読み取る要求を受信する'), function (this: CoreWorld) {
  const urls = this.github.api?.requests.map(request => request.url) ?? []
  assert.equal(urls.length, 1)
  const [url = ''] = urls
  // `?` と `#` を符号化したパスになり、クエリが付かない
  assert.ok(url.endsWith('feat/a%3Fb%23c'), url)
  assert.ok(!url.includes('?'), url)
})

Then(literal('ブランチの読み取りが失敗する'), function (this: CoreWorld) {
  assert.ok(errorOf(this) instanceof Error, String(errorOf(this)))
})

Then(literal('エラーメッセージに、トークンの値が含まれない'), function (this: CoreWorld) {
  // 例外の文・属性・原因の例外のどこにも、トークンの値が無い
  const shown = inspect(errorOf(this), { depth: 8 })
  assert.ok(!shown.includes(this.github.token), shown)
})

Then(literal('5 秒以内に、時間切れで読み取りが失敗する'), function (this: CoreWorld) {
  const error = errorOf(this)
  assert.ok(error instanceof TransportFailure, String(error))
  assert.equal(error.message, 'timed out')
  assert.ok(elapsedOf(this) < 5000, `${String(elapsedOf(this))} ms`)
})
