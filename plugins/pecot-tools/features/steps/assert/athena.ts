/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { awscliCalls, installFakeOutput, lastCallOf, sessionOf, structuredOf } from './session.js'

const QUERY_ID_OPTION = '--query-execution-id'

/**
結果の行を返すクエリの ID
*/
const completedQueryIds = new WeakMap<AssertWorld, string>()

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

/**
structuredContent の中の、オブジェクトの配列
*/
function structuredRecords(world: AssertWorld, path: string): readonly Readonly<Record<string, unknown>>[] {
  const value = structuredValue(world, path)
  assert.ok(Array.isArray(value), `${path} が配列になりません: ${JSON.stringify(value)}`)
  return value.filter(item => isRecord(item))
}

/**
awscli が `--query-execution-id` の値として受け取った ID
*/
function receivedQueryId(world: AssertWorld): string | undefined {
  const received = awscliCalls(sessionOf(world)).find(arguments_ => arguments_.includes(QUERY_ID_OPTION)) ?? []
  return received[received.indexOf(QUERY_ID_OPTION) + 1]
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

Given(/^Athena に、`(\w+)` の列が `(\w+)` の行を 1 件返して完了したクエリ `([\w-]+)` がある$/, function (this: AssertWorld, column: string, value: string, id: string) {
  completedQueryIds.set(this, id)
  installFakeOutput(sessionOf(this), {
    stdout: JSON.stringify({
      ResultSet: {
        // Athena は、SELECT の結果の先頭の行に列名を返す
        Rows: [column, value].map(cell => ({ Data: [{ VarCharValue: cell }] })),
        ResultSetMetadata: { ColumnInfo: [{ Name: column, Type: 'varchar' }] },
      },
      UpdateCount: 0,
    }),
  })
})

Then('結果の structuredContent の `QueryExecution.QueryExecutionId` が、指定した ID と一致する', function (this: AssertWorld) {
  // テストダブルは ID を判定しないので、awscli に渡った ID と比べる
  assert.equal(structuredValue(this, 'QueryExecution.QueryExecutionId'), receivedQueryId(this))
})

Then(/^結果の structuredContent の `([\w.]+)` に、名前が `(\w+)` の列がある$/, function (this: AssertWorld, path: string, name: string) {
  const names = structuredRecords(this, path).map(column => column['Name'])
  assert.ok(names.includes(name), `列名: ${JSON.stringify(names)}`)
})

Then(/^結果の structuredContent の `([\w.]+)` に、値が `(\w+)` の行がある$/, function (this: AssertWorld, path: string, expected: string) {
  const rows = structuredRecords(this, path).map(row => row['Data'])
  assert.ok(rows.some(row => isDeepStrictEqual(row, [{ VarCharValue: expected }])), `行: ${JSON.stringify(rows)}`)
  // 応答に ID が無く、テストダブルも ID を判定しないので、awscli に渡った ID を Given の ID と比べる
  assert.equal(receivedQueryId(this), completedQueryIds.get(this))
})

Then(/^結果の structuredContent の `([\w.]+)` が `(\w+)` になる$/, function (this: AssertWorld, path: string, expected: string) {
  assert.equal(String(structuredValue(this, path)), expected)
})

Then(/^結果の structuredContent の `([\w.]+)` が `(\w+)` を含む$/, function (this: AssertWorld, path: string, expected: string) {
  assert.ok(String(structuredValue(this, path)).includes(expected))
})
