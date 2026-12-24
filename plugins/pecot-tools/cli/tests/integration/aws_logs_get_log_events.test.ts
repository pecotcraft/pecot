import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { commandCalls, useToolSession } from '../_helpers/tool-session.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'

const { call, installed } = useToolSession()

describe('引数の組み立て', () => {
  it('start_from_head を指定しない場合は、--no-start-from-head を付けて実行する', async (context) => {
    await verifies(context, 'PT-AWS-LOGS-GET-LOG-EVENTS-02')
    await explains('`aws_logs_get_log_events` の引数の組み立てのテストです。真偽値の `start_from_head` を指定しない場合に、awscli へ `--no-start-from-head` が渡されることを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    await whenStep('aws_logs_get_log_events を呼ぶ', async () => call('aws_logs_get_log_events', {
      log_group_name: 'g',
      log_stream_name: 's',
      limit: 10,
    }))

    thenStepSync('--no-start-from-head 付きの引数が awscli に渡る', () => {
      expect(commandCalls(instance)).toEqual([[
        'logs', 'get-log-events',
        '--log-group-name', 'g',
        '--log-stream-name', 's',
        '--limit', '10',
        '--no-start-from-head',
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })
})
