/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { callTool, installFakeOutput, sessionOf } from './session.js'
import { structuredRecords } from './structured-content.js'

const STATUSES = new Map([['利用可能', 'available'], ['停止中', 'stopped']])

interface DatabaseInstance {
  readonly DBInstanceIdentifier: string
  readonly DBInstanceClass: string
  readonly DBInstanceStatus: string
}

const databaseInstances = new WeakMap<AssertWorld, readonly DatabaseInstance[]>()

function outputOf(instances: readonly DatabaseInstance[]): { readonly stdout: string } {
  return { stdout: JSON.stringify({ DBInstances: instances }) }
}

function returnedInstance(world: AssertWorld, identifier: string): Readonly<Record<string, unknown>> | undefined {
  return structuredRecords(world, 'DBInstances').find(item => item['DBInstanceIdentifier'] === identifier)
}

Given(/^RDS に、クラスが ([\w.]+) で、(利用可能な|停止中の) DB インスタンス ([\w-]+) がある$/, function (this: AssertWorld, instanceClass: string, state: string, identifier: string) {
  const status = STATUSES.get(state.slice(0, -1))
  assert.ok(status !== undefined)
  const instances = [
    ...(databaseInstances.get(this) ?? []),
    { DBInstanceIdentifier: identifier, DBInstanceClass: instanceClass, DBInstanceStatus: status },
  ]
  databaseInstances.set(this, instances)
  installFakeOutput(sessionOf(this), outputOf(instances))
})

When('エージェントが、DB インスタンスの一覧を取得する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), 'aws_rds_describe_db_instances', {})
})

Then(/^DB インスタンス ([\w-]+) と ([\w-]+) の 2 件が返る$/, function (this: AssertWorld, first: string, second: string) {
  assert.deepEqual(structuredRecords(this, 'DBInstances').map(instance => instance['DBInstanceIdentifier']), [first, second])
})

Then(/^DB インスタンス ([\w-]+) のクラスが、([\w.]+) になる$/, function (this: AssertWorld, identifier: string, expected: string) {
  assert.equal(returnedInstance(this, identifier)?.['DBInstanceClass'], expected)
})

Then(/^DB インスタンス ([\w-]+) の状態が、(利用可能|停止中)になる$/, function (this: AssertWorld, identifier: string, state: string) {
  assert.equal(returnedInstance(this, identifier)?.['DBInstanceStatus'], STATUSES.get(state))
})
