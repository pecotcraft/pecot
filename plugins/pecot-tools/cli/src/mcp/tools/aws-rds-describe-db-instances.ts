import { z } from 'zod'

import { MAX_ITEMS_INPUTS, type AllowlistEntry } from '../../domain/allowlist.js'
import { allowlistedTool, awsObjects, COMMON_INPUT_SHAPE, MAX_ITEMS_PAGINATION_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

const ENTRY: AllowlistEntry = {
  toolName: 'aws_rds_describe_db_instances',
  service: 'rds',
  subcommand: 'describe-db-instances',
  kind: 'read',
  jsonOutput: true,
  pagination: 'max-items',
  inputs: [
    {
      name: 'db_instance_identifier',
      kind: 'string',
      required: false,
      awsFlag: '--db-instance-identifier',
    },
    ...MAX_ITEMS_INPUTS,
  ],
}

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 200,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'List DB instances',
    description: 'Returns the configuration and state of DB instances (DBInstanceStatus, endpoint, etc.). Narrow to one with db_instance_identifier',
    inputSchema: z.object({
      db_instance_identifier: z.string().optional().describe('Instance identifier or ARN. If omitted, all instances'),
      ...MAX_ITEMS_PAGINATION_SHAPE,
      ...COMMON_INPUT_SHAPE,
    }),
    responseShape: {
      DBInstances: awsObjects('DBInstance objects of the RDS DescribeDBInstances response'),
    },
  }, options),
}
