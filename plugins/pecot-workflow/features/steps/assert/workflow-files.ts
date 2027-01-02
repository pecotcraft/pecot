/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは同梱のワークフローと一時のリポだけ */
// workflow_install の Scenario の step。一時のリポの状態は、workflow_doctor の step と共有する
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { Given, Then, When, type World } from '@cucumber/cucumber'
import { parse } from 'yaml'
import { z } from 'zod'

import { tool } from '../../../cli/src/commands/workflow-install.js'
import { createMcpServer } from '../../../cli/src/mcp/server.js'

import { RESULT, stateOf as commonStateOf } from './common-tools-world.js'
import type { Result } from './common-tools-world.js'
import { createRepository, release, stateOf as doctorStateOf } from './workflow-doctor.js'

const WORKFLOWS = path.resolve(import.meta.dirname, '../../../cli/workflows')
const TAG_SHA = 'c0ffee'.padEnd(40, '0')
const PREVIOUS_PATH = 'actions/'
const CURRENT_PATH = 'packages/pecot-actions/'
const OLD_ACTION = { version: '3.0.0', sha: '1'.repeat(40), path: PREVIOUS_PATH }
// どのリリースよりも新しい版
const NEW_ACTION = { version: '999.0.0', sha: '9'.repeat(40), path: CURRENT_PATH }
const ACTION_LINE = /^(\s*(?:- )?uses: pecotcraft\/pecot\/)((?:packages\/pecot-)?actions\/)([a-z-]+)@.*$/gmu
const VERSION_LINE = /^(# pecot-workflow-template: \S+) (\d+)$/mu
const PREPARE_STEP = [
  '      - name: Install dependencies',
  '        run: npm ci',
]
const CRON = z.object({ cron: z.string() })
const TRIGGERS = z.looseObject({ schedule: z.array(CRON) })
const SCHEDULE = z.looseObject({ on: TRIGGERS })

interface FilesState {
  // エージェントが読み取った、action の版のタグのコミット
  commit: { readonly sha: string } | undefined
  // 最後の Given が用意したファイルの内容
  readonly before: Map<string, string>
  result: Result | undefined
}

const STATES = new WeakMap<World, FilesState>()

function stateOf(world: World): FilesState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: FilesState = { commit: undefined, before: new Map(), result: undefined }
  STATES.set(world, created)
  return created
}

function bundledOf(name: string): string {
  return readFileSync(path.join(WORKFLOWS, `${name}.yml`), 'utf8')
}

function bundledTag(name: string): string {
  const tag = /@(pecot-actions\/v\S+)$/mu.exec(bundledOf(name))?.[1]
  assert.ok(tag !== undefined, `${name}.yml が pecot の action を使用していません`)
  return tag
}

// path を省略すると、行のパスを変更しない
function withAction(text: string, sha: string, tag: string, path?: string): string {
  return text.replaceAll(ACTION_LINE, (_line, repository: string, current: string, action: string) => `${repository}${path ?? current}${action}@${sha} # ${tag}`)
}

// workflow_install が、プラグインに同梱されたファイルから作成する内容
function installedContent(name: string): string {
  const bundled = bundledOf(name)
  return bundled.match(ACTION_LINE) === null ? bundled : withAction(bundled, TAG_SHA, bundledTag(name))
}

function withOldVersion(text: string): string {
  return text.replace(VERSION_LINE, (_line, marker: string, version: string) => `${marker} ${String(Number(version) - 1)}`)
}

function previousContent(name: string): string {
  return withOldVersion(withAction(bundledOf(name), OLD_ACTION.sha, `pecot-actions/v${OLD_ACTION.version}`, OLD_ACTION.path))
}

function fileOf(world: World, name: string): string {
  const { directory } = doctorStateOf(world)
  if (directory === undefined) throw new Error('リポジトリをまだ用意していません')
  return path.join(directory, '.github/workflows', `${name}.yml`)
}

