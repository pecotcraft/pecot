/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは同梱のワークフローと一時のリポだけ */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { After, Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { tool } from '../../../cli/src/commands/workflow-doctor.js'
import { createMcpServer } from '../../../cli/src/mcp/server.js'

import { RESULT as COMMON_RESULT, stateOf as commonStateOf } from './common-tools-world.js'

const WORKFLOWS = path.resolve(import.meta.dirname, '../../../cli/workflows')
const MANIFEST = path.resolve(import.meta.dirname, '../../../cli/templates/app/manifest.json')
const PERMISSIONS = z.record(z.string(), z.string())
const ITEM = z.looseObject({ name: z.string(), state: z.string() }).readonly()
const STRUCTURED = z.looseObject({
  ready: z.boolean().optional(),
  kind: z.string().optional(),
  items: z.array(ITEM).readonly().optional(),
  detail: z.string().optional(),
  warnings: z.array(z.string()).readonly().optional(),
}).readonly()
const RESULT = z.looseObject({ isError: z.boolean().optional(), structuredContent: STRUCTURED.optional() }).readonly()

type Result = z.infer<typeof RESULT>

export interface DoctorState {
  directory: string | undefined
  readonly secrets: string[]
  readonly variables: string[]
  // App のインストールの権限。無ければ、エージェントは権限を取得していない
  permissions: Readonly<Record<string, string>> | undefined
  results: Map<string, Result>
}

// World は scenario-runs の AssertWorld を共有するので、この step の状態は World ごとの WeakMap で持つ
const STATES = new WeakMap<World, DoctorState>()

export function stateOf(world: World): DoctorState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: DoctorState = { directory: undefined, secrets: [], variables: [], permissions: undefined, results: new Map() }
  STATES.set(world, created)
  return created
}

function git(directory: string, arguments_: readonly string[]): void {
  execFileSync('git', ['-C', directory, '-c', 'user.name=pecot', '-c', 'user.email=pecot@example.com', ...arguments_], { stdio: 'ignore' })
}

After(function (this: World) {
  const directory = STATES.get(this)?.directory
  if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
})

export function createRepository(world: World, files: readonly string[]): void {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'workflow-doctor-'))
  git(directory, ['init', '-q', '-b', 'main'])
  git(directory, ['remote', 'add', 'origin', 'https://github.com/acme/demo.git'])
  mkdirSync(path.join(directory, '.github/workflows'), { recursive: true })
  for (const file of files) writeFileSync(path.join(directory, '.github/workflows', file), readFileSync(path.join(WORKFLOWS, file), 'utf8'))
  stateOf(world).directory = directory
}

// github-ops の workflow-doctor が出す PECOT_RESULT の行の JSON
function settingsOf(state: { readonly secrets: readonly string[], readonly variables: readonly string[], readonly permissions: DoctorState['permissions'] }): Record<string, unknown> {
  return {
    ok: true,
    operation: 'workflow-doctor',
    result: {
      secrets: { names: state.secrets, complete: true },
      variables: { names: state.variables, complete: true },
      workflows: [],
      ...state.permissions !== undefined && { installation: { permissions: state.permissions } },
    },
  }
}

// manifest と同じ権限。GitHub は、どのインストールにも metadata: read を付けて返す
function manifestPermissions(): Record<string, string> {
  const manifest = z.looseObject({ default_permissions: PERMISSIONS }).parse(JSON.parse(readFileSync(MANIFEST, 'utf8')))
  return { ...manifest.default_permissions, metadata: 'read' }
}

function checkResults(world: World, isExpected: (result: Result) => boolean): void {
  const { results } = stateOf(world)
  const others = [...results].filter(([, result]) => !isExpected(result))
  if (results.size === 0 || others.length > 0) throw new Error(`workflow_doctor の結果が違います: ${JSON.stringify(others)}`)
}

