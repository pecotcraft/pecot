/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World の型は mutable */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario が作成した一時ディレクトリの中 */
// PR に画像を添付する Scenario。`@github` では GitHub の PR に、ほかの Scenario ではテストダブルの PR に添付する
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When, type World } from '@cucumber/cucumber'
import type { CallToolOutcome } from '@modelcontextprotocol/client/ext/tasks'

import type { AssertWorld } from '../../../../../tools/scenario-runs/src/cucumber/assert/world.js'
import { baseEnvironment } from '../../../cli/tests/parity/setup.js'
import type { Sandbox } from '../../../cli/tests/parity/setup.js'

import { attachmentsOf, createClone, openTarget } from './attachment-target.js'
import type { AttachmentTarget } from './attachment-target.js'
import { branchesWithFile, createPullWithImages, openGithubTarget } from './attachment-github.js'
import { callTools, connect, git, RESULT, stateOf } from './common-tools-world.js'
import { createRepository } from './github-repositories.js'
import { callWithOpsRuns, hasOpsRuns } from './ops-runs.js'

const MINUTE = 60 * 1000
const CALL_TIMEOUT = 20 * MINUTE
const STEP_TIMEOUT = { timeout: 25 * MINUTE }
const TOOL = 'pr_attachment_create'
const DEFAULT_IMAGE = 'screen.png'
const ONE_PIXEL_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const LARGE_IMAGE_BYTES = 11 * 1024 * 1024
// Markdown の画像の記法の先頭の文字。文の規則が文字列の感嘆符を止めるため、符号位置で書く
const IMAGE_MARK = String.fromCodePoint(0x21)

const CLONES = new WeakMap<World, Sandbox>()
const OUTCOMES = new WeakMap<World, CallToolOutcome>()

function cloneOf(world: World): Sandbox {
  const found = CLONES.get(world)
  if (found !== undefined) return found
  const created = createClone(world)
  CLONES.set(world, created)
  return created
}

function imageReference(name: string): string {
  return `${IMAGE_MARK}[${name}](./${name})`
}

// 文に「`before.png` と `after.png`」の形で書かれた名前
function namesIn(listed: string): readonly string[] {
  return listed.replaceAll('`', '').split(' と ')
}

function bodyWith(names: readonly string[]): string {
  return ['画面の様子です。', ...names.map(name => imageReference(name)), ''].join('\n\n')
}

function writeImage(world: World, name: string, content: Buffer | string = Buffer.concat([ONE_PIXEL_PNG, Buffer.from(name)])): void {
  writeFileSync(path.join(cloneOf(world).repositoryDirectory, name), content)
}

async function openPull(world: AssertWorld, names: readonly string[]): Promise<AttachmentTarget> {
  const attachments = attachmentsOf(world)
  if (attachments.target !== undefined) return attachments.target
  if (!attachments.isPrepared) attachments.body = bodyWith(names)
  const target = world.sandbox === undefined ? await openTarget(world, cloneOf(world), names, attachments) : openGithubTarget(world, attachments, names, attachments.body)
  attachments.target = target
  return target
}

function targetOf(world: World): AttachmentTarget {
  const { target } = attachmentsOf(world)
  if (target === undefined) throw new Error('画像を添付する PR がありません')
  return target
}

async function attach(world: AssertWorld, names: readonly string[], reference?: string): Promise<void> {
  if (world.sandbox === undefined) {
    // Given が内容を決めたファイルは、上書きしない
    for (const name of names) if (!stateOf(world).paths.has(name)) writeImage(world, name)
  }
  const target = await openPull(world, names)
  attachmentsOf(world).bodyBefore = target.readBody()
  const input = { pr_ref: reference ?? target.reference, files: names.map(name => target.pathOf(name)), ...target.directory !== undefined && { directory: target.directory } }
  const { tasks } = stateOf(world)
  if (tasks === undefined) {
    // timeout を渡すと、一時的なエラーで呼び出し直す。テストダブルのエラーは、Scenario が確認する結果なので渡さない
    await callTools(world, [{ name: TOOL, arguments: input }], world.sandbox === undefined ? undefined : CALL_TIMEOUT)
    return
  }
  await connect(world)
  const outcome = await tasks.callTool({ name: TOOL, arguments: input })
  world.attach(JSON.stringify(outcome, undefined, 2), { mediaType: 'application/json', fileName: `${TOOL} の呼び出しの結果` })
  OUTCOMES.set(world, outcome)
}

function resultOf(world: World): typeof RESULT['_output'] {
  const result = stateOf(world).results.at(-1)
  if (result === undefined) throw new Error('ツールの結果がありません')
  return result
}

function detailOf(world: World): string {
  return String(resultOf(world).structuredContent['detail'])
}

