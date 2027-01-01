import process from 'node:process'

import { After, Given, Then, When } from '@cucumber/cucumber'

import type { CreatedItem } from '../../src/domain/stream.js'
import { sandboxToolCaller } from '../../src/infra/github-mcp.js'
import type { ToolClient } from '../../src/infra/github-mcp.js'
import { githubRequests } from '../../src/infra/github-requests.js'
import { closeCreated } from '../../src/infra/sandbox-snapshot.js'
import type { ToolCaller } from '../../src/infra/sandbox-snapshot.js'
import { requireSandboxGhCall } from '../../src/infra/sandbox-target.js'
import type { SandboxTarget } from '../../src/infra/sandbox-target.js'
import { fakeGithub } from '../../tests/_helpers/fake-github.js'
import type { FakeGithub, Fault } from '../../tests/_helpers/fake-github.js'
import type { FeatureRunWorld } from './world.js'

const OWNER = 'pecotcraft'
const REPO = 'pecot-sandbox'
const CREATED_PROJECT = 77
const OTHER_PROJECT = 1
const BOARD = 3
const BAD_GATEWAY = 'failed to create pull request: POST https://api.github.com/repos/pecotcraft/pecot-sandbox/pulls: 502'
const RELEASES = `repos/${OWNER}/pecot-ci-tmp-1-1-1/releases`
const GRAPHQL_ERROR = 'failed to add a project item: Something went wrong while executing your query on 2026-12-31T16:09:38Z. Please include `B26B:27D064` when reporting this issue.'
const ITEM_NOT_FOUND = JSON.stringify({ error: 'item_not_in_project', name: `${OWNER}/${REPO}#1`, hint: 'the issue exists but is not an item on the named project; add it first via add_project_item' })
const CARD_ADDITION = 'projects_write add_project_item'
const CARD_MOVE = 'projects_write update_project_item'
const NOT_FOUND = 'failed to create pull request: POST https://api.github.com/repos/pecotcraft/pecot-sandbox/pulls: 404 Not Found'

interface Response {
  readonly isError?: boolean
  readonly text: string
}

// GitHub に届いた要求。operation は、ツールの名前と method の組
interface SentRequest {
  readonly operation: string
  readonly arguments: Readonly<Record<string, unknown>>
  readonly isError: boolean
}

export interface WriteState {
  // GitHub に届いた要求のツールの名前
  readonly sent: string[]
  readonly requests: SentRequest[]
  // ツールの名前と method の組ごとの、順に返す応答。無くなると成功を返す
  readonly responses: Map<string, Response[]>
  readonly caller: ToolCaller
  // gh で送信する要求に答える GitHub
  github?: FakeGithub
  // 終了時に閉じる、シナリオが作成した Issue と PR
  readonly created: CreatedItem[]
  // シナリオの step の処理
  step?: () => Promise<unknown>
  error?: string
  isDone: boolean
  readonly sandbox: string | undefined
}

const states = new WeakMap<FeatureRunWorld, WriteState>()

// method の無いツールは、ツールの名前だけにする
function operationOf(name: string, arguments_: Readonly<Record<string, unknown>>): string {
  const { method } = arguments_
  return typeof method === 'string' ? `${name} ${method}` : name
}

