/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'

export type ToolCallResult = Readonly<Record<string, unknown>>
type CallTool = (name: string, input: Readonly<Record<string, unknown>>) => Promise<ToolCallResult>

const callers = new WeakMap<AssertWorld, CallTool>()
const results = new WeakMap<AssertWorld, ToolCallResult>()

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
  world.attach(JSON.stringify(result, undefined, 2), { mediaType: 'application/json', fileName: `${name} の結果` })
}

export function resultOf(world: AssertWorld): ToolCallResult {
  const result = results.get(world)
  if (result === undefined) throw new Error('先に When でツールを呼び出してください')
  return result
}

export function structuredOf(world: AssertWorld): Readonly<Record<string, unknown>> {
  const structured = resultOf(world)['structuredContent']
  if (!isRecord(structured)) throw new Error('structuredContent がありません')
  return structured
}

export function parseInput(block: string): Readonly<Record<string, unknown>> {
  const input: unknown = JSON.parse(block)
  if (!isRecord(input)) throw new TypeError(`入力が JSON のオブジェクトではありません: ${block}`)
  return input
}

/**
Given の step が決めた方法でツールを呼び出す。結果は記録しない
*/
export async function callTool(world: AssertWorld, name: string, input: Readonly<Record<string, unknown>>): Promise<ToolCallResult> {
  const call = callers.get(world)
  if (call === undefined) throw new Error('MCP サーバに接続する Given がありません')
  return await call(name, input)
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

Then(/^結果の `isError` が `true`、`kind` が `([^`]+)` になる$/, function (this: AssertWorld, kind: string) {
  assert.deepEqual({ isError: resultOf(this)['isError'], kind: structuredOf(this)['kind'] }, { isError: true, kind })
})
