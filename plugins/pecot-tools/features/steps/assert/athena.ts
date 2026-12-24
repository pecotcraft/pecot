/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { awscliCalls, installFakeOutput, lastCallOf, sessionOf, structuredOf } from './session.js'

const QUERY_ID_OPTION = '--query-execution-id'

function installQueryExecution(world: AssertWorld, execution: Readonly<Record<string, unknown>>): void {
  installFakeOutput(sessionOf(world), { stdout: JSON.stringify({ QueryExecution: execution }) })
}

/**
structuredContent の中の値。path は `QueryExecution.Status.State` のように、キーを `.` でつないだもの
*/
function structuredValue(world: AssertWorld, path: string): unknown {
  let value: unknown = structuredOf(lastCallOf(sessionOf(world)))
  for (const key of path.split('.')) value = isRecord(value) ? Reflect.get(value, key) : undefined
  return value
}

Given(/^Athena に、スキャンしたデータが (\d+) バイトで完了したクエリ `([\w-]+)` がある$/, function (this: AssertWorld, bytes: string, id: string) {
  installQueryExecution(this, {
    QueryExecutionId: id,
    Status: { State: 'SUCCEEDED' },
    Statistics: { DataScannedInBytes: Number(bytes) },
  })
})

Given(/^Athena に、`(\w+)` のエラーで失敗したクエリ `([\w-]+)` がある$/, function (this: AssertWorld, error: string, id: string) {
  installQueryExecution(this, {
    QueryExecutionId: id,
    Status: { State: 'FAILED', StateChangeReason: `${error}: line 1:15: Table 'awsdatacatalog.analytics.orders' does not exist` },
    Statistics: { DataScannedInBytes: 0 },
  })
})

Then('結果の structuredContent の `QueryExecution.QueryExecutionId` が、指定した ID と一致する', function (this: AssertWorld) {
  // テストダブルは ID を判定しないので、awscli に渡った ID と比べる
  const received = awscliCalls(sessionOf(this)).find(arguments_ => arguments_.includes(QUERY_ID_OPTION)) ?? []
  assert.equal(structuredValue(this, 'QueryExecution.QueryExecutionId'), received[received.indexOf(QUERY_ID_OPTION) + 1])
})

Then(/^結果の structuredContent の `([\w.]+)` が `([^`]+)` になる$/, function (this: AssertWorld, path: string, expected: string) {
  assert.equal(String(structuredValue(this, path)), expected)
})

Then(/^結果の structuredContent の `([\w.]+)` が `([^`]+)` を含む$/, function (this: AssertWorld, path: string, expected: string) {
  assert.ok(String(structuredValue(this, path)).includes(expected))
})
