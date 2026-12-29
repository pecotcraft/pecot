import { COMMON_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_logs_get_log_events',
  minimal: { log_group_name: 'g', log_stream_name: 's' },
  minimalReceived: { log_group_name: 'g', log_stream_name: 's', start_from_head: false },
  full: {
    log_group_name: 'g',
    log_stream_name: 's',
    start_time: 1000,
    end_time: 2000,
    limit: 100,
    next_token: 'n',
    start_from_head: true,
    ...COMMON_FULL,
  },
  required: ['log_group_name', 'log_stream_name'],
  invalid: {
    'limit が小数': { limit: 1.5 },
    'limit が 0': { limit: 0 },
    'limit が上限超過': { limit: 10_001 },
    'start_time が文字列': { start_time: '1000' },
  },
}
