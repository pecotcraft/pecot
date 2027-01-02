/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { commandCalls, useToolSession } from '../_helpers/tool-session.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PT-MCP-AWS_LOGS_FILTER_LOG_EVENTS')

const { call, installed } = useToolSession()

describe('引数の組み立て', () => {
  it('aws_logs_filter_log_events に文字列の一覧を渡すと、1 要素ごとに 1 つの引数として並べて実行する', async () => {
    await explains('`aws_logs_filter_log_events` の引数の組み立てのテストです。`log_stream_names` に 2 つの値を指定した場合に、awscli の引数として 1 つの値ごとに別の要素で渡されることを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    await whenStep('aws_logs_filter_log_events を呼ぶ', async () => call('aws_logs_filter_log_events', {
      log_group_name: 'g',
      log_stream_names: ['a', 'b'],
      filter_pattern: 'ERROR',
      start_time: 1_756_684_800_000,
      end_time: 1_756_688_400_000,
    }))

    thenStepSync('文字列の一覧が 1 要素ごとの引数になって awscli に渡る', () => {
      expect(commandCalls(instance)).toEqual([[
        'logs', 'filter-log-events',
        '--log-group-name', 'g',
        '--log-stream-names', 'a', 'b',
        '--filter-pattern', 'ERROR',
        '--start-time', '1756684800000',
        '--end-time', '1756688400000',
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })
  it('ログストリームの名前の接頭辞を渡すと、オプションの値として実行する', async () => {
    await explains('`aws_logs_filter_log_events` の引数の組み立てのテストです。`log_stream_name_prefix` を指定した場合に、awscli へ `--log-stream-name-prefix` の値として渡されることを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    await whenStep('aws_logs_filter_log_events を呼ぶ', async () => call('aws_logs_filter_log_events', { log_group_name: 'g', log_stream_name_prefix: '2026/09' }))

    thenStepSync('接頭辞が、オプションの値として awscli に渡る', () => {
      expect(commandCalls(instance)).toEqual([[
        'logs', 'filter-log-events',
        '--log-group-name', 'g',
        '--log-stream-name-prefix', '2026/09',
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })
})
