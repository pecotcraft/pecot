/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'

export type ToolCallResult = Readonly<Record<string, unknown>>
export type OnProgress = (progress: { readonly message?: string | undefined }) => void
// onProgress を渡すと、クライアントが progressToken を付けて呼び出す
type CallTool = (name: string, input: Readonly<Record<string, unknown>>, onProgress?: OnProgress) => Promise<ToolCallResult>

const callers = new WeakMap<AssertWorld, CallTool>()
const results = new WeakMap<AssertWorld, ToolCallResult>()
const calledTools = new WeakMap<AssertWorld, string>()
const notices = new WeakMap<AssertWorld, readonly string[]>()

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
When の step がツールを呼び出す方法を、Given の step が決める
*/
export function useCaller(world: AssertWorld, call: CallTool): void {
  callers.set(world, call)
}

export function recordResult(world: AssertWorld, name: string, result: ToolCallResult): void {
  results.set(world, result)
  calledTools.set(world, name)
  world.attach(JSON.stringify(result, undefined, 2), { mediaType: 'application/json', fileName: `${name} の結果` })
}

export function resultOf(world: AssertWorld): ToolCallResult {
  const result = results.get(world)
  if (result === undefined) throw new Error('先に When でツールを呼び出してください')
  return result
}

/**
最後に結果を記録したツールの名前
*/
export function toolOf(world: AssertWorld): string {
  const name = calledTools.get(world)
  if (name === undefined) throw new Error('先に When でツールを呼び出してください')
  return name
}

export function structuredOf(world: AssertWorld): Readonly<Record<string, unknown>> {
  const structured = resultOf(world)['structuredContent']
  if (!isRecord(structured)) throw new Error('structuredContent がありません')
  return structured
}

/**
呼び出しの間に届いた、進捗の通知の文
*/
export function noticesOf(world: AssertWorld): readonly string[] {
  const received = notices.get(world)
  if (received === undefined) throw new Error('先に When で progressToken を指定してツールを呼び出してください')
  return received
}

export function parseInput(block: string): Readonly<Record<string, unknown>> {
  const input: unknown = JSON.parse(block)
  if (!isRecord(input)) throw new TypeError(`入力が JSON のオブジェクトではありません: ${block}`)
  return input
}

/**
Given の step が決めた方法でツールを呼び出す。結果は記録しない
*/
export async function callTool(world: AssertWorld, name: string, input: Readonly<Record<string, unknown>>, onProgress?: OnProgress): Promise<ToolCallResult> {
  const call = callers.get(world)
  if (call === undefined) throw new Error('MCP サーバに接続する Given がありません')
  return await call(name, input, onProgress)
}

/**
Given の step が決めた方法でツールを呼び出し、結果を記録する
*/
export async function invokeTool(world: AssertWorld, name: string, input: Readonly<Record<string, unknown>>): Promise<void> {
  recordResult(world, name, await callTool(world, name, input))
}

When(/^エージェントが(?:同じ接続で)? ?`([^`]+)` を次の入力で呼び出す$/, async function (this: AssertWorld, name: string, block: string) {
  await invokeTool(this, name, parseInput(block))
})

When(/^エージェントが、`progressToken` を指定して、`([^`]+)` を次の入力で呼び出す$/, async function (this: AssertWorld, name: string, block: string) {
  const received: string[] = []
  recordResult(this, name, await callTool(this, name, parseInput(block), ({ message = '' }) => {
    received.push(message)
  }))
  notices.set(this, received)
  this.attach(received.join('\n'), { mediaType: 'text/plain', fileName: '進捗の通知' })
})

Then(/^結果の `isError` が `true`、`kind` が `([^`]+)` になる$/, function (this: AssertWorld, kind: string) {
  assert.deepEqual({ isError: resultOf(this)['isError'], kind: structuredOf(this)['kind'] }, { isError: true, kind })
})
