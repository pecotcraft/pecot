import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { commandCalls, useToolSession } from '../_helpers/tool-session.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'

const { assertIsError, call, callRaw, installed } = useToolSession()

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
})

describe('排他指定', () => {
  it('log_stream_names と log_stream_name_prefix を同時に指定した場合は、invalid-input として拒否する', async (context) => {
    await verifies(context, 'PT-AWS-LOGS-FILTER-LOG-EVENTS-02')
    await explains('`aws_logs_filter_log_events` の入力検証のテストです。排他の関係にある 2 つの入力を同時に指定した場合に、失敗の種類が `invalid-input` で、詳細に併用できない旨（`cannot be combined`）が含まれることを確認します。')
    givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())
    const result = await whenStep('log_stream_names と log_stream_name_prefix を同時に指定して aws_logs_filter_log_events を呼ぶ', async () => callRaw('aws_logs_filter_log_events', {
      log_group_name: 'g',
      log_stream_names: ['a'],
      log_stream_name_prefix: 'p',
    }))

    thenStepSync('invalid-input と併用できない旨の詳細を返す', () => {
      const structured = assertIsError('aws_logs_filter_log_events', result)
      expect(structured['kind']).toBe('invalid-input')
      expect(structured['detail']).toContain('cannot be combined')
    })
  })
})
