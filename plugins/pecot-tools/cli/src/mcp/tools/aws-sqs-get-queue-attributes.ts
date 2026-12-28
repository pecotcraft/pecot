import { z } from 'zod'

import type { AllowlistEntry } from '../../domain/allowlist.js'
import { allowlistedTool, COMMON_INPUT_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

const ENTRY: AllowlistEntry = {
  toolName: 'aws_sqs_get_queue_attributes',
  service: 'sqs',
  subcommand: 'get-queue-attributes',
  kind: 'read',
  jsonOutput: true,
  pagination: 'none',
  inputs: [
    { name: 'queue_url', kind: 'string', required: true, awsFlag: '--queue-url', pattern: /^https:\/\// },
    {
      name: 'attribute_names',
      kind: 'string-list',
      required: false,
      awsFlag: '--attribute-names',
      default: ['All'],
    },
  ],
  truncationAdvice: {
    inputs: ['attribute_names'],
    message: 'Specify only the attributes you need in attribute_names.',
  },
}

/**
Attribute names to get. Defaults to all attributes。
*/
const ATTRIBUTE_NAMES_INPUT = z.array(z.string()).default(['All']).describe('Attribute names to get. Defaults to all attributes')

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 130,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'Get SQS queue attributes',
    description: 'Returns the attributes of one queue (backlog counts, visibility timeout, dead-letter queue settings, etc.)',
    inputSchema: z.object({
      queue_url: z.string().describe('Queue URL (starts with https://)'),
      attribute_names: ATTRIBUTE_NAMES_INPUT,
      ...COMMON_INPUT_SHAPE,
      region: COMMON_INPUT_SHAPE.region
        .describe('AWS region (e.g. ap-northeast-1). Specify the same region as in queue_url. If omitted, the awscli default resolution applies, which may differ from the region in queue_url'),
    }),
    responseShape: {
      Attributes: z.record(z.string(), z.string()).describe('Map of attribute names to values (SQS GetQueueAttributes response)'),
    },
  }, options),
}
