// tag_status は awscli の `--filter tagStatus=<値>` へ合成する（Athena と同じく shorthand を書かせない）。

import { z } from 'zod'

import { MAX_ITEMS_INPUTS, type AllowlistEntry } from '../../domain/allowlist.js'
import { allowlistedTool, awsObjects, COMMON_INPUT_SHAPE, MAX_ITEMS_PAGINATION_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

/**
`ecr describe-images`。`tag_status` は shorthand の `--filter tagStatus=<値>` へ合成する。`imageStatus` は公開しない。
ECR の API が `imageIds` の指定時に `nextToken` を受け付けないので、`image_ids` と `starting_token` は排他にする。
*/
const ENTRY: AllowlistEntry = {
  toolName: 'aws_ecr_describe_images',
  service: 'ecr',
  subcommand: 'describe-images',
  kind: 'read',
  jsonOutput: true,
  pagination: 'max-items',
  inputs: [
    { name: 'repository_name', kind: 'string', required: true, awsFlag: '--repository-name' },
    {
      name: 'registry_id',
      kind: 'string',
      required: false,
      awsFlag: '--registry-id',
      pattern: /^\d{12}$/,
    },
    {
      name: 'image_ids',
      kind: 'shorthand-list',
      required: false,
      awsFlag: '--image-ids',
      elements: [
        { key: 'imageTag', field: 'image_tag' },
        { key: 'imageDigest', field: 'image_digest' },
      ],
    },
    {
      name: 'tag_status',
      kind: 'enum',
      required: false,
      values: ['TAGGED', 'UNTAGGED', 'ANY'],
    },
    {
      name: 'filter',
      kind: 'shorthand',
      required: false,
      awsFlag: '--filter',
      parts: [{ key: 'tagStatus', from: 'tag_status' }],
    },
    ...MAX_ITEMS_INPUTS,
  ],
  exclusive: [['image_ids', 'starting_token']],
}

/**
取得するイメージの指定 1 件。タグとダイジェストのどちらか一方でよい。strictObject は宣言外のキーを SDK に拒否させるため。
*/
const IMAGE_ID_ELEMENT = z.strictObject({
  image_tag: z.string().optional().describe('Image tag'),
  image_digest: z.string().optional().describe('Image digest (sha256:... form)'),
})

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 230,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'List ECR images',
    description: 'Returns tags, digests, and push times of images in a repository. Use it to check deploy times. Only ACTIVE images are returned',
    inputSchema: z.object({
      repository_name: z.string().describe('Repository name'),
      registry_id: z.string().optional().describe('AWS account ID of the registry (12 digits). If omitted, the default registry'),
      image_ids: z.array(IMAGE_ID_ELEMENT).max(100).optional()
        .describe('Images to get. Each element needs at least one of image_tag and image_digest. Cannot be combined with starting_token'),
      tag_status: z.enum(['TAGGED', 'UNTAGGED', 'ANY']).optional()
        .describe('Filter by whether the image is tagged. If omitted, no filtering'),
      ...MAX_ITEMS_PAGINATION_SHAPE,
      ...COMMON_INPUT_SHAPE,
    }),
    responseShape: {
      imageDetails: awsObjects('ImageDetail objects of the ECR DescribeImages response'),
    },
  }, options),
}
