/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { commandCalls, useToolSession } from '../_helpers/tool-session.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PT-MCP-AWS_RDS_DESCRIBE_EVENTS')

const { call, installed } = useToolSession()

describe('引数の組み立て', () => {
  it('現在からさかのぼる分数を渡すと、オプションの値として実行する', async () => {
    await explains('`aws_rds_describe_events` の引数の組み立てのテストです。`duration` を指定した場合に、awscli へ `--duration` の値として渡されることを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    await whenStep('aws_rds_describe_events を呼ぶ', async () => call('aws_rds_describe_events', { duration: 60 }))

    thenStepSync('分数が、オプションの値として awscli に渡る', () => {
      expect(commandCalls(instance)).toEqual([[
        'rds', 'describe-events',
        '--duration', '60',
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })
})
