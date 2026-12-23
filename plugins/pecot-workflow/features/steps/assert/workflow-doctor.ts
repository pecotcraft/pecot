/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは同梱のワークフローと一時のリポだけ */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { After, Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { WORKFLOW_TOOLS } from '../../../cli/src/commands/workflow.js'
import { createMcpServer } from '../../../cli/src/mcp/server.js'

const WORKFLOWS = path.resolve(import.meta.dirname, '../../../cli/workflows')
const MANIFEST = path.resolve(import.meta.dirname, '../../../cli/templates/app/manifest.json')
const NAMES = z.array(z.string())
const PERMISSIONS = z.record(z.string(), z.string())
const SETTING_NAMES = z.object({ secrets: NAMES, variables: NAMES, permissions: PERMISSIONS.optional() })
const ITEM = z.looseObject({ name: z.string(), state: z.string() })
const STRUCTURED = z.looseObject({
  ready: z.boolean().optional(),
  kind: z.string().optional(),
  items: z.array(ITEM).optional(),
  detail: z.string().optional(),
  warnings: z.array(z.string()).optional(),
})
const RESULT = z.looseObject({ isError: z.boolean().optional(), structuredContent: STRUCTURED.optional() })

type Result = z.infer<typeof RESULT>

interface DoctorState {
  directory: string | undefined
  settings: Record<string, unknown>
  results: Map<string, Result>
}

// World は scenario-runs の AssertWorld を共有するので、この step の状態は World ごとの WeakMap で持つ
const STATES = new WeakMap<World, DoctorState>()

function stateOf(world: World): DoctorState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: DoctorState = { directory: undefined, settings: {}, results: new Map() }
  STATES.set(world, created)
  return created
}

function git(directory: string, arguments_: readonly string[]): void {
  execFileSync('git', ['-C', directory, '-c', 'user.name=pecot', '-c', 'user.email=pecot@example.com', ...arguments_], { stdio: 'ignore' })
}

function resultOf(world: World, name: string): Result {
  const found = stateOf(world).results.get(name)
  if (found === undefined) throw new Error(`name が ${name} の workflow_doctor の結果がありません`)
  return found
}

After(function (this: World) {
  const directory = STATES.get(this)?.directory
  if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
})

function createRepository(world: World, files: readonly string[]): void {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'workflow-doctor-'))
  git(directory, ['init', '-q', '-b', 'main'])
  git(directory, ['remote', 'add', 'origin', 'https://github.com/acme/demo.git'])
  mkdirSync(path.join(directory, '.github/workflows'), { recursive: true })
  for (const file of files) writeFileSync(path.join(directory, '.github/workflows', file), readFileSync(path.join(WORKFLOWS, file), 'utf8'))
  stateOf(world).directory = directory
}

// github-ops の workflow-doctor が出す PECOT_RESULT の行の JSON。permissions が無ければ、インストールの権限を含めない
function setSettings(world: World, names: string, permissions?: Readonly<Record<string, string>>): void {
  const parsed = SETTING_NAMES.parse(JSON.parse(names))
  const granted = permissions ?? parsed.permissions
  stateOf(world).settings = {
    ok: true,
    operation: 'workflow-doctor',
    result: {
      secrets: { names: parsed.secrets, complete: true },
      variables: { names: parsed.variables, complete: true },
      workflows: [],
      ...granted !== undefined && { installation: { permissions: granted } },
    },
  }
}

function requireInOrder(label: string, text: string, expected: string): void {
  let from = 0
  const parts = NAMES.parse(JSON.parse(expected))
  for (const part of parts) {
    const found = text.indexOf(part, from)
    if (found === -1) throw new Error(`${label}に、${JSON.stringify(part)} がこの順で記載されていません: ${text}`)
    from = found + part.length
  }
}

Given('リポに、同梱のワークフローと同じ内容の {word} と {word} がある', function (this: World, first: string, second: string) {
  createRepository(this, [first, second])
})

Given('リポに、同梱のワークフローと同じ内容の {word} がある', function (this: World, file: string) {
  createRepository(this, [file])
})

Given('エージェントが github-ops の workflow-doctor で、リポの secret と変数の名前を取得している', function (this: World, names: string) {
  setSettings(this, names)
})

Given('エージェントが github-ops の workflow-doctor で、リポの secret と変数の名前と、App のインストールの権限を取得している', function (this: World, names: string) {
  setSettings(this, names)
})

