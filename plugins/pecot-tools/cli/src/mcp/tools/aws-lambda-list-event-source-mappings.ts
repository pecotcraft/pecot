import { z } from 'zod'

import { MAX_ITEMS_INPUTS, type AllowlistEntry } from '../../domain/allowlist.js'
import { allowlistedTool, awsObjects, COMMON_INPUT_SHAPE, MAX_ITEMS_PAGINATION_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

/**
`lambda list-event-source-mappings`。`--event-source-arn` と `--function-name` は、片方だけでも両方でも指定できる。
*/
const ENTRY: AllowlistEntry = {
  toolName: 'aws_lambda_list_event_source_mappings',
  service: 'lambda',
  subcommand: 'list-event-source-mappings',
  kind: 'read',
  jsonOutput: true,
  pagination: 'max-items',
  inputs: [
    {
      name: 'event_source_arn',
      kind: 'string',
      required: false,
      awsFlag: '--event-source-arn',
      pattern: /^arn:/,
    },
    { name: 'function_name', kind: 'string', required: false, awsFlag: '--function-name' },
    ...MAX_ITEMS_INPUTS,
  ],
}

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 60,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'List event source mappings',
    description: 'Lists the mappings between functions and event sources (SQS queues, DynamoDB streams, etc.). Filter by event_source_arn or function_name',
    inputSchema: z.object({
      event_source_arn: z.string().optional().describe('ARN of the event source (starts with arn:)'),
      function_name: z.string().optional().describe('Function name, partial ARN, or full ARN'),
      ...MAX_ITEMS_PAGINATION_SHAPE,
      ...COMMON_INPUT_SHAPE,
    }),
    responseShape: {
      EventSourceMappings: awsObjects('EventSourceMappingConfiguration objects of the Lambda ListEventSourceMappings response'),
    },
  }, options),
}
