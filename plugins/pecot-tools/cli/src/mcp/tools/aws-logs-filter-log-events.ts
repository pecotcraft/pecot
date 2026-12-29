import { z } from 'zod'

import { MAX_ITEMS_INPUTS, type AllowlistEntry } from '../../domain/allowlist.js'
import { TIME_RANGE_SHAPE } from './_logs-shared.js'
import { allowlistedTool, awsObjects, COMMON_INPUT_SHAPE, MAX_ITEMS_PAGINATION_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

const ENTRY: AllowlistEntry = {
  toolName: 'aws_logs_filter_log_events',
  service: 'logs',
  subcommand: 'filter-log-events',
  kind: 'read',
  jsonOutput: true,
  pagination: 'max-items',
  inputs: [
    { name: 'log_group_name', kind: 'string', required: true, awsFlag: '--log-group-name' },
    { name: 'log_stream_names', kind: 'string-list', required: false, awsFlag: '--log-stream-names' },
    { name: 'log_stream_name_prefix', kind: 'string', required: false, awsFlag: '--log-stream-name-prefix' },
    { name: 'filter_pattern', kind: 'string', required: false, awsFlag: '--filter-pattern' },
    { name: 'start_time', kind: 'integer', required: false, awsFlag: '--start-time' },
    { name: 'end_time', kind: 'integer', required: false, awsFlag: '--end-time' },
    ...MAX_ITEMS_INPUTS,
  ],
  exclusive: [['log_stream_names', 'log_stream_name_prefix']],
}

/**
検索Target log stream nameの一覧。
*/
const LOG_STREAM_NAMES_INPUT = z.array(z.string()).optional()
  .describe('Log stream names to search. Cannot be combined with log_stream_name_prefix')

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 100,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'Search log events',
    description: 'Searches log events across a log group. log_stream_names and log_stream_name_prefix cannot be specified together. '
      + 'If start_time and end_time are omitted, events are not filtered by time, so specify a time range. '
      + 'Log messages may contain secrets. Only AWS credentials in known formats are replaced with [redacted]',
    inputSchema: z.object({
      log_group_name: z.string().describe('Target log group name'),
      log_stream_names: LOG_STREAM_NAMES_INPUT,
      log_stream_name_prefix: z.string().optional().describe('Prefix of log stream names to search. Cannot be combined with log_stream_names'),
      filter_pattern: z.string().optional().describe('CloudWatch Logs filter pattern'),
      ...TIME_RANGE_SHAPE,
      ...MAX_ITEMS_PAGINATION_SHAPE,
      ...COMMON_INPUT_SHAPE,
    }),
    responseShape: {
      events: awsObjects('FilteredLogEvent objects of the CloudWatch Logs FilterLogEvents response'),
      searchedLogStreams: awsObjects('SearchedLogStream objects of the CloudWatch Logs FilterLogEvents response (no longer supported by AWS; an empty list)'),
    },
  }, options),
}
