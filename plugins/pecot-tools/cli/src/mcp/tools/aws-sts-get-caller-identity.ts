import { z } from 'zod'

import { NO_NARROWING_INPUT, type AllowlistEntry } from '../../domain/allowlist.js'
import { allowlistedTool, COMMON_INPUT_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

const ENTRY: AllowlistEntry = {
  toolName: 'aws_sts_get_caller_identity',
  service: 'sts',
  subcommand: 'get-caller-identity',
  kind: 'read',
  jsonOutput: true,
  pagination: 'none',
  inputs: [],
  truncationAdvice: NO_NARROWING_INPUT,
}

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 30,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'Get caller identity',
    description: 'Returns the account ID, user ID, and ARN of the current credentials. Use it to check that authentication works',
    inputSchema: z.object({ ...COMMON_INPUT_SHAPE }),
    responseShape: {
      UserId: z.string().describe('Unique identifier of the calling entity (STS GetCallerIdentity)'),
      Account: z.string().describe('AWS account ID that owns the calling entity (STS GetCallerIdentity)'),
      Arn: z.string().describe('ARN of the calling entity (STS GetCallerIdentity)'),
    },
  }, options),
}