function readWorkflow(world: World, name: string): string {
  return readFileSync(fileOf(world, name), 'utf8')
}

function place(world: World, name: string, content: string): void {
  if (doctorStateOf(world).directory === undefined) createRepository(world)
  release(world, `${name}.yml`, content)
  writeFileSync(fileOf(world, name), content)
  stateOf(world).before.set(name, content)
}

function change(world: World, name: string, update: (text: string) => string): void {
  const before = readWorkflow(world, name)
  const after = update(before)
  assert.notEqual(after, before, `${name}.yml を変更できていません`)
  place(world, name, after)
}

function resultOf(world: World): Result {
  const { result } = stateOf(world)
  if (result === undefined) throw new Error('workflow_install をまだ呼び出していません')
  return result
}

function succeeded(world: World): Result {
  const result = resultOf(world)
  assert.notEqual(result.isError, true, JSON.stringify(result))
  return result
}

function detailOf(world: World): string {
  return String(resultOf(world).structuredContent['detail'])
}

function removedLines(world: World): readonly string[] {
  return z.array(z.string()).parse(succeeded(world).structuredContent['removedLines'])
}

Given('リポジトリに、pecot-actions のワークフローが無い', function (this: World) {
  createRepository(this)
})

Given('エージェントが、action の版のタグのコミットを読み取っている', function (this: World) {
  stateOf(this).commit = { sha: TAG_SHA }
})

Given('リポジトリに、利用者の変更した `{word}.yml` がある', function (this: World, name: string) {
  place(this, name, `${installedContent(name)}# acme のリポジトリの設定\n`)
})

Given(/^リポジトリに、(?:利用者が変更していない、)?前の版の `([\w-]+)\.yml` がある$/u, function (this: World, name: string) {
  place(this, name, previousContent(name))
})

Given(/^リポジトリに、(?:利用者が変更していない、)?プラグインと同じ版の `([\w-]+)\.yml` がある$/u, function (this: World, name: string) {
  place(this, name, installedContent(name))
})

Given('リポジトリに、前の版の action を使用する `{word}.yml` がある', function (this: World, name: string) {
  place(this, name, withAction(bundledOf(name), OLD_ACTION.sha, `pecot-actions/v${OLD_ACTION.version}`, OLD_ACTION.path))
})

Given('リポジトリに、版の記載の無い `{word}.yml` がある', function (this: World, name: string) {
  place(this, name, installedContent(name).replace(/^.*\n/u, ''))
})

Given(/^`([\w-]+)\.yml` の action だけが、(?:前の版|3\.0\.0) ?になっている$/u, function (this: World, name: string) {
  change(this, name, text => withAction(text, OLD_ACTION.sha, `pecot-actions/v${OLD_ACTION.version}`, OLD_ACTION.path))
})

Given('Dependabot が、`{word}.yml` の action を、プラグインより新しい版に更新している', function (this: World, name: string) {
  change(this, name, text => withAction(text, NEW_ACTION.sha, `pecot-actions/v${NEW_ACTION.version}`, NEW_ACTION.path))
})

Given(/^(?:既定のブランチ|リポジトリ)に、`actions\/` の action の (\d+\.\d+\.\d+) を指定した `([\w-]+)\.yml` がある$/u, function (this: World, version: string, name: string) {
  place(this, name, withAction(bundledOf(name), OLD_ACTION.sha, `pecot-actions/v${version}`, PREVIOUS_PATH))
})

// Dependabot は、SHA とコメントのバージョンを更新し、パスを変更しない
Given(/^Dependabot が、`([\w-]+)\.yml` の action のバージョンだけを (\d+\.\d+\.\d+) に更新した$/u, function (this: World, name: string, version: string) {
  change(this, name, text => withAction(text, NEW_ACTION.sha, `pecot-actions/v${version}`))
})

