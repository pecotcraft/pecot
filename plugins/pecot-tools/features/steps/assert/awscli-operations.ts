/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を読む */
import assert from 'node:assert/strict'

import { Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { compareStrings } from '../../../cli/tests/_helpers/compare-strings.js'
import { SSO_TOOL_NAMES } from '../../../cli/tests/_helpers/sso-tool-names.js'
import { awscliCalls, callsOf, listToolNames, resultOf, sessionOf, type Session } from './session.js'

const READ_OPERATION = /^\S+ (?:get|describe|list|filter)-/
const OTHER_OPERATIONS = new Set(['s3 ls', 'athena start-query-execution'])
const QUERY_OPTION = '--query-string'

/**
版の確認を除く、awscli の呼び出し
*/
function operationCalls(session: Session): readonly (readonly string[])[] {
  return awscliCalls(session).filter(arguments_ => arguments_[0] !== '--version')
}

Then('awscli が実行した操作は、`get-`・`describe-`・`list-`・`filter-` で始まるものと、`s3 ls`・`athena start-query-execution` だけになる', async function (this: AssertWorld) {
  const session = sessionOf(this)
  const calls = callsOf(session)
  // ツールを追加したときに、シナリオの入力の追加漏れを検出する
  const names = await listToolNames(session)
  assert.deepEqual(
    calls.map(call => call.name).toSorted(compareStrings),
    names.filter(name => !SSO_TOOL_NAMES.includes(name)).toSorted(compareStrings),
  )
  assert.deepEqual(calls.filter(call => resultOf(call).isError === true).map(call => call.name), [])
  const operations = operationCalls(session).map(arguments_ => arguments_.slice(0, 2).join(' '))
  assert.equal(operations.length, calls.length)
  assert.deepEqual(operations.filter(operation => !READ_OPERATION.test(operation) && !OTHER_OPERATIONS.has(operation)), [])
})

Then(/^`athena start-query-execution` が受け取ったクエリは、`([^`]+)` だけになる$/, function (this: AssertWorld, query: string) {
  const queries = operationCalls(sessionOf(this))
    .filter(arguments_ => arguments_[1] === 'start-query-execution')
    .map(arguments_ => arguments_[arguments_.indexOf(QUERY_OPTION) + 1])
  assert.deepEqual(queries, [query])
})
