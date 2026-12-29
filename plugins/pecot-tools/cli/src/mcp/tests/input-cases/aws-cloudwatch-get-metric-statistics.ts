import { COMMON_FULL, ISO_END, ISO_START, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_cloudwatch_get_metric_statistics',
  minimal: {
    namespace: 'AWS/SQS',
    metric_name: 'NumberOfMessagesSent',
    start_time: ISO_START,
    end_time: ISO_END,
    period: 60,
    statistics: ['Average'],
  },
  full: {
    namespace: 'AWS/SQS',
    metric_name: 'NumberOfMessagesSent',
    dimensions: [{ name: 'QueueName', value: 'q' }],
    start_time: ISO_START,
    end_time: ISO_END,
    period: 300,
    statistics: ['SampleCount', 'Average', 'Sum', 'Minimum', 'Maximum'],
    unit: 'Seconds',
    ...COMMON_FULL,
  },
  required: ['namespace', 'metric_name', 'start_time', 'end_time', 'period', 'statistics'],
  invalid: {
    'period が文字列': { period: '60' },
    'period が 0': { period: 0 },
    'statistics が空': { statistics: [] },
    'statistics が 6 件': { statistics: ['Average', 'Sum', 'Minimum', 'Maximum', 'SampleCount', 'Sum'] },
    'statistics が enum 外': { statistics: ['p99'] },
    'unit が enum 外': { unit: 'Furlongs' },
    'dimensions が 31 件': {
      dimensions: Array.from({ length: 31 }, (_unused, index) => ({ name: `n${String(index)}`, value: 'v' })),
    },
    'dimensions の要素に name が無い': { dimensions: [{ value: 'v' }] },
  },
  strictElement: {
    namespace: 'AWS/SQS',
    metric_name: 'm',
    start_time: ISO_START,
    end_time: ISO_END,
    period: 60,
    statistics: ['Sum'],
    dimensions: [{ name: 'QueueName', value: 'q', extra: 1 }],
  },
}
