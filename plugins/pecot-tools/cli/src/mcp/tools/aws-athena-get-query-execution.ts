import { z } from 'zod'

import { NO_NARROWING_INPUT, type AllowlistEntry } from '../../domain/allowlist.js'
import { allowlistedTool, awsObject, COMMON_INPUT_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

const ENTRY: AllowlistEntry = {
  toolName: 'aws_athena_get_query_execution',
  service: 'athena',
  subcommand: 'get-query-execution',
  kind: 'read',
  jsonOutput: true,
  pagination: 'none',
  inputs: [
    { name: 'query_execution_id', kind: 'string', required: true, awsFlag: '--query-execution-id' },
  ],
  truncationAdvice: NO_NARROWING_INPUT,
}

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 150,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'Get Athena query status',
    description: 'Returns the query execution state (QUEUED / RUNNING / SUCCEEDED / FAILED / CANCELLED) and statistics',
    inputSchema: z.object({
      query_execution_id: z.string().describe('ID returned by aws_athena_start_query_execution'),
      ...COMMON_INPUT_SHAPE,
    }),
    responseShape: {
      QueryExecution: awsObject('QueryExecution object of the Athena GetQueryExecution response'),
    },
  }, options),
}
