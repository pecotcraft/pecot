import type { ToolCase } from './tool-case.js'

export const awsLogsDescribeLogStreams: ToolCase = {
  name: 'aws_logs_describe_log_streams',
  minimalArguments: { log_group_name: '/aws/lambda/order-notifier' },
  expectedArguments: [
    'logs', 'describe-log-streams',
    '--log-group-name', '/aws/lambda/order-notifier',
    '--no-descending',
    '--output', 'json', '--no-cli-pager',
  ],
  happyPathIds: ['PT-AWS-LOGS-DESCRIBE-LOG-STREAMS-01'],
  pagination: { ids: ['PT-AWS-LOGS-DESCRIBE-LOG-STREAMS-03'] },
}
