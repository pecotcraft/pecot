/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは同梱のワークフローと一時のリポだけ */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { After, Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { readTemplateVersion } from '../../../../../libs/workflow-core/src/domain/workflow-template.js'
import { tool } from '../../../cli/src/commands/workflow-doctor.js'
import { createMcpServer } from '../../../cli/src/mcp/server.js'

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

interface DoctorState {
  directory: string | undefined
  // 作業中のブランチのファイルの版と、既定のブランチのファイルの版。同梱の版との差で持つ
  readonly working: Map<string, number>
  readonly released: Map<string, number>
  readonly secrets: string[]
  readonly variables: string[]
  // App のインストールの権限と、読めなかった理由。どちらも無ければ、結果に App の権限の項目が無い
  permissions: Readonly<Record<string, string>> | undefined
  installationError: string | undefined
  // github-ops の workflow-doctor を実行したか
  isRead: boolean
  results: Map<string, Result>
}

const GITHUB_OPS = 'pecot-github-ops.yml'
const VERSION_MARKER = /^(# pecot-workflow-template: \S+) (\d+)/u

// World は scenario-runs の AssertWorld を共有するので、この step の状態は World ごとの WeakMap で持つ
const STATES = new WeakMap<World, DoctorState>()

function stateOf(world: World): DoctorState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: DoctorState = {
    directory: undefined,
    working: new Map(),
    released: new Map([[GITHUB_OPS, 0]]),
    secrets: [],
    variables: [],
    permissions: manifestPermissions(),
    installationError: undefined,
    isRead: true,
    results: new Map(),
  }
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

// 同梱のファイルの版を offset だけ変えた内容
function workflowText(file: string, offset: number): string {
  const bundled = readFileSync(path.join(WORKFLOWS, file), 'utf8')
  return bundled.replace(VERSION_MARKER, (_match, head: string, version: string) => `${head} ${String(Number(version) + offset)}`)
}

function createRepository(world: World): string {
  const state = stateOf(world)
  const directory = mkdtempSync(path.join(os.tmpdir(), 'workflow-doctor-'))
  state.directory = directory
  git(directory, ['init', '-q', '-b', 'main'])
  git(directory, ['remote', 'add', 'origin', 'https://github.com/acme/demo.git'])
  mkdirSync(path.join(directory, '.github/workflows'), { recursive: true })
  for (const [file, offset] of state.working) writeFileSync(path.join(directory, '.github/workflows', file), workflowText(file, offset))
  return directory
}

// 既定のブランチにあるファイルは、そこから作成した作業中のブランチにもある
function release(world: World, file: string, offset = 0): void {
  const { working, released } = stateOf(world)
  working.set(file, offset)
  released.set(file, offset)
}

function requireAbsent(files: ReadonlyMap<string, number>, file: string): void {
  if (files.has(file)) throw new Error(`${file} があります`)
}

function releasedWorkflow(world: World, file: string): Record<string, unknown> {
  const offset = stateOf(world).released.get(file)
  if (offset === undefined) return { path: `.github/workflows/${file}`, present: false }
  const version = readTemplateVersion(workflowText(file, offset))
  return { path: `.github/workflows/${file}`, present: true, template: version?.name, version: version?.version }
}

// github-ops の workflow-doctor が出す PECOT_RESULT の行の JSON
function settingsOf(world: World): Record<string, unknown> {
  const state = stateOf(world)
  return {
    ok: true,
    operation: 'workflow-doctor',
    result: {
      secrets: { names: state.secrets, complete: true },
      variables: { names: state.variables, complete: true },
      workflows: ['pecot-board-sync.yml', 'pecot-review.yml', 'pecot-handoff.yml', GITHUB_OPS].map(file => releasedWorkflow(world, file)),
      ...state.permissions !== undefined && { installation: { permissions: state.permissions } },
      ...state.installationError !== undefined && { installation_error: state.installationError },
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

Given('既定のブランチに、`{word}.yml` がある', function (this: World, name: string) {
  release(this, `${name}.yml`)
})

Given('既定のブランチに、`{word}.yml` と `{word}.yml` がある', function (this: World, first: string, second: string) {
  release(this, `${first}.yml`)
  release(this, `${second}.yml`)
})

Given(/^作業中のブランチに、`([\w-]+\.yml)` がある$/u, function (this: World, file: string) {
  stateOf(this).working.set(file, 0)
})

// github-ops のファイルが既定のブランチに無いと、github-ops を起動できず、設定を読み取れない
Given(/^既定のブランチに、`([\w-]+\.yml)` が無い$/u, function (this: World, file: string) {
  const state = stateOf(this)
  if (file === GITHUB_OPS) {
    state.released.delete(file)
    state.isRead = false
  }
  requireAbsent(state.released, file)
})

Given(/^リポジトリのどのブランチにも、`([\w-]+\.yml)` が無い$/u, function (this: World, file: string) {
  const state = stateOf(this)
  if (file === GITHUB_OPS) {
    state.released.delete(file)
    state.isRead = false
  }
  requireAbsent(state.released, file)
  requireAbsent(state.working, file)
})

Given('既定のブランチの `pecot-handoff.yml` が、プラグインの版の 1 つ前の版になっている', function (this: World) {
  release(this, 'pecot-handoff.yml', -1)
})

Given('既定のブランチに、App の権限を読み取らない以前の版の `pecot-github-ops.yml` がある', function (this: World) {
  release(this, GITHUB_OPS, -1)
  stateOf(this).permissions = undefined
})

Given('エージェントが、secret と variable の登録を読み取っていない', function (this: World) {
  stateOf(this).isRead = false
})

function register(world: World, prefix: string): void {
  const { secrets, variables } = stateOf(world)
  secrets.push(`${prefix}PRIVATE_KEY`)
  variables.push(`${prefix}CLIENT_ID`)
}

Given('App の鍵が、`PECOT_WORKFLOW_APP_*` の名前で登録されている', function (this: World) {
  register(this, 'PECOT_WORKFLOW_APP_')
})

Given('App の鍵が、前の名前の `PECOT_AGENT_APP_*` だけで登録されている', function (this: World) {
  register(this, 'PECOT_AGENT_APP_')
})

Given('App の鍵が、`PECOT_WORKFLOW_APP_*` と、前の名前の `PECOT_AGENT_APP_*` の両方で登録されている', function (this: World) {
  register(this, 'PECOT_WORKFLOW_APP_')
  register(this, 'PECOT_AGENT_APP_')
})

const REGISTRATIONS: Readonly<Record<string, readonly ['secrets' | 'variables', string]>> = {
  '`PECOT_WORKFLOW_APP_CLIENT_ID` が、登録されている': ['variables', 'PECOT_WORKFLOW_APP_CLIENT_ID'],
  'App の代わりに PAT を使用する variable `PECOT_BOARD_SYNC_USE_PAT` が、登録されている': ['variables', 'PECOT_BOARD_SYNC_USE_PAT'],
  '`CLAUDE_CODE_OAUTH_TOKEN` が、登録されている': ['secrets', 'CLAUDE_CODE_OAUTH_TOKEN'],
}

for (const [sentence, [list, name]] of Object.entries(REGISTRATIONS)) {
  Given(sentence, function (this: World) {
    const { secrets, variables } = stateOf(this)
    const names = list === 'secrets' ? secrets : variables
    names.push(name)
  })
}

Given('ボードの同期で App の代わりに使用する PAT が、登録されている', function (this: World) {
  const { secrets, variables } = stateOf(this)
  secrets.push('PECOT_BOARD_SYNC_TOKEN')
  variables.push('PECOT_BOARD_SYNC_USE_PAT')
})

// 登録が無いことを述べる文ごとの、登録されていない名前の先頭
const UNREGISTERED: Readonly<Record<string, readonly string[]>> = {
  'App の鍵が、登録されていない': ['PECOT_WORKFLOW_APP_', 'PECOT_AGENT_APP_', 'PECOT_BOARD_SYNC_APP_'],
  'App の鍵と PAT が、どちらも登録されていない': ['PECOT_WORKFLOW_APP_', 'PECOT_AGENT_APP_', 'PECOT_BOARD_SYNC_'],
  '`PECOT_WORKFLOW_APP_PRIVATE_KEY` が、登録されていない': ['PECOT_WORKFLOW_APP_PRIVATE_KEY'],
  'PAT の secret `PECOT_BOARD_SYNC_TOKEN` が、登録されていない': ['PECOT_BOARD_SYNC_TOKEN'],
  'Claude の認証の secret と variable が、1 つも登録されていない': ['CLAUDE_CODE_OAUTH_TOKEN', 'PECOT_AGENT_ANTHROPIC_'],
}

for (const [sentence, prefixes] of Object.entries(UNREGISTERED)) {
  Given(sentence, function (this: World) {
    const { secrets, variables } = stateOf(this)
    const registered = [...secrets, ...variables].filter(name => prefixes.some(prefix => name.startsWith(prefix)))
    if (registered.length > 0) throw new Error(`登録されています: ${registered.join(', ')}`)
  })
}

Given('App のインストールに、ワークフローに必要な権限がすべてある', function (this: World) {
  stateOf(this).permissions = manifestPermissions()
})

Given('App のインストールの権限に、`secrets` が無い', function (this: World) {
  stateOf(this).permissions = Object.fromEntries(Object.entries(manifestPermissions()).filter(([name]) => name !== 'secrets'))
})

Given('App のインストールの `contents` の権限が、`read` になっている', function (this: World) {
  stateOf(this).permissions = { ...manifestPermissions(), contents: 'read' }
})

Given('App が、リポジトリにインストールされていない', function (this: World) {
  const state = stateOf(this)
  state.permissions = undefined
  state.installationError = 'not found: /repos/acme/demo/installation'
})

// 依頼の文のワークフローの名前と、workflow_doctor に渡す名前
const WORKFLOW_NAMES = new Map([['ボードの同期', 'board-sync'], ['自動レビュー', 'review'], ['引き継ぎ', 'handoff']])

When(/^エージェントが、(github-ops |ボードの同期|自動レビュー|引き継ぎ|github-ops とボードの同期)に必要な設定を確認する$/u, async function (this: World, targets: string) {
  const state = stateOf(this)
  const directory = createRepository(this)
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const server = createMcpServer([tool])
  const client = new Client({ name: 'workflow-doctor-settings', version: '0.0.0' })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  try {
    for (const target of targets.trim().split(/(?<=github-ops) と/u)) {
      const name = WORKFLOW_NAMES.get(target) ?? target
      const raw = await client.callTool({ name: 'workflow_doctor', arguments: { name, directory, ...state.isRead && { reads: { settings: settingsOf(this) } } } })
      this.attach(JSON.stringify(raw, undefined, 2), { mediaType: 'application/json', fileName: `workflow_doctor（${name}）の結果` })
      state.results.set(name, RESULT.parse(raw))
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

Then('必要な設定が、すべてあると判定されない', function (this: World) {
  checkResults(this, result => result.isError === true && result.structuredContent?.ready === false)
})

const REVIEW = '.github/workflows/pecot-review.yml'
const HANDOFF_VERSION = 'workflow template handoff'
const CLIENT_ID = 'variable PECOT_WORKFLOW_APP_CLIENT_ID'
const PRIVATE_KEY = 'secret PECOT_WORKFLOW_APP_PRIVATE_KEY'
const CLAUDE_AUTHENTICATION = 'secret CLAUDE_CODE_OAUTH_TOKEN or variables PECOT_AGENT_ANTHROPIC_*'
const APP_PERMISSIONS = 'GitHub App installation permissions'

// 判定の文ごとの、その state の項目の名前。文に「だけ」があれば、ほかの項目が無いことも確かめる
const ITEMS: Readonly<Record<string, readonly [string, readonly string[]]>> = {
  '`pecot-review.yml` が、不足していると判定される': ['missing', [REVIEW]],
  '`pecot-handoff.yml` の更新が必要と判定される': ['outdated', [HANDOFF_VERSION]],
  '`CLAUDE_CODE_OAUTH_TOKEN` か、Claude Platform の認証の variable 4 つが、不足していると判定される': ['missing', [CLAUDE_AUTHENTICATION]],
  '`PECOT_WORKFLOW_APP_CLIENT_ID` と `PECOT_WORKFLOW_APP_PRIVATE_KEY` が、不足していると判定される': ['missing', [CLIENT_ID, PRIVATE_KEY]],
  '`PECOT_WORKFLOW_APP_PRIVATE_KEY` だけが、不足していると判定される': ['missing', [PRIVATE_KEY]],
  '`PECOT_WORKFLOW_APP_*` が、不足していると判定される': ['missing', [CLIENT_ID, PRIVATE_KEY]],
  'App の鍵か PAT が、不足していると判定される': ['missing', [`${CLIENT_ID} and ${PRIVATE_KEY}, or variable PECOT_BOARD_SYNC_USE_PAT and secret PECOT_BOARD_SYNC_TOKEN`]],
  '`PECOT_BOARD_SYNC_TOKEN` が、不足していると判定される': ['missing', ['secret PECOT_BOARD_SYNC_TOKEN']],
}

for (const [sentence, [state, names]] of Object.entries(ITEMS)) {
  Then(sentence, function (this: World) {
    checkResults(this, (result) => {
      const found = (result.structuredContent?.items ?? []).filter(each => each.state === state).map(each => each.name)
      return names.every(name => found.includes(name)) && (!sentence.includes('だけが') || found.length === names.length)
    })
  })
}

// 確認できない項目は、ほかの項目と一緒に返る
const UNCHECKED: Readonly<Record<string, string>> = {
  'Claude の認証が、確認できないと判定される': CLAUDE_AUTHENTICATION,
  'App の権限が、確認できないと判定される': APP_PERMISSIONS,
}

for (const [sentence, name] of Object.entries(UNCHECKED)) {
  Then(sentence, function (this: World) {
    checkResults(this, result => (result.structuredContent?.items ?? []).some(each => each.name === name && each.state === 'skipped'))
  })
}

const MISSING_SECRETS = 'secrets: needs read, not granted'
const MERGE = 'merge it into the default branch'
const APP_CREATE_CALL = 'call app_create with repos: ["acme/demo"]'
const APP_CREATE_STEP = `when the organization does not have them, ${APP_CREATE_CALL}`
const RENAMED = [
  'variable PECOT_AGENT_APP_CLIENT_ID -> PECOT_WORKFLOW_APP_CLIENT_ID',
  'secret PECOT_AGENT_APP_PRIVATE_KEY -> PECOT_WORKFLOW_APP_PRIVATE_KEY',
]

// 案内の文ごとの、detail にこの順で記載される語句
const DETAILS: Readonly<Record<string, readonly string[]>> = {
  '`pecot-review.yml` を作成し、既定のブランチにマージする手順が案内される': [REVIEW, 'call workflow_install with name: "review"', MERGE],
  '作業中のブランチの `pecot-review.yml` を、既定のブランチにマージするように案内される': [`the working tree has ${REVIEW}`, MERGE],
  '`pecot-handoff.yml` を更新し、既定のブランチにマージする手順が案内される': ['.github/workflows/pecot-handoff.yml', 'call workflow_install with name: "handoff", force: true', MERGE],
  'Claude Code のトークンを作成し、`CLAUDE_CODE_OAUTH_TOKEN` に登録する手順が案内される': ['claude setup-token', 'secret CLAUDE_CODE_OAUTH_TOKEN'],
  '登録済みの App の設定画面で秘密鍵を作成し、`PECOT_WORKFLOW_APP_PRIVATE_KEY` に登録する手順が案内される': ['settings page of the GitHub App', 'generate a private key', PRIVATE_KEY],
  'App を作成して、鍵を登録する手順が案内される': [CLIENT_ID, PRIVATE_KEY, APP_CREATE_STEP],
  'ボードの owner が個人のアカウントか、リポジトリの owner と異なる場合の手順として、PAT の登録が案内される': ['when the owner of the board is a personal account or differs from the owner of this repository', 'set variable PECOT_BOARD_SYNC_USE_PAT to true', 'secret PECOT_BOARD_SYNC_TOKEN'],
  '`PECOT_BOARD_SYNC_TOKEN` に PAT を登録するか、App を使用するために `PECOT_BOARD_SYNC_USE_PAT` を削除するように案内される': ['secret PECOT_BOARD_SYNC_TOKEN', 'to use the GitHub App instead, delete variable PECOT_BOARD_SYNC_USE_PAT'],
  '不足している権限として、`secrets` の `read` が返される': [MISSING_SECRETS],
  'App の設定画面で権限を追加し、権限の更新を承認する手順が案内される': [MISSING_SECRETS, 'Permissions & events', 'GitHub Apps', 'approve the permission update'],
  '`contents` の権限を、`read` から `write` に変更する案内が返される': ['contents: needs write, granted read'],
  '前の名前の `PECOT_AGENT_APP_*` と、移行先の `PECOT_WORKFLOW_APP_*` の名前が返される': RENAMED,
  '`PECOT_WORKFLOW_APP_*` に移行し、前の名前の鍵を削除する手順が案内される': [...RENAMED, APP_CREATE_CALL, 'workflow_install with name: "github-ops"', 'workflow_install with name: "board-sync"', 'no other repository uses the previous names', 'delete'],
  '組織に鍵がある場合の手順として、鍵の公開先へのリポジトリの追加が案内される': ['when the organization already has them, add this repository to their repository access'],
  '組織に鍵が無い場合の手順として、App の作成が案内される': ['add this repository to their repository access', APP_CREATE_STEP],
  'github-ops を既定のブランチで実行し、secret と variable の登録を読み取るように案内される': ['start pecot-github-ops.yml with actions_run_trigger', 'the default branch as ref', 'operation workflow-doctor', 'reads.settings'],
  '`pecot-github-ops.yml` を作成し、既定のブランチにマージする手順が案内される': ['call workflow_install with name: "github-ops"', MERGE, 'actions_run_trigger'],
  '`pecot-github-ops.yml` を既定のブランチへマージした後に、secret と variable の登録を読み取るように案内される': [`when the default branch does not have pecot-github-ops.yml, ${MERGE} first`, 'then start pecot-github-ops.yml with actions_run_trigger'],
  'App がリポジトリにインストールされているかと、登録した Client ID と秘密鍵が同じ App のものかを確認するように案内される': ['not found: /repos/acme/demo/installation', 'check that the GitHub App is installed on this repository', 'the Client ID and the private key belong to the same App'],
  '`pecot-github-ops.yml` を更新し、App の権限を読み取るように案内される': ['call workflow_install with name: "github-ops", force: true', MERGE, 'actions_run_trigger'],
}

for (const [sentence, parts] of Object.entries(DETAILS)) {
  Then(sentence, function (this: World) {
    checkResults(this, result => isInOrder(result.structuredContent?.detail ?? '', parts))
  })
}

Then('使用されない `PECOT_AGENT_APP_*` の名前と、その鍵を削除する手順が返される', function (this: World) {
  const parts = ['variable PECOT_AGENT_APP_CLIENT_ID', 'secret PECOT_AGENT_APP_PRIVATE_KEY', 'the bundled workflows do not read them', 'no other repository uses them', 'delete']
  checkResults(this, result => isInOrder((result.structuredContent?.warnings ?? []).join('\n'), parts))
})

// 結果に含まれないことを述べる文ごとの、結果に無い語句
const ABSENT: Readonly<Record<string, readonly string[]>> = {
  'App の作成が、案内されない': ['app_create'],
  'App の登録の手順が、案内されない': ['app_create', 'repository access', APP_PERMISSIONS, 'previous names'],
  'App の項目が、返されない': ['PECOT_WORKFLOW_APP_', APP_PERMISSIONS],
}

for (const [sentence, unexpected] of Object.entries(ABSENT)) {
  Then(sentence, function (this: World) {
    checkResults(this, result => unexpected.every(part => !JSON.stringify(result).includes(part)))
  })
}
