/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { awscliCalls, callTool, installFakeOutput, sessionOf } from './session.js'
import { structuredRecords } from './structured-content.js'

const TOOL = 'aws_ec2_describe_instances'
const STOPPED = 'stopped'

/**
awscli が、インスタンスの ID の条件として受け取る引数の期待値
*/
const expectedConditions = new WeakMap<AssertWorld, readonly string[]>()

function returnedInstances(world: AssertWorld): readonly Readonly<Record<string, unknown>>[] {
  return structuredRecords(world, 'Reservations')
    .flatMap((reservation): readonly unknown[] => (Array.isArray(reservation['Instances']) ? reservation['Instances'] : []))
    .filter(instance => isRecord(instance))
}

Given(/^EC2 に、停止中のインスタンス ([\w-]+) と、ほかのインスタンスがある$/, function (this: AssertWorld, id: string) {
  expectedConditions.set(this, ['--instance-ids', id])
  const reservations = [{ Instances: [{ InstanceId: id, State: { Name: STOPPED } }] }]
  installFakeOutput(sessionOf(this), { stdout: JSON.stringify({ Reservations: reservations }) })
})

When(/^エージェントが、インスタンス ([\w-]+) の情報を取得する$/, async function (this: AssertWorld, id: string) {
  await callTool(sessionOf(this), TOOL, { instance_ids: [id] })
})

When(/^エージェントが、名前 ([\w-]+) を ID として指定して、インスタンスの情報を取得する$/, async function (this: AssertWorld, name: string) {
  await callTool(sessionOf(this), TOOL, { instance_ids: [name] })
})

Then(/^インスタンス ([\w-]+) の 1 件だけが返る$/, function (this: AssertWorld, id: string) {
  assert.deepEqual(returnedInstances(this).map(instance => instance['InstanceId']), [id])
  // テストダブルは条件を判定しないので、awscli が受け取った条件も比べる
  const received = awscliCalls(sessionOf(this)).find(arguments_ => arguments_[1] === 'describe-instances')
  assert.ok(received !== undefined, 'awscli の ec2 describe-instances が実行されていません')
  assert.deepEqual(received.slice(2, received.indexOf('--output')), expectedConditions.get(this))
})

Then(/^インスタンス ([\w-]+) の状態が、停止中になる$/, function (this: AssertWorld, id: string) {
  const states = returnedInstances(this)
    .filter(instance => instance['InstanceId'] === id)
    .map(({ State: state }) => (isRecord(state) ? state['Name'] : state))
  assert.deepEqual(states, [STOPPED])
})
