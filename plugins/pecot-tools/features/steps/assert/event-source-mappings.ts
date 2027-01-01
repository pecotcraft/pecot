/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { callTool, installFakeOutput, sessionOf } from './session.js'
import { structuredRecords } from './structured-content.js'

const TOOL = 'aws_lambda_list_event_source_mappings'

interface EventSourceMapping {
  readonly EventSourceArn: string
  readonly FunctionArn: string
}

const mappings = new WeakMap<AssertWorld, readonly EventSourceMapping[]>()

function mappingOf(queue: string, functionName: string): EventSourceMapping {
  return {
    EventSourceArn: `arn:aws:sqs:ap-northeast-1:123456789012:${queue}`,
    FunctionArn: `arn:aws:lambda:ap-northeast-1:123456789012:function:${functionName}`,
  }
}

function outputOf(items: readonly EventSourceMapping[]): { readonly stdout: string } {
  return { stdout: JSON.stringify({ EventSourceMappings: items }) }
}

Given(/^Lambda に、キュー ([\w-]+) が関数 ([\w-]+) を起動する設定がある$/, function (this: AssertWorld, queue: string, functionName: string) {
  const items = [...mappings.get(this) ?? [], mappingOf(queue, functionName)]
  mappings.set(this, items)
  installFakeOutput(sessionOf(this), outputOf(items))
})

When('エージェントが、関数を起動するイベントソースの一覧を取得する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), TOOL, {})
})

When(/^エージェントが、ARN の代わりにキューの名前 ([\w-]+) を指定して、イベントソースの一覧を取得する$/, async function (this: AssertWorld, queue: string) {
  await callTool(sessionOf(this), TOOL, { event_source_arn: queue })
})

Then('イベントソースと関数の組が、{int} 件返る', function (this: AssertWorld, count: number) {
  assert.equal(structuredRecords(this, 'EventSourceMappings').length, count)
})

Then('どの組のキューと関数も、Lambda の設定と一致する', function (this: AssertWorld) {
  const pairs = structuredRecords(this, 'EventSourceMappings').map(item => ({ EventSourceArn: item['EventSourceArn'], FunctionArn: item['FunctionArn'] }))
  assert.deepEqual(pairs, mappings.get(this))
})
