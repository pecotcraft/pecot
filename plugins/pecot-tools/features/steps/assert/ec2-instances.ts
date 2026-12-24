/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { awscliCalls, installFakeOutput, sessionOf } from './session.js'
import { structuredValue } from './structured-content.js'

interface Instance {
  readonly id: string
  readonly state: string
}

/**
awscli が条件として受け取る引数の期待値
*/
const expectedConditions = new WeakMap<AssertWorld, readonly string[]>()

/**
条件に合うインスタンスを返す awscli のテストダブルにする
*/
function installInstances(world: AssertWorld, matched: readonly Instance[], conditions: readonly string[]): void {
  expectedConditions.set(world, conditions)
  const reservations = matched.map(({ id, state }) => ({ Instances: [{ InstanceId: id, State: { Name: state } }] }))
  installFakeOutput(sessionOf(world), { stdout: JSON.stringify({ Reservations: reservations }) })
}

/**
テストダブルは条件を判定しないので、結果のほかに、awscli が受け取った条件も比べる
*/
function assertConditions(world: AssertWorld): void {
  const received = awscliCalls(sessionOf(world)).find(arguments_ => arguments_[1] === 'describe-instances')
  if (received === undefined) throw new Error('awscli の ec2 describe-instances が実行されていません')
  assert.deepEqual(received.slice(2, received.indexOf('--output')), expectedConditions.get(world))
}

function reservationsOf(world: AssertWorld): readonly unknown[] {
  const reservations = structuredValue(world, 'Reservations')
  assert.ok(Array.isArray(reservations), 'Reservations が配列ではありません')
  return reservations
}

function instancesOf(reservation: unknown): readonly unknown[] {
  const instances = isRecord(reservation) ? reservation['Instances'] : undefined
  return Array.isArray(instances) ? instances : []
}

/**
インスタンスの ID と状態を空白でつないだ文字列
*/
function instanceLine(instance: unknown): string {
  if (!isRecord(instance)) return String(instance)
  const state = isRecord(instance['State']) ? instance['State']['Name'] : undefined
  return `${String(instance['InstanceId'])} ${String(state)}`
}

Given(/^EC2 に、`([\w-]+)` のインスタンス `([\w-]+)` と `([\w-]+)` のインスタンス `([\w-]+)` がある$/, function (this: AssertWorld, firstState: string, first: string, secondState: string, second: string) {
  installInstances(this, [{ id: first, state: firstState }, { id: second, state: secondState }], [])
})

Given(/^EC2 に、`([\w-]+)` のインスタンス `([\w-]+)` と、ほかのインスタンスがある$/, function (this: AssertWorld, state: string, id: string) {
  installInstances(this, [{ id, state }], ['--instance-ids', id])
})

Given(/^EC2 に、`[\w-]+` のインスタンス `[\w-]+` があり、`([\w-]+)` のインスタンスは無い$/, function (this: AssertWorld, absentState: string) {
  installInstances(this, [], ['--filters', JSON.stringify([{ Name: 'instance-state-name', Values: [absentState] }])])
})

Then(/^結果の structuredContent の `Reservations` にあるインスタンスは、次の ID と状態の (\d+) 件になる$/, function (this: AssertWorld, count: string, block: string) {
  const lines = reservationsOf(this).flatMap(reservation => instancesOf(reservation)).map(instance => instanceLine(instance))
  assert.deepEqual({ count: lines.length, lines }, { count: Number(count), lines: block.split('\n') })
  assertConditions(this)
})

Then('結果の structuredContent の `Reservations` が、空の配列になる', function (this: AssertWorld) {
  assert.deepEqual(reservationsOf(this), [])
  assertConditions(this)
})
