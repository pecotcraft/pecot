/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { installFakeOutput, sessionOf } from './session.js'
import { structuredValue } from './structured-content.js'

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

/**
結果の DBClusters の要素
*/
function returnedClusters(world: AssertWorld): readonly Readonly<Record<string, unknown>>[] {
  const clusters: unknown = structuredValue(world, 'DBClusters')
  assert.ok(Array.isArray(clusters), 'DBClusters が配列ではありません')
  return clusters.filter(cluster => isRecord(cluster))
}

function returnedIdentifiers(world: AssertWorld): readonly unknown[] {
  return returnedClusters(world).map(cluster => cluster['DBClusterIdentifier'])
}

Given(/^RDS に、状態が `(\w+)` の DB クラスター `([\w-]+)` と、状態が `(\w+)` の DB クラスター `([\w-]+)` がある$/, function (this: AssertWorld, firstStatus: string, first: string, secondStatus: string, second: string) {
  const clusters = [databaseCluster(first, firstStatus), databaseCluster(second, secondStatus)]
  // 識別子が awscli に渡らないと、全件の出力が返る
  installFakeOutput(sessionOf(this), clustersOutput(clusters), {
    option: '--db-cluster-identifier',
    outputs: Object.fromEntries(clusters.map(cluster => [cluster.DBClusterIdentifier, clustersOutput([cluster])])),
  })
})

Then(/^結果の `DBClusters` の `DBClusterIdentifier` が、`([\w-]+)` と `([\w-]+)` の 2 件になる$/, function (this: AssertWorld, first: string, second: string) {
  assert.deepEqual(returnedIdentifiers(this), [first, second])
})

Then(/^結果の `DBClusters` の `DBClusterIdentifier` が、`([\w-]+)` の 1 件だけになる$/, function (this: AssertWorld, identifier: string) {
  assert.deepEqual(returnedIdentifiers(this), [identifier])
})

Then(/^結果の `DBClusters` の `([\w-]+)` の `Status` が `(\w+)` になる$/, function (this: AssertWorld, identifier: string, status: string) {
  const cluster = returnedClusters(this).find(item => item['DBClusterIdentifier'] === identifier)
  assert.equal(cluster?.['Status'], status)
})
