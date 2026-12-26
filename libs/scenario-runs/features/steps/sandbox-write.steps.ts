import process from 'node:process'

import { After, Given, Then, When } from '@cucumber/cucumber'

import type { CreatedItem } from '../../src/domain/stream.js'
import { sandboxToolCaller } from '../../src/infra/github-mcp.js'
import type { ToolClient } from '../../src/infra/github-mcp.js'
import { closeCreated } from '../../src/infra/sandbox-snapshot.js'
import type { ToolCaller } from '../../src/infra/sandbox-snapshot.js'
import { requireSandboxGhCall } from '../../src/infra/sandbox-target.js'
import type { SandboxTarget } from '../../src/infra/sandbox-target.js'
import type { FeatureRunWorld } from './world.js'

const COMMAND = /^pnpm exec nx run [\w-]+:test-features-github$/u
const OWNER = 'pecotcraft'
const REPO = 'pecot-sandbox'
const CREATED_PROJECT = 77
const OTHER_PROJECT = 1
const BAD_GATEWAY = 'failed to create pull request: POST https://api.github.com/repos/pecotcraft/pecot-sandbox/pulls: 502'
const NOT_FOUND = 'failed to create pull request: POST https://api.github.com/repos/pecotcraft/pecot-sandbox/pulls: 404 Not Found'

interface Response {
  readonly isError?: boolean
  readonly text: string
}

interface WriteState {
  // GitHub に届いた要求のツールの名前
  readonly sent: string[]
  // ツールの名前ごとの、順に返す応答。無くなると成功を返す
  readonly responses: Map<string, Response[]>
  readonly caller: ToolCaller
  // シナリオの step の処理
  step?: () => Promise<unknown>
  error?: string
  isDone: boolean
  readonly sandbox: string | undefined
}

const states = new WeakMap<FeatureRunWorld, WriteState>()

function stateOf(world: FeatureRunWorld): WriteState {
  const found = states.get(world)
  if (found !== undefined) return found
  const sent: string[] = []
  const responses = new Map<string, Response[]>()
  const client: ToolClient = {
    callTool(request) {
      sent.push(request.name)
      const response = responses.get(request.name)?.shift() ?? { text: request.name === 'projects_write' ? JSON.stringify({ number: CREATED_PROJECT }) : '{}' }
      return Promise.resolve({ isError: response.isError, content: [{ type: 'text', text: response.text }] })
    },
    async close() {
      await Promise.resolve()
    },
  }
  // 呼び直しの前の待ちを省く
  const caller = sandboxToolCaller(client, async () => {
    await Promise.resolve()
  })
  const created: WriteState = { sent, responses, caller, isDone: false, sandbox: process.env['PECOT_SANDBOX_REPOSITORY'] }
  states.set(world, created)
  return created
}

function sentCount(world: FeatureRunWorld, tool: string): number {
  return stateOf(world).sent.filter(name => name === tool).length
}

function expectFailure(world: FeatureRunWorld, text: string): void {
  const { error } = stateOf(world)
  if (error?.includes(text) !== true) throw new Error(`step のエラーに「${text}」がありません: ${String(error)}`)
}

function createPull(world: FeatureRunWorld, responses: readonly Response[]): void {
  const state = stateOf(world)
  state.responses.set('create_pull_request', [...responses])
  state.step = async () => state.caller.call('create_pull_request', { owner: OWNER, repo: REPO, title: 'PR', head: 'cuj/1', base: 'main' })
}

After(function (this: FeatureRunWorld) {
  const state = states.get(this)
  if (state === undefined) return
  if (state.sandbox === undefined) Reflect.deleteProperty(process.env, 'PECOT_SANDBOX_REPOSITORY')
  else process.env['PECOT_SANDBOX_REPOSITORY'] = state.sandbox
})

Given(/^テスト環境のリポに `([\w-]+\/[\w.-]+)` を指定している$/u, function (this: FeatureRunWorld, repository: string) {
  stateOf(this)
  process.env['PECOT_SANDBOX_REPOSITORY'] = repository
})

Given(/^シナリオの step が、公式の GitHub MCP サーバの `issue_write` で、`pecotcraft\/pecot` に Issue を作成する$/u, function (this: FeatureRunWorld) {
  const state = stateOf(this)
  state.step = async () => state.caller.call('issue_write', { method: 'create', owner: OWNER, repo: 'pecot', title: 'Issue' })
})

Given(/^シナリオの step が、`gh api -X POST repos\/pecotcraft\/pecot\/issues` を実行する$/u, function (this: FeatureRunWorld) {
  stateOf(this).step = async () => {
    requireSandboxGhCall(['api', '-X', 'POST', 'repos/pecotcraft/pecot/issues'])
    await Promise.resolve()
  }
})

Given('シナリオの step が、公式の GitHub MCP サーバの `add_issue_comment` を、owner を指定せずに呼び出す', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  state.step = async () => state.caller.call('add_issue_comment', { repo: REPO, issue_number: 1, body: 'コメント' })
})

Given(/^シナリオの step が、公式の GitHub MCP サーバの `issue_read` で、`pecotcraft\/pecot` の Issue を読み取る$/u, function (this: FeatureRunWorld) {
  const state = stateOf(this)
  state.step = async () => state.caller.call('issue_read', { method: 'get', owner: OWNER, repo: 'pecot', issue_number: 1 })
})

