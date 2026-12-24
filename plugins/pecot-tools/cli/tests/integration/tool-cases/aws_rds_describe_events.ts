import type { ToolCase } from './tool-case.js'

export const awsRdsDescribeEvents: ToolCase = {
  name: 'aws_rds_describe_events',
  minimalArguments: {},
  expectedArguments: ['rds', 'describe-events', '--output', 'json', '--no-cli-pager'],
  happyPathIds: [],
  pagination: { ids: [] },
}
