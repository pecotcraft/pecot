/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { installFakeOutput, sessionOf } from './session.js'
import { structuredValue } from './structured-content.js'

function logGroupsOutput(names: readonly string[]): { readonly stdout: string } {
  return { stdout: JSON.stringify({ logGroups: names.map(name => ({ logGroupName: name })) }) }
}

/**
結果の logGroups の要素の logGroupName
*/
function returnedNames(world: AssertWorld): readonly unknown[] {
  const groups: unknown = structuredValue(world, 'logGroups')
  assert.ok(Array.isArray(groups), 'logGroups が配列ではありません')
  return groups.map((group: unknown) => (isRecord(group) ? group['logGroupName'] : group))
}

Given(/^CloudWatch Logs に、ロググループ `([^`]+)` と `([^`]+)` がある$/, function (this: AssertWorld, first: string, second: string) {
  installFakeOutput(sessionOf(this), logGroupsOutput([first, second]))
})

Given(/^CloudWatch Logs に、`([^`]+)` で始まるロググループ `([^`]+)` と、ほかのロググループ `([^`]+)` がある$/, function (this: AssertWorld, prefix: string, matched: string, other: string) {
  // 接頭辞が awscli に渡らないと、全件の出力が返る
  installFakeOutput(sessionOf(this), logGroupsOutput([matched, other]), {
    option: '--log-group-name-prefix',
    outputs: { [prefix]: logGroupsOutput([matched]) },
  })
})

Then(/^結果の structuredContent の `logGroups` の `logGroupName` が、`([^`]+)` と `([^`]+)` の 2 件になる$/, function (this: AssertWorld, first: string, second: string) {
  assert.deepEqual(returnedNames(this), [first, second])
})

Then(/^結果の structuredContent の `logGroups` の `logGroupName` が、`([^`]+)` だけになる$/, function (this: AssertWorld, name: string) {
  assert.deepEqual(returnedNames(this), [name])
})
