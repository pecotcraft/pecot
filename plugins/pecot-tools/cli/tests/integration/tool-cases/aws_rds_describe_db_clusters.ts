import type { ToolCase } from './tool-case.js'

export const awsRdsDescribeDbClusters: ToolCase = {
  name: 'aws_rds_describe_db_clusters',
  minimalArguments: {},
  expectedArguments: ['rds', 'describe-db-clusters', '--output', 'json', '--no-cli-pager'],
  happyPathIds: [],
  pagination: { ids: [] },
}
