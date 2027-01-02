/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { commandCalls, useToolSession } from '../_helpers/tool-session.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PT-MCP-AWS_EC2_DESCRIBE_INSTANCES')

const { call, installed } = useToolSession()

describe('引数の組み立て', () => {
  it('filters のような配列の入力に配列の値が含まれる場合は、JSON の配列として載せて実行する', async () => {
    await explains('`aws_ec2_describe_instances` の引数の組み立てのテストです。`filters` の各項目が複数の値の配列を持つ場合に、awscli へ `Name` と `Values` を持つ JSON の配列として渡されることを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    await whenStep('aws_ec2_describe_instances を呼ぶ', async () => call('aws_ec2_describe_instances', {
      instance_ids: ['i-0a1b2c3d4e5f60718'],
      filters: [
        { name: 'instance-state-name', values: ['running', 'stopped'] },
        { name: 'tag:Name', values: ['order-api-01'] },
      ],
      max_items: 5,
    }))

    thenStepSync('配列の値を持つ filters が JSON の配列になって awscli に渡る', () => {
      expect(commandCalls(instance)).toEqual([[
        'ec2', 'describe-instances',
        '--instance-ids', 'i-0a1b2c3d4e5f60718',
        '--filters',
        '[{"Name":"instance-state-name","Values":["running","stopped"]},{"Name":"tag:Name","Values":["order-api-01"]}]',
        '--max-items', '5',
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })
})
