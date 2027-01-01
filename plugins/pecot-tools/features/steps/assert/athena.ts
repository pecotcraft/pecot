/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { RESOURCE_PREFIX, useAccountProfile } from './aws-profiles.js'
import { guidanceOf } from './failure-guidance.js'
import { awscliCalls, callInOrder, callsOf, callTool, installFakeOutput, lastCallOf, resultOf, sessionOf, structuredOf, type Session, type ToolCall } from './session.js'
import { assertSucceeded, structuredRecords, structuredValue } from './structured-content.js'

const START_TOOL = 'aws_athena_start_query_execution'
const STATE_TOOL = 'aws_athena_get_query_execution'
const RESULTS_TOOL = 'aws_athena_get_query_results'
const QUERY_ID_OPTION = '--query-execution-id'
const QUERY_STRING_OPTION = '--query-string'
const RESULT_CONFIGURATION_OPTION = '--result-configuration'
const QUERY_ID = 'b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e'
const ORDER_NUMBER_COLUMN = 'order_id'
// クエリの ID は Athena が無作為に発行するので、ほとんどの桁が 0 の ID のクエリは無い
const MISSING_QUERY_ID = '00000000-0000-4000-8000-000000000000'
// テーブルを読まずに、結果を取得するまで完了しない大きさのクエリ
const UNFINISHED_QUERY = 'SELECT count(*) FROM UNNEST(sequence(1, 10000)) AS a(x) CROSS JOIN UNNEST(sequence(1, 10000)) AS b(y) CROSS JOIN UNNEST(sequence(1, 10)) AS c(z)'
const QUERY_DONE_STATES = new Set(['SUCCEEDED', 'FAILED', 'CANCELLED'])
// Athena のクエリの終わりを待つ上限と間隔
const QUERY_WAIT_MS = 60_000
const QUERY_POLL_MS = 2000
// Rule で拒否する、awscli の引数の区切り文字
const DELIMITERS = /[,={}]/

/**
Scenario が「そのクエリ」と呼ぶクエリの ID
*/
const mentionedQueryIds = new WeakMap<AssertWorld, string>()

function mentionedQuery(world: AssertWorld): Readonly<Record<string, unknown>> {
  const id = mentionedQueryIds.get(world)
  assert.ok(id !== undefined, 'Given でクエリを用意していません')
  return { query_execution_id: id }
}

function stateOf(call: ToolCall): string | undefined {
  const execution = structuredOf(call)['QueryExecution']
  const status = isRecord(execution) ? execution['Status'] : undefined
  const state = isRecord(status) ? status['State'] : undefined
  return typeof state === 'string' ? state : undefined
}

/**
クエリが終わるまで状態を取得する。終わる前は、結果の取得が失敗する
*/
export async function waitForQuery(session: Session, input: Readonly<Record<string, unknown>>): Promise<void> {
  const deadline = Date.now() + QUERY_WAIT_MS
  for (;;) {
    const call = await callTool(session, STATE_TOOL, input)
    const state = stateOf(call)
    if (resultOf(call).isError === true || Date.now() > deadline || (state !== undefined && QUERY_DONE_STATES.has(state))) return
    await sleep(QUERY_POLL_MS)
  }
}

/**
awscli が、オプションの値として受け取った引数。呼び出しの順に並ぶ
*/
function receivedValues(world: AssertWorld, option: string): readonly (string | undefined)[] {
  return awscliCalls(sessionOf(world))
    .filter(arguments_ => arguments_.includes(option))
    .map(arguments_ => arguments_[arguments_.indexOf(option) + 1])
}

async function startQueries(world: AssertWorld, queries: readonly string[]): Promise<void> {
  await callInOrder(sessionOf(world), START_TOOL, queries.map(query => ({ query_string: query })))
}

async function startWithSettings(world: AssertWorld, settings: readonly Readonly<Record<string, string>>[]): Promise<void> {
  await callInOrder(sessionOf(world), START_TOOL, settings.map(setting => ({ query_string: 'SELECT 1', ...setting })))
}

async function startUnfinishedQuery(world: AssertWorld): Promise<void> {
  const session = sessionOf(world)
  useAccountProfile(session)
  const started = await callTool(session, START_TOOL, { query_string: UNFINISHED_QUERY, work_group: `${RESOURCE_PREFIX}workgroup` })
  const { QueryExecutionId: id } = structuredOf(started)
  if (typeof id !== 'string' || resultOf(started).isError === true) throw new Error(`クエリを開始できません: ${JSON.stringify(started.result)}`)
  const execution = await callTool(session, STATE_TOOL, { query_execution_id: id })
  const state = stateOf(execution)
  if (state === undefined || QUERY_DONE_STATES.has(state)) throw new Error(`クエリが完了しているか、状態を取得できません: ${JSON.stringify(execution.result)}`)
  mentionedQueryIds.set(world, id)
}

