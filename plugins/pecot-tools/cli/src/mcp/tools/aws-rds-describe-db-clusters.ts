import { z } from 'zod'

import { MAX_ITEMS_INPUTS, type AllowlistEntry } from '../../domain/allowlist.js'
import { allowlistedTool, awsObjects, COMMON_INPUT_SHAPE, MAX_ITEMS_PAGINATION_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

const ENTRY: AllowlistEntry = {
  toolName: 'aws_rds_describe_db_clusters',
  service: 'rds',
  subcommand: 'describe-db-clusters',
  kind: 'read',
  jsonOutput: true,
  pagination: 'max-items',
  inputs: [
    {
      name: 'db_cluster_identifier',
      kind: 'string',
      required: false,
      awsFlag: '--db-cluster-identifier',
    },
    ...MAX_ITEMS_INPUTS,
  ],
}

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 190,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'List DB clusters',
    description: 'Returns the configuration and state of Aurora / Multi-AZ DB clusters. Narrow to one with db_cluster_identifier',
    inputSchema: z.object({
      db_cluster_identifier: z.string().optional().describe('Cluster identifier or ARN. If omitted, all clusters'),
      ...MAX_ITEMS_PAGINATION_SHAPE,
      ...COMMON_INPUT_SHAPE,
    }),
    responseShape: {
      DBClusters: awsObjects('DBCluster objects of the RDS DescribeDBClusters response'),
    },
  }, options),
}