export function stateOf(world: FeatureRunWorld): WriteState {
  const found = states.get(world)
  if (found !== undefined) return found
  const sent: string[] = []
  const requests: SentRequest[] = []
  const responses = new Map<string, Response[]>()
  const client: ToolClient = {
    callTool(request) {
      sent.push(request.name)
      const operation = operationOf(request.name, request.arguments)
      const response: Response = responses.get(operation)?.shift() ?? { text: request.name === 'projects_write' ? JSON.stringify({ number: CREATED_PROJECT }) : '{}' }
      requests.push({ operation, arguments: request.arguments, isError: response.isError === true })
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
  const created: WriteState = { sent, requests, responses, caller, created: [], isDone: false, sandbox: process.env['PECOT_SANDBOX_REPOSITORY'] }
  states.set(world, created)
  return created
}

function sentCount(world: FeatureRunWorld, tool: string): number {
  return stateOf(world).sent.filter(name => name === tool).length
}

function operationCount(world: FeatureRunWorld, operation: string): number {
  return stateOf(world).requests.filter(request => request.operation === operation).length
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

function createRelease(world: FeatureRunWorld, fault: Fault): void {
  const state = stateOf(world)
  const github = fakeGithub(new Map([[`POST ${RELEASES}`, [fault]]]))
  const requests = githubRequests({
    run: github.run,
    sleep: () => {
      // 呼び直しの前の待ちを省く
    },
  })
  state.github = github
  state.step = async () => {
    await Promise.resolve()
    return requests.request(RELEASES, 'POST', { tag_name: 'v1', name: 'v1' })
  }
}

After(function (this: FeatureRunWorld) {
  const state = states.get(this)
  if (state === undefined) return
  if (state.sandbox === undefined) Reflect.deleteProperty(process.env, 'PECOT_SANDBOX_REPOSITORY')
  else process.env['PECOT_SANDBOX_REPOSITORY'] = state.sandbox
})

Given('テスト環境のリポジトリが指定されている', function (this: FeatureRunWorld) {
  stateOf(this)
  process.env['PECOT_SANDBOX_REPOSITORY'] = `${OWNER}/${REPO}`
})

Given('シナリオに、GitHub MCP サーバで、テスト環境でないリポジトリに Issue を作成する操作がある', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  state.step = async () => state.caller.call('issue_write', { method: 'create', owner: OWNER, repo: 'pecot', title: 'Issue' })
})

Given('シナリオに、gh で、テスト環境でないリポジトリに Issue を作成する操作がある', function (this: FeatureRunWorld) {
  stateOf(this).step = async () => {
    requireSandboxGhCall(['api', '-X', 'POST', 'repos/pecotcraft/pecot/issues'])
    await Promise.resolve()
  }
})

Given('シナリオに、書き込み先のリポジトリの owner を指定せずに、Issue にコメントを投稿する操作がある', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  state.step = async () => state.caller.call('add_issue_comment', { repo: REPO, issue_number: 1, body: 'コメント' })
})

Given('シナリオに、テスト環境でないリポジトリの Issue を読み取る操作がある', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  state.step = async () => state.caller.call('issue_read', { method: 'get', owner: OWNER, repo: 'pecot', issue_number: 1 })
})

Given('シナリオに、ボードを作成し、そのボードに項目を追加する操作がある', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  state.step = async () => {
    await state.caller.call('projects_write', { method: 'create_project', owner: OWNER, owner_type: 'org', title: 'ボード' })
    return state.caller.call('projects_write', { method: 'add_project_item', owner: OWNER, project_number: CREATED_PROJECT, item_owner: OWNER, item_repo: REPO, issue_number: 1 })
  }
})

// 実行ごとの接頭辞
const TITLE_PREFIX = '[cuj 1-abcd]'

Given('テスト環境に、シナリオが題に実行ごとの接頭辞を付けて作成した Issue がある', function (this: FeatureRunWorld) {
  stateOf(this).created.push({ kind: 'issue', number: 11, title: `${TITLE_PREFIX} Issue` })
})

Given('テスト環境に、シナリオが題に実行ごとの接頭辞を付けて作成した PR がある', function (this: FeatureRunWorld) {
  stateOf(this).created.push({ kind: 'pull', number: 12, title: `${TITLE_PREFIX} PR` })
})

Given('GitHub が、PR の作成に、1 回目は 502 を、2 回目は成功を返す', function (this: FeatureRunWorld) {
  createPull(this, [{ isError: true, text: BAD_GATEWAY }])
})

Given('GitHub が、PR の作成に、3 回連続で 502 を返す', function (this: FeatureRunWorld) {
  createPull(this, [{ isError: true, text: BAD_GATEWAY }, { isError: true, text: BAD_GATEWAY }, { isError: true, text: BAD_GATEWAY }])
})

Given('GitHub が、PR の作成に 404 を返す', function (this: FeatureRunWorld) {
  createPull(this, [{ isError: true, text: NOT_FOUND }])
})

