/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { awscliCalls, installFakeOutput, sessionOf } from './session.js'
import { structuredValue } from './structured-content.js'

const REGION_OPTION = '--region'

/**
Given で指定したリージョン。Then で、awscli が受け取ったリージョンと比べる
*/
const expectedRegions = new WeakMap<AssertWorld, string>()

function installFunctions(world: AssertWorld, region: string, names: readonly string[]): void {
  expectedRegions.set(world, region)
  const functions = names.map(name => ({ FunctionName: name, Runtime: 'nodejs22.x' }))
  installFakeOutput(sessionOf(world), { stdout: JSON.stringify({ Functions: functions }) })
}

/**
テストダブルはリージョンを判定しないので、結果の関数名と一緒に、awscli が受け取ったリージョンも比べる
*/
function assertFunctions(world: AssertWorld, names: readonly string[]): void {
  const functions = structuredValue(world, 'Functions')
  const received = awscliCalls(sessionOf(world)).find(arguments_ => arguments_[1] === 'list-functions')
  if (received === undefined) throw new Error('awscli の lambda list-functions が実行されていません')
  assert.deepEqual(
    {
      names: Array.isArray(functions) ? functions.map((item: unknown) => (isRecord(item) ? item['FunctionName'] : item)) : functions,
      region: received[received.indexOf(REGION_OPTION) + 1],
    },
    { names, region: expectedRegions.get(world) },
  )
}

Given(/^リージョン `([\w-]+)` に、Lambda の関数 `([\w-]+)` と `([\w-]+)` がある$/, function (this: AssertWorld, region: string, first: string, second: string) {
  installFunctions(this, region, [first, second])
})

Given(/^リージョン `([\w-]+)` に、Lambda の関数が無い$/, function (this: AssertWorld, region: string) {
  installFunctions(this, region, [])
})

Then(/^結果の structuredContent の `Functions` の FunctionName が、`([\w-]+)` と `([\w-]+)` になる$/, function (this: AssertWorld, first: string, second: string) {
  assertFunctions(this, [first, second])
})

Then('結果の structuredContent の `Functions` が空の配列になる', function (this: AssertWorld) {
  assertFunctions(this, [])
})
