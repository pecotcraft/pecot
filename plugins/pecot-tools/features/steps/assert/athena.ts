/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { awscliCalls, callsOf, installFakeOutput, lastCallOf, resultOf, sessionOf, structuredOf } from './session.js'

const QUERY_ID_OPTION = '--query-execution-id'
const QUERY_STRING_OPTION = '--query-string'
const RESULT_CONFIGURATION_OPTION = '--result-configuration'
// Rule で拒否する、awscli の引数の区切り文字
const DELIMITERS = /[,={}]/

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
export function structuredValue(world: AssertWorld, path: string): unknown {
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

Then(/^結果の structuredContent の `([\w.]+)` が `([^`]+)` になる$/, function (this: AssertWorld, path: string, expected: string) {
  assert.equal(String(structuredValue(this, path)), expected)
})

Then(/^結果の structuredContent の `([\w.]+)` が `([^`]+)` を含む$/, function (this: AssertWorld, path: string, expected: string) {
  assert.ok(String(structuredValue(this, path)).includes(expected))
})

Given(/^Athena が、開始したクエリの ID として `([\w-]+)` を返す$/, function (this: AssertWorld, id: string) {
  installFakeOutput(sessionOf(this), { stdout: JSON.stringify({ QueryExecutionId: id }) })
})

Then('Athena が指定した {int} つのクエリを行の順に受け取る', function (this: AssertWorld, count: number) {
  const session = sessionOf(this)
  const received = awscliCalls(session)
    .filter(arguments_ => arguments_.includes(QUERY_STRING_OPTION))
    .map(arguments_ => arguments_[arguments_.indexOf(QUERY_STRING_OPTION) + 1])
  assert.equal(received.length, count)
  assert.deepEqual(received, callsOf(session).map(call => call.arguments['query_string']))
})

Then('Athena が、指定した {int} つの出力先を行の順に受け取る', function (this: AssertWorld, count: number) {
  const session = sessionOf(this)
  const received = awscliCalls(session)
    .filter(arguments_ => arguments_.includes(RESULT_CONFIGURATION_OPTION))
    .map(arguments_ => arguments_[arguments_.indexOf(RESULT_CONFIGURATION_OPTION) + 1])
  assert.equal(received.length, count)
  assert.deepEqual(received, callsOf(session).map(call => `OutputLocation=${String(call.arguments['output_location'])}`))
})

Then('どの結果も isError が無い', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assert.equal(resultOf(call).isError, undefined, JSON.stringify(call.result))
})

Then(/^どの結果も structuredContent の `QueryExecutionId` が `([\w-]+)` になる$/, function (this: AssertWorld, id: string) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assert.equal(structuredOf(call)['QueryExecutionId'], id)
})

Then('どの結果の detail も複数の文を指定できないことを説明する', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assert.match(String(structuredOf(call)['detail']), /Multiple statements are not allowed/)
})

Then('結果の detail が catalog を database と一緒に指定することを説明する', function (this: AssertWorld) {
  const structured = structuredOf(lastCallOf(sessionOf(this)))
  assert.match(String(structured['detail']), /catalog together with database/)
})

Then('どの結果の detail も拒否した入力の名前を含む', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) {
    const rejected = Object.entries(call.arguments).find(([, value]) => DELIMITERS.test(String(value)))
    assert.ok(rejected !== undefined, `区切り文字を含む入力がありません: ${JSON.stringify(call.arguments)}`)
    // detail は拒否した値も含むので、入力の名前だけでなく、続く文も比べる
    assert.ok(String(structuredOf(call)['detail']).includes(`${rejected[0]} must not contain`), JSON.stringify(call.result))
  }
})

Then(/^結果の detail が、output_location に使用できない文字として `,`・`\{`・`\}` だけを示す$/, function (this: AssertWorld) {
  // detail は、`=` を含む拒否した値も含むので、使用できない文字を示す文までを比べる
  const structured = structuredOf(lastCallOf(sessionOf(this)))
  const detail = String(structured['detail'])
  assert.ok(detail.includes('output_location must not contain , { }:'), detail)
})