function isInOrder(text: string, parts: readonly string[]): boolean {
  let from = 0
  for (const part of parts) {
    const found = text.indexOf(part, from)
    if (found === -1) return false
    from = found + part.length
  }
  return true
}

Given('リポジトリに、`pecot-github-ops.yml` と `pecot-board-sync.yml` がある', function (this: World) {
  createRepository(this, ['pecot-github-ops.yml', 'pecot-board-sync.yml'])
})

Given('リポジトリに、`{word}.yml` がある', function (this: World, name: string) {
  createRepository(this, [`${name}.yml`])
})

Given(/^App の鍵が、(?:前の名前の )?`(PECOT_(?:WORKFLOW|AGENT|BOARD_SYNC)_APP_)\*` の名前で登録されている$/u, function (this: World, prefix: string) {
  const { secrets, variables } = stateOf(this)
  secrets.push(`${prefix}PRIVATE_KEY`)
  variables.push(`${prefix}CLIENT_ID`)
})

Given('App の鍵が、登録されていない', function (this: World) {
  const { secrets, variables } = stateOf(this)
  if (secrets.length > 0 || variables.length > 0) throw new Error('App の鍵が登録されています')
})

Given('ボードの同期で App の代わりに使用する PAT が、登録されている', function (this: World) {
  const { secrets, variables } = stateOf(this)
  secrets.push('PECOT_BOARD_SYNC_TOKEN')
  variables.push('PECOT_BOARD_SYNC_USE_PAT')
})

Given('Claude Code の OAuth トークンが、登録されている', function (this: World) {
  stateOf(this).secrets.push('CLAUDE_CODE_OAUTH_TOKEN')
})

Given('App のインストールの権限が、manifest の権限と同じになっている', function (this: World) {
  stateOf(this).permissions = manifestPermissions()
})

Given('App のインストールの権限に、`secrets` が無い', function (this: World) {
  stateOf(this).permissions = Object.fromEntries(Object.entries(manifestPermissions()).filter(([name]) => name !== 'secrets'))
})

Given('App のインストールの `contents` の権限が、`read` になっている', function (this: World) {
  stateOf(this).permissions = { ...manifestPermissions(), contents: 'read' }
})

Given('エージェントが、App のインストールの権限を取得していない', function (this: World) {
  stateOf(this).permissions = undefined
})

// 依頼の文のワークフローの名前と、workflow_doctor に渡す名前
const WORKFLOW_NAMES = new Map([['ボードの同期', 'board-sync'], ['自動レビュー', 'review']])

When(/^エージェントが、(github-ops |ボードの同期|自動レビュー|github-ops とボードの同期)に必要な設定を確認する$/u, async function (this: World, targets: string) {
  const state = stateOf(this)
  if (state.directory === undefined) throw new Error('リポジトリをまだ用意していません')
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const server = createMcpServer([tool])
  const client = new Client({ name: 'workflow-doctor-settings', version: '0.0.0' })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  try {
    for (const target of targets.trim().split(/(?<=github-ops) と/u)) {
      const name = WORKFLOW_NAMES.get(target) ?? target
      const raw = await client.callTool({ name: 'workflow_doctor', arguments: { name, directory: state.directory, reads: { settings: settingsOf(state) } } })
      this.attach(JSON.stringify(raw, undefined, 2), { mediaType: 'application/json', fileName: `workflow_doctor（${name}）の結果` })
      state.results.set(name, RESULT.parse(raw))
      commonStateOf(this).results.push(COMMON_RESULT.parse(raw))
    }
  }
  finally {
    await client.close()
    await server.close()
  }
})

Then('必要な設定が、すべてあると判定される', function (this: World) {
  checkResults(this, result => result.isError !== true && result.structuredContent?.ready === true)
})

