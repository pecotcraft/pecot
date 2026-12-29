import { z } from 'zod'

import { MAX_ITEMS_INPUTS, type AllowlistEntry } from '../../domain/allowlist.js'
import { allowlistedTool, COMMON_INPUT_SHAPE, MAX_ITEMS_PAGINATION_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

const ENTRY: AllowlistEntry = {
  toolName: 'aws_sqs_list_queues',
  service: 'sqs',
  subcommand: 'list-queues',
  kind: 'read',
  jsonOutput: true,
  pagination: 'max-items',
  inputs: [
    { name: 'queue_name_prefix', kind: 'string', required: false, awsFlag: '--queue-name-prefix' },
    ...MAX_ITEMS_INPUTS,
  ],
  // SQS は MaxResults の無い要求に NextToken を返さず、awscli は --page-size があるときだけ MaxResults を送信する。1000 は MaxResults の上限
  fixedArguments: ['--page-size', '1000'],
}

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 120,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'List SQS queues',
    description: 'Lists SQS queue URLs. Narrow by name prefix with queue_name_prefix',
    inputSchema: z.object({
      queue_name_prefix: z.string().optional().describe('Queue name prefix'),
      ...MAX_ITEMS_PAGINATION_SHAPE,
      ...COMMON_INPUT_SHAPE,
    }),
    responseShape: {
      QueueUrls: z.array(z.string()).describe('Queue URLs (SQS ListQueues response)'),
    },
  }, options),
}
