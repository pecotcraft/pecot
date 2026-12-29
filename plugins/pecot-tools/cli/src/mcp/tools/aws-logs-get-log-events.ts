import { z } from 'zod'

import type { AllowlistEntry } from '../../domain/allowlist.js'
import { TIME_RANGE_SHAPE } from './_logs-shared.js'
import { allowlistedTool, awsObjects, COMMON_INPUT_SHAPE, LIMIT_NEXT_TOKEN_PAGINATION_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

const ENTRY: AllowlistEntry = {
  toolName: 'aws_logs_get_log_events',
  service: 'logs',
  subcommand: 'get-log-events',
  kind: 'read',
  jsonOutput: true,
  pagination: 'limit-next-token',
  inputs: [
    { name: 'log_group_name', kind: 'string', required: true, awsFlag: '--log-group-name' },
    { name: 'log_stream_name', kind: 'string', required: true, awsFlag: '--log-stream-name' },
    { name: 'start_time', kind: 'integer', required: false, awsFlag: '--start-time' },
    { name: 'end_time', kind: 'integer', required: false, awsFlag: '--end-time' },
    { name: 'limit', kind: 'integer', required: false, awsFlag: '--limit', min: 1, max: 10_000 },
    { name: 'next_token', kind: 'string', required: false, awsFlag: '--next-token' },
    { name: 'start_from_head', kind: 'boolean', required: false, awsFlag: '--start-from-head', default: false },
  ],
  // 切り詰めた出力のトークンは残らないことがあるので、上限を超えなかった応答のトークンを案内する
  truncationAdvice: {
    inputs: ['limit', 'start_time', 'end_time', 'next_token', 'start_from_head'],
    message: 'Reduce limit, or narrow the range with start_time and end_time. '
      + 'To continue, pass nextForwardToken or nextBackwardToken from a response within the limit as next_token '
      + '(with nextForwardToken, set start_from_head to true).',
  },
}

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 90,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'Get log events',
    description: 'Gets events of one log stream. To get newer events, pass nextForwardToken from the response as next_token and set start_from_head to true. To get older events, pass nextBackwardToken as next_token. '
      + 'If the token for the direction you are paging (nextForwardToken or nextBackwardToken) equals the next_token you passed, there are no more events in that direction. An empty events list alone does not mean the end. '
      + 'Log messages may contain secrets. Only AWS credentials in known formats are replaced with [redacted]',
    inputSchema: z.object({
      log_group_name: z.string().describe('Target log group name'),
      log_stream_name: z.string().describe('Target log stream name'),
      ...TIME_RANGE_SHAPE,
      ...LIMIT_NEXT_TOKEN_PAGINATION_SHAPE,
      ...COMMON_INPUT_SHAPE,
    }),
    responseShape: {
      events: awsObjects('OutputLogEvent objects of the CloudWatch Logs GetLogEvents response'),
      nextForwardToken: z.string().describe('Token for the next events in the forward direction. To get newer events, pass it as next_token and set start_from_head to true (CloudWatch Logs GetLogEvents response)'),
      nextBackwardToken: z.string().describe('Token for the next events in the backward direction. To get older events, pass it as next_token (CloudWatch Logs GetLogEvents response)'),
    },
  }, options),
}