Given(/^Athena に、データを ([\d,]+) バイトスキャンして完了したクエリがある$/, function (this: AssertWorld, bytes: string) {
  mentionedQueryIds.set(this, QUERY_ID)
  const scannedBytes = Number(bytes.replaceAll(',', ''))
  installFakeOutput(sessionOf(this), {
    stdout: JSON.stringify({
      QueryExecution: {
        QueryExecutionId: QUERY_ID,
        Status: { State: 'SUCCEEDED' },
        Statistics: { DataScannedInBytes: scannedBytes },
      },
    }),
  })
})

Given(/^Athena に、注文番号 (\d+) の行を 1 件返して完了したクエリがある$/, function (this: AssertWorld, orderNumber: number) {
  mentionedQueryIds.set(this, QUERY_ID)
  installFakeOutput(sessionOf(this), {
    stdout: JSON.stringify({
      ResultSet: {
        // Athena は、SELECT の結果の先頭の行に列名を返す
        Rows: [ORDER_NUMBER_COLUMN, String(orderNumber)].map(cell => ({ Data: [{ VarCharValue: cell }] })),
        ResultSetMetadata: { ColumnInfo: [{ Name: ORDER_NUMBER_COLUMN, Type: 'varchar' }] },
      },
      UpdateCount: 0,
    }),
  })
})

Given('Athena が、開始したクエリに ID を発行する', function (this: AssertWorld) {
  installFakeOutput(sessionOf(this), { stdout: JSON.stringify({ QueryExecutionId: QUERY_ID }) })
})

Given('Athena に、続きのページが無いクエリの結果がある', function (this: AssertWorld) {
  installFakeOutput(sessionOf(this), { stdout: JSON.stringify({ ResultSet: { Rows: [] } }) })
})

Given('Athena が、結果の取得に、クエリの未完了のエラーを返す', function (this: AssertWorld) {
  mentionedQueryIds.set(this, QUERY_ID)
  installFakeOutput(sessionOf(this), {
    stderr: '\naws: [ERROR]: An error occurred (InvalidRequestException) when calling the GetQueryResults operation: Query has not yet finished. Current state: RUNNING\n',
    exitCode: 254,
  })
})

Given('Athena に、完了していないクエリがある', async function (this: AssertWorld) {
  await startUnfinishedQuery(this)
})

Given('エージェントの認証情報に、Athena のクエリの状態と結果を取得する権限がある', function (this: AssertWorld) {
  useAccountProfile(sessionOf(this))
})

Given('Athena に、エージェントが指定する ID のクエリが無い', function (this: AssertWorld) {
  mentionedQueryIds.set(this, MISSING_QUERY_ID)
})

When('エージェントが、完了したクエリの状態を取得する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), STATE_TOOL, mentionedQuery(this))
})

When(/^エージェントが、(?:完了した|その)クエリの結果を取得する$/, async function (this: AssertWorld) {
  await callTool(sessionOf(this), RESULTS_TOOL, mentionedQuery(this))
})

When('エージェントが、そのクエリの状態と結果を、1 つずつ取得する', async function (this: AssertWorld) {
  for (const name of [STATE_TOOL, RESULTS_TOOL]) await callTool(sessionOf(this), name, mentionedQuery(this))
})

When('エージェントが、クエリの結果を 1 件に制限して取得する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), RESULTS_TOOL, { query_execution_id: 'b1c2d3e4', max_items: 1 })
})

When('エージェントが、検索・名前を付けた副問い合わせ・テーブルの一覧・テーブルの定義・実行計画のクエリを、1 つずつ開始する', async function (this: AssertWorld) {
  await startQueries(this, ['SELECT 1', 'WITH t AS (SELECT 1 AS n) SELECT n FROM t', 'SHOW TABLES', 'DESCRIBE orders', 'EXPLAIN SELECT 1'])
})

When('エージェントが、注文のテーブルの削除・行の追加・複製・S3 への書き出しのクエリを、1 つずつ開始する', async function (this: AssertWorld) {
  await startQueries(this, [
    'DROP TABLE orders',
    'INSERT INTO orders VALUES (1)',
    'CREATE TABLE snapshot AS SELECT * FROM orders',
    'UNLOAD (SELECT * FROM orders) TO \'s3://bucket/prefix/\'',
  ])
})

When('エージェントが、注文の行を追加しながら実行計画を調べるクエリを開始する', async function (this: AssertWorld) {
  await startQueries(this, ['EXPLAIN ANALYZE INSERT INTO orders VALUES (1)'])
})

When('エージェントが、引用符を閉じていないクエリ・コメントを閉じていないクエリ・空のクエリを、1 つずつ開始する', async function (this: AssertWorld) {
  await startQueries(this, ['SELECT \'abc', '/* SELECT 1', ''])
})

When('エージェントが、括弧で始まる検索のクエリと、値の列挙で始まるクエリを、1 つずつ開始する', async function (this: AssertWorld) {
  await startQueries(this, ['(SELECT 1)', 'VALUES (1)'])
})

When('エージェントが、検索と削除をつないだクエリと、検索を 2 つつないだクエリを、1 つずつ開始する', async function (this: AssertWorld) {
  await startQueries(this, ['SELECT 1; DROP TABLE orders', 'SELECT 1; SELECT 2'])
})