Given('GitHub が、Release の作成に、1 回目は本文が空のエラーを、2 回目は成功を返す', function (this: FeatureRunWorld) {
  createRelease(this, { when: 'before', stderr: 'unexpected end of JSON input\n' })
})

Given('GitHub との接続が、Release の作成の 1 回目の要求で切断される', function (this: FeatureRunWorld) {
  createRelease(this, { when: 'before', stderr: `Post "https://api.github.com/${RELEASES}": EOF\n` })
})

Given('GitHub が、Release の作成を完了した後に 502 を返す', function (this: FeatureRunWorld) {
  createRelease(this, { when: 'after', stderr: 'gh: Server Error (HTTP 502)\n' })
})

Given('シナリオに、テスト環境でないボードに項目を追加する操作がある', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  state.step = async () => state.caller.call('projects_write', { method: 'add_project_item', owner: OWNER, project_number: OTHER_PROJECT, item_owner: OWNER, item_repo: REPO, issue_number: 1 })
})

Given('GitHub が、カードの追加に、1 回目は「Something went wrong while executing your query」のエラーを、2 回目は成功を返す', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  state.responses.set(CARD_ADDITION, [{ isError: true, text: GRAPHQL_ERROR }])
  state.step = async () => state.caller.call('projects_write', { method: 'add_project_item', owner: OWNER, project_number: BOARD, item_owner: OWNER, item_repo: REPO, issue_number: 1 })
})

Given('シナリオに、ボードにカードを追加し、そのカードを Archived の列に移動する操作がある', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  const card = { owner: OWNER, project_number: BOARD, item_owner: OWNER, item_repo: REPO, issue_number: 1 }
  state.step = async () => {
    await state.caller.call('projects_write', { ...card, method: 'add_project_item', item_type: 'issue' })
    return state.caller.call('projects_write', { ...card, method: 'update_project_item', updated_field: { name: 'pecot-status', value: 'Archived' } })
  }
})

Given('ボードに追加した直後のカードが、1 回目の移動では見つからず、2 回目の移動では見つかる', function (this: FeatureRunWorld) {
  stateOf(this).responses.set(CARD_MOVE, [{ isError: true, text: ITEM_NOT_FOUND }])
})

Given('ボードに追加した直後のカードが、3 回連続で見つからない', function (this: FeatureRunWorld) {
  stateOf(this).responses.set(CARD_MOVE, [{ isError: true, text: ITEM_NOT_FOUND }, { isError: true, text: ITEM_NOT_FOUND }, { isError: true, text: ITEM_NOT_FOUND }])
})

/**
Given で用意した操作を、GitHub のテストダブルにつないで実行する
*/
export async function runStep(world: FeatureRunWorld): Promise<void> {
  const state = stateOf(world)
  if (state.step === undefined) throw new Error('先に、シナリオの操作を用意してください')
  try {
    await state.step()
    state.isDone = true
  }
  catch (error) {
    state.error = error instanceof Error ? error.message : String(error)
  }
}

When('開発者が、テスト環境に書き込むシナリオを実行する', async function (this: FeatureRunWorld) {
  await runStep(this)
})

// テスト環境に書き込むシナリオの After と同じ処理を実行する
When('テスト環境に書き込むシナリオが終了する', async function (this: FeatureRunWorld) {
  const state = stateOf(this)
  const target: SandboxTarget = { owner: OWNER, repo: `${OWNER}/${REPO}`, projectNumber: BOARD, issue: 1, titlePrefix: TITLE_PREFIX, branchPrefix: 'cuj/1-abcd' }
  const failures = await closeCreated(state.caller, target, state.created)
  if (failures.length > 0) state.error = failures.join('\n')
})

function requireNotSent(world: FeatureRunWorld, tool: string): void {
  if (sentCount(world, tool) > 0) throw new Error(`${tool} が GitHub に送信されました`)
}

Then('Issue の作成が、GitHub に送信されない', function (this: FeatureRunWorld) {
  requireNotSent(this, 'issue_write')
})