function requireDetail(world: World, ...parts: readonly string[]): void {
  const detail = detailOf(world)
  assert.deepEqual(parts.filter(part => !detail.includes(part)), [], detail)
}

// PR

Given(/^PR の本文に、手元の画像 (`[\w.-]+`|`before\.png` と `after\.png`) の参照がある$/u, async function (this: AssertWorld, listed: string) {
  const names = namesIn(listed)
  const attachments = attachmentsOf(this)
  attachments.isPrepared = true
  attachments.body = bodyWith(names)
  if (this.sandbox !== undefined) await createPullWithImages(this, ['before.png', 'after.png', DEFAULT_IMAGE], attachments.body)
})

Given(/^PR の本文に、手元の画像 `([\w.-]+)` の参照が無い$/u, function (this: World, name: string) {
  assert.ok(!(attachmentsOf(this).body ?? '').includes(name))
})

Given('PR の本文のコードブロックの中にだけ、手元の画像 `before.png` の参照がある', function (this: World) {
  const attachments = attachmentsOf(this)
  attachments.isPrepared = true
  attachments.body = ['参照の書き方の例です。', '', '```markdown', imageReference('before.png'), '```', ''].join('\n')
})

Given('エージェントが、PR に `before.png` を添付した', STEP_TIMEOUT, async function (this: AssertWorld) {
  await attach(this, ['before.png'])
  assert.notEqual(resultOf(this).isError, true, JSON.stringify(resultOf(this)))
})

Given('GitHub のリポジトリに、PR が 1 件も無い', { timeout: 5 * MINUTE }, function (this: AssertWorld) {
  const attachments = attachmentsOf(this)
  attachments.isPrepared = true
  if (this.sandbox !== undefined) attachments.repository = createRepository(this)
})

// 手元のファイル

function placeFile(world: World, name: string, content?: Buffer | string): void {
  writeImage(world, name, content)
  stateOf(world).paths.set(name, path.join(cloneOf(world).repositoryDirectory, name))
}

Given('手元に、ログのファイル `app.log` がある', function (this: World) {
  placeFile(this, 'app.log', 'started\n')
})

Given('手元に、11 MB の画像 `screen.png` がある', function (this: World) {
  placeFile(this, 'screen.png', Buffer.concat([ONE_PIXEL_PNG, Buffer.alloc(LARGE_IMAGE_BYTES - ONE_PIXEL_PNG.length)]))
})

Given('手元に、画像 `画面.png` がある', function (this: World) {
  placeFile(this, '画面.png')
})

Given('`acme\\/demo` の clone に、画像 `screen.png` がある', function (this: World) {
  placeFile(this, 'screen.png')
})

function runGit(world: World, ...arguments_: readonly string[]): string {
  const sandbox = cloneOf(world)
  return git(sandbox.repositoryDirectory, arguments_, baseEnvironment(sandbox))
}

const CHANGED_FILES = ['app.ts', 'style.css']
const HEADS = new WeakMap<World, string>()

// 2 つのファイルをコミットしてから、片方ずつ変更する
function changeFile(world: World, name: string): void {
  const { repositoryDirectory } = cloneOf(world)
  if (!HEADS.has(world)) {
    for (const file of CHANGED_FILES) writeFileSync(path.join(repositoryDirectory, file), '')
    runGit(world, 'add', ...CHANGED_FILES)
    runGit(world, 'commit', '-q', '-m', 'add files')
    HEADS.set(world, runGit(world, 'rev-parse', 'HEAD'))
  }
  writeFileSync(path.join(repositoryDirectory, name), 'changed\n')
}

Given('手元のリポジトリに、ステージしていない `app.ts` の変更がある', function (this: World) {
  changeFile(this, 'app.ts')
})

Given('手元のリポジトリに、ステージした `style.css` の変更がある', function (this: World) {
  changeFile(this, 'style.css')
  runGit(this, 'add', 'style.css')
})

// GitHub の状態

Given('GitHub のリポジトリの `pecot-github-ops.yml` が、画像の添付に対応していない古い内容になっている', function (this: World) {
  attachmentsOf(this).workflow = 'old'
})

Given('リポジトリに、画像の添付用の PAT が登録されていない', function (this: World) {
  attachmentsOf(this).upload = 'unregistered'
})

Given('リポジトリに登録した画像の添付用の PAT が、期限切れになっている', function (this: World) {
  attachmentsOf(this).upload = 'expired'
})

Given('リポジトリに登録した画像の添付用の PAT に、書き込みの権限が無い', function (this: World) {
  attachmentsOf(this).upload = 'forbidden'
})

Given('GitHub が、`before.png` のアップロードを拒否する', function (this: World) {
  attachmentsOf(this).upload = 'before.png'
})

Given('GitHub が、ワークフローの起動を権限の不足で拒否する', function (this: World) {
  attachmentsOf(this).rejectsDispatch = true
})

