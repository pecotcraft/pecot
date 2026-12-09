import { Given, Then, When } from '@cucumber/cucumber'

import { missingServerTools } from '../../../src/domain/server-tools.js'

const PLUGIN = 'pecot-w'
const SERVER = 'pecot-workflow'
const TAG_PATTERN = 'pecot-workflow-v{version}'
// 作業ツリーの定義書を、git show の ref と同じ名前で表のキーにする
const WORKTREE = 'HEAD'

/**
1 つの Scenario の間に持つ、ref ごとの定義書・system/init の tools・確かめの結果
*/
interface ServerToolsState {
  readonly definitions: Map<string, readonly string[]>
  tools: readonly string[]
  missing: readonly string[] | undefined
  error: string | undefined
}

const states = new WeakMap<object, ServerToolsState>()

function stateOf(world: object): ServerToolsState {
  const found = states.get(world)
  if (found !== undefined) return found
  const created: ServerToolsState = { definitions: new Map(), tools: [], missing: undefined, error: undefined }
  states.set(world, created)
  return created
}

function names(list: string): string[] {
  return list.split('・').map(name => name.trim())
}

function definitionOf(tools: readonly string[]): unknown {
  return { entries: tools.map(tool => ({ surfaces: { mcp: { tool } } })) }
}

Given('版 {word} の定義書に、pecot-workflow のツールが {word} の {int} つ並ぶ', function (this: object, version: string, list: string, count: number) {
  const tools = names(list)
  if (tools.length !== count) throw new Error(`ツールの数が ${String(count)} でありません: ${list}`)
  stateOf(this).definitions.set(TAG_PATTERN.replace('{version}', () => version), tools)
})

Given('作業ツリーの定義書に、pecot-workflow のツールが {word} の {int} つ並ぶ', function (this: object, list: string, count: number) {
  const tools = names(list)
  if (tools.length !== count) throw new Error(`ツールの数が ${String(count)} でありません: ${list}`)
  stateOf(this).definitions.set(WORKTREE, tools)
})

Given(/^system\/init の tools に、pecot-workflow の (\S+) (?:だけ)?が並ぶ$/, function (this: object, list: string) {
  stateOf(this).tools = names(list).map(name => `mcp__plugin_pecot-w_pecot-workflow__${name}`)
})

When('サーバの接続の確かめの step が、次の plugins の項目を持つ system\\/init を読む', function (this: object, block: string) {
  const state = stateOf(this)
  const plugin: unknown = JSON.parse(block)
  const init = { type: 'system', subtype: 'init', plugins: [plugin], tools: state.tools }
  const readDefinition = (reference: string): unknown => {
    const tools = state.definitions.get(reference)
    if (tools === undefined) throw new Error(`${reference} の定義書がありません`)
    return definitionOf(tools)
  }
  try {
    state.missing = missingServerTools(init, { plugin: PLUGIN, server: SERVER, tagPattern: TAG_PATTERN, readDefinition }).missing
  }
  catch (error) {
    state.error = error instanceof Error ? error.message : String(error)
  }
})

Then('step が成功する', function (this: object) {
  const { missing, error } = stateOf(this)
  if (error !== undefined) throw new Error(`確かめが失敗しました: ${error}`)
  if (missing === undefined || missing.length > 0) throw new Error(`欠けたツールがあります: ${missing?.join(', ') ?? '結果なし'}`)
})

Then('step が失敗し、欠けたツールに {word} が並ぶ', function (this: object, tool: string) {
  const { missing = [], error = 'なし' } = stateOf(this)
  if (!missing.includes(tool)) {
    throw new Error(`欠けたツールに ${tool} が並びません: 欠けたツール ${missing.join(', ') || 'なし'}、失敗 ${error}`)
  }
})
