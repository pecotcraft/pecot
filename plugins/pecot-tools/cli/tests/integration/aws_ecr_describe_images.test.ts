/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { commandCalls, useToolSession } from '../_helpers/tool-session.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PT-MCP-AWS_ECR_DESCRIBE_IMAGES')

const { call, installed } = useToolSession()

describe('引数の組み立て', () => {
  it('ECR のイメージ取得で tag_status を指定すると、shorthand 形式の --filter にまとめて実行する', async () => {
    await explains('`aws_ecr_describe_images` の引数の組み立てのテストです。`tag_status` に `TAGGED` を指定した場合は、awscli へ `--filter tagStatus=TAGGED` が渡されることを確認します。')
    const instance = givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())

    await whenStep('aws_ecr_describe_images を呼ぶ', async () => call('aws_ecr_describe_images', {
      repository_name: 'order-api',
      registry_id: '123456789012',
      image_ids: [{ image_tag: '2026.09.01' }, { image_digest: 'sha256:0a1b' }],
      tag_status: 'TAGGED',
    }))

    thenStepSync('--filter tagStatus=TAGGED を含む引数が awscli に渡る', () => {
      expect(commandCalls(instance)).toEqual([[
        'ecr', 'describe-images',
        '--repository-name', 'order-api',
        '--registry-id', '123456789012',
        '--image-ids', '[{"imageTag":"2026.09.01"},{"imageDigest":"sha256:0a1b"}]',
        '--filter', 'tagStatus=TAGGED',
        '--output', 'json', '--no-cli-pager',
      ]])
    })
  })
})