Given('画像を添付するワークフローが、読み取りの 2 回目まで実行中のまま変わらない', function (this: World) {
  attachmentsOf(this).runAnswer = read => read <= 2 ? { status: 200, body: { id: 5, status: 'in_progress' } } : undefined
})

Given('GitHub が、実行の状態の 1 回目の取得にだけ、502 のエラーを返す', function (this: World) {
  attachmentsOf(this).runAnswer = read => read === 1 ? { status: 502, body: { message: 'Server Error' } } : undefined
})

Given('GitHub が、画像を添付するワークフローを開始した後に、502 のエラーを返す', function (this: World) {
  attachmentsOf(this).failsAfterDispatch = true
})

Given(/^GitHub が、実行の状態の取得を、解除の時刻が (\S+) のレート制限エラーで拒否する$/u, function (this: World, release: string) {
  const headers = { 'x-ratelimit-limit': '5000', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Date.parse(release) / 1000) }
  attachmentsOf(this).runAnswer = () => ({ status: 403, headers, body: { message: 'API rate limit exceeded for user ID 1.' } })
})

// 呼び出し

When('エージェントが、PR に 2 つの画像を添付する', STEP_TIMEOUT, async function (this: AssertWorld) {
  await attach(this, ['before.png', 'after.png'])
})

