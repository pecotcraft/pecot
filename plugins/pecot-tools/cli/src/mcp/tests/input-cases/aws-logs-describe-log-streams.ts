import { COMMON_FULL, PAGING_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_logs_describe_log_streams',
  minimal: { log_group_name: 'g' },
  minimalReceived: { log_group_name: 'g', descending: false },
  full: {
    log_group_name: 'g',
    log_stream_name_prefix: 's',
    order_by: 'LastEventTime',
    descending: true,
    ...PAGING_FULL,
    ...COMMON_FULL,
  },
  required: ['log_group_name'],
  invalid: {
    'order_by が enum 外': { order_by: 'Name' },
    'descending が文字列': { descending: 'yes' },
  },
}
