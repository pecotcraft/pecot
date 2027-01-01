/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { callForEachFailure, callInOrder, callTool, installFakeOutput, sessionOf } from './session.js'
import { structuredRecords } from './structured-content.js'

const TOOL = 'aws_logs_describe_log_groups'
const NAME_PREFIX = '/aws/lambda/'

function logGroupsOutput(names: readonly string[]): { readonly stdout: string } {
  return { stdout: JSON.stringify({ logGroups: names.map(name => ({ logGroupName: name })) }) }
}

Given(/^CloudWatch Logs に、ロググループ (\S+) と (\S+) がある$/, function (this: AssertWorld, matched: string, other: string) {
  // 接頭辞が awscli に渡らないと、全件の出力が返る
  installFakeOutput(sessionOf(this), logGroupsOutput([matched, other]), {
    option: '--log-group-name-prefix',
    outputs: { [NAME_PREFIX]: logGroupsOutput([matched]) },
  })
})

When(/^エージェントが、名前が (\S+) で始まるロググループを検索する$/, async function (this: AssertWorld, prefix: string) {
  assert.equal(prefix, NAME_PREFIX)
  await callTool(sessionOf(this), TOOL, { log_group_name_prefix: prefix })
})

When('エージェントが、ロググループの一覧を取得する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), TOOL, {})
})

When(/^エージェントが、リージョン ([\w-]+) のロググループの一覧を取得する$/, async function (this: AssertWorld, region: string) {
  await callTool(sessionOf(this), TOOL, { region })
})

When(/^エージェントが、プロファイル ([\w-]+) と ([\w-]+) で、ロググループの一覧を 1 つずつ取得する$/, async function (this: AssertWorld, first: string, second: string) {
  await callInOrder(sessionOf(this), TOOL, [{ profile: first }, { profile: second }])
})

When('エージェントが、エラーごとに、ロググループの一覧を取得する', async function (this: AssertWorld) {
  await callForEachFailure(sessionOf(this), TOOL, {})
})

Then(/^ロググループ (\S+) だけが返る$/, function (this: AssertWorld, name: string) {
  assert.deepEqual(structuredRecords(this, 'logGroups').map(group => group['logGroupName']), [name])
})
