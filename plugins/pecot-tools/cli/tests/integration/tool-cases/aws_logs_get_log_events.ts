import type { ToolCase } from './tool-case.js'

export const awsLogsGetLogEvents: ToolCase = {
  name: 'aws_logs_get_log_events',
  minimalArguments: {
    log_group_name: '/aws/lambda/order-notifier',
    log_stream_name: '2026/09/01/[$LATEST]0a1b',
  },
  expectedArguments: [
    'logs', 'get-log-events',
    '--log-group-name', '/aws/lambda/order-notifier',
    '--log-stream-name', '2026/09/01/[$LATEST]0a1b',
    '--no-start-from-head',
    '--output', 'json', '--no-cli-pager',
  ],
  happyPathIds: ['PT-AWS-LOGS-GET-LOG-EVENTS-01'],
}
