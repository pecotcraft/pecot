import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { commandCalls, useToolSession } from '../_helpers/tool-session.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'

const { assertIsError, call, callRaw, installed } = useToolSession()

describe('引数の組み立て', () => {
  it('ECR のイメージ取得で tag_status を指定すると、shorthand 形式の --filter にまとめて実行する', async (context) => {
    await verifies(context, 'PT-AWS-ECR-DESCRIBE-IMAGES-02')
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

describe('排他指定', () => {
  it('image_ids と starting_token を同時に指定した場合は、invalid-input として拒否する', async (context) => {
    await verifies(context, 'PT-AWS-ECR-DESCRIBE-IMAGES-03')
    await explains('`aws_ecr_describe_images` の入力検証のテストです。ECR の API が受け付けない組み合わせを指定した場合に、失敗の種類が `invalid-input` で、詳細に併用できない旨（`cannot be combined`）が含まれることを確認します。')
    // ECR の API は imageIds 指定時に nextToken を受け付けない。
    givenStepSync('awscli のテストダブルがあり、MCP のサーバにつながっている', () => installed())
    const result = await whenStep('image_ids と starting_token を同時に指定して aws_ecr_describe_images を呼ぶ', async () => callRaw('aws_ecr_describe_images', {
      repository_name: 'order-api',
      image_ids: [{ image_tag: 'latest' }],
      starting_token: 'token-1',
    }))

    thenStepSync('invalid-input と併用できない旨の詳細を返す', () => {
      const structured = assertIsError('aws_ecr_describe_images', result)
      expect(structured['kind']).toBe('invalid-input')
      expect(structured['detail']).toContain('cannot be combined')
    })
  })
})
