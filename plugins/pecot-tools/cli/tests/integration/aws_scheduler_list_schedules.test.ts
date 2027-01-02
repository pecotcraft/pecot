/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { commandCalls, useToolSession } from '../_helpers/tool-session.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PT-MCP-AWS_SCHEDULER_LIST_SCHEDULES')

const { call, installed } = useToolSession()

describe('引数の組み立て', () => {
  it('名前の接頭辞を渡すと、オプションの値として実行する', async () => {
    await explains('`aws_scheduler_list_schedules` の引数の組み立てのテストです。`name_prefix` を指定した場合に、awscli へ `--name-prefix` の値として渡されることを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    await whenStep('aws_scheduler_list_schedules を呼ぶ', async () => call('aws_scheduler_list_schedules', { name_prefix: 'order-' }))

    thenStepSync('接頭辞が、オプションの値として awscli に渡る', () => {
      expect(commandCalls(instance)).toEqual([[
        'scheduler', 'list-schedules',
        '--name-prefix', 'order-',
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })
})
