import type { ToolCase } from './tool-case.js'

export const awsCloudwatchGetMetricStatistics: ToolCase = {
  name: 'aws_cloudwatch_get_metric_statistics',
  minimalArguments: {
    namespace: 'AWS/SQS',
    metric_name: 'NumberOfMessagesSent',
    start_time: '2026-09-01T00:00:00Z',
    end_time: '2026-09-01T01:00:00Z',
    period: 300,
    statistics: ['Sum'],
  },
  expectedArguments: [
    'cloudwatch', 'get-metric-statistics',
    '--namespace', 'AWS/SQS',
    '--metric-name', 'NumberOfMessagesSent',
    '--start-time', '2026-09-01T00:00:00Z',
    '--end-time', '2026-09-01T01:00:00Z',
    '--period', '300',
    '--statistics', 'Sum',
    '--output', 'json', '--no-cli-pager',
  ],
  happyPathIds: ['PT-AWS-CLOUDWATCH-GET-METRIC-STATISTICS-01'],
  invalidFormats: [
    {
      name: 'cloudwatch の start_time がタイムゾーンの無い日時のとき',
      args: {
        namespace: 'AWS/SQS',
        metric_name: 'NumberOfMessagesSent',
        start_time: '2026-09-01T00:00:00',
        end_time: '2026-09-01T01:00:00Z',
        period: 300,
        statistics: ['Sum'],
      },
      ids: ['PT-AWS-CLOUDWATCH-GET-METRIC-STATISTICS-02'],
    },
  ],
}