Given('レビューの準備の記入欄に、依存をインストールする step がある', function (this: World) {
  change(this, 'pecot-review', text => text.replace('      # pecot-review:prepare:end', marker => [...PREPARE_STEP, marker].join('\n')))
})

Given('定期実行の記入欄で、1 時間ごとの定期実行が有効になっている', function (this: World) {
  change(this, 'pecot-board-sync', text => text.replace('  # schedule:\n  #   - cron: "0 * * * *"', () => '  schedule:\n    - cron: "0 * * * *"'))
})

Given('記入欄の外で、レビューの job の実行環境が `self-hosted` に変更されている', function (this: World) {
  change(this, 'pecot-review', text => text.replace('    runs-on: ubuntu-latest', () => '    runs-on: self-hosted'))
})

// 依頼の文のワークフローの名前と、workflow_install に渡す名前
const WORKFLOW_NAMES = new Map([['自動レビュー', 'review'], ['引き継ぎ', 'handoff'], ['ボードの同期', 'board-sync']])

async function install(world: World, workflow: string, options: Readonly<Record<string, unknown>>): Promise<void> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const server = createMcpServer([tool])
  const client = new Client({ name: 'workflow-files', version: '0.0.0' })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  try {
    const raw = await client.callTool({ name: 'workflow_install', arguments: { name: WORKFLOW_NAMES.get(workflow) ?? workflow, directory: doctorStateOf(world).directory, ...options } })
    world.attach(JSON.stringify(raw, undefined, 2), { mediaType: 'application/json', fileName: 'workflow_install の結果' })
    const result = RESULT.parse(raw)
    stateOf(world).result = result
    commonStateOf(world).results.push(result)
  }
  finally {
    await client.close()
    await server.close()
  }
}

function readsOf(world: World): Record<string, unknown> {
  const { commit } = stateOf(world)
  return commit === undefined ? {} : { reads: { commit } }
}

When(/^エージェントが、(自動レビュー|引き継ぎ|ボードの同期)のワークフローを導入する$/u, async function (this: World, workflow: string) {
  await install(this, workflow, readsOf(this))
})

When(/^エージェントが、action のコミットを読み取らずに、(自動レビュー|引き継ぎ|ボードの同期)のワークフローを導入する$/u, async function (this: World, workflow: string) {
  await install(this, workflow, {})
})

When(/^エージェントが、更新を指定せずに、(自動レビュー|引き継ぎ|ボードの同期)のワークフローを導入する$/u, async function (this: World, workflow: string) {
  await install(this, workflow, readsOf(this))
})

When(/^エージェントが、(自動レビュー|引き継ぎ|ボードの同期)のワークフローを更新する$/u, async function (this: World, workflow: string) {
  await install(this, workflow, { force: true, ...readsOf(this) })
})

When(/^エージェントが、(自動レビュー|引き継ぎ|ボードの同期)のワークフローの更新が必要かを確認する$/u, async function (this: World, workflow: string) {
  await install(this, workflow, { check: true })
})

Then('`.github\\/workflows\\/{word}.yml` が、プラグインに同梱された内容で作成される', function (this: World, name: string) {
  succeeded(this)
  assert.equal(readWorkflow(this, name), installedContent(name))
})

function actionReferences(world: World, name: string): readonly string[] {
  const references = (readWorkflow(world, name).match(ACTION_LINE) ?? []).map(line => line.slice(line.indexOf('@') + 1))
  assert.ok(references.length > 0, `${name}.yml が pecot の action を使用していません`)
  return references
}

Then('`{word}.yml` の pecot の action が、読み取ったコミットの SHA で指定される', function (this: World, name: string) {
  succeeded(this)
  for (const reference of actionReferences(this, name)) assert.equal(reference.split(' ', 1)[0], TAG_SHA)
})

Then('SHA の後のコメントに、action の版が記載される', function (this: World) {
  for (const reference of actionReferences(this, 'pecot-review')) assert.equal(reference.split(' ').slice(1).join(' '), `# ${bundledTag('pecot-review')}`)
})

