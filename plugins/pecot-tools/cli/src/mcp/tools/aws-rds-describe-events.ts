import { z } from 'zod'

import { MAX_ITEMS_INPUTS, TIMESTAMP_PATTERN, type AllowlistEntry } from '../../domain/allowlist.js'
import { allowlistedTool, awsObjects, COMMON_INPUT_SHAPE, MAX_ITEMS_PAGINATION_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

/**
イベントを引ける発生元の種別（`--source-type` の候補。awscli 2.36.40）。
*/
const SOURCE_TYPE_VALUES: readonly [string, ...string[]] = [
  'db-instance', 'db-parameter-group', 'db-security-group', 'db-snapshot',
  'db-cluster', 'db-cluster-snapshot', 'custom-engine-version', 'db-proxy',
  'blue-green-deployment', 'db-shard-group', 'zero-etl',
]

/**
`rds describe-events`。API の版ごとに属性が変わるので、`--filters` は公開しない。
`duration`（現在から遡る分数）は `start_time` / `end_time` と意味が重なるので排他にする。
*/
const ENTRY: AllowlistEntry = {
  toolName: 'aws_rds_describe_events',
  service: 'rds',
  subcommand: 'describe-events',
  kind: 'read',
  jsonOutput: true,
  pagination: 'max-items',
  inputs: [
    { name: 'source_identifier', kind: 'string', required: false, awsFlag: '--source-identifier' },
    {
      name: 'source_type',
      kind: 'enum',
      required: false,
      awsFlag: '--source-type',
      values: SOURCE_TYPE_VALUES,
    },
    {
      name: 'start_time',
      kind: 'string',
      required: false,
      awsFlag: '--start-time',
      pattern: TIMESTAMP_PATTERN,
    },
    {
      name: 'end_time',
      kind: 'string',
      required: false,
      awsFlag: '--end-time',
      pattern: TIMESTAMP_PATTERN,
    },
    { name: 'duration', kind: 'integer', required: false, awsFlag: '--duration', min: 1 },
    {
      name: 'event_categories',
      kind: 'string-list',
      required: false,
      awsFlag: '--event-categories',
    },
    ...MAX_ITEMS_INPUTS,
  ],
  exclusive: [['start_time', 'duration'], ['end_time', 'duration']],
}

/**
イベントを引ける発生元の種別。許可リストと同じ配列を読む。
*/
const SOURCE_TYPE_ENUM = z.enum(SOURCE_TYPE_VALUES)

/**
絞り込むイベントカテゴリ。
*/
const EVENT_CATEGORIES_INPUT = z.array(z.string()).min(1).optional()
  .describe('Event categories to filter by (e.g. availability, failover)')

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 180,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'List RDS events',
    description: 'Returns the event history of DB instances and clusters (stop, start, failover, etc.). Without a range, covers the last 1 hour; events are retained for 14 days',
    inputSchema: z.object({
      source_identifier: z.string().optional()
        .describe('Identifier of the event source. When specified, also specify source_type'),
      source_type: SOURCE_TYPE_ENUM.optional().describe('Type of the event source'),
      start_time: z.string().optional()
        .describe('Start time. ISO 8601 with a required timezone (Z or +09:00 form), e.g. 2026-09-01T00:00:00Z / 2026-09-01T09:00:00+09:00'),
      end_time: z.string().optional()
        .describe('End time. ISO 8601 with a required timezone (Z or +09:00 form), same format as start_time'),
      duration: z.number().int().min(1).optional()
        .describe('Number of minutes back from now. Cannot be combined with start_time / end_time'),
      event_categories: EVENT_CATEGORIES_INPUT,
      ...MAX_ITEMS_PAGINATION_SHAPE,
      ...COMMON_INPUT_SHAPE,
    }),
    responseShape: {
      Events: awsObjects('Event objects of the RDS DescribeEvents response'),
    },
  }, options),
}
