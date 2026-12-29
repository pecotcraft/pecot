import { z } from 'zod'

import { MAX_ITEMS_INPUTS, type AllowlistEntry } from '../../domain/allowlist.js'
import { allowlistedTool, awsObjects, COMMON_INPUT_SHAPE, MAX_ITEMS_PAGINATION_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

const ENTRY: AllowlistEntry = {
  toolName: 'aws_lambda_list_functions',
  service: 'lambda',
  subcommand: 'list-functions',
  kind: 'read',
  jsonOutput: true,
  pagination: 'max-items',
  inputs: [...MAX_ITEMS_INPUTS],
  redactsEnvironmentValues: true,
}

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 40,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'List Lambda functions',
    description: 'Lists Lambda functions in the region. For many functions, split with max_items and starting_token. Environment variable values are replaced with [redacted]',
    inputSchema: z.object({ ...MAX_ITEMS_PAGINATION_SHAPE, ...COMMON_INPUT_SHAPE }),
    responseShape: {
      Functions: awsObjects('FunctionConfiguration objects of the Lambda ListFunctions response. Environment variable values are replaced with [redacted]'),
    },
  }, options),
}
