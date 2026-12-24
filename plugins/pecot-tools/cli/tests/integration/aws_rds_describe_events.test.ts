import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { useToolSession } from '../_helpers/tool-session.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'

const { assertIsError, callRaw, installed } = useToolSession()

describe('排他指定', () => {
  it('start_time と duration を同時に指定した場合は、invalid-input として拒否する', async (context) => {
    await verifies(context, 'PT-AWS-RDS-DESCRIBE-EVENTS-02')
    await explains('`aws_rds_describe_events` の入力検証のテストです。意味が重なる 2 つの入力を同時に指定した場合に、失敗の種類が `invalid-input` で、詳細に併用できない旨（`cannot be combined`）が含まれることを確認します。')
    // duration は現在から遡る分数で、start_time / end_time と意味が重なる。
    givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())
    const result = await whenStep('start_time と duration を同時に指定して aws_rds_describe_events を呼ぶ', async () => callRaw('aws_rds_describe_events', {
      start_time: '2026-09-01T00:00:00Z',
      duration: 60,
    }))

    thenStepSync('invalid-input と併用できない旨の詳細を返す', () => {
      const structured = assertIsError('aws_rds_describe_events', result)
      expect(structured['kind']).toBe('invalid-input')
      expect(structured['detail']).toContain('cannot be combined')
    })
  })
})
