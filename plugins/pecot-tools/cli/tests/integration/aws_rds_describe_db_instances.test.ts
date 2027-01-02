/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { commandCalls, useToolSession } from '../_helpers/tool-session.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PT-MCP-AWS_RDS_DESCRIBE_DB_INSTANCES')

const { call, installed } = useToolSession()

describe('引数の組み立て', () => {
  it('DB インスタンスの識別子を渡すと、オプションの値として実行する', async () => {
    await explains('`aws_rds_describe_db_instances` の引数の組み立てのテストです。`db_instance_identifier` を指定した場合に、awscli へ `--db-instance-identifier` の値として渡されることを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    await whenStep('aws_rds_describe_db_instances を呼ぶ', async () => call('aws_rds_describe_db_instances', { db_instance_identifier: 'report-db' }))

    thenStepSync('識別子が、オプションの値として awscli に渡る', () => {
      expect(commandCalls(instance)).toEqual([[
        'rds', 'describe-db-instances',
        '--db-instance-identifier', 'report-db',
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })
})
