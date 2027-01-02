/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { commandCalls, useToolSession } from '../_helpers/tool-session.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PT-MCP-AWS_LOGS_GET_LOG_EVENTS')

const { call, installed } = useToolSession()

describe('引数の組み立て', () => {
  it('期間と件数の上限を渡すと、それぞれのオプションの値として実行する', async () => {
    await explains('`aws_logs_get_log_events` の引数の組み立てのテストです。`start_time`・`end_time`・`limit` を指定した場合に、awscli へ `--start-time`・`--end-time`・`--limit` の値として渡されることを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    await whenStep('aws_logs_get_log_events を呼ぶ', async () => call('aws_logs_get_log_events', {
      log_group_name: 'g',
      log_stream_name: 's',
      start_time: 1_756_684_800_000,
      end_time: 1_756_688_400_000,
      limit: 2,
    }))

    thenStepSync('期間と件数の上限が、オプションの値として awscli に渡る', () => {
      expect(commandCalls(instance)).toEqual([[
        'logs', 'get-log-events',
        '--log-group-name', 'g',
        '--log-stream-name', 's',
        '--start-time', '1756684800000',
        '--end-time', '1756688400000',
        '--limit', '2',
        '--no-start-from-head',
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })
})
