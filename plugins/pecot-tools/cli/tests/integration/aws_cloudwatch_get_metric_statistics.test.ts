/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { commandCalls, useToolSession } from '../_helpers/tool-session.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PT-MCP-AWS_CLOUDWATCH_GET_METRIC_STATISTICS')

const { call, installed } = useToolSession()

describe('引数の組み立て', () => {
  it('dimensions のような配列の入力は、配列全体を JSON の 1 つの引数にして実行する', async () => {
    await explains('`aws_cloudwatch_get_metric_statistics` の引数の組み立てのテストです。`dimensions` に配列を指定した場合に、awscli へ配列全体が JSON 文字列の 1 つの引数として渡され、キー名が `Name` と `Value` に変換されることを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    await whenStep('aws_cloudwatch_get_metric_statistics を呼ぶ', async () => call('aws_cloudwatch_get_metric_statistics', {
      namespace: 'AWS/SQS',
      metric_name: 'NumberOfMessagesSent',
      dimensions: [{ name: 'QueueName', value: 'order-events' }],
      start_time: '2026-09-01T00:00:00Z',
      end_time: '2026-09-01T01:00:00Z',
      period: 300,
      statistics: ['Sum', 'Average'],
      unit: 'Count',
    }))

    thenStepSync('配列全体が JSON の 1 つの引数になって awscli に渡る', () => {
      expect(commandCalls(instance)).toEqual([[
        'cloudwatch', 'get-metric-statistics',
        '--namespace', 'AWS/SQS',
        '--metric-name', 'NumberOfMessagesSent',
        '--dimensions', '[{"Name":"QueueName","Value":"order-events"}]',
        '--start-time', '2026-09-01T00:00:00Z',
        '--end-time', '2026-09-01T01:00:00Z',
        '--period', '300',
        '--statistics', 'Sum', 'Average',
        '--unit', 'Count',
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })
})
