import { z } from 'zod'

import { MAX_ITEMS_INPUTS, type AllowlistEntry } from '../../domain/allowlist.js'
import { allowlistedTool, awsObjects, COMMON_INPUT_SHAPE, MAX_ITEMS_PAGINATION_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

const ENTRY: AllowlistEntry = {
  toolName: 'aws_logs_describe_log_groups',
  service: 'logs',
  subcommand: 'describe-log-groups',
  kind: 'read',
  jsonOutput: true,
  pagination: 'max-items',
  inputs: [
    { name: 'log_group_name_prefix', kind: 'string', required: false, awsFlag: '--log-group-name-prefix' },
    ...MAX_ITEMS_INPUTS,
  ],
}

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 70,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'List log groups',
    description: 'Lists CloudWatch Logs log groups. Narrow by prefix with log_group_name_prefix',
    inputSchema: z.object({
      log_group_name_prefix: z.string().optional().describe('Log group name prefix'),
      ...MAX_ITEMS_PAGINATION_SHAPE,
      ...COMMON_INPUT_SHAPE,
    }),
    responseShape: {
      logGroups: awsObjects('LogGroup objects of the CloudWatch Logs DescribeLogGroups response'),
    },
  }, options),
}
