import { COMMON_FULL, PAGING_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_logs_filter_log_events',
  minimal: { log_group_name: 'g' },
  full: {
    log_group_name: 'g',
    log_stream_names: ['a', 'b'],
    log_stream_name_prefix: 'p',
    filter_pattern: 'ERROR',
    start_time: 1000,
    end_time: 2000,
    ...PAGING_FULL,
    ...COMMON_FULL,
  },
  required: ['log_group_name'],
  invalid: {
    'log_stream_names が文字列': { log_stream_names: 'a' },
    'log_stream_names の要素が数値': { log_stream_names: [1] },
  },
}
