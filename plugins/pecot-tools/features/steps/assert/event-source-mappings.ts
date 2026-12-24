/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { installFakeOutput, sessionOf } from './session.js'
import { structuredValue } from './structured-content.js'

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

function returnedMappings(world: AssertWorld): readonly unknown[] {
  const value = structuredValue(world, 'EventSourceMappings')
  assert.ok(Array.isArray(value), `EventSourceMappings が配列になりません: ${JSON.stringify(value)}`)
  return value
}

Given(/^Lambda に、キュー `([\w-]+)` と関数 `([\w-]+)` のマッピングと、キュー `([\w-]+)` と関数 `([\w-]+)` のマッピングがある$/, function (this: AssertWorld, firstQueue: string, firstFunction: string, secondQueue: string, secondFunction: string) {
  const items = [mappingOf(firstQueue, firstFunction), mappingOf(secondQueue, secondFunction)]
  mappings.set(this, items)
  installFakeOutput(sessionOf(this), outputOf(items))
})

Given(/^Lambda の関数 `([\w-]+)` に、イベントソースマッピングが無い$/, function (this: AssertWorld, functionName: string) {
  // 関数の名前が awscli に渡らなければ、ほかの関数のマッピングの出力になる
  installFakeOutput(sessionOf(this), outputOf([mappingOf('order-events', 'order-notifier')]), {
    option: '--function-name',
    outputs: { [functionName]: outputOf([]) },
  })
})

Then(/^結果の structuredContent の `EventSourceMappings` が (\d+) 件になる$/, function (this: AssertWorld, count: string) {
  assert.equal(returnedMappings(this).length, Number(count))
})

Then('各要素の `EventSourceArn` と `FunctionArn` が、Lambda にあるキューと関数の組の ARN と一致する', function (this: AssertWorld) {
  const pairs = returnedMappings(this).map(item => (isRecord(item) ? { EventSourceArn: item['EventSourceArn'], FunctionArn: item['FunctionArn'] } : item))
  assert.deepEqual(pairs, mappings.get(this))
})

Then('結果の structuredContent の `EventSourceMappings` が、空の配列になる', function (this: AssertWorld) {
  assert.deepEqual(returnedMappings(this), [])
})