Given('シナリオの step が、公式の GitHub MCP サーバの `projects_write` でボードを作成し、そのボードに項目を追加する', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  state.step = async () => {
    await state.caller.call('projects_write', { method: 'create_project', owner: OWNER, owner_type: 'org', title: 'ボード' })
    return state.caller.call('projects_write', { method: 'add_project_item', owner: OWNER, project_number: CREATED_PROJECT, item_owner: OWNER, item_repo: REPO, issue_number: 1 })
  }
})

Given('テスト環境のリポに、シナリオが題に実行ごとの接頭辞を付けて作成した Issue と PR が 1 件ずつある', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  const target: SandboxTarget = { owner: OWNER, repo: `${OWNER}/${REPO}`, projectNumber: 3, issue: 1, titlePrefix: '[cuj 1-abcd]', branchPrefix: 'cuj/1-abcd' }
  const created: CreatedItem[] = [
    { kind: 'issue', number: 11, title: '[cuj 1-abcd] Issue' },
    { kind: 'pull', number: 12, title: '[cuj 1-abcd] PR' },
  ]
  state.step = async () => {
    const failures = await closeCreated(state.caller, target, created)
    if (failures.length > 0) throw new Error(failures.join('\n'))
  }
})

Given('GitHub が、PR の作成に、1 回目は 502 を、2 回目は成功を返す', function (this: FeatureRunWorld) {
  createPull(this, [{ isError: true, text: BAD_GATEWAY }])
})

Given('GitHub が、PR の作成に、3 回続けて 502 を返す', function (this: FeatureRunWorld) {
  createPull(this, [{ isError: true, text: BAD_GATEWAY }, { isError: true, text: BAD_GATEWAY }, { isError: true, text: BAD_GATEWAY }])
})

Given('GitHub が、PR の作成に 404 を返す', function (this: FeatureRunWorld) {
  createPull(this, [{ isError: true, text: NOT_FOUND }])
})

Given('シナリオの step が、公式の GitHub MCP サーバの `projects_write` で、テスト環境でないボードに項目を追加する', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  state.step = async () => state.caller.call('projects_write', { method: 'add_project_item', owner: OWNER, project_number: OTHER_PROJECT, item_owner: OWNER, item_repo: REPO, issue_number: 1 })
})

// doc string のコマンドの代わりに、Given で用意した step の処理を、GitHub のテストダブルにつないで実行する
When('開発者が次のコマンドで、テスト環境に書き込むシナリオを実行する', async function (this: FeatureRunWorld, command: string) {
  if (!COMMAND.test(command.trim())) throw new Error(`pnpm exec nx run <p>:test-features-github ではありません: ${command}`)
  const state = stateOf(this)
  if (state.step === undefined) throw new Error('先に、シナリオの step を用意してください')
  try {
    await state.step()
    state.isDone = true
  }
  catch (error) {
    state.error = error instanceof Error ? error.message : String(error)
  }
})

Then(/^`(issue_write|add_issue_comment|projects_write)` は GitHub に送られない$/u, function (this: FeatureRunWorld, tool: string) {
  if (sentCount(this, tool) > 0) throw new Error(`${tool} が GitHub に送られました`)
})

Then('step は、テスト環境の外に書き込もうとしたことを表示して失敗する', function (this: FeatureRunWorld) {
  expectFailure(this, 'の外へ書き込もうとしたので止めました')
})

Then('step は、gh を実行する前に、テスト環境の外に書き込もうとしたことを表示して失敗する', function (this: FeatureRunWorld) {
  expectFailure(this, 'の外へ gh で書き込もうとしたので止めました')
})

Then('step は、owner が無いことを表示して失敗する', function (this: FeatureRunWorld) {
  expectFailure(this, 'owner がありません')
})

Then('`issue_read` は GitHub に送られ、step は成功する', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  if (!state.isDone || sentCount(this, 'issue_read') !== 1) throw new Error(`issue_read が送られていないか、step が失敗しました: ${String(state.error)}`)
})

Then('2 つの `projects_write` は、どちらも GitHub に送られる', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  if (!state.isDone || sentCount(this, 'projects_write') !== 2) throw new Error(`projects_write は ${String(sentCount(this, 'projects_write'))} 回送られました: ${String(state.error)}`)
})

Then('Issue と PR を閉じる要求が、1 件ずつ GitHub に送られる', function (this: FeatureRunWorld) {
  const { sent, error } = stateOf(this)
  if (JSON.stringify(sent) !== JSON.stringify(['issue_write', 'update_pull_request'])) throw new Error(`送られた要求が違います: ${JSON.stringify(sent)} ${String(error)}`)
})

Then(/^PR の作成は (\d) 回(?:だけ)?呼び出され、step は(成功|失敗)する$/u, function (this: FeatureRunWorld, count: string, result: string) {
  const state = stateOf(this)
  const sent = sentCount(this, 'create_pull_request')
  if (sent !== Number(count) || state.isDone !== (result === '成功')) throw new Error(`PR の作成は ${String(sent)} 回呼び出され、step は${state.isDone ? '成功' : '失敗'}しました: ${String(state.error)}`)
})
