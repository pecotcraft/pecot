/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { commandCalls, useToolSession } from '../_helpers/tool-session.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PT-MCP-AWS_LAMBDA_GET_FUNCTION_CONFIGURATION')

const { call, installed } = useToolSession()

describe('引数の組み立て', () => {
  it('function_name と qualifier を渡すと、--function-name と --qualifier を付けて実行する', async () => {
    await explains('`aws_lambda_get_function_configuration` の引数の組み立てのテストです。`function_name` と `qualifier` を指定した場合に、awscli へ `--function-name` と `--qualifier` が渡されることを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    await whenStep('aws_lambda_get_function_configuration を呼ぶ', async () => call('aws_lambda_get_function_configuration', {
      function_name: 'order-notifier',
      qualifier: 'live',
    }))

    thenStepSync('--function-name と --qualifier 付きの引数が awscli に渡る', () => {
      expect(commandCalls(instance)).toEqual([[
        'lambda', 'get-function-configuration',
        '--function-name', 'order-notifier',
        '--qualifier', 'live',
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })
})
