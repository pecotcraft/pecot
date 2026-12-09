/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの plugins の下の plugin.json */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { missingServerTools } from '../../../src/domain/server-tools.js'
import { serverToolsOptions } from '../../../src/infra/released-definition.js'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..')
// 作業ツリーの定義書を、git show の ref と同じ名前で表のキーにする
const WORKTREE = 'HEAD'

/**
1 つの Scenario の間に持つ、サーバの名前・ref ごとの定義書・system/init の tools・確かめの結果
*/
interface ServerToolsState {
  server: string | undefined
  readonly versions: Map<string, readonly string[]>
  worktree: readonly string[] | undefined
  tools: readonly string[]
  missing: readonly string[] | undefined
  error: string | undefined
}

const states = new WeakMap<object, ServerToolsState>()

function stateOf(world: object): ServerToolsState {
  const found = states.get(world)
  if (found !== undefined) return found
  const created: ServerToolsState = { server: undefined, versions: new Map(), worktree: undefined, tools: [], missing: undefined, error: undefined }
  states.set(world, created)
  return created
}

function names(list: string): string[] {
  return list.split('・').map(name => name.trim())
}

function counted(list: string, count: number): string[] {
  const tools = names(list)
  if (tools.length !== count) throw new Error(`ツールの数が ${String(count)} でありません: ${list}`)
  return tools
}

function definitionOf(tools: readonly string[]): unknown {
  return { entries: tools.map(tool => ({ surfaces: { mcp: { tool } } })) }
}

function sameServer(current: string | undefined, server: string): string {
  if (current !== undefined && current !== server) throw new Error(`1 つの Scenario に 2 つのサーバがあります: ${current}・${server}`)
  return server
}

// プラグインのツールの名前の <プラグイン> は、作業ツリーの plugin.json の name
function pluginName(server: string): string {
  const manifest: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, 'plugins', server, '.claude-plugin', 'plugin.json'), 'utf8'))
  const name = typeof manifest === 'object' && manifest !== null && 'name' in manifest ? manifest.name : undefined
  if (typeof name !== 'string') throw new TypeError(`plugins/${server}/.claude-plugin/plugin.json に name がありません`)
  return name
}

Given('版 {word} の定義書に、{word} のツールが {word} の {int} つ並ぶ', function (this: object, version: string, server: string, list: string, count: number) {
  const state = stateOf(this)
  state.server = sameServer(state.server, server)
  state.versions.set(version, counted(list, count))
})

Given('作業ツリーの定義書に、{word} のツールが {word} の {int} つ並ぶ', function (this: object, server: string, list: string, count: number) {
  const state = stateOf(this)
  state.server = sameServer(state.server, server)
  state.worktree = counted(list, count)
})

Given(/^system\/init の tools に、(\S+) の (\S+) (?:だけ)?が並ぶ$/, function (this: object, server: string, list: string) {
  const state = stateOf(this)
  state.server = sameServer(state.server, server)
  const plugin = pluginName(server)
  state.tools = names(list).map(name => `mcp__plugin_${plugin}_${server}__${name}`)
})

When('サーバの接続の確かめの step が、次の plugins の項目を持つ system\\/init を読む', function (this: object, block: string) {
  const state = stateOf(this)
  const plugin: unknown = JSON.parse(block)
  const init = { type: 'system', subtype: 'init', plugins: [plugin], tools: state.tools }
  try {
    if (state.server === undefined) throw new Error('サーバの名前を Given で受けていません')
    const options = serverToolsOptions(REPO_ROOT, state.server)
    // 版のタグの ref は、作業ツリーの nx.json のタグの形から作る。形を取り違えると表に無い ref を読んで失敗する
    const tags = new Map<string, readonly string[]>()
    for (const [version, tools] of state.versions) tags.set(options.tagPattern.replace('{version}', () => version), tools)
    const readDefinition = (reference: string): unknown => {
      const tools = reference === WORKTREE ? state.worktree : tags.get(reference)
      if (tools === undefined) throw new Error(`${reference} の定義書がありません`)
      return definitionOf(tools)
    }
    state.missing = missingServerTools(init, { ...options, readDefinition }).missing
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
