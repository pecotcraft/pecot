/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { commandCalls, useToolSession } from '../_helpers/tool-session.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PT-MCP-AWS_S3_LS')

const { call, installed } = useToolSession()

describe('引数の組み立て', () => {
  it('S3 の一覧では、位置引数を先に置き、--output json を付けずに実行する', async () => {
    await explains('`aws_s3_ls` の引数の組み立てのテストです。`s3_uri` を指定した場合に、awscli へ `s3 ls` の直後に S3 の URI を置いた引数が渡され、`--output json` が含まれないことを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    await whenStep('aws_s3_ls を呼ぶ', async () => call('aws_s3_ls', { s3_uri: 's3://example-bucket/logs/' }))

    thenStepSync('位置引数を先に置き、--output json を含まない引数が awscli に渡る', () => {
      expect(commandCalls(instance)).toEqual([
        ['s3', 'ls', 's3://example-bucket/logs/', '--no-cli-pager'],
      ])
    })
  })
})
