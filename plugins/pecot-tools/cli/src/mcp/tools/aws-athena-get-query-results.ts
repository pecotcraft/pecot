import { z } from 'zod'

import { MAX_ITEMS_INPUTS, type AllowlistEntry } from '../../domain/allowlist.js'
import { allowlistedTool, awsObject, COMMON_INPUT_SHAPE, MAX_ITEMS_PAGINATION_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

const ENTRY: AllowlistEntry = {
  toolName: 'aws_athena_get_query_results',
  service: 'athena',
  subcommand: 'get-query-results',
  kind: 'read',
  jsonOutput: true,
  pagination: 'max-items',
  inputs: [
    { name: 'query_execution_id', kind: 'string', required: true, awsFlag: '--query-execution-id' },
    ...MAX_ITEMS_INPUTS,
  ],
}

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 160,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'Get Athena query results',
    description: 'Returns the result rows of a completed query. For many rows, split with max_items and starting_token',
    inputSchema: z.object({
      query_execution_id: z.string().describe('ID returned by aws_athena_start_query_execution'),
      ...MAX_ITEMS_PAGINATION_SHAPE,
      ...COMMON_INPUT_SHAPE,
    }),
    responseShape: {
      ResultSet: awsObject('ResultSet object (Rows and ResultSetMetadata) of the Athena GetQueryResults response'),
      UpdateCount: z.number().describe('Number of rows changed by a DML statement (Athena GetQueryResults response)'),
    },
  }, options),
}
