import { z } from 'zod'

import { MAX_ITEMS_INPUTS, type AllowlistEntry } from '../../domain/allowlist.js'
import { allowlistedTool, awsObjects, COMMON_INPUT_SHAPE, MAX_ITEMS_PAGINATION_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

const ENTRY: AllowlistEntry = {
  toolName: 'aws_logs_describe_log_streams',
  service: 'logs',
  subcommand: 'describe-log-streams',
  kind: 'read',
  jsonOutput: true,
  pagination: 'max-items',
  inputs: [
    { name: 'log_group_name', kind: 'string', required: true, awsFlag: '--log-group-name' },
    { name: 'log_stream_name_prefix', kind: 'string', required: false, awsFlag: '--log-stream-name-prefix' },
    {
      name: 'order_by',
      kind: 'enum',
      required: false,
      awsFlag: '--order-by',
      values: ['LogStreamName', 'LastEventTime'],
    },
    { name: 'descending', kind: 'boolean', required: false, awsFlag: '--descending', default: false },
    ...MAX_ITEMS_INPUTS,
  ],
}

/**
並び順の指定。既定は昇順（false）。
*/
const DESCENDING_INPUT = z.boolean().default(false).describe('If true, sorts in descending order')

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 80,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'List log streams',
    description: 'Lists log streams in a log group. To find the latest stream, set order_by to LastEventTime and descending to true',
    inputSchema: z.object({
      log_group_name: z.string().describe('Target log group name'),
      log_stream_name_prefix: z.string().optional().describe('Log stream name prefix. Cannot be combined with order_by LastEventTime'),
      order_by: z.enum(['LogStreamName', 'LastEventTime']).optional().describe('Sort key. LastEventTime cannot be combined with log_stream_name_prefix'),
      descending: DESCENDING_INPUT,
      ...MAX_ITEMS_PAGINATION_SHAPE,
      ...COMMON_INPUT_SHAPE,
    }),
    responseShape: {
      logStreams: awsObjects('LogStream objects of the CloudWatch Logs DescribeLogStreams response'),
    },
  }, options),
}