Then('公式の MCP のツール `get_commit` で、action の版のタグを読み取るように案内される', function (this: World) {
  assert.equal(resultOf(this).isError, true)
  const detail = detailOf(this)
  assert.ok(detail.includes('get_commit') && detail.includes(bundledTag('pecot-review')), detail)
})

Then('`{word}.yml` が作成されない', function (this: World, name: string) {
  assert.equal(existsSync(fileOf(this, name)), false)
})

Then('`{word}.yml` が変化しない', function (this: World, name: string) {
  assert.equal(readWorkflow(this, name), stateOf(this).before.get(name))
})

Then('更新を指定して呼び出すように案内される', function (this: World) {
  const detail = detailOf(this)
  assert.ok(detail.includes('workflow_install with name: "review", force: true'), detail)
})

Then('`{word}.yml` の版が、プラグインと同じ版になる', function (this: World, name: string) {
  succeeded(this)
  assert.equal(readWorkflow(this, name), installedContent(name))
})

Then('レビューの準備の記入欄に、依存をインストールする step が残る', function (this: World) {
  succeeded(this)
  const written = readWorkflow(this, 'pecot-review')
  const field = written.slice(written.indexOf('# pecot-review:prepare:begin'), written.indexOf('# pecot-review:prepare:end'))
  assert.ok(field.includes(PREPARE_STEP.join('\n')), field)
})

Then('1 時間ごとの定期実行が、有効のまま残る', function (this: World) {
  succeeded(this)
  const workflow = SCHEDULE.parse(parse(readWorkflow(this, 'pecot-board-sync')))
  assert.deepEqual(workflow.on.schedule, [{ cron: '0 * * * *' }])
})

Then('`self-hosted` を指定した行が、消した行として返される', function (this: World) {
  assert.deepEqual(removedLines(this), ['    runs-on: self-hosted'])
})

Then('消した行が無いと返される', function (this: World) {
  assert.deepEqual(removedLines(this), [])
})

Then('`{word}.yml` の action が、プラグインと同じ版になる', function (this: World, name: string) {
  succeeded(this)
  for (const reference of actionReferences(this, name)) assert.equal(reference, `${TAG_SHA} # ${bundledTag(name)}`)
})

Then('更新の前の action の行が、消した行として返される', function (this: World) {
  const before = stateOf(this).before.get('pecot-board-sync') ?? ''
  assert.deepEqual(removedLines(this), before.match(ACTION_LINE))
})

Then('`{word}.yml` が、最新と判定される', function (this: World, name: string) {
  assert.equal(succeeded(this).structuredContent['upToDate'], true)
  assert.equal(readWorkflow(this, name), stateOf(this).before.get(name))
})

const ITEMS = z.array(z.looseObject({ name: z.string(), state: z.string() }))

// 更新が必要かは、workflow_install の確認と workflow_doctor の両方が判定する
Then('`{word}.yml` の更新が必要と判定される', function (this: World, name: string) {
  const { result } = stateOf(this)
  if (result !== undefined) {
    assert.deepEqual({ kind: result.structuredContent['kind'], upToDate: result.structuredContent['upToDate'] }, { kind: 'not-ready', upToDate: false })
    return
  }
  const [doctor] = doctorStateOf(this).results.values()
  const items = ITEMS.parse(doctor?.structuredContent?.items)
  assert.deepEqual(items.filter(item => item.name === `workflow template ${name.replace('pecot-', '')}`).map(item => item.state), ['outdated'])
})

Then('`{word}.yml` が無いと返される', function (this: World, name: string) {
  const { kind, detail } = resultOf(this).structuredContent
  assert.equal(kind, 'not-ready')
  assert.ok(String(detail).includes(`.github/workflows/${name}.yml is missing`), String(detail))
})