// 判定の文ごとの、結果の項目の名前に含まれる語句と state
const ITEMS: Readonly<Record<string, readonly [string, string]>> = {
  'App の鍵が、登録済みと判定される': ['PECOT_WORKFLOW_APP_', 'ok'],
  'App の鍵が、未登録と判定される': ['PECOT_WORKFLOW_APP_', 'missing'],
  'App の権限が、足りていると判定される': ['GitHub App installation permissions', 'ok'],
  'App の権限が、不足していると判定される': ['GitHub App installation permissions', 'missing'],
  'App の権限が、判定されない': ['GitHub App installation permissions', 'skipped'],
}

for (const [sentence, [part, state]] of Object.entries(ITEMS)) {
  Then(sentence, function (this: World) {
    checkResults(this, (result) => {
      const items = (result.structuredContent?.items ?? []).filter(each => each.name.includes(part))
      return items.length > 0 && items.every(each => each.state === state)
    })
  })
}

const MISSING_SECRETS = 'secrets: needs read, not granted'
const RENAMED = [
  'variable PECOT_AGENT_APP_CLIENT_ID -> PECOT_WORKFLOW_APP_CLIENT_ID',
  'secret PECOT_AGENT_APP_PRIVATE_KEY -> PECOT_WORKFLOW_APP_PRIVATE_KEY',
  'variable PECOT_BOARD_SYNC_APP_CLIENT_ID -> PECOT_WORKFLOW_APP_CLIENT_ID',
  'secret PECOT_BOARD_SYNC_APP_PRIVATE_KEY -> PECOT_WORKFLOW_APP_PRIVATE_KEY',
]

// 案内の文ごとの、detail にこの順で記載される語句
const DETAILS: Readonly<Record<string, readonly string[]>> = {
  '不足している権限として、`secrets` の `read` が返される': [MISSING_SECRETS],
  'App の設定画面で権限を追加し、権限の更新を承認する手順が案内される': [MISSING_SECRETS, 'Permissions & events', 'GitHub Apps', 'approve the permission update'],
  '`contents` の権限を、`read` から `write` に変更する案内が返される': ['contents: needs write, granted read'],
  '登録されている前の名前と、移行先の `PECOT_WORKFLOW_APP_*` の名前が返される': RENAMED,
  '`PECOT_WORKFLOW_APP_*` に移行し、前の名前の鍵を削除する手順が案内される': [...RENAMED, 'app_create', 'workflow_install with name: "github-ops"', 'workflow_install with name: "board-sync"', 'no other repository uses the previous names', 'delete'],
  '組織に鍵がある場合の手順として、鍵の公開先へのリポジトリの追加が案内される': ['when the organization already has them, add this repository to their repository access'],
  '組織に鍵が無い場合の手順として、App の作成が案内される': ['add this repository to their repository access', 'when the organization does not have them, call app_create'],
}

for (const [sentence, parts] of Object.entries(DETAILS)) {
  Then(sentence, function (this: World) {
    checkResults(this, result => isInOrder(result.structuredContent?.detail ?? '', parts))
  })
}

Then('使用されない `PECOT_AGENT_APP_*` の名前と、その鍵を削除する手順が、警告として返される', function (this: World) {
  const parts = ['variable PECOT_AGENT_APP_CLIENT_ID', 'secret PECOT_AGENT_APP_PRIVATE_KEY', 'the bundled workflows do not read them', 'no other repository uses them', 'delete']
  checkResults(this, result => isInOrder((result.structuredContent?.warnings ?? []).join('\n'), parts))
})

Then('App の登録の手順が、案内されない', function (this: World) {
  const unexpected = ['app_create', 'repository access', 'GitHub App installation permissions', 'previous names']
  checkResults(this, result => unexpected.every(part => !JSON.stringify(result).includes(part)))
})

Then('Claude の GitHub App の項目は、返されない', function (this: World) {
  checkResults(this, (result) => {
    const items = result.structuredContent?.items ?? []
    return items.length > 0 && items.every(each => !each.name.includes('Claude GitHub App'))
  })
})
