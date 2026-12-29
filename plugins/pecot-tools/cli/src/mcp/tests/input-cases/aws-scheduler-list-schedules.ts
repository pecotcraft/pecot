import { COMMON_FULL, PAGING_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_scheduler_list_schedules',
  minimal: {},
  full: { group_name: 'default', name_prefix: 'nightly-', state: 'ENABLED', ...PAGING_FULL, ...COMMON_FULL },
  required: [],
  invalid: { 'state が enum 外': { state: 'enabled' } },
}
