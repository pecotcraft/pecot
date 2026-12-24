import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { commandCalls, useToolSession } from '../_helpers/tool-session.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'

const { call, installed } = useToolSession()

describe('引数の組み立て', () => {
  it('aws_logs_describe_log_streams にすべての引数を渡すと、対応する awscli の引数を決まった順に並べて実行する', async () => {
    await explains('`aws_logs_describe_log_streams` の引数の組み立てのテストです。ロググループ名やプレフィックス、`profile` と `region` などをすべて指定した場合に、awscli へ期待どおりの引数が決まった順に渡されることを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    await whenStep('aws_logs_describe_log_streams を呼ぶ', async () => call('aws_logs_describe_log_streams', {
      log_group_name: '/aws/lambda/order-notifier',
      log_stream_name_prefix: '2026/09',
      order_by: 'LastEventTime',
      descending: true,
      max_items: 5,
      starting_token: 'token-1',
      profile: 'dev',
      region: 'ap-northeast-1',
    }))

    thenStepSync('ロググループ名などの指定が決まった順の引数で awscli に渡る', () => {
      expect(commandCalls(instance)).toEqual([[
        'logs', 'describe-log-streams',
        '--log-group-name', '/aws/lambda/order-notifier',
        '--log-stream-name-prefix', '2026/09',
        '--order-by', 'LastEventTime',
        '--descending',
        '--max-items', '5',
        '--starting-token', 'token-1',
        '--output', 'json', '--no-cli-pager',
        '--profile', 'dev',
        '--region', 'ap-northeast-1',
      ]])
    })
  })

  it('descending を指定しない場合は、--no-descending を付けて実行する', async (context) => {
    await verifies(context, 'PT-AWS-LOGS-DESCRIBE-LOG-STREAMS-02')
    await explains('`aws_logs_describe_log_streams` の引数の組み立てのテストです。`descending` を指定しない場合に、awscli へ `--no-descending` が渡されることを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    await whenStep('aws_logs_describe_log_streams を呼ぶ', async () => call('aws_logs_describe_log_streams', { log_group_name: 'g' }))

    thenStepSync('--no-descending 付きの引数が awscli に渡る', () => {
      expect(commandCalls(instance)).toEqual([[
        'logs', 'describe-log-streams',
        '--log-group-name', 'g',
        '--no-descending',
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })
})
