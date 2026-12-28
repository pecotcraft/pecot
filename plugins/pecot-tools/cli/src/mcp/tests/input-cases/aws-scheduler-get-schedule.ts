import { COMMON_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_scheduler_get_schedule',
  minimal: { name: 'nightly' },
  full: { name: 'nightly', group_name: 'default', ...COMMON_FULL },
  required: ['name'],
  invalid: { 'name が数値': { name: 1 } },
}
