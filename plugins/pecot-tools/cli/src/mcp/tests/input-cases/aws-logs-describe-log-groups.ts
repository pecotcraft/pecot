import { COMMON_FULL, PAGING_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_logs_describe_log_groups',
  minimal: {},
  full: { log_group_name_prefix: '/aws/lambda/', ...PAGING_FULL, ...COMMON_FULL },
  required: [],
  invalid: { 'log_group_name_prefix が数値': { log_group_name_prefix: 1 } },
}
