import type { ToolCase } from './tool-case.js'

export const awsRdsDescribeEvents: ToolCase = {
  name: 'aws_rds_describe_events',
  minimalArguments: {},
  expectedArguments: ['rds', 'describe-events', '--output', 'json', '--no-cli-pager'],
  happyPathIds: ['PT-AWS-RDS-DESCRIBE-EVENTS-01'],
  pagination: { ids: ['PT-AWS-RDS-DESCRIBE-EVENTS-04'] },
  invalidFormats: [
    {
      name: 'rds の start_time がタイムゾーンの無い日時のとき',
      args: { start_time: '2026-09-01T00:00:00' },
      ids: ['PT-AWS-RDS-DESCRIBE-EVENTS-03'],
    },
  ],
}
