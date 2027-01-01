/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { callsOf, lastCallOf, resultOf, sessionOf, structuredOf, type ToolCall } from './session.js'

/**
structuredContent の中の値。path は `QueryExecution.Status.State` のように、キーを `.` でつないだもの
*/
export function structuredValue(world: AssertWorld, path: string): unknown {
  let value: unknown = structuredOf(lastCallOf(sessionOf(world)))
  for (const key of path.split('.')) value = isRecord(value) ? Reflect.get(value, key) : undefined
  return value
}

/**
structuredContent の中の、オブジェクトの配列
*/
export function structuredRecords(world: AssertWorld, path: string): readonly Readonly<Record<string, unknown>>[] {
  const value = structuredValue(world, path)
  assert.ok(Array.isArray(value), `${path} が配列になりません: ${JSON.stringify(value)}`)
  assert.ok(value.every(item => isRecord(item)), `${path} に、オブジェクトでない要素があります: ${JSON.stringify(value)}`)
  return value
}

export function assertSucceeded(call: ToolCall): void {
  assert.equal(resultOf(call).isError, undefined, JSON.stringify(call.result))
}

Then('操作が成功する', function (this: AssertWorld) {
  assertSucceeded(lastCallOf(sessionOf(this)))
})

Then('どの操作も成功する', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assertSucceeded(call)
})

Then('結果が途中までであることが通知される', function (this: AssertWorld) {
  assert.equal(structuredValue(this, 'truncated'), true)
})

Then('どの操作でも、結果が途中までであることが通知される', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assert.equal(structuredOf(call)['truncated'], true, call.name)
})

Then('続きのトークンが返る', function (this: AssertWorld) {
  const token = structuredValue(this, 'nextToken')
  assert.ok(typeof token === 'string' && token !== '', String(token))
})

Then('続きのトークンが返らない', function (this: AssertWorld) {
  const structured = structuredOf(lastCallOf(sessionOf(this)))
  assert.ok(!Object.hasOwn(structured, 'nextToken'), JSON.stringify(structured))
})
