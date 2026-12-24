import type { ToolCase } from './tool-case.js'

export const awsRdsDescribeDbInstances: ToolCase = {
  name: 'aws_rds_describe_db_instances',
  minimalArguments: {},
  expectedArguments: ['rds', 'describe-db-instances', '--output', 'json', '--no-cli-pager'],
  happyPathIds: [],
  pagination: { ids: [] },
}
