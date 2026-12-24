import type { ToolCase } from './tool-case.js'

export const awsLogsFilterLogEvents: ToolCase = {
  name: 'aws_logs_filter_log_events',
  minimalArguments: { log_group_name: '/aws/lambda/order-notifier' },
  expectedArguments: [
    'logs', 'filter-log-events',
    '--log-group-name', '/aws/lambda/order-notifier',
    '--output', 'json', '--no-cli-pager',
  ],
  happyPathIds: ['PT-AWS-LOGS-FILTER-LOG-EVENTS-01'],
  pagination: { ids: ['PT-AWS-LOGS-FILTER-LOG-EVENTS-03'] },
}
