/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { commandCalls, useToolSession } from '../_helpers/tool-session.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PT-MCP-AWS_RDS_DESCRIBE_DB_CLUSTERS')

const { call, installed } = useToolSession()

describe('引数の組み立て', () => {
  it('DB クラスターの識別子を渡すと、オプションの値として実行する', async () => {
    await explains('`aws_rds_describe_db_clusters` の引数の組み立てのテストです。`db_cluster_identifier` を指定した場合に、awscli へ `--db-cluster-identifier` の値として渡されることを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    await whenStep('aws_rds_describe_db_clusters を呼ぶ', async () => call('aws_rds_describe_db_clusters', { db_cluster_identifier: 'billing-cluster' }))

    thenStepSync('識別子が、オプションの値として awscli に渡る', () => {
      expect(commandCalls(instance)).toEqual([[
        'rds', 'describe-db-clusters',
        '--db-cluster-identifier', 'billing-cluster',
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })
})
