/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { commandCalls, useToolSession } from '../_helpers/tool-session.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PT-MCP-AWS_ATHENA_START_QUERY_EXECUTION')

const { call, installed } = useToolSession()

describe('引数の組み立て', () => {
  it('Athena のクエリ開始で database・catalog・output_location を指定すると、shorthand 形式の 2 つのオプションにまとめて実行する', async () => {
    await explains('`aws_athena_start_query_execution` の引数の組み立てのテストです。`database` などを指定した場合は、`--query-execution-context` と `--result-configuration` にまとめて渡されることを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    await whenStep('aws_athena_start_query_execution を呼ぶ', async () => call('aws_athena_start_query_execution', {
      query_string: 'SELECT 1',
      work_group: 'primary',
      database: 'analytics',
      catalog: 'awsdatacatalog',
      output_location: 's3://example-athena-results/',
    }))

    thenStepSync('--query-execution-context と --result-configuration にまとめた引数が awscli に渡る', () => {
      expect(commandCalls(instance)).toEqual([[
        'athena', 'start-query-execution',
        '--query-string', 'SELECT 1',
        '--work-group', 'primary',
        '--query-execution-context', 'Database=analytics,Catalog=awsdatacatalog',
        '--result-configuration', 'OutputLocation=s3://example-athena-results/',
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })

  it('Athena のクエリ開始で database などを指定しない場合は、shorthand 形式のオプションを付けずに実行する', async () => {
    await explains('`aws_athena_start_query_execution` の引数の組み立てのテストです。`query_string` だけを指定した場合は、shorthand 形式のオプションが awscli の引数に含まれないことを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    await whenStep('aws_athena_start_query_execution を呼ぶ', async () => call('aws_athena_start_query_execution', { query_string: 'SELECT 1' }))

    thenStepSync('shorthand 形式のオプションを含まない引数が awscli に渡る', () => {
      expect(commandCalls(instance)).toEqual([[
        'athena', 'start-query-execution',
        '--query-string', 'SELECT 1',
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })
})