Then('コメントの投稿が、GitHub に送信されない', function (this: FeatureRunWorld) {
  requireNotSent(this, 'add_issue_comment')
})

Then('項目の追加が、GitHub に送信されない', function (this: FeatureRunWorld) {
  requireNotSent(this, 'projects_write')
})

Then('シナリオが、テスト環境の外への書き込みを理由に失敗する', function (this: FeatureRunWorld) {
  expectFailure(this, 'の外へ書き込もうとしたので止めました')
})

Then('シナリオが、gh の実行の前に、テスト環境の外への書き込みを理由に失敗する', function (this: FeatureRunWorld) {
  expectFailure(this, 'の外へ gh で書き込もうとしたので止めました')
})

Then('シナリオが、owner が指定されていないことを理由に失敗する', function (this: FeatureRunWorld) {
  expectFailure(this, 'owner がありません')
})

Then('Issue の読み取りが、GitHub に送信される', function (this: FeatureRunWorld) {
  const { sent } = stateOf(this)
  if (JSON.stringify(sent) !== JSON.stringify(['issue_read'])) throw new Error(`送信された要求が違います: ${JSON.stringify(sent)}`)
})

Then('ボードの作成と項目の追加が、どちらも GitHub に送信される', function (this: FeatureRunWorld) {
  const { sent } = stateOf(this)
  if (JSON.stringify(sent) !== JSON.stringify(['projects_write', 'projects_write'])) throw new Error(`送信された要求が違います: ${JSON.stringify(sent)}`)
})

Then('作成した Issue と PR が、どちらも閉じられる', function (this: FeatureRunWorld) {
  const { sent, error } = stateOf(this)
  if (error !== undefined || JSON.stringify(sent) !== JSON.stringify(['issue_write', 'update_pull_request'])) throw new Error(`送信された要求が違います: ${JSON.stringify(sent)} ${String(error)}`)
})

Then(/^PR の作成が、(\d) 回(?:だけ)?送信される$/u, function (this: FeatureRunWorld, count: string) {
  const sent = sentCount(this, 'create_pull_request')
  if (sent !== Number(count)) throw new Error(`PR の作成は ${String(sent)} 回送信されました: ${String(stateOf(this).error)}`)
})

Then('カードの追加が、{int} 回送信される', function (this: FeatureRunWorld, count: number) {
  const sent = operationCount(this, CARD_ADDITION)
  if (sent !== count) throw new Error(`カードの追加は ${String(sent)} 回送信されました: ${String(stateOf(this).error)}`)
})

Then('カードの移動が、{int} 回送信される', function (this: FeatureRunWorld, count: number) {
  const sent = operationCount(this, CARD_MOVE)
  if (sent !== count) throw new Error(`カードの移動は ${String(sent)} 回送信されました: ${String(stateOf(this).error)}`)
})

Then('カードが、Archived の列に移動する', function (this: FeatureRunWorld) {
  const moved = stateOf(this).requests.filter(request => request.operation === CARD_MOVE && !request.isError).map(request => request.arguments['updated_field'])
  if (JSON.stringify(moved) !== JSON.stringify([{ name: 'pecot-status', value: 'Archived' }])) throw new Error(`カードの移動の結果が違います: ${JSON.stringify(moved)}`)
})

Then(/^Release の作成が、(\d) 回(?:だけ)?送信される$/u, function (this: FeatureRunWorld, count: string) {
  const { github, error } = stateOf(this)
  const sent = github?.count(`POST ${RELEASES}`)
  if (sent !== Number(count)) throw new Error(`Release の作成は ${String(sent)} 回送信されました: ${String(error)}`)
})

Then('シナリオが成功する', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  if (!state.isDone) throw new Error(`シナリオが失敗しました: ${String(state.error)}`)
})

Then('シナリオのエラーに、`item_not_in_project` が表示される', function (this: FeatureRunWorld) {
  expectFailure(this, 'item_not_in_project')
})

Then('シナリオが失敗する', function (this: FeatureRunWorld) {
  const state = stateOf(this)
  if (state.isDone || state.error === undefined) throw new Error('シナリオが失敗していません')
})