Given('エージェントが github-ops の workflow-doctor で、リポの secret と変数の名前と、manifest と同じ App のインストールの権限を取得している', function (this: World, names: string) {
  const manifest = z.looseObject({ default_permissions: PERMISSIONS }).parse(JSON.parse(readFileSync(MANIFEST, 'utf8')))
  // GitHub は、どのインストールにも metadata: read を付けて返す
  setSettings(this, names, { ...manifest.default_permissions, metadata: 'read' })
})

When('エージェントが取得した一覧を reads.settings に指定し、次の name ごとに workflow_doctor を 1 回ずつ呼び出す', async function (this: World, names: string) {
  const state = stateOf(this)
  if (state.directory === undefined) throw new Error('リポをまだ用意していません')
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const server = createMcpServer(WORKFLOW_TOOLS)
  const client = new Client({ name: 'workflow-doctor-settings', version: '0.0.0' })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  try {
    const targets = NAMES.parse(JSON.parse(names))
    for (const name of targets) {
      const raw = await client.callTool({ name: 'workflow_doctor', arguments: { name, directory: state.directory, reads: { settings: state.settings } } })
      this.attach(JSON.stringify(raw, undefined, 2), { mediaType: 'application/json', fileName: `workflow_doctor（${name}）の結果` })
      state.results.set(name, RESULT.parse(raw))
    }
  }
  finally {
    await client.close()
    await server.close()
  }
})

Then('どちらの結果も structuredContent の ready が true になる', function (this: World) {
  for (const [name, result] of stateOf(this).results) {
    if (result.isError === true || result.structuredContent?.ready !== true) throw new Error(`name が ${name} の結果の ready が true でありません: ${JSON.stringify(result)}`)
  }
})

Then('どちらの結果も isError が true になり、structuredContent の kind が {word} になる', function (this: World, kind: string) {
  for (const [name, result] of stateOf(this).results) {
    if (result.isError !== true || result.structuredContent?.kind !== kind) throw new Error(`name が ${name} の結果が ${kind} の失敗でありません: ${JSON.stringify(result)}`)
  }
})

Then('{word} の結果の items で、名前に {string} を含む項目の state がすべて {word} になる', function (this: World, name: string, part: string, expected: string) {
  const items = (resultOf(this, name).structuredContent?.items ?? []).filter(each => each.name.includes(part))
  if (items.length === 0 || items.some(each => each.state !== expected)) throw new Error(`name が ${name} の結果で、名前に ${part} を含む項目の state が ${expected} でありません: ${JSON.stringify(items)}`)
})

Then('{word} の結果の structuredContent の ready が true になる', function (this: World, name: string) {
  const result = resultOf(this, name)
  if (result.isError === true || result.structuredContent?.ready !== true) throw new Error(`name が ${name} の結果の ready が true でありません: ${JSON.stringify(result)}`)
})

Then('{word} の結果の isError が true になり、structuredContent の kind が {word} になる', function (this: World, name: string, kind: string) {
  const result = resultOf(this, name)
  if (result.isError !== true || result.structuredContent?.kind !== kind) throw new Error(`name が ${name} の結果が ${kind} の失敗でありません: ${JSON.stringify(result)}`)
})

Then('{word} の結果の structuredContent の detail に、次の文字列がこの順で記載される', function (this: World, name: string, expected: string) {
  requireInOrder(`name が ${name} の結果の detail `, resultOf(this, name).structuredContent?.detail ?? '', expected)
})

Then('どちらの結果の structuredContent の detail にも、次の文字列がこの順で記載される', function (this: World, expected: string) {
  for (const [name, result] of stateOf(this).results) requireInOrder(`name が ${name} の結果の detail `, result.structuredContent?.detail ?? '', expected)
})

Then('{word} の結果の structuredContent の warnings に、次の文字列がこの順で記載される', function (this: World, name: string, expected: string) {
  requireInOrder(`name が ${name} の結果の warnings `, (resultOf(this, name).structuredContent?.warnings ?? []).join('\n'), expected)
})

Then('{word} の結果に、次の文字列がどれも記載されない', function (this: World, name: string, unexpected: string) {
  const text = JSON.stringify(resultOf(this, name))
  const found = NAMES.parse(JSON.parse(unexpected)).filter(part => text.includes(part))
  if (found.length > 0) throw new Error(`name が ${name} の結果に、${found.join('、')} が記載されています: ${text}`)
})