When(/^エージェントが、(?:同じ )?PR に `([^`]+)` を添付する$/u, STEP_TIMEOUT, async function (this: AssertWorld, name: string) {
  await attach(this, [name])
})

When('エージェントが、`other\\/app` の PR に `screen.png` を添付する', STEP_TIMEOUT, async function (this: AssertWorld) {
  await attach(this, ['screen.png'], 'other/app/21')
})

When('エージェントが、存在しない PR に `screen.png` を添付する', STEP_TIMEOUT, async function (this: AssertWorld) {
  await attach(this, ['screen.png'])
})

When('エージェントが、PR に画像を添付する', STEP_TIMEOUT, async function (this: AssertWorld) {
  if (hasOpsRuns(this)) await callWithOpsRuns(this, TOOL)
  else await attach(this, [DEFAULT_IMAGE])
})

// 添付の結果

function requireUploaded(world: World, name: string): void {
  const { readBody, isUploadedUrl } = targetOf(world)
  const body = readBody() ?? ''
  const url = body.split(`${IMAGE_MARK}[${name}](`, 2)[1]?.split(')', 1)[0] ?? ''
  assert.ok(isUploadedUrl(url, name), `${body}\n${JSON.stringify(resultOf(world))}`)
}

Then(/^本文の `([\w.-]+)` の参照が、アップロードされた `\1` の URL に変わる$/u, function (this: World, name: string) {
  requireUploaded(this, name)
})

Then('本文の `before.png` の参照が、アップロードされた画像の URL に変わる', function (this: World) {
  requireUploaded(this, 'before.png')
  assert.notEqual(resultOf(this).isError, true, JSON.stringify(resultOf(this)))
})

Then('画像を添付するワークフローが、1 回だけ実行される', function (this: World) {
  const dispatches = (targetOf(this).github?.requests() ?? []).filter(request => request.type === 'rest' && request.path.endsWith('/dispatches'))
  assert.equal(dispatches.length, 1)
})

Then(/^処理を再開できる時刻として、(\S+) が返される$/u, function (this: World, time: string) {
  assert.equal(resultOf(this).structuredContent['kind'], 'github-rate-limit', JSON.stringify(resultOf(this)))
  requireDetail(this, `try again after ${time}`)
})

Then(/^添付した画像として、(`[\w.-]+`|`before\.png` と `after\.png`) が返される$/u, function (this: World, names: string) {
  assert.deepEqual(resultOf(this).structuredContent['attached'], namesIn(names), JSON.stringify(resultOf(this)))
})

Then('添付した画像として、`after.png` だけが返される', function (this: World) {
  assert.deepEqual(resultOf(this).structuredContent['attached'], ['after.png'], JSON.stringify(resultOf(this)))
})

Then('画像の添付が失敗する', function (this: World) {
  assert.equal(resultOf(this).isError, true, JSON.stringify(resultOf(this)))
})

Then(/^PR の本文に参照の無い画像として、`([\w.-]+)` が返される$/u, function (this: World, name: string) {
  assert.equal(resultOf(this).isError, true, JSON.stringify(resultOf(this)))
  const [, names = ''] = /has no reference to (.+)$/mu.exec(detailOf(this)) ?? []
  assert.equal(names, name, detailOf(this))
})

Then('参照の書き方として、`![説明]\\(.\\/before.png)` が返される', function (this: World) {
  requireDetail(this, `${IMAGE_MARK}[説明](./before.png)`)
})

Then('PR の本文が変化しない', function (this: World) {
  const { bodyBefore } = attachmentsOf(this)
  assert.notEqual(bodyBefore, undefined)
  assert.equal(targetOf(this).readBody(), bodyBefore)
})

Then(/^GitHub のリポジトリに、`([^`]+)` が送信されない$/u, function (this: World, name: string) {
  const sent = targetOf(this).sentFiles()
  assert.ok(!sent.includes(name), sent.join(', '))
})

Then('添付できるファイルの形式として、PNG・JPEG・GIF・WebP・SVG・MP4・MOV・WebM が返される', function (this: World) {
  requireDetail(this, '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.mp4', '.mov', '.webm')
})

Then('画像の大きさの上限として、10 MB が返される', function (this: World) {
  requireDetail(this, '10 MB')
})

Then('画像の名前に使用できる文字として、英数字と `_`・`.`・`-` が返される', function (this: World) {
  requireDetail(this, 'letters, digits, _, . and -')
})

Then('異なるリポジトリとして、`other\\/app` と `acme\\/demo` が返される', function (this: World) {
  requireDetail(this, 'other/app', 'acme/demo')
})

Then('PR を見つけられないことが、理由として返される', function (this: World) {
  assert.equal(resultOf(this).structuredContent['kind'], 'github-not-found', detailOf(this))
  requireDetail(this, targetOf(this).reference)
})

Then('secret の `PECOT_ATTACH_TOKEN` に、PAT を登録するように案内される', function (this: World) {
  assert.match(detailOf(this), /set a fine-grained personal access token as the secret PECOT_ATTACH_TOKEN/u)
})

Then('secret の `PECOT_ATTACH_TOKEN` を、新しい PAT に更新するように案内される', function (this: World) {
  assert.match(detailOf(this), /update the secret PECOT_ATTACH_TOKEN with a new fine-grained personal access token/u)
})

Then('secret の `PECOT_ATTACH_TOKEN` に登録した PAT の権限を、確認するように案内される', function (this: World) {
  assert.match(detailOf(this), /check the permissions of the personal access token in the secret PECOT_ATTACH_TOKEN/u)
})

Then('リポジトリに残った一時的なブランチの名前が返される', function (this: World) {
  const branches = targetOf(this).branches()
  assert.equal(branches.length, 1)
  assert.equal(resultOf(this).structuredContent['branch'], branches[0], JSON.stringify(resultOf(this)))
})

Then('`screen.png` を含む一時的なブランチが、GitHub のリポジトリに無い', function (this: AssertWorld) {
  assert.notEqual(resultOf(this).isError, true, JSON.stringify(resultOf(this)))
  assert.deepEqual(branchesWithFile(this, 'screen.png'), [])
})

// 手元のリポ

function changedFiles(world: World, ...options: readonly string[]): readonly string[] {
  return runGit(world, 'diff', '--name-only', ...options).split('\n').filter(line => line !== '')
}

function requireAttached(world: World): void {
  assert.notEqual(resultOf(world).isError, true, JSON.stringify(resultOf(world)))
}

Then('`app.ts` の変更が、ステージされずに残る', function (this: World) {
  requireAttached(this)
  assert.deepEqual(changedFiles(this), ['app.ts'])
  const file = path.join(cloneOf(this).repositoryDirectory, 'app.ts')
  assert.equal(readFileSync(file, 'utf8'), 'changed\n')
})

Then('`style.css` の変更が、ステージされたまま残る', function (this: World) {
  assert.deepEqual(changedFiles(this, '--cached'), ['style.css'])
  assert.equal(runGit(this, 'show', ':style.css'), 'changed\n')
})

Then('手元のブランチに、コミットが追加されない', function (this: World) {
  assert.equal(runGit(this, 'rev-parse', 'main'), HEADS.get(this))
  assert.equal(runGit(this, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'main')
})

// tasks

Then('添付の完了の前に、task が返される', function (this: World) {
  assert.equal(OUTCOMES.get(this)?.kind, 'task', JSON.stringify(OUTCOMES.get(this)))
})

Then('完了した task の結果として、`screen.png` の添付が返される', { timeout: MINUTE }, async function (this: World) {
  const outcome = OUTCOMES.get(this)
  const { tasks } = stateOf(this)
  if (tasks === undefined || outcome?.kind !== 'task') throw new Error(`task が返っていない: ${JSON.stringify(outcome)}`)
  const finished = await tasks.waitFor(outcome.task.taskId, { pollIntervalMs: 100 })
  this.attach(JSON.stringify(finished, undefined, 2), { mediaType: 'application/json', fileName: 'task の結果' })
  const result = finished.status === 'completed' ? RESULT.parse(finished.result) : undefined
  assert.deepEqual(result?.structuredContent['attached'], ['screen.png'], JSON.stringify(finished))
})
