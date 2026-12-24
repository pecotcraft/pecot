import type { ToolCase } from './tool-case.js'

export const awsLogsDescribeLogGroups: ToolCase = {
  name: 'aws_logs_describe_log_groups',
  minimalArguments: {},
  expectedArguments: ['logs', 'describe-log-groups', '--output', 'json', '--no-cli-pager'],
  happyPathIds: [],
  pagination: { ids: [] },
}
