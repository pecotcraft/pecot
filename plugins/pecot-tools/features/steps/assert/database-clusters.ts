/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { callTool, installFakeOutput, sessionOf } from './session.js'
import { structuredRecords } from './structured-content.js'

interface DatabaseCluster {
  readonly DBClusterIdentifier: string
  readonly Status: string
}

function databaseCluster(identifier: string, status: string): DatabaseCluster {
  return { DBClusterIdentifier: identifier, Status: status }
}

function clustersOutput(clusters: readonly DatabaseCluster[]): { readonly stdout: string } {
  return { stdout: JSON.stringify({ DBClusters: clusters }) }
}

const STATUSES = new Map([['利用可能', 'available'], ['停止中', 'stopped']])

function statusOf(state: string): string {
  const status = STATUSES.get(state)
  assert.ok(status !== undefined, `step 定義に、この状態がありません: ${state}`)
  return status
}

Given(/^RDS に、(利用可能な|停止中の) DB クラスター ([\w-]+) と、(利用可能な|停止中の) DB クラスター ([\w-]+) がある$/, function (this: AssertWorld, firstState: string, first: string, secondState: string, second: string) {
  const clusters = [databaseCluster(first, statusOf(firstState.slice(0, -1))), databaseCluster(second, statusOf(secondState.slice(0, -1)))]
  installFakeOutput(sessionOf(this), clustersOutput(clusters))
})

When('エージェントが、DB クラスターの一覧を取得する', async function (this: AssertWorld) {
  await callTool(sessionOf(this), 'aws_rds_describe_db_clusters', {})
})

Then(/^DB クラスター ([\w-]+) と ([\w-]+) の 2 件が返る$/, function (this: AssertWorld, first: string, second: string) {
  assert.deepEqual(structuredRecords(this, 'DBClusters').map(cluster => cluster['DBClusterIdentifier']), [first, second])
})

Then(/^DB クラスター ([\w-]+) の状態が、(利用可能|停止中)になる$/, function (this: AssertWorld, identifier: string, state: string) {
  const cluster = structuredRecords(this, 'DBClusters').find(item => item['DBClusterIdentifier'] === identifier)
  assert.equal(cluster?.['Status'], statusOf(state))
})
