/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を読む */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/client/validators/ajv'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { ALLOWLIST } from '../../../cli/src/mcp/tools/index.js'
import { compareStrings } from '../../../cli/tests/_helpers/compare-strings.js'
import { SSO_TOOL_NAMES } from '../../../cli/tests/_helpers/sso-tool-names.js'
import { OPERATIONS_LIMITED_TO_ONE, OPERATIONS_WITH_ALL_INPUTS, OPERATIONS_WITH_REQUIRED_INPUTS, operationsOnAccount, operationsOnMissingNames, type Operation } from './all-operations.js'
import { waitForQuery } from './athena.js'
import { assertAwscliTerminated, awscliCalls, callsOf, callTool, installFakeAws, installFakeOutput, listToolNames, operationCalls, resultOf, sessionOf, structuredOf, textsOf, type Session } from './session.js'
import { assertSucceeded } from './structured-content.js'
import { lookUpAccount } from './sts.js'

const READ_OPERATION = /^\S+ (?:get|describe|list|filter)-/
const OTHER_OPERATIONS = new Set(['s3 ls', 'athena start-query-execution'])
const QUERY_OPTION = '--query-string'
const PAGINATED_TOOL_NAMES = ALLOWLIST.filter(entry => entry.pagination === 'max-items').map(entry => entry.toolName)
const NEXT_TOKEN = 'eyJuZXh0IjogMX0='

async function callAll(session: Session, operations: readonly Operation[]): Promise<void> {
  for (const { name, input } of operations) await callTool(session, name, input)
}

/**
ツールを追加したときに、入力の追加漏れを検出する
*/
async function assertAllOperationsCalled(session: Session): Promise<void> {
  const names = await listToolNames(session)
  assert.deepEqual(
    [...new Set(callsOf(session).map(call => call.name))].toSorted(compareStrings),
    names.filter(name => !SSO_TOOL_NAMES.includes(name)).toSorted(compareStrings),
  )
}

Given('AWS の操作が、応答を返さない', function (this: AssertWorld) {
  installFakeAws(sessionOf(this), { hang: true })
})

Given('AWS の操作が、応答を返す状態に戻っている', function (this: AssertWorld) {
  installFakeAws(sessionOf(this))
})

Given('AWS のどの一覧にも、続きのページがある', function (this: AssertWorld) {
  // Schedules は、aws_scheduler_list_schedules の outputSchema の必須の項目
  installFakeOutput(sessionOf(this), { stdout: JSON.stringify({ Schedules: [], NextToken: NEXT_TOKEN }) })
})

When('エージェントが、省略できる入力もすべて指定して、AWS のすべての操作を 1 つずつ実行する', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await callAll(session, OPERATIONS_WITH_ALL_INPUTS)
  await assertAllOperationsCalled(session)
})

When('エージェントが、AWS のすべての操作を 1 つずつ実行する', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await callAll(session, OPERATIONS_WITH_REQUIRED_INPUTS)
  await assertAllOperationsCalled(session)
})

When('エージェントが、AWS にあるリソースを指定して、AWS のすべての操作を 1 つずつ実行する', async function (this: AssertWorld) {
  const session = sessionOf(this)
  const account = await lookUpAccount(session)
  let query: Readonly<Record<string, unknown>> = {}
  const operations = operationsOnAccount(account, new Date())
  for (const { name, input } of operations) {
    if (name === 'aws_athena_get_query_execution') await waitForQuery(session, query)
    else if (name === 'aws_athena_get_query_results') await callTool(session, name, query)
    else {
      const call = await callTool(session, name, input)
      if (name === 'aws_athena_start_query_execution') query = { query_execution_id: structuredOf(call)['QueryExecutionId'] }
    }
  }
  await assertAllOperationsCalled(session)
})

When('エージェントが、件数を制限できるすべての操作で、1 件に制限した一覧を取得する', async function (this: AssertWorld) {
  await callAll(sessionOf(this), OPERATIONS_LIMITED_TO_ONE)
})

When('エージェントが、その名前で、関数・ロググループ・キュー・スケジュール・リポジトリ・DB インスタンス・バケットの情報を、1 つずつ取得する', async function (this: AssertWorld) {
  const session = sessionOf(this)
  const account = await lookUpAccount(session)
  // 結果の判定には、存在しない名前を指定した操作の結果だけを使う
  session.calls.length = 0
  await callAll(session, operationsOnMissingNames(account))
})

Then('AWS に要求が送信されない', function (this: AssertWorld) {
  assert.deepEqual(awscliCalls(sessionOf(this)), [])
})

Then('どの操作も、入力の誤りと awscli の不足のどちらのエラーにもならない', function (this: AssertWorld) {
  const rejected = callsOf(sessionOf(this)).filter((call) => {
    const { kind } = structuredOf(call)
    return kind === 'invalid-input' || kind === 'awscli-missing'
  })
  assert.deepEqual(rejected, [])
})

Then('どの操作も、公開している出力の形に合う結果を返す', function (this: AssertWorld) {
  const session = sessionOf(this)
  const schemas = new Map<string, Readonly<Record<string, unknown>>>()
  for (const { name, outputSchema } of session.listedTools) {
    if (outputSchema !== undefined) schemas.set(name, outputSchema)
  }
  const validator = new AjvJsonSchemaValidator()
  const failures = callsOf(session).map((call) => {
    if (resultOf(call).isError === true) return `${call.name}: isError が true です: ${textsOf(call).join('\n')}`
    const schema = schemas.get(call.name)
    if (schema === undefined) return `${call.name}: tools/list に outputSchema がありません`
    const checked = validator.getValidator(schema)(structuredOf(call))
    return checked.valid ? undefined : `${call.name}: structuredContent が outputSchema に合いません: ${checked.errorMessage}`
  }).filter(failure => failure !== undefined)
  assert.deepEqual(failures, [])
})

Then('どの操作でも、AWS の続きのトークンが返る', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  assert.deepEqual(calls.map(call => call.name).toSorted(compareStrings), PAGINATED_TOOL_NAMES.toSorted(compareStrings))
  for (const call of calls) assert.equal(structuredOf(call)['nextToken'], NEXT_TOKEN, call.name)
})

Then('AWS で実行された操作が、情報の取得とクエリの開始だけになる', function (this: AssertWorld) {
  const session = sessionOf(this)
  const calls = callsOf(session)
  for (const call of calls) assertSucceeded(call)
  const operations = operationCalls(session).map(arguments_ => arguments_.slice(0, 2).join(' '))
  assert.equal(operations.length, calls.length)
  assert.deepEqual(operations.filter(operation => !READ_OPERATION.test(operation) && !OTHER_OPERATIONS.has(operation)), [])
})

Then('Athena で開始されたクエリが、データを参照するクエリの 1 件だけになる', function (this: AssertWorld) {
  const queries = operationCalls(sessionOf(this))
    .filter(arguments_ => arguments_[1] === 'start-query-execution')
    .map(arguments_ => arguments_[arguments_.indexOf(QUERY_OPTION) + 1])
  assert.deepEqual(queries, ['SELECT 1'])
})

Then('awscli のプロセスが終了する', async function (this: AssertWorld) {
  await assertAwscliTerminated(sessionOf(this))
})