When('エージェントが、データカタログだけを指定して、クエリを開始する', async function (this: AssertWorld) {
  await startWithSettings(this, [{ catalog: 'awsdatacatalog' }])
})

When('エージェントが、使用できない文字を含むデータベース・データカタログ・出力先を、1 つずつ指定して、クエリを開始する', async function (this: AssertWorld) {
  await startWithSettings(this, [
    { database: 'analytics,Catalog=injected' },
    { database: 'a=b' },
    { database: 'a{b' },
    { database: 'a}b' },
    { database: 'analytics', catalog: 'x,y' },
    { output_location: 's3://b/p,ExpectedBucketOwner=123456789012' },
  ])
})

When('エージェントが、等号と使用できない文字を含む出力先を指定して、クエリを開始する', async function (this: AssertWorld) {
  await startWithSettings(this, [{ output_location: 's3://bucket/dt=2026-01/,ExpectedBucketOwner=123456789012' }])
})

When('エージェントが、等号を含む出力先を指定して、クエリを開始する', async function (this: AssertWorld) {
  await startWithSettings(this, [{ output_location: 's3://bucket/dt=2026-01/', region: 'ap-northeast-1' }])
})

When('エージェントが、等号を含む 2 つの出力先を、1 つずつ指定して、クエリを開始する', async function (this: AssertWorld) {
  await startWithSettings(this, [{ output_location: 's3://bucket/dt=2026-01/' }, { output_location: 's3://bucket/year=2026/month=01/' }])
})

Then('完了したクエリの ID が返る', function (this: AssertWorld) {
  // テストダブルは ID を判定しないので、awscli に渡った ID と比べる
  assert.equal(structuredValue(this, 'QueryExecution.QueryExecutionId'), receivedValues(this, QUERY_ID_OPTION)[0])
})

Then('クエリの状態が、完了になる', function (this: AssertWorld) {
  assert.equal(structuredValue(this, 'QueryExecution.Status.State'), 'SUCCEEDED')
})

Then(/^スキャンしたデータが、([\d,]+) バイトになる$/, function (this: AssertWorld, bytes: string) {
  assert.equal(String(structuredValue(this, 'QueryExecution.Statistics.DataScannedInBytes')), bytes.replaceAll(',', ''))
})

Then('結果に、注文番号の列がある', function (this: AssertWorld) {
  assertSucceeded(lastCallOf(sessionOf(this)))
  const names = structuredRecords(this, 'ResultSet.ResultSetMetadata.ColumnInfo').map(column => column['Name'])
  assert.ok(names.includes(ORDER_NUMBER_COLUMN), `列名: ${JSON.stringify(names)}`)
})

Then(/^結果に、注文番号が (\d+) の行がある$/, function (this: AssertWorld, expected: number) {
  const rows = structuredRecords(this, 'ResultSet.Rows').map(row => row['Data'])
  assert.ok(rows.some(row => isDeepStrictEqual(row, [{ VarCharValue: String(expected) }])), `行: ${JSON.stringify(rows)}`)
  // 応答に ID が無く、テストダブルも ID を判定しないので、awscli に渡った ID を Given の ID と比べる
  assert.equal(receivedValues(this, QUERY_ID_OPTION)[0], mentionedQueryIds.get(this))
})

Then('Athena が、{int} つのクエリを開始した順に受け取る', function (this: AssertWorld, count: number) {
  const received = receivedValues(this, QUERY_STRING_OPTION)
  assert.equal(received.length, count)
  assert.deepEqual(received, callsOf(sessionOf(this)).map(call => call.arguments['query_string']))
})

Then('Athena が、{int} つの出力先を指定した順に受け取る', function (this: AssertWorld, count: number) {
  const received = receivedValues(this, RESULT_CONFIGURATION_OPTION)
  assert.equal(received.length, count)
  assert.deepEqual(received, callsOf(sessionOf(this)).map(call => `OutputLocation=${String(call.arguments['output_location'])}`))
})

Then('どのクエリも、Athena が発行した ID が返る', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assert.equal(structuredOf(call)['QueryExecutionId'], QUERY_ID)
})

Then('どのクエリでも、複数の文を実行できないことが案内される', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assert.match(guidanceOf(call), /Multiple statements are not allowed/)
})

Then('どのクエリでも、使用できない文字を含む項目が案内される', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) {
    const rejected = Object.entries(call.arguments).find(([, value]) => DELIMITERS.test(String(value)))
    assert.ok(rejected !== undefined, `区切り文字を含む入力がありません: ${JSON.stringify(call.arguments)}`)
    // 案内は拒否した値も含むので、入力の名前だけでなく、続く文も比べる
    assert.ok(guidanceOf(call).includes(`${rejected[0]} must not contain`), JSON.stringify(call.result))
  }
})

Then('使用できない文字の案内に、等号が含まれない', function (this: AssertWorld) {
  // 案内は、等号を含む拒否した値も含むので、使用できない文字を示す文までを比べる
  const guidance = guidanceOf(lastCallOf(sessionOf(this)))
  assert.ok(guidance.includes('output_location must not contain , { }:'), guidance)
})
