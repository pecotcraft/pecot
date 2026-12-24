/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { installFakeOutput, sessionOf } from './session.js'
import { structuredValue } from './structured-content.js'

interface DatabaseInstance {
  readonly DBInstanceIdentifier: string
  readonly DBInstanceClass: string
  readonly DBInstanceStatus: string
}

const databaseInstances = new WeakMap<AssertWorld, readonly DatabaseInstance[]>()

function outputOf(instances: readonly DatabaseInstance[]): { readonly stdout: string } {
  return { stdout: JSON.stringify({ DBInstances: instances }) }
}

function returnedInstances(world: AssertWorld): readonly Readonly<Record<string, unknown>>[] {
  const value = structuredValue(world, 'DBInstances')
  assert.ok(Array.isArray(value), `DBInstances が配列になりません: ${JSON.stringify(value)}`)
  return value.filter(item => isRecord(item))
}

Given(/^RDS に、クラス `([\w.]+)`、状態 `([\w-]+)` の DB インスタンス `([\w-]+)` がある$/, function (this: AssertWorld, instanceClass: string, status: string, identifier: string) {
  const instances = [
    ...(databaseInstances.get(this) ?? []),
    { DBInstanceIdentifier: identifier, DBInstanceClass: instanceClass, DBInstanceStatus: status },
  ]
  databaseInstances.set(this, instances)
  // 識別子が awscli に渡らなければ、全件の出力になる
  installFakeOutput(sessionOf(this), outputOf(instances), {
    option: '--db-instance-identifier',
    outputs: Object.fromEntries(instances.map(instance => [instance.DBInstanceIdentifier, outputOf([instance])])),
  })
})

Then(/^結果の structuredContent の `DBInstances` が、(`.+`) の (\d+) 件になる$/, function (this: AssertWorld, names: string, count: string) {
  const expected = names.split(' と ').map(name => name.replaceAll('`', ''))
  assert.equal(expected.length, Number(count))
  assert.deepEqual(returnedInstances(this).map(instance => instance['DBInstanceIdentifier']), expected)
})

Then(/^結果の structuredContent の `DBInstances` で、`([\w-]+)` の `(\w+)` が `([^`]+)` になる$/, function (this: AssertWorld, identifier: string, key: string, expected: string) {
  const instance = returnedInstances(this).find(item => item['DBInstanceIdentifier'] === identifier)
  assert.equal(new Map(Object.entries(instance ?? {})).get(key), expected)
})
