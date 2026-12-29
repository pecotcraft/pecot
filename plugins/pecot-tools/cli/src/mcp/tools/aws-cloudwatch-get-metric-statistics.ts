import { z } from 'zod'

import { TIMESTAMP_PATTERN, type AllowlistEntry } from '../../domain/allowlist.js'
import { allowlistedTool, awsObjects, COMMON_INPUT_SHAPE } from './_shared.js'
import type { ToolModule } from './_tool-module.js'

/**
CloudWatch の標準単位（`--unit` の候補。awscli 2.36.40）。`z.enum` は非空タプルを要求するため型注釈を付ける。
*/
const UNIT_VALUES: readonly [string, ...string[]] = [
  'Seconds', 'Microseconds', 'Milliseconds',
  'Bytes', 'Kilobytes', 'Megabytes', 'Gigabytes', 'Terabytes',
  'Bits', 'Kilobits', 'Megabits', 'Gigabits', 'Terabits',
  'Percent', 'Count',
  'Bytes/Second', 'Kilobytes/Second', 'Megabytes/Second', 'Gigabytes/Second',
  'Terabytes/Second',
  'Bits/Second', 'Kilobits/Second', 'Megabits/Second', 'Gigabits/Second',
  'Terabits/Second',
  'Count/Second', 'None',
]

/**
`cloudwatch get-metric-statistics`。`--statistics` を必須にし、同時に指定できない `--extended-statistics` は公開しない。
*/
const ENTRY: AllowlistEntry = {
  toolName: 'aws_cloudwatch_get_metric_statistics',
  service: 'cloudwatch',
  subcommand: 'get-metric-statistics',
  kind: 'read',
  jsonOutput: true,
  pagination: 'none',
  inputs: [
    { name: 'namespace', kind: 'string', required: true, awsFlag: '--namespace' },
    { name: 'metric_name', kind: 'string', required: true, awsFlag: '--metric-name' },
    {
      name: 'dimensions',
      kind: 'shorthand-list',
      required: false,
      awsFlag: '--dimensions',
      elements: [{ key: 'Name', field: 'name' }, { key: 'Value', field: 'value' }],
    },
    {
      name: 'start_time',
      kind: 'string',
      required: true,
      awsFlag: '--start-time',
      pattern: TIMESTAMP_PATTERN,
    },
    {
      name: 'end_time',
      kind: 'string',
      required: true,
      awsFlag: '--end-time',
      pattern: TIMESTAMP_PATTERN,
    },
    { name: 'period', kind: 'integer', required: true, awsFlag: '--period', min: 1 },
    {
      name: 'statistics',
      kind: 'string-list',
      required: true,
      awsFlag: '--statistics',
      values: ['SampleCount', 'Average', 'Sum', 'Minimum', 'Maximum'],
    },
    {
      name: 'unit',
      kind: 'enum',
      required: false,
      awsFlag: '--unit',
      values: UNIT_VALUES,
    },
  ],
  truncationAdvice: {
    inputs: ['start_time', 'end_time', 'period'],
    message: 'Narrow the range with start_time and end_time, or increase period.',
  },
}

/**
ディメンション 1 件。`z.object` は宣言外のキーを通知せず削るため strictObject を使う。
JSON Schema では `items.additionalProperties: false` になり、SDK が入力検証エラーで拒否する。
*/
const DIMENSION_ELEMENT = z.strictObject({
  name: z.string().describe('Dimension name (e.g. QueueName, FunctionName)'),
  value: z.string().describe('Dimension value'),
})

/**
取得できる統計値。パーセンタイル（ExtendedStatistics）は公開しない。
*/
const STATISTIC_ENUM = z.enum(['SampleCount', 'Average', 'Sum', 'Minimum', 'Maximum'])

/**
CloudWatch の標準単位。許可リストと同じ配列を読む。
*/
const UNIT_ENUM = z.enum(UNIT_VALUES)

export const tool: ToolModule = {
  name: ENTRY.toolName,
  order: 110,
  entry: ENTRY,
  create: options => allowlistedTool({
    entry: ENTRY,
    title: 'Get CloudWatch metric statistics',
    description: 'Gets statistics of one metric over a time range. Specify all dimensions exactly as when the metric was published, or the result is empty. Datapoints are not returned in chronological order; sort them by Timestamp',
    inputSchema: z.object({
      namespace: z.string().describe('Metric namespace (e.g. AWS/SQS, AWS/Lambda)'),
      metric_name: z.string().describe('Metric name (e.g. NumberOfMessagesSent)'),
      dimensions: z.array(DIMENSION_ELEMENT).max(30).optional()
        .describe('Dimensions to filter by. Specify exactly the combination the metric has'),
      start_time: z.string().describe('Start time. ISO 8601 with a required timezone (Z or +09:00 form), e.g. 2026-09-01T00:00:00Z / 2026-09-01T09:00:00+09:00'),
      end_time: z.string().describe('End time. ISO 8601 with a required timezone (Z or +09:00 form), same format as start_time'),
      period: z.number().int().min(1).describe('Aggregation period in seconds: 1, 5, 10, 20, 30, 60, or any multiple of 60. Values under 60 return data only for high-resolution metrics. '
        + 'If start_time is more than 3 hours ago, use a multiple of 60; more than 15 days ago, a multiple of 300; more than 63 days ago, a multiple of 3600. Otherwise no data points are returned'),
      statistics: z.array(STATISTIC_ENUM).min(1).max(5)
        .describe('Statistics to get. Specify 1 to 5'),
      unit: UNIT_ENUM.optional()
        .describe('Unit to filter by. The result is empty if it does not match the unit of the data'),
      ...COMMON_INPUT_SHAPE,
    }),
    responseShape: {
      Label: z.string().describe('Metric label (CloudWatch GetMetricStatistics response)'),
      Datapoints: awsObjects('Datapoint objects of the CloudWatch GetMetricStatistics response'),
    },
  }, options),
}
