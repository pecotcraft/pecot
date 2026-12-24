/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { lastCallOf, sessionOf, structuredOf } from './session.js'

/**
structuredContent の中の値。path は `QueryExecution.Status.State` のように、キーを `.` でつないだもの
*/
export function structuredValue(world: AssertWorld, path: string): unknown {
  let value: unknown = structuredOf(lastCallOf(sessionOf(world)))
  for (const key of path.split('.')) value = isRecord(value) ? Reflect.get(value, key) : undefined
  return value
}

Then(/^結果の structuredContent の `([\w.]+)` が `([^`]+)` になる$/, function (this: AssertWorld, path: string, expected: string) {
  assert.equal(String(structuredValue(this, path)), expected)
})

Then(/^結果の structuredContent の `([\w.]+)` が `([^`]+)` を含む$/, function (this: AssertWorld, path: string, expected: string) {
  assert.ok(String(structuredValue(this, path)).includes(expected))
})
